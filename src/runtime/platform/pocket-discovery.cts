const { createSocket } = require('node:dgram');
const { networkInterfaces } = require('node:os');
const { isIPv4 } = require('node:net');

function lan(ip: string): boolean {
  return isIPv4(ip) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
}

function tailscale(ip: string): boolean {
  if (!isIPv4(ip)) return false;
  const [first, second, third] = ip.split('.').map(Number);
  return first === 100 && second >= 64 && second <= 127 &&
    !(second === 100 && (third === 0 || third === 100)) && !(second === 115 && (third === 92 || third === 93));
}

function addresses(interfaces: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]> = networkInterfaces()): string[] {
  const result = new Set<string>();
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    const tailnet = /^tailscale(?:\d+|\s.*)?$/i.test(name) ||
      entries.some(item => item.family === 'IPv6' && /^fd7a:115c:a1e0:/i.test(item.address));
    for (const item of entries) {
      if (item.internal || item.family !== 'IPv4') continue;
      if (lan(item.address) || tailnet && tailscale(item.address)) result.add(item.address);
    }
  }
  return [...result];
}

function local(ip: string, hostname: string): boolean {
  return tailscale(hostname) ? tailscale(ip) : lan(ip);
}

function announce(addresses: string[], fingerprint: string): () => void {
  if (!/^[A-Za-z0-9_-]{43}$/.test(fingerprint)) throw Error('无效的设备指纹');
  const payload = Buffer.from(JSON.stringify({ protocol: 'desket-pocket-v1', fingerprint }));
  const sockets: import('node:dgram').Socket[] = [];
  let stopped = false;
  const interfaces = Object.values(networkInterfaces()).flat() as import('node:os').NetworkInterfaceInfo[];
  for (const item of interfaces) {
    if (!item || item.family !== 'IPv4' || item.internal || !addresses.includes(item.address) || !lan(item.address)) continue;
    const ip = item.address.split('.').map(Number), mask = item.netmask.split('.').map(Number);
    if (mask.length !== 4 || !mask.every(Number.isInteger)) continue;
    const broadcast = ip.map((octet, index) => (octet | (255 ^ mask[index]))).join('.');
    const socket: import('node:dgram').Socket = createSocket('udp4');
    sockets.push(socket);
    socket.on('error', () => {});
    socket.bind(0, item.address, () => {
      if (stopped) { try { socket.close(); } catch {} return; }
      try { socket.setBroadcast(true); socket.send(payload, 39762, broadcast, () => {}); } catch {}
    });
  }
  const timer = setInterval(() => {
    for (const socket of sockets) {
      try {
        const address = socket.address().address;
        const item = interfaces.find(entry => entry?.address === address);
        if (!item) continue;
        const mask = item.netmask.split('.').map(Number);
        const broadcast = address.split('.').map((octet, index) => Number(octet) | (255 ^ mask[index])).join('.');
        socket.send(payload, 39762, broadcast, () => {});
      } catch {}
    }
  }, 5000);
  timer.unref();
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(timer);
    for (const socket of sockets) { try { socket.close(); } catch {} }
  };
}

module.exports = { addresses, announce, lan, local, tailscale };

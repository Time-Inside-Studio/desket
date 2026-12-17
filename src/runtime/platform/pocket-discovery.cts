const { createSocket } = require('node:dgram');
const { networkInterfaces } = require('node:os');

function announce(addresses: string[], fingerprint: string): () => void {
  if (!/^[A-Za-z0-9_-]{43}$/.test(fingerprint)) throw Error('无效的设备指纹');
  const payload = Buffer.from(JSON.stringify({ protocol: 'desket-pocket-v1', fingerprint }));
  const sockets: import('node:dgram').Socket[] = [];
  let stopped = false;
  const interfaces = Object.values(networkInterfaces()).flat() as import('node:os').NetworkInterfaceInfo[];
  for (const item of interfaces) {
    if (!item || item.family !== 'IPv4' || item.internal || !addresses.includes(item.address)) continue;
    const ip = item.address.split('.').map(Number), mask = item.netmask.split('.').map(Number);
    if (ip.length !== 4 || mask.length !== 4 || !ip.every(Number.isInteger) || !mask.every(Number.isInteger) ||
        !(ip[0] === 10 || ip[0] === 192 && ip[1] === 168 || ip[0] === 172 && ip[1] >= 16 && ip[1] <= 31)) continue;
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

module.exports = { announce };

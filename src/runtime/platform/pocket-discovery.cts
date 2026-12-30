const { createSocket } = require('node:dgram');
const { networkInterfaces } = require('node:os');
const { isIPv4, isIPv6 } = require('node:net');

function stripZone(ip: string): string {
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  return ip.includes('%') ? ip.slice(0, ip.indexOf('%')) : ip;
}

function ipv4Lan(ip: string): boolean {
  return isIPv4(ip) && /^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(ip);
}

function tailscaleIpv4(ip: string): boolean {
  if (!isIPv4(ip)) return false;
  const [first, second, third] = ip.split('.').map(Number);
  return first === 100 && second >= 64 && second <= 127 &&
    !(second === 100 && (third === 0 || third === 100)) && !(second === 115 && (third === 92 || third === 93));
}

function tailscaleIpv6(ip: string): boolean {
  return isIPv6(ip) && !ip.includes('%') && /^fd7a:115c:a1e0:/i.test(ip);
}

function tailscale(ip: string): boolean {
  const clean = stripZone(ip);
  return tailscaleIpv4(clean) || tailscaleIpv6(clean);
}

function ulaIpv6(ip: string): boolean {
  return isIPv6(ip) && !ip.includes('%') && /^f[cd][0-9a-f]{2}:/i.test(ip) && !tailscaleIpv6(ip);
}

function globalIpv6(ip: string): boolean {
  return isIPv6(ip) && !ip.includes('%') && /^[23][0-9a-f]{3}:/i.test(ip);
}

function publicIpv4(ip: string): boolean {
  if (!isIPv4(ip) || ipv4Lan(ip)) return false;
  const [a,b,c] = ip.split('.').map(Number);
  return a > 0 && a < 224 && a !== 127 && !(a === 100 && b >= 64 && b <= 127) &&
    !(a === 169 && b === 254) && !(a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)) &&
    !(a === 192 && b === 0 && (c === 0 || c === 2)) && !(a === 203 && b === 0 && c === 113);
}

function publicHost(host: string): boolean {
  if (publicIpv4(host)) return true;
  const labels = host.split('.');
  return host.length <= 90 && labels.length >= 2 && /^[a-z]{2,63}$/i.test(labels.at(-1)!) &&
    labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label));
}

function lan(ip: string): boolean {
  const clean = stripZone(ip);
  return ipv4Lan(clean) || ulaIpv6(clean);
}

function routable(ip: string): boolean {
  const clean = stripZone(ip);
  return lan(clean) || tailscale(clean) || globalIpv6(clean);
}

function formatEndpoint(ip: string, port: number): string {
  return isIPv6(ip) ? `[${ip}]:${port}` : `${ip}:${port}`;
}

const virtualInterfacePattern = /(?:^|\b)(?:docker\d*|veth[\w-]*|br-[\w-]+|bridge\d*|vmnet\d*|vboxnet\d*|virbr\d*|wsl|hyper-v|vethernet|virtual|vmware|vbox|utun\d*|tun\d*|tap\d*|awdl\d*|llw\d*|anpi\d*|zt[\w-]*|radmin|clash|mihomo|sing-box|meta|hamachi|loopback)(?:\b|$)/i;
const physicalInterfacePattern = /^(?:en0|en1|en\d+|eth\d+|wlan\d+|wlp\w+|enp\w+|wi-fi|wifi|ethernet|以太网|无线局域网)/i;

function lanInterfaceRank(name: string): number {
  if (virtualInterfacePattern.test(name)) return 3;
  if (/^(?:en0|wi-fi|wifi|wlan0|以太网|ethernet)$/i.test(name)) return 0;
  if (physicalInterfacePattern.test(name)) return 1;
  return 2;
}

function addresses(interfaces: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]> = networkInterfaces()): string[] {
  const lanEntries: { ip: string; rank: number; order: number }[] = [];
  const lanSeen = new Set<string>();
  const publicV4 = new Set<string>();
  const tailV4 = new Set<string>();
  const otherV6 = new Set<string>();
  const tailV6 = new Set<string>();
  let order = 0;
  for (const [name, entries] of Object.entries(interfaces)) {
    if (!entries) continue;
    const tailnet = /^tailscale(?:\d+|\s.*)?$/i.test(name) ||
      entries.some(item => item.family === 'IPv6' && /^fd7a:115c:a1e0:/i.test(item.address));
    const rank = lanInterfaceRank(name);
    for (const item of entries) {
      if (item.internal) continue;
      const addr = stripZone(item.address);
      if (item.family === 'IPv4') {
        if (ipv4Lan(addr)) {
          if (!lanSeen.has(addr)) {
            lanSeen.add(addr);
            lanEntries.push({ ip: addr, rank, order: order++ });
          }
        } else if (tailnet && tailscaleIpv4(addr)) tailV4.add(addr);
        else if (rank < 3 && publicIpv4(addr)) publicV4.add(addr);
      } else if (item.family === 'IPv6' && !item.address.includes('%')) {
        if (tailnet && tailscaleIpv6(addr)) tailV6.add(addr);
        else if (ulaIpv6(addr) || globalIpv6(addr)) otherV6.add(addr);
      }
    }
  }
  lanEntries.sort((a, b) => a.rank - b.rank || a.order - b.order);
  return [...lanEntries.map(entry => entry.ip), ...tailV4, ...otherV6, ...tailV6, ...publicV4];
}

function local(ip: string, hostname: string): boolean {
  const peer = stripZone(ip);
  const host = stripZone(hostname);
  if (tailscale(host)) return tailscale(peer);
  if (lan(host) || publicIpv4(host)) return lan(peer) || publicIpv4(peer);
  if (globalIpv6(host)) return globalIpv6(peer) || lan(peer);
  return false;
}

function announce(addresses: string[], fingerprint: string): () => void {
  if (!/^[A-Za-z0-9_-]{43}$/.test(fingerprint)) throw Error('无效的设备指纹');
  const payload = Buffer.from(JSON.stringify({ protocol: 'desket-pocket-v1', fingerprint }));
  const sockets: import('node:dgram').Socket[] = [];
  let stopped = false;
  const interfaces = Object.values(networkInterfaces()).flat() as import('node:os').NetworkInterfaceInfo[];
  for (const item of interfaces) {
    if (!item || item.family !== 'IPv4' || item.internal || !addresses.includes(item.address) || !ipv4Lan(item.address)) continue;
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

function discover(onFound: (endpoint: string, fingerprint: string) => void, onStop: () => void) {
  const socket: import('node:dgram').Socket = createSocket({ type: 'udp4', reuseAddr: true });
  let closed = false;
  function stop() {
    if (closed) return;
    closed = true;
    clearTimeout(timeout);
    try { socket.close(); } catch {}
    onStop();
  }
  const timeout = setTimeout(stop, 15_000);
  timeout.unref();
  socket.once('error', stop);
  socket.on('message', (bytes, sender) => {
    if (closed || bytes.length > 512 || !ipv4Lan(sender.address)) return;
    try {
      const notice = JSON.parse(bytes.toString('utf8'));
      if (notice?.protocol === 'desket-pocket-v1' && typeof notice.fingerprint === 'string' && /^[A-Za-z0-9_-]{43}$/.test(notice.fingerprint)) {
        onFound(formatEndpoint(sender.address, 39761), notice.fingerprint);
      }
    } catch { /* unrelated datagram */ }
  });
  socket.bind(39762);
  return stop;
}

module.exports = { publicHost, publicIpv4, addresses, announce, discover, formatEndpoint, globalIpv6, ipv4Lan, lan, local, routable, tailscale };

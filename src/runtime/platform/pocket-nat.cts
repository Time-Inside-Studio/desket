const { ipv4Lan, publicIpv4 } = require('./pocket-discovery.cjs');
const { createSocket } = require('node:dgram');
const { networkInterfaces } = require('node:os');
const { execFile } = require('node:child_process');

// RFC 6886. Request only the active sync TCP port, renew at half-life.
const gatewayPort = 5351;
const leaseSeconds = 600;

async function gatewayFor(ip: string): Promise<string | undefined> {
  const interfaces: NodeJS.Dict<import('node:os').NetworkInterfaceInfo[]> = networkInterfaces();
  const link = Object.entries(interfaces).find(([, list]) => list?.some(row => row.address === ip));
  if (!link || !ipv4Lan(ip)) return;
  const win = process.platform === 'win32';
  const mac = process.platform === 'darwin';
  const command = win ? ['route.exe', 'PRINT', '-4'] : mac ? ['/sbin/route','-n','get','default'] : ['ip','-4','route','show','default'];
  const table = await new Promise<string>(resolve => {
    execFile(command[0], command.slice(1), { timeout: 3000, windowsHide: true }, (error, stdout) => resolve(error ? '' : stdout));
  });
  const rows = table.trim().split(/[\r\n]+/).map(line => line.trim().split(/\s+/));
  let gateway: string | undefined;
  if (win) gateway = rows.find(row => row[0] === '0.0.0.0' && row[1] === '0.0.0.0' && row[3] === ip)?.[2];
  else if (mac) {
    if (rows.some(row => row[0] === 'interface:' && row[1] === link[0])) gateway = rows.find(row => row[0] === 'gateway:')?.[1];
  } else gateway = rows.find(row => row[0] === 'default' && row[1] === 'via' && row[4] === link[0])?.[2];
  if (gateway && ipv4Lan(gateway)) return gateway;
}

function mapTcp(ip: string, port: number, report: (address:string) => void,
                resolveGateway = gatewayFor, targetPort = gatewayPort) {
  const socket: import('node:dgram').Socket = createSocket('udp4');
  let stopped = false;
  let external = '';
  let timer: ReturnType<typeof setTimeout>;
  let expiry: ReturnType<typeof setTimeout>;
  let attempt = 0;
  const request = Buffer.alloc(12);
  request[1] = 2;
  request.writeUInt16BE(port, 4);
  request.writeUInt16BE(port, 6);
  request.writeUInt32BE(leaseSeconds, 8);
  function renew() {
    if (stopped) return;
    clearTimeout(timer);
    socket.send(external ? request : Buffer.alloc(2));
    timer = setTimeout(renew, attempt < 4 ? 250 * 2 ** attempt++ : 60000);
  }
  function close() {
    if (stopped) return;
    stopped = true;
    clearTimeout(timer);
    clearTimeout(expiry);
    try { socket.close(); } catch { /* gateway lookup pending */ }
  }
  socket.on('error', () => { if (!stopped) report(''); close(); });
  socket.on('message', data => {
    if (stopped || data.length < 8 || data[0] !== 0 || data.readUInt16BE(2) !== 0) return;
    if (data[1] === 128 && data.length === 12 && !external) {
      const candidate = data.subarray(8).join('.');
      if (!publicIpv4(candidate)) return;
      external = candidate;
      attempt = 0;
      renew();
    } else if (external && data[1] === 130 && data.length === 16 && data.readUInt16BE(8) === port) {
      const mapped = data.readUInt16BE(10);
      const seconds = Math.min(leaseSeconds, data.readUInt32BE(12));
      if (!seconds || ![39761,39763,443].includes(mapped)) return;
      report(external + ':' + mapped);
      external = '';
      attempt = 0;
      clearTimeout(timer);
      clearTimeout(expiry);
      expiry = setTimeout(() => report(''), seconds * 1000);
      timer = setTimeout(renew, seconds * 500);
    }
  });
  void resolveGateway(ip).then(gateway => {
    if (stopped) return;
    if (!gateway) { close(); return; }
    socket.bind(0, ip, () => { if (!stopped) socket.connect(targetPort, gateway, renew); });
  }).catch(close);
  // Expiry also protects a replacement lease when the listener rebinds.
  return close;
}
module.exports = { mapTcp };

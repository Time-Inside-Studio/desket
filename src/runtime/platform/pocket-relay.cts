const net = require('node:net');
const tls = require('node:tls');
const { publicHost, publicIpv4 } = require('./pocket-discovery.cjs');

function relayAddress(host: string, fingerprint: string) {
  if (!host || !fingerprint) return '';
  const key = Buffer.from(fingerprint,'base64url').subarray(0,16).toString('hex');
  return 'dk-' + key + '.' + host + ':443';
}

function validRelay(host: string) {
  return host.length <= 54 && publicHost(host) && !net.isIP(host);
}

// Keep slots for four parallel object transfers plus a certificate probe.
function publishRelay(host: string, identity: {cert:string;key:string}, target: {host:string;port:number},
                      report: (ip:string) => void, options: {port?:number;ca?:string} = {}) {
  const sockets = new Set<import('node:net').Socket>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let stopped = false;
  let idle = 0;
  function wait(delay:number) {
    if (stopped) return;
    const timer = setTimeout(() => { timers.delete(timer); listen(); }, delay);
    timers.add(timer);
  }
  function listen() {
    if (stopped || sockets.size >= 32) { wait(1000); return; }
    const tunnel: import('node:tls').TLSSocket = tls.connect({host, servername:host,port:options.port ?? 443,
      cert:identity.cert,key:identity.key,ca:options.ca,rejectUnauthorized:true});
    sockets.add(tunnel);
    let header = Buffer.alloc(0);
    let registered = false;
    let forwarding = false;
    tunnel.setTimeout(10000, () => tunnel.destroy());
    tunnel.on('error', () => tunnel.destroy());
    tunnel.once('close', () => {
      sockets.delete(tunnel);
      if (registered && !forwarding && --idle === 0 && !stopped) report('');
      if (!forwarding) wait(registered ? 250 : 5000);
    });
    function receive(chunk:Buffer) {
      if (stopped) return;
      header = Buffer.concat([header,chunk]);
      const length = header[0];
      if (!length || length > 45) { tunnel.destroy(); return; }
      if (header.length < length + 1) return;
      if (!registered) {
        registered = true;
        idle++;
        const ip = header.subarray(1,length+1).toString('ascii');
        report(publicIpv4(ip) ? ip : 'ready');
        tunnel.setTimeout(60000);
      }
      if (header.length === length + 1) return;
      if (header[length+1] !== 1 || stopped) { tunnel.destroy(); return; }
      tunnel.off('data',receive);
      tunnel.pause();
      tunnel.setTimeout(0);
      forwarding = true;
      idle--;
      wait(0);
      const local: import('node:net').Socket = net.connect(target);
      sockets.add(local);
      local.on('error', () => local.destroy());
      local.once('close', () => { sockets.delete(local); tunnel.destroy(); });
      tunnel.once('close', () => local.destroy());
      local.once('connect', () => {
        local.write(header.subarray(length+2));
        header = Buffer.alloc(0);
        local.pipe(tunnel);
        tunnel.pipe(local);
      });
    }
    tunnel.on('data',receive);
  }
  listen();
  for (let index = 1; index < 5; index++) wait(index * 750);
  return () => {
    stopped = true;
    for (const timer of timers) clearTimeout(timer);
    for (const socket of sockets) socket.destroy();
  };
}
module.exports = { publishRelay, relayAddress, validRelay };

const { BlockList, isIP } = require('node:net');

// RFC 1918 private networks, IPv4/IPv6 loopback and RFC 4193 unique local addresses.
const localNetworks = new BlockList();
localNetworks.addSubnet('10.0.0.0', 8);
localNetworks.addSubnet('172.16.0.0', 12);
localNetworks.addSubnet('192.168.0.0', 16);
localNetworks.addSubnet('127.0.0.0', 8);
localNetworks.addAddress('::1', 'ipv6');
localNetworks.addSubnet('fc00::', 7, 'ipv6');

function localModelHost(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === 'localhost.') return true;
  const address = hostname.startsWith('[') ? hostname.slice(1, -1) : hostname;
  const family = isIP(address);
  return family !== 0 && localNetworks.check(address, family === 6 ? 'ipv6' : 'ipv4');
}

function serviceURL(value: string, type = 'model'): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw Error('接口地址无效');
  }
  if (url.username || url.password || url.search || url.hash) throw Error('接口地址不能包含账号、参数或片段');
  if (url.protocol === 'https:' || (type === 'qq' && url.protocol === 'wss:')) return url;
  if (type === 'qq') {
    if (['http:', 'ws:'].includes(url.protocol) && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return url;
    throw Error('远程接口须使用 HTTPS 或 WSS，本机可使用 HTTP 或 WS');
  }
  if (url.protocol === 'http:' && localModelHost(url.hostname)) return url;
  throw Error('公网模型服务须使用 HTTPS，本机和局域网 IP 地址可使用 HTTP');
}

module.exports = { serviceURL, localModelHost };

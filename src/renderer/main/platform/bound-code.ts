const parityBytes = 26;

function multiply(left: number, right: number) {
  let product = 0;
  while (right) {
    if (right & 1) product ^= left;
    left = (left << 1) ^ (left & 128 ? 0x11d : 0);
    right >>>= 1;
  }
  return product;
}

function generator() {
  let polynomial = [1];
  let root = 1;
  for (let degree = 0; degree < parityBytes; degree++) {
    const next = [...polynomial, 0];
    polynomial.forEach((value, index) => { next[index + 1] ^= multiply(value, root); });
    polynomial = next;
    root = multiply(root, 2);
  }
  return polynomial;
}

const divisor = generator();

function decodeSecret(value: string) {
  const binary = atob(value.replaceAll('-', '+').replaceAll('_', '/') + '=');
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function parseIpv4Endpoint(value: string): { ip: number[]; port: number } | null {
  const match = /^(\d{1,3}(?:\.\d{1,3}){3}):(\d{1,5})$/.exec(value);
  if (!match) return null;
  const ip = match[1].split('.').map(Number);
  const port = Number(match[2]);
  if (ip.some((part) => part > 255) || port < 1 || port > 65535) return null;
  return { ip, port };
}

function isTailscaleIpv4(ip: number[]) {
  const [first, second, third] = ip;
  return first === 100 && second >= 64 && second <= 127 &&
    !(second === 100 && (third === 0 || third === 100)) && !(second === 115 && (third === 92 || third === 93));
}

function parseIpv6Port(value: string): number | null {
  const match = /^\[[0-9a-f:]+\]:(\d{1,5})$/i.exec(value);
  if (!match || !URL.canParse('https://' + value)) return null;
  const port = Number(match[1]);
  return port >= 1 && port <= 65535 ? port : null;
}

export function boundCodeBytes(invite: string) {
  const match = /^([^#]+)#([\w-]{43})\.([\w-]{43})$/.exec(invite.trim());
  if (!match) throw Error('Invalid Desket Bound Code');
  const rawEndpoints = match[1].split(',').map((item) => item.trim()).filter(Boolean);
  const ipv4Endpoints = rawEndpoints.map(parseIpv4Endpoint).filter((item): item is { ip: number[]; port: number } => item !== null);
  const fallbackPort = rawEndpoints.map(parseIpv6Port).find((p): p is number => p !== null);
  const primary = ipv4Endpoints[0] ?? (fallbackPort ? { ip: [0, 0, 0, 0], port: fallbackPort } : null);
  if (!primary) throw Error('Invalid Desket Bound Code endpoint');

  const samePort = ipv4Endpoints.filter((item) => item.port === primary.port && item.ip.join('.') !== primary.ip.join('.'));
  const secondary = (!isTailscaleIpv4(primary.ip) ? samePort.find((item) => isTailscaleIpv4(item.ip)) : samePort.find((item) => !isTailscaleIpv4(item.ip)))
    ?? samePort[0];

  const result = new Uint8Array(79 + parityBytes);
  const view = new DataView(result.buffer);
  result[0] = 0xd2;
  result.set(primary.ip, 1);
  result.set(secondary ? secondary.ip : [0, 0, 0, 0], 5);
  view.setUint16(9, primary.port);
  result.set(decodeSecret(match[2]), 11);
  result.set(decodeSecret(match[3]), 43);
  let crc = 0xffffffff;
  for (const value of result.subarray(0, 75)) {
    crc ^= value;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  view.setUint32(75, ~crc);
  const work = result.slice();
  for (let offset = 0; offset < 79; offset++) {
    const factor = work[offset];
    divisor.forEach((value, index) => { work[offset + index] ^= multiply(value, factor); });
  }
  result.set(work.subarray(79), 79);
  return result;
}

export const boundCodeRings = Array.from({ length: 10 }, (_, index) => ({
  radius: 50 + index * 10,
  slots: 48 + index * 8,
}));

export function boundCodeMarks(invite: string) {
  const bytes = boundCodeBytes(invite);
  const marks: { radius: number; start: number; end: number }[] = [];
  let offset = 0;
  for (const { radius, slots } of boundCodeRings) {
    const marked = (slot: number) => !!(bytes[offset + (slot >> 3)] & (128 >> (slot % 8)));
    for (let slot = 0; slot < slots; slot++) {
      if (!marked(slot)) continue;
      const start = slot;
      while (slot + 1 < slots && slot - start < 2 && marked(slot + 1)) slot++;
      marks.push({ radius, start: start * 2 * Math.PI / slots, end: slot * 2 * Math.PI / slots });
    }
    offset += slots / 8;
  }
  return marks;
}

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path = require('node:path');
const crypto = require('node:crypto');
const {Readable} = require('node:stream');
const yauzl = require('yauzl');
const C = require('./package-contract.cjs');
const P = require('./package-files.cjs');
const F = require('./update-files.cjs');
const META = new Set(['manifest.json', 'files.json', 'signature.json', 'engine-update.json']);
class Reader extends yauzl.RandomAccessReader {
  constructor(fd) { super(); this.fd = fd; }
  _readStreamForRange(start, end) { return Readable.from(F.readChunks(this.fd, start, end)); }
  close(done) { done(); }
}
function open(fd) { return new Promise((resolve, reject) => yauzl.fromRandomAccessReader(new Reader(fd), P.fs.fstatSync(fd).size,
  {lazyEntries: true, autoClose: false, strictFileNames: true, validateEntrySizes: true}, (e, z) => e ? reject(C.fault('pkg-archive')) : resolve(z))); }
function walk(zip, fn) { return new Promise((resolve, reject) => {
  let failed = false;
  const fail = error => { if (!failed) { failed = true; reject(error?.code?.startsWith('pkg-') || error?.code?.startsWith('update-') ? error : C.fault('pkg-archive')); } };
  zip.on('error', fail); zip.on('end', () => { if (!failed) resolve(); });
  zip.on('entry', entry => Promise.resolve().then(() => fn(entry)).then(() => { if (!failed) zip.readEntry(); }).catch(fail)); zip.readEntry();
}); }
function stream(zip, entry) { return new Promise((resolve, reject) => zip.openReadStream(entry, (e, s) => e ? reject(C.fault('pkg-archive')) : resolve(s))); }
function close(zip) { if (zip) { zip.removeAllListeners(); zip.on('error', () => {}); zip.close(); } }
function decode(raw, options) {
  const m = C.parse(raw['manifest.json']);
  if (m.packageFormatVersion === 1 && m.packageType === 'engine-update') {
    C.need(options.source, 'pkg-update-source-required');
    const U = require('./update-contract.cjs'), trust = options.updateTrust || require('./update-trust.cjs');
    const v = U.validate(raw, options.source, trust);
    return {manifest: {...m, name: '桌宠平台更新', host: '*', publisherId: 'pet-platform.engine', dependencies: [], contentKind: 'engine'},
      index: v.index, files: v.index.length, bytes: v.bytes, engine: v.engine, legacy: 'engine-v1',
      trust: {status: 'trusted', keyId: v.signatureKeyId, publisherId: 'pet-platform.engine'}, contentHash: C.digest(U.signedBytes(raw))};
  }
  if (m.packageFormatVersion === 2 && m.packageType === 'function-plugin') {
    const E = require('./external-plugin-contract.cjs'), v = E.verifyMetadata(raw, options);
    const range = r => '>=' + r.minVersion + ' <' + r.maxExclusiveVersion;
    return {manifest: {...m, name: m.displayName, host: range(m.host), sdk: range(m.sdkApi), contentKind: 'plugin',
      dependencies: m.dependencies.map(d => ({packageType: 'function-plugin', packageId: d.id, range: range(d.range), optional: d.optional, allowPrerelease: d.allowPrerelease === true}))},
      index: v.index, files: v.index.length, bytes: v.payloadBytes, legacy: 'plugin-v2',
      trust: {status: 'trusted', publisherId: v.publisherId, keyId: v.keyId}, contentHash: C.digest(E.signedBytes(raw))};
  }
  C.need(!raw['engine-update.json'], 'pkg-archive-extra'); return C.metadata(raw, options);
}
async function verify(file, options = {}) {
  P.safe(file); const {fd, stat} = F.openRead(file); let zip;
  try {
    C.need(stat.size > 0 && stat.size <= 2 * 1024 ** 3, 'pkg-archive-size'); zip = await open(fd);
    C.need(zip.entryCount <= C.LIMITS.files * 9 + 4, 'pkg-archive-count');
    const seen = new Set(), raw = {}, entries = []; let declaredBytes = 0;
    await walk(zip, async entry => {
      P.cancelled(options.signal); const name = entry.fileName, dir = name.endsWith('/'), lower = name.toLowerCase();
      C.relative(name, {payload: !META.has(name), directory: dir});
      C.need(!seen.has(lower), 'pkg-duplicate'); seen.add(lower);
      const mode = entry.externalFileAttributes >>> 16 & 0xf000;
      C.need(!(entry.generalPurposeBitFlag & 1) && [0, 8].includes(entry.compressionMethod) &&
        (mode === 0 || mode === (dir ? 0x4000 : 0x8000)) && !(entry.externalFileAttributes & 0x400), 'pkg-archive-type');
      if (META.has(name)) {
        C.need(!dir && entry.uncompressedSize <= C.LIMITS.metadata, 'pkg-metadata-size');
        const parts = []; let n = 0; for await (const b of await stream(zip, entry)) { n += b.length; C.need(n <= C.LIMITS.metadata, 'pkg-metadata-size'); parts.push(b); }
        C.need(n === entry.uncompressedSize, 'pkg-archive-size'); raw[name] = Buffer.concat(parts);
      } else {
        C.need(!dir || entry.uncompressedSize === 0, 'pkg-archive-type');
        entries.push({name, dir, bytes: entry.uncompressedSize}); declaredBytes += entry.uncompressedSize;
        C.need(declaredBytes <= 4 * 1024 ** 3, 'pkg-payload-size');
      }
    });
    C.need(raw['manifest.json'] && raw['files.json'], 'pkg-metadata-missing'); const result = decode(raw, options);
    const limit = C.LIMITS[result.manifest.packageType] || require('./update-contract.cjs').LIMITS;
    C.need(stat.size <= limit.archive && result.bytes === declaredBytes && entries.filter(e => !e.dir).length === result.index.length, 'pkg-payload-size');
    const indexed = new Map(result.index.map(row => [row.path, row])), directories = new Set();
    for (const row of result.index) { const parts = row.path.split('/'); while (parts.length > 1) { parts.pop(); directories.add(parts.join('/') + '/'); } }
    for (const e of entries) C.need(e.dir ? directories.has(e.name) : indexed.has(e.name) && indexed.get(e.name).bytes === e.bytes, 'pkg-archive-extra');
    await options.validated?.(result); close(zip); zip = await open(fd); let actual = 0;
    await walk(zip, async entry => {
      P.cancelled(options.signal); if (META.has(entry.fileName) || entry.fileName.endsWith('/')) return;
      const row = indexed.get(entry.fileName); C.need(row, 'pkg-archive-extra');
      const input = await stream(zip, entry), h = crypto.createHash('sha256'); let n = 0;
      async function* chunks() { for await (const b of input) { P.cancelled(options.signal); n += b.length; actual += b.length; C.need(n <= row.bytes && actual <= result.bytes, 'pkg-payload-size'); h.update(b); yield b; } }
      try { if (options.onFile) await options.onFile(row, chunks()); else for await (const part of chunks()) void part; } finally { input.destroy(); }
      C.need(n === row.bytes && h.digest('hex') === row.sha256, 'pkg-payload-hash');
    });
    const archiveDigest = crypto.createHash('sha256'); for await (const part of F.readChunks(fd)) archiveDigest.update(part);
    C.need(actual === result.bytes && F.identity(stat) === F.identity(P.fs.fstatSync(fd)) && F.identity(stat) === F.identity(P.fs.lstatSync(file)), 'pkg-source-changed');
    return {...result, raw, archiveBytes:stat.size,archiveHash: archiveDigest.digest('hex')};
  } finally { close(zip); P.fs.closeSync(fd); }
}
async function extract(file, target, options = {}) {
  C.need(!P.fs.existsSync(target), 'pkg-stage-exists'); P.directory(target);
  try {
    const result = await verify(file, {...options, onFile: async (row, chunks) => {
      const dest = path.join(target, row.path); C.need(P.contained(target, dest), 'pkg-path'); P.directory(path.dirname(dest));
      const fd = P.fs.openSync(dest, 'wx'); try { for await (const b of chunks) P.fs.writeSync(fd, b); P.fs.fsyncSync(fd); } finally { P.fs.closeSync(fd); }
    }});
    for (const [name, data] of Object.entries(result.raw)) P.writeNew(path.join(target, name), data);
    return result;
  } catch (error) { P.removeOwned(path.dirname(target), target); throw error; }
}
module.exports = {verify, extract, decode};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path = require('node:path');
const crypto = require('node:crypto');
const F = require('./update-files.cjs');
const C = require('./package-contract.cjs');
const fs = F.fs;
function contained(root, target) {
  const rel = path.relative(path.resolve(root), path.resolve(target));
  return !!rel && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel);
}
function safe(file, options) { try { return F.safe(file, options); } catch (e) { throw C.fault('pkg-filesystem', {cause: e.code || 'io'}); } }
function directory(file) { safe(file, {missing: true, directory: true}); fs.mkdirSync(file, {recursive: true}); safe(file, {directory: true}); return file; }
function writeNew(file, data, {cleanupOnFailure = false} = {}) {
  safe(path.dirname(file), {directory: true}); safe(file, {missing: true}); const fd = fs.openSync(file, 'wx'); let complete = false;
  try { fs.writeFileSync(fd, data); fs.fsyncSync(fd); fs.closeSync(fd); complete = true; }
  finally { if (!complete) { try { fs.closeSync(fd); } catch {} if (cleanupOnFailure) try { fs.unlinkSync(file); } catch {} } }
}
function atomic(file, data) {
  directory(path.dirname(file)); const temp = file + '.tmp-' + crypto.randomUUID(); writeNew(temp, data, {cleanupOnFailure: true});
  try { safe(file, {missing: true}); fs.renameSync(temp, file); } finally { if (fs.existsSync(temp)) fs.unlinkSync(temp); }
}
function read(file, max = C.LIMITS.metadata) {
  safe(file); const {fd, stat} = F.openRead(file);
  try { C.need(stat.size <= max, 'pkg-metadata-size'); const data = fs.readFileSync(fd); C.need(F.identity(stat) === F.identity(fs.fstatSync(fd)), 'pkg-source-changed'); return data; } finally { fs.closeSync(fd); }
}
function removeOwned(root, target) {
  C.need(contained(root, target), 'pkg-cleanup-path'); safe(root, {directory: true}); safe(target, {missing: true});
  // Never follow a junction/symlink during recursive cleanup, including nested ones.
  if (!fs.existsSync(target)) return;
  function check(dir) { safe(dir); if (fs.lstatSync(dir).isDirectory()) for (const row of fs.readdirSync(dir)) check(path.join(dir, row)); }
  check(target); fs.rmSync(target, {recursive: true, force: true});
}
function hash(file) { return F.hashFile(file); }
function cancelled(signal) { C.need(!signal?.aborted, 'pkg-cancelled'); }
async function inventory(root, {type = 'character', signal, onDiagnostic} = {}) {
  root = path.resolve(root); safe(root, {directory: true}); const rows = [],reported=new WeakSet(); let total = 0;
  async function scan(folder, prefix = '') {
    for (const entry of fs.readdirSync(folder, {withFileTypes: true}).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)) {
      cancelled(signal); const name = prefix + entry.name, file = path.join(folder, entry.name); try { C.relative(name, {payload: false}); safe(file);
      if (entry.isDirectory()) await scan(file, name + '/');
      else { C.need(entry.isFile(), 'pkg-file-type'); const stat = fs.lstatSync(file); total += stat.size;
        C.need(stat.size <= C.LIMITS[type].file && total <= C.LIMITS[type].payload && rows.length < C.LIMITS.files, 'pkg-payload-size');
        rows.push({path: 'payload/' + name, bytes: stat.size, sha256: await hash(file)}); }
      } catch(error) { if(!error||typeof error!=='object'||!reported.has(error)){onDiagnostic?.({stage:'inventory',resource:'payload/'+name},error);if(error&&typeof error==='object')reported.add(error);}throw error; }
    }
  }
  await scan(root); C.index(rows, type); return rows;
}
async function copyIndexed(source, dest, rows, {signal, write = fs.writeSync, onDiagnostic} = {}) {
  directory(dest);
  const ensured = new Set([path.resolve(dest)]);
  const ensureDir = dir => {
    const resolved = path.resolve(dir);
    if (ensured.has(resolved)) return;
    directory(resolved);
    ensured.add(resolved);
  };
  for (const row of rows) {
    try { cancelled(signal); const name = C.relative(row.path).slice(8), from = path.join(source, name), to = path.join(dest, name);
    C.need(contained(source, from) && contained(dest, to), 'pkg-path'); safe(from); ensureDir(path.dirname(to));
    const {fd, stat} = F.openRead(from); const out = fs.openSync(to, 'wx'), h = crypto.createHash('sha256'); let n = 0;
    try { for await (const b of F.readChunks(fd)) { cancelled(signal); n += b.length; C.need(n <= row.bytes, 'pkg-source-changed'); h.update(b);let offset=0;while(offset<b.length){const count=write(out,b,offset,b.length-offset);C.need(Number.isInteger(count)&&count>0&&count<=b.length-offset,'pkg-io-write');offset+=count;} }
      C.need(n === row.bytes && h.digest('hex') === row.sha256 && F.identity(stat) === F.identity(fs.fstatSync(fd)) && F.identity(stat) === F.identity(fs.lstatSync(from)), 'pkg-source-changed'); fs.fsyncSync(out);
    } finally { fs.closeSync(fd); fs.closeSync(out); }
    } catch(error) { onDiagnostic?.({stage:'copy',resource:row.path},error); throw error; }
  }
}
module.exports = {fs, contained, safe, directory, writeNew, atomic, read, removeOwned, hash, cancelled, inventory, copyIndexed};

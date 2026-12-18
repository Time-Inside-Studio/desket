const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {pipeline} = require('node:stream/promises');
const yazl = require('yazl');
const archive = require('./package-archive.cjs');

const CHUNK = 512 * 1024, MAX = 512 * 1024 * 1024, MAX_BATCH = 64;
const category = type => type === 'character' ? 'characters' : type === 'collection' ? 'collections' : null;
const identity = manifest => `${manifest.packageType}:${manifest.packageId}:${manifest.version}`;
const demand = (condition, message) => { if (!condition) throw new Error(message); };

function createPocketResources({packageService}) {
  demand(packageService?.registry, '资源库不可用');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-pocket-'));
  const uploads = new Map(), downloads = new Map();
  let closed = false, busy = false;
  const allowed = (type, enabled) => category(type) && enabled.includes(category(type));
  const records = () => { packageService.registry.load(); return packageService.registry.state.records; };
  const fileFor = id => path.join(root, `${id}.petpkg`);
  async function exportRecord(record) {
    demand((record.manifest.dependencies || []).every(dependency => category(dependency.packageType)), '资源包包含不受支持的依赖');
    await packageService.registry.verifyObject(record);
    const id = crypto.randomUUID(), file = fileFor(id), source = packageService.registry.objectRoot(record.contentHash);
    const zip = new yazl.ZipFile(), output = fs.createWriteStream(file, {flags:'wx'});
    const done = pipeline(zip.outputStream, output);
    try {
      for (const name of ['manifest.json', 'files.json', 'signature.json']) {
        const item = path.join(source, name);
        if (fs.existsSync(item)) zip.addFile(item, name);
      }
      for (const row of record.index) zip.addFile(path.join(source, row.path), row.path);
      zip.end(); await done;
      const checked = await archive.verify(file, packageService.registry.options);
      demand(checked.contentHash === record.contentHash && checked.archiveBytes <= MAX &&
        [...downloads.values()].reduce((sum, item) => sum + item.size, 0) + checked.archiveBytes <= MAX, '资源包校验失败或大小超限');
      downloads.set(id, {file, type:record.manifest.packageType, size:checked.archiveBytes});
      return {id, size:checked.archiveBytes};
    } catch (error) { output.destroy(); zip.outputStream.destroy(); await done.catch(() => {}); fs.rmSync(file, {force:true}); throw error; }
  }
  async function handle(route, input, enabled) {
    demand(!closed && route === 'resources' && input && Array.isArray(enabled), '同步请求无效');
    demand(Array.isArray(input.categories) && input.categories.length > 0 && input.categories.every(item => ['characters','collections'].includes(item)), '资源类别无效');
    enabled = enabled.filter(item => input.categories.includes(item));
    demand(!busy, '资源同步正忙'); busy = true;
    try {
      if (input.op === 'list') {
        const offset = input.offset; demand(Number.isSafeInteger(offset) && offset >= 0 && offset <= 2048, '资源索引无效');
        const rows = records().filter(row => allowed(row.manifest.packageType, enabled));
        const revision = offset === 0 ? crypto.createHash('sha256').update(JSON.stringify(rows.map(row => row.contentHash))).digest('hex') : undefined;
        if (revision && input.knownRevision === revision) return {categories:enabled, revision, unchanged:true};
        const row = rows[offset];
        return {categories:enabled,revision,item:row ? {type:row.manifest.packageType, id:row.manifest.packageId, version:row.manifest.version, hash:row.contentHash} : null, next:row ? offset + 1 : null};
      }
      if (input.op === 'download') {
        demand(typeof input.hash === 'string' && /^[a-f0-9]{64}$/.test(input.hash), '资源标识无效');
        const record = records().find(row => row.contentHash === input.hash && allowed(row.manifest.packageType, enabled));
        demand(record && downloads.size < MAX_BATCH, '资源不可用');
        return await exportRecord(record);
      }
      if (input.op === 'read') {
        const item = downloads.get(input.id); demand(item && allowed(item.type, enabled), '传输已失效');
        demand(Number.isSafeInteger(input.offset) && input.offset >= 0 && input.offset < item.size && input.offset % CHUNK === 0, '分块位置无效');
        const buffer = Buffer.alloc(Math.min(CHUNK, item.size - input.offset)), fd = fs.openSync(item.file, 'r');
        try { demand(fs.readSync(fd, buffer, 0, buffer.length, input.offset) === buffer.length, '读取失败'); } finally { fs.closeSync(fd); }
        return {data:buffer.toString('base64')};
      }
      if (input.op === 'release') {
        const item = downloads.get(input.id); demand(item && allowed(item.type, enabled), '传输已失效');
        downloads.delete(input.id); fs.rmSync(item.file, {force:true}); return {ok:true};
      }
      if (input.op === 'begin') {
        demand(allowed(input.type, enabled) && Number.isSafeInteger(input.size) && input.size > 0 && input.size <= MAX && uploads.size < MAX_BATCH, '资源包大小或类别无效');
        demand([...uploads.values()].reduce((sum, item) => sum + item.size, 0) + input.size <= MAX, '同步批次大小超限');
        const id = crypto.randomUUID(), file = fileFor(id); fs.closeSync(fs.openSync(file, 'wx'));
        uploads.set(id, {file, size:input.size, type:input.type, written:0, ready:false}); return {id};
      }
      if (input.op === 'write') {
        const item = uploads.get(input.id); demand(item && allowed(item.type, enabled) && !item.ready && input.offset === item.written, '传输位置无效');
        demand(typeof input.data === 'string' && input.data.length <= Math.ceil(CHUNK / 3) * 4 && /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.data), '分块无效');
        const data = Buffer.from(input.data, 'base64'); demand(data.length > 0 && data.length <= CHUNK && item.written + data.length <= item.size, '分块大小无效');
        fs.appendFileSync(item.file, data); item.written += data.length; return {written:item.written};
      }
      if (input.op === 'finish') {
        const item = uploads.get(input.id); demand(item && allowed(item.type, enabled) && item.written === item.size && !item.ready, '传输未完成');
        const checked = await archive.verify(item.file, packageService.registry.options);
        demand(checked.manifest.packageType === item.type && allowed(checked.manifest.packageType, enabled) &&
          checked.manifest.dependencies.every(dependency => category(dependency.packageType)), '资源包类别或依赖不受支持');
        item.manifest = checked.manifest; item.ready = true; return {ok:true};
      }
      if (input.op === 'abort') {
        for (const [id, item] of uploads) if (allowed(item.type, enabled)) { fs.rmSync(item.file, {force:true}); uploads.delete(id); }
        for (const [id, item] of downloads) if (allowed(item.type, enabled)) { fs.rmSync(item.file, {force:true}); downloads.delete(id); }
        return {ok:true};
      }
      if (input.op === 'commit') {
        const items = [...uploads.values()]; demand(items.length > 0 && items.every(item => item.ready && allowed(item.type, enabled)), '同步批次未完成');
        const installed = new Set(records().map(row => identity(row.manifest))), seen = new Set();
        const incoming = items.filter(item => { const key = identity(item.manifest); if (installed.has(key) || seen.has(key)) return false; seen.add(key); return true; });
        if (incoming.length) {
          const preview = await packageService.preview(incoming.map(item => item.file));
          demand(!closed, '资源同步已关闭');
          await packageService.install(preview.token);
          for (const item of incoming.filter(item => item.type === 'collection')) {
            const state = packageService.registry.load(), key = `${item.type}:${item.manifest.packageId}`;
            const record = state.records.find(row => identity(row.manifest) === identity(item.manifest));
            if (record && !state.active[key]) await packageService.activate(record.contentHash, state.generation);
          }
        }
        for (const item of items) fs.rmSync(item.file, {force:true}); uploads.clear();
        return {added:incoming.length};
      }
      throw new Error('未知资源同步操作');
    } finally { busy = false; }
  }
  function stop() { closed = true; fs.rmSync(root, {recursive:true, force:true}); uploads.clear(); downloads.clear(); }
  return {handle, stop};
}
module.exports = {createPocketResources};

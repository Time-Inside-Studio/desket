const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { pipeline } = require('node:stream/promises');
const { file: bunFile } = require('bun');
const yazl = require('yazl');
const archive = require('./package-archive.cjs');

const CHUNK = 512 * 1024;
const MAX = 512 * 1024 * 1024;
const MAX_BATCH = 64;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA256_RE = /^[a-f0-9]{64}$/;
const category = (type: string) =>
  type === 'character' ? 'characters' : type === 'collection' ? 'collections' : null;
const identity = (manifest: { packageType: string; packageId: string; version: string }) =>
  `${manifest.packageType}:${manifest.packageId}:${manifest.version}`;
function demand(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

async function sha256File(filePath: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk: Buffer) => hash.update(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });
  return hash.digest('hex');
}

type DownloadEntry = {
  id: string;
  hash: string;
  file: string;
  type: string;
  size: number;
  archiveSha256: string;
  lastUsed: number;
};

type UploadEntry = {
  id: string;
  file: string;
  size: number;
  type: string;
  sha256: string | null;
  written: number;
  ready: boolean;
  writing: boolean;
  lastUsed: number;
  archiveHash?: string;
  trusted?: boolean;
  manifest?: { packageType: string; packageId: string; version: string };
};

function createPocketResources({ packageService }: { packageService: any }) {
  demand(packageService?.registry, '资源库不可用');
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desket-pocket-'));
  const uploads = new Map<string, UploadEntry>();
  const downloads = new Map<string, DownloadEntry>();
  let closed = false;
  let busy = false;

  const allowed = (type: string, enabled: string[]) => {
    const cat = category(type);
    return cat !== null && enabled.includes(cat);
  };
  const records = () => {
    packageService.registry.load();
    return packageService.registry.state.records;
  };
  const fileFor = (id: string) => path.join(root, `${id}.petpkg`);

  function evictOldDownloads(neededBytes: number) {
    const total = () => [...downloads.values()].reduce((sum, item) => sum + item.size, 0);
    if (downloads.size < MAX_BATCH && total() + neededBytes <= MAX) return;
    const ordered = [...downloads.values()].sort((a, b) => a.lastUsed - b.lastUsed);
    for (const entry of ordered) {
      if (downloads.size < MAX_BATCH && total() + neededBytes <= MAX) break;
      downloads.delete(entry.id);
      fs.rmSync(entry.file, { force: true });
    }
  }

  async function exportRecord(record: any): Promise<DownloadEntry> {
    for (const existing of downloads.values()) {
      if (existing.hash === record.contentHash && fs.existsSync(existing.file)) {
        existing.lastUsed = Date.now();
        return existing;
      }
    }
    demand(
      (record.manifest.dependencies || []).every((dependency: any) => category(dependency.packageType)),
      '资源包包含不受支持的依赖',
    );
    await packageService.registry.verifyObject(record);
    const id = crypto.randomUUID();
    const file = fileFor(id);
    const source = packageService.registry.objectRoot(record.contentHash);
    const zip = new yazl.ZipFile();
    const output = fs.createWriteStream(file, { flags: 'wx' });
    const done = pipeline(zip.outputStream, output);
    try {
      for (const name of ['manifest.json', 'files.json', 'signature.json']) {
        const item = path.join(source, name);
        if (fs.existsSync(item)) zip.addFile(item, name);
      }
      for (const row of record.index) {
        const compressed = /.(png|webp|jpe?g|gif|mp[34]|ogg|flac|zip|woff2?)$/i.test(row.path);
        zip.addFile(path.join(source, row.path), row.path, { compress: !compressed });
      }
      zip.end();
      await done;
      const checked = await archive.verify(file, packageService.registry.options);
      demand(checked.contentHash === record.contentHash && checked.archiveBytes <= MAX, '资源包校验失败或大小超限');
      evictOldDownloads(checked.archiveBytes);
      demand(
        downloads.size < MAX_BATCH &&
          [...downloads.values()].reduce((sum, item) => sum + item.size, 0) + checked.archiveBytes <= MAX,
        '资源包校验失败或大小超限',
      );
      const archiveSha256 = await sha256File(file);
      const entry: DownloadEntry = {
        id,
        hash: record.contentHash,
        file,
        type: record.manifest.packageType,
        size: checked.archiveBytes,
        archiveSha256,
        lastUsed: Date.now(),
      };
      downloads.set(id, entry);
      return entry;
    } catch (error) {
      output.destroy();
      zip.outputStream.destroy();
      await done.catch(() => {});
      fs.rmSync(file, { force: true });
      throw error;
    }
  }

  async function handle(route: string, input: any, enabled: string[]) {
    demand(!closed && route === 'resources' && input && Array.isArray(enabled), '同步请求无效');
    demand(
      Array.isArray(input.categories) &&
        input.categories.length > 0 &&
        input.categories.every((item: unknown) => item === 'characters' || item === 'collections'),
      '资源类别无效',
    );
    enabled = enabled.filter((item) => input.categories.includes(item));
    demand(!busy, '资源同步正忙');
    busy = true;
    try {
      if (input.op === 'list') {
        const offset = input.offset;
        demand(Number.isSafeInteger(offset) && offset >= 0 && offset <= 2048, '资源索引无效');
        const rows = records().filter((row: any) => allowed(row.manifest.packageType, enabled));
        const revision =
          offset === 0
            ? crypto
                .createHash('sha256')
                .update(JSON.stringify(rows.map((row: any) => row.contentHash)))
                .digest('hex')
            : undefined;
        if (revision && input.knownRevision === revision) return { categories: enabled, revision, unchanged: true };
        const row = rows[offset];
        return {
          categories: enabled,
          revision,
          item: row
            ? {
                type: row.manifest.packageType,
                id: row.manifest.packageId,
                version: row.manifest.version,
                hash: row.contentHash,
              }
            : null,
          next: row ? offset + 1 : null,
        };
      }
      if (input.op === 'download') {
        demand(typeof input.hash === 'string' && SHA256_RE.test(input.hash), '资源标识无效');
        const record = records().find(
          (row: any) => row.contentHash === input.hash && allowed(row.manifest.packageType, enabled),
        );
        demand(record, '资源不可用');
        const entry = await exportRecord(record);
        return {
          id: entry.id,
          size: entry.size,
          archiveSha256: entry.archiveSha256,
          chunkSize: CHUNK,
          stream: true,
        };
      }
      if (input.op === 'read') {
        const item = downloads.get(input.id);
        demand(item && allowed(item.type, enabled), '传输已失效');
        demand(
          Number.isSafeInteger(input.offset) &&
            input.offset >= 0 &&
            input.offset < item.size &&
            input.offset % CHUNK === 0,
          '分块位置无效',
        );
        item.lastUsed = Date.now();
        const buffer = Buffer.alloc(Math.min(CHUNK, item.size - input.offset));
        const fd = fs.openSync(item.file, 'r');
        try {
          demand(fs.readSync(fd, buffer, 0, buffer.length, input.offset) === buffer.length, '读取失败');
        } finally {
          fs.closeSync(fd);
        }
        return { data: buffer.toString('base64') };
      }
      if (input.op === 'release') {
        const item = downloads.get(input.id);
        demand(item && allowed(item.type, enabled), '传输已失效');
        downloads.delete(input.id);
        fs.rmSync(item.file, { force: true });
        return { ok: true };
      }
      if (input.op === 'begin') {
        demand(
          allowed(input.type, enabled) &&
            Number.isSafeInteger(input.size) &&
            input.size > 0 &&
            input.size <= MAX,
          '资源包大小或类别无效',
        );
        const sha256: string | null =
          typeof input.sha256 === 'string' && input.sha256.length > 0 ? input.sha256 : null;
        if (sha256 !== null) demand(SHA256_RE.test(sha256), '资源校验摘要无效');

        // Resume matching unfinished upload if present on disk
        if (sha256) {
          for (const existing of uploads.values()) {
            if (
              existing.sha256 === sha256 &&
              existing.type === input.type &&
              existing.size === input.size &&
              !existing.ready &&
              !existing.writing &&
              fs.existsSync(existing.file)
            ) {
              const diskSize = fs.statSync(existing.file).size;
              existing.written = Math.min(existing.written, diskSize);
              if (diskSize > existing.written) fs.truncateSync(existing.file, existing.written);
              existing.lastUsed = Date.now();
              return {
                id: existing.id,
                written: existing.written,
                size: existing.size,
                chunkSize: CHUNK,
                stream: true,
              };
            }
          }
        }

        demand(uploads.size < MAX_BATCH, '资源包大小或类别无效');
        demand(
          [...uploads.values()].reduce((sum, item) => sum + item.size, 0) + input.size <= MAX,
          '同步批次大小超限',
        );
        const id = crypto.randomUUID();
        const file = fileFor(id);
        fs.closeSync(fs.openSync(file, 'wx'));
        uploads.set(id, {
          id,
          file,
          size: input.size,
          type: input.type,
          sha256,
          written: 0,
          ready: false,
          writing: false,
          lastUsed: Date.now(),
        });
        return { id, written: 0, size: input.size, chunkSize: CHUNK, stream: true };
      }
      if (input.op === 'write') {
        const item = uploads.get(input.id);
        demand(
          item && allowed(item.type, enabled) && !item.ready && !item.writing && input.offset === item.written,
          '传输位置无效',
        );
        demand(
          typeof input.data === 'string' &&
            input.data.length <= Math.ceil(CHUNK / 3) * 4 &&
            /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(input.data),
          '分块无效',
        );
        const data = Buffer.from(input.data, 'base64');
        demand(data.length > 0 && data.length <= CHUNK && item.written + data.length <= item.size, '分块大小无效');
        fs.appendFileSync(item.file, data);
        item.written += data.length;
        item.lastUsed = Date.now();
        return { written: item.written };
      }
      if (input.op === 'finish') {
        const item = uploads.get(input.id);
        demand(
          item && allowed(item.type, enabled) && !item.writing && item.written === item.size && !item.ready,
          '传输未完成',
        );
        if (item.sha256) {
          const actualSha = await sha256File(item.file);
          demand(actualSha === item.sha256, '上传文件校验失败');
        }
        const checked = await archive.verify(item.file, { ...packageService.registry.options, reviewKeys: new Map() });
        item.trusted = checked.trust.status === 'trusted';
        item.archiveHash = checked.archiveHash;
        demand(
          checked.manifest.packageType === item.type &&
            allowed(checked.manifest.packageType, enabled) &&
            checked.manifest.dependencies.every((dependency: any) => category(dependency.packageType)),
          '资源包类别或依赖不受支持',
        );
        item.manifest = checked.manifest;
        item.ready = true;
        item.lastUsed = Date.now();
        return { ok: true };
      }
      if (input.op === 'abort') {
        for (const [id, item] of uploads) {
          if (allowed(item.type, enabled) && !item.writing) {
            fs.rmSync(item.file, { force: true });
            uploads.delete(id);
          }
        }
        for (const [id, item] of downloads) {
          if (allowed(item.type, enabled)) {
            fs.rmSync(item.file, { force: true });
            downloads.delete(id);
          }
        }
        return { ok: true };
      }
      if (input.op === 'commit') {
        const items = [...uploads.values()].filter((item) => allowed(item.type, enabled));
        demand(items.length > 0 && items.every((item) => item.ready && !item.writing), '同步批次未完成');
        const installed = new Set(records().map((row: any) => identity(row.manifest)));
        const seen = new Set<string>();
        const incoming = items.filter((item) => {
          const key = identity(item.manifest!);
          if (installed.has(key) || seen.has(key)) return false;
          seen.add(key);
          return true;
        });
        const pending = incoming.some(item => !item.trusted);
        if (pending) {
          await packageService.queueImports(incoming);
        } else if (incoming.length) {
          const preview = await packageService.preview(incoming.map((item) => item.file));
          demand(!closed, '资源同步已关闭');
          await packageService.install(preview.token);
          for (const item of incoming.filter((row) => row.type === 'collection')) {
            const state = packageService.registry.load();
            const key = `${item.type}:${item.manifest!.packageId}`;
            const record = state.records.find((row: any) => identity(row.manifest) === identity(item.manifest!));
            if (record && !state.active[key]) await packageService.activate(record.contentHash, state.generation);
          }
        }
        for (const item of items) {
          fs.rmSync(item.file, { force: true });
          uploads.delete(item.id);
        }
        return { added: pending ? 0 : incoming.length, pending: pending ? incoming.length : 0 };
      }
      throw new Error('未知资源同步操作');
    } finally {
      busy = false;
    }
  }

  async function handleFile(request: Request, enabled: string[]): Promise<Response> {
    const jsonResp = (body: object, status = 200) =>
      Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    if (closed) return jsonResp({ error: '同步会话已关闭' }, 400);
    const url = new URL(request.url);
    const id = url.searchParams.get('id') ?? '';
    if (!UUID_RE.test(id)) return jsonResp({ error: '传输标识无效' }, 400);

    if (request.method === 'GET' || request.method === 'HEAD') {
      const item = downloads.get(id);
      if (!item || !allowed(item.type, enabled) || !fs.existsSync(item.file)) {
        return jsonResp({ error: '下载会话已失效' }, 404);
      }
      item.lastUsed = Date.now();
      const etag = `"${item.archiveSha256}"`;
      const baseHeaders: Record<string, string> = {
        'Content-Type': 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        ETag: etag,
        'Cache-Control': 'no-store',
      };
      if (request.method === 'HEAD') {
        return new Response(null, {
          status: 200,
          headers: { ...baseHeaders, 'Content-Length': String(item.size) },
        });
      }

      const rangeHeader = request.headers.get('range');
      const ifRange = request.headers.get('if-range');
      const rangeAllowed = !ifRange || ifRange === etag || ifRange === item.archiveSha256;

      if (rangeHeader && rangeAllowed) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
        if (!match) {
          return new Response(null, {
            status: 416,
            headers: { ...baseHeaders, 'Content-Range': `bytes */${item.size}` },
          });
        }
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), item.size - 1) : item.size - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= item.size || end < start) {
          return new Response(null, {
            status: 416,
            headers: { ...baseHeaders, 'Content-Range': `bytes */${item.size}` },
          });
        }
        const length = end - start + 1;
        return new Response(bunFile(item.file).slice(start, end + 1), {
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${item.size}`,
            'Content-Length': String(length),
          },
        });
      }

      return new Response(bunFile(item.file), {
        status: 200,
        headers: { ...baseHeaders, 'Content-Length': String(item.size) },
      });
    }

    if (request.method === 'PUT') {
      if (request.headers.get('content-type') !== 'application/octet-stream') {
        return jsonResp({ error: '无效的二进制上传格式' }, 400);
      }
      const item = uploads.get(id);
      if (!item || !allowed(item.type, enabled) || item.ready) {
        return jsonResp({ error: '上传会话已失效' }, 404);
      }
      if (item.writing) {
        return jsonResp({ error: '该文件正在传输中' }, 409);
      }
      const offsetHeader = request.headers.get('x-upload-offset') ?? '0';
      if (!/^\d+$/.test(offsetHeader)) return jsonResp({ error: '上传偏移格式无效' }, 400);
      const offset = Number(offsetHeader);
      if (!Number.isSafeInteger(offset) || offset !== item.written) {
        return jsonResp({ error: '上传偏移不一致', written: item.written, size: item.size }, 409);
      }
      const lengthHeader = request.headers.get('content-length');
      if (lengthHeader !== null) {
        if (!/^\d+$/.test(lengthHeader)) return jsonResp({ error: '上传长度无效' }, 400);
        const contentLength = Number(lengthHeader);
        if (!Number.isSafeInteger(contentLength) || offset + contentLength > item.size) {
          return jsonResp({ error: '上传长度超过声明大小' }, 400);
        }
      }

      item.writing = true;
      let handleFd: any;
      try {
        handleFd = await fs.promises.open(item.file, 'a');
        const body = request.body;
        if (body) {
          const reader = body.getReader();
          // Coalesce small TLS records before crossing the async filesystem boundary.
          const buffer = Buffer.allocUnsafe(256 * 1024);
          let buffered = 0;
          const flush = async () => {
            let offset = 0;
            while (offset < buffered && !closed) {
              const { bytesWritten } = await handleFd.write(buffer, offset, buffered - offset, null);
              demand(bytesWritten > 0, '资源写入失败');
              offset += bytesWritten;
              item.written += bytesWritten;
              item.lastUsed = Date.now();
            }
            buffered = 0;
          };
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!value || value.byteLength === 0) continue;
              if (closed || item.written + buffered + value.byteLength > item.size) {
                await reader.cancel().catch(() => {});
                return jsonResp({ error: '上传数据超过声明大小' }, 400);
              }
              let start = 0;
              while (start < value.byteLength) {
                const count = Math.min(value.byteLength - start, buffer.length - buffered);
                buffer.set(value.subarray(start, start + count), buffered);
                buffered += count;
                start += count;
                if (buffered === buffer.length) await flush();
              }
            }
          } finally {
            reader.releaseLock();
            await flush();
          }
        }
        return jsonResp({ written: item.written, size: item.size, complete: item.written === item.size }, 200);
      } catch {
        // Keep partial data durably on disk for resumable retry
        return jsonResp({ error: '上传中断，可续传', written: item.written, size: item.size }, 499);
      } finally {
        if (handleFd) await handleFd.close().catch(() => {});
        item.writing = false;
      }
    }

    return jsonResp({ error: '不支持的传输方法' }, 405);
  }

  function stop() {
    closed = true;
    fs.rmSync(root, { recursive: true, force: true });
    uploads.clear();
    downloads.clear();
  }

  return { handle, handleFile, stop };
}

module.exports = { createPocketResources };

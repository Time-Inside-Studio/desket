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

type ObjectEntry = {
  id: string;
  hash: string;
  type: string;
  dir: string;
  index: { path: string; sha256: string; bytes: number }[];
  expectedBySha: Map<string, number>;
  pathsBySha: Map<string, string[]>;
  present: Set<string>;
  lastUsed: number;
};

function safePayloadPath(raw: unknown): string {
  demand(typeof raw === 'string' && raw.length > 8 && raw.length <= 512, '资源路径无效');
  const norm = raw.replaceAll('\\', '/');
  demand(
    norm.startsWith('payload/') &&
      !norm.startsWith('/') &&
      !norm.includes('\0') &&
      !norm.split('/').some((seg) => !seg || seg === '.' || seg === '..'),
    '资源路径无效',
  );
  return norm;
}

function linkOrCopySync(src: string, dst: string) {
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  fs.rmSync(dst, { force: true });
  try {
    fs.linkSync(src, dst);
  } catch {
    fs.copyFileSync(src, dst);
  }
}

function createPocketResources({ packageService }: { packageService: any }) {
  demand(packageService?.registry, '资源库不可用');
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'desket-pocket-'));
  const uploads = new Map<string, UploadEntry>();
  const downloads = new Map<string, DownloadEntry>();
  const stagedObjects = new Map<string, ObjectEntry>();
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

  async function writeArchive(source: string, index: { path: string }[], file: string) {
    const zip = new yazl.ZipFile();
    const output = fs.createWriteStream(file, { flags: 'wx' });
    const done = pipeline(zip.outputStream, output);
    try {
      for (const name of ['manifest.json', 'files.json', 'signature.json']) {
        const item = path.join(source, name);
        if (fs.existsSync(item)) zip.addFile(item, name);
      }
      for (const row of index) {
        // Use DEFLATE for all entries because yazl emits data descriptors (flag 0x08),
        // which Java/Android ZipInputStream rejects on STORED (uncompressed) entries.
        zip.addFile(path.join(source, row.path), row.path, { compress: true });
      }
      zip.end();
      await done;
    } catch (error) {
      output.destroy();
      zip.outputStream.destroy();
      await done.catch(() => {});
      throw error;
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
    try {
      await writeArchive(source, record.index, file);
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
      fs.rmSync(file, { force: true });
      throw error;
    }
  }

  function localBlobMap(enabled: string[]): Map<string, string> {
    const map = new Map<string, string>();
    for (const record of records()) {
      if (!allowed(record.manifest.packageType, enabled)) continue;
      const objRoot = packageService.registry.objectRoot(record.contentHash);
      for (const row of record.index || []) {
        if (SHA256_RE.test(row.sha256) && !map.has(row.sha256)) {
          const full = path.join(objRoot, row.path);
          if (fs.existsSync(full)) map.set(row.sha256, full);
        }
      }
    }
    return map;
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
    if (input.op === 'plan') {
      demand(typeof input.hash === 'string' && SHA256_RE.test(input.hash), '资源标识无效');
      const record = records().find(
        (row: any) => row.contentHash === input.hash && allowed(row.manifest.packageType, enabled),
      );
      demand(record, '资源不可用');
      const source = packageService.registry.objectRoot(record.contentHash);
      const manifestBuf = fs.readFileSync(path.join(source, 'manifest.json'));
      const filesBuf = fs.readFileSync(path.join(source, 'files.json'));
      const sigPath = path.join(source, 'signature.json');
      const signatureBuf = fs.existsSync(sigPath) ? fs.readFileSync(sigPath) : null;
      return {
        hash: record.contentHash,
        type: record.manifest.packageType,
        manifest: manifestBuf.toString('base64'),
        files: filesBuf.toString('base64'),
        ...(signatureBuf ? { signature: signatureBuf.toString('base64') } : {}),
        items: record.index.map((row: any) => ({ path: row.path, sha256: row.sha256, bytes: row.bytes })),
      };
    }
    if (input.op === 'missing') {
      demand(typeof input.hash === 'string' && SHA256_RE.test(input.hash), '资源标识无效');
      demand(typeof input.type === 'string' && allowed(input.type, enabled), '资源类别无效');
      demand(typeof input.manifest === 'string' && typeof input.files === 'string', '资源清单缺失');
      const manifestBuf = Buffer.from(input.manifest, 'base64');
      const filesBuf = Buffer.from(input.files, 'base64');
      demand(manifestBuf.length <= 1024 * 1024 && filesBuf.length <= 1024 * 1024, '资源清单过大');
      const raw: Record<string, Buffer> = { 'manifest.json': manifestBuf, 'files.json': filesBuf };
      if (typeof input.signature === 'string' && input.signature.length > 0) {
        raw['signature.json'] = Buffer.from(input.signature, 'base64');
        demand(raw['signature.json'].length <= 1024 * 1024, '签名文件过大');
      }
      const checked = archive.decode(raw, { ...packageService.registry.options, reviewKeys: new Map() });
      demand(checked.contentHash === input.hash, '资源包清单摘要不匹配');
      demand(checked.manifest.packageType === input.type &&
        checked.manifest.dependencies.every((dependency: any) => category(dependency.packageType)), '资源包类别或依赖不受支持');
      const filesJson = checked.index;
      const index: { path: string; sha256: string; bytes: number }[] = [];
      const expectedBySha = new Map<string, number>();
      const pathsBySha = new Map<string, string[]>();
      const present = new Set<string>();
      const existingBlobs = localBlobMap(enabled);
      let totalBytes = 0;
      for (const row of filesJson) {
        const rel = safePayloadPath(row?.path);
        demand(
          typeof row?.sha256 === 'string' &&
            SHA256_RE.test(row.sha256) &&
            Number.isSafeInteger(row?.bytes) &&
            row.bytes >= 0 &&
            row.bytes <= MAX,
          '文件索引无效',
        );
        totalBytes += row.bytes;
        demand(totalBytes <= MAX, '资源包大小超限');
        index.push({ path: rel, sha256: row.sha256, bytes: row.bytes });
        const prev = expectedBySha.get(row.sha256);
        demand(prev === undefined || prev === row.bytes, '文件摘要大小冲突');
        expectedBySha.set(row.sha256, row.bytes);
        const list = pathsBySha.get(row.sha256) ?? [];
        list.push(rel);
        pathsBySha.set(row.sha256, list);
      }
      const id = crypto.randomUUID();
      const dir = path.join(root, 'obj-' + id);
      fs.mkdirSync(dir);
      for (const [name, bytes] of Object.entries(raw)) fs.writeFileSync(path.join(dir, name), bytes);
      const missing: string[] = [];
      for (const [sha, list] of pathsBySha) {
        const localFile = existingBlobs.get(sha);
        if (localFile) {
          for (const rel of list) linkOrCopySync(localFile, path.join(dir, rel));
          present.add(sha);
        } else {
          missing.push(sha);
        }
      }
      const entry: ObjectEntry = {
        id,
        hash: checked.contentHash,
        type: input.type,
        dir,
        index,
        expectedBySha,
        pathsBySha,
        present,
        lastUsed: Date.now(),
      };
      stagedObjects.set(id, entry);
      return { id, missing };
    }
    if (input.op === 'commit-objects') {
      const entry = stagedObjects.get(input.id);
      demand(entry && allowed(entry.type, enabled), '对象传输会话无效');
      demand(entry.present.size === entry.expectedBySha.size, '仍有未完成的文件对象');
      stagedObjects.delete(entry.id);
      try {
        const manifestJson = JSON.parse(fs.readFileSync(path.join(entry.dir, 'manifest.json'), 'utf8'));
        const key = identity(manifestJson);
        const existing = records().find((row: any) => identity(row.manifest) === key);
        if (existing) {
          demand(existing.contentHash === entry.hash, '同版本资源内容不同');
          return { added: 0, pending: 0 };
        }
        // Preserve the exact v4 metadata and signature. Folder imports generate legacy metadata.
        const file = path.join(entry.dir, 'transfer.petpkg');
        await writeArchive(entry.dir, entry.index, file);
        demand(!closed, '资源同步已关闭');
        const preview = await packageService.preview([file], undefined, true);
        demand(preview.packages[0]?.contentHash === entry.hash, '资源包清单摘要不匹配');
        demand(!closed, '资源同步已关闭');
        await packageService.install(preview.token);
        if (entry.type === 'collection') {
          const state = packageService.registry.load();
          const activeKey = `${entry.type}:${manifestJson.packageId}`;
          const record = state.records.find((row: any) => identity(row.manifest) === key);
          if (record && !state.active[activeKey]) await packageService.activate(record.contentHash, state.generation);
        }
        return { added: 1, pending: 0 };
      } finally {
        fs.rmSync(entry.dir, { recursive: true, force: true });
      }
    }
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
        if (incoming.length) {
          const preview = await packageService.preview(incoming.map((item) => item.file), undefined, true);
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
        return { added: incoming.length, pending: 0 };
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

  async function handleObject(request: Request, enabled: string[]): Promise<Response> {
    const jsonResp = (body: object, status = 200) =>
      Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
    if (closed) return jsonResp({ error: '同步会话已关闭' }, 400);
    const url = new URL(request.url);
    const sha = url.searchParams.get('sha') ?? '';
    if (!SHA256_RE.test(sha)) return jsonResp({ error: '对象摘要无效' }, 400);

    if (request.method === 'GET' || request.method === 'HEAD') {
      const pkgHash = url.searchParams.get('hash') ?? '';
      if (!SHA256_RE.test(pkgHash)) return jsonResp({ error: '资源包标识无效' }, 400);
      const record = records().find(
        (row: any) => row.contentHash === pkgHash && allowed(row.manifest.packageType, enabled),
      );
      if (!record) return jsonResp({ error: '资源不可用' }, 404);
      const row = (record.index || []).find((item: any) => item.sha256 === sha);
      if (!row) return jsonResp({ error: '文件对象不存在' }, 404);
      const fullPath = path.join(packageService.registry.objectRoot(record.contentHash), row.path);
      if (!fs.existsSync(fullPath)) return jsonResp({ error: '文件对象缺失' }, 404);
      const baseHeaders: Record<string, string> = {
        'Content-Type': 'application/octet-stream',
        'Accept-Ranges': 'bytes',
        ETag: `"${sha}"`,
        'Cache-Control': 'no-store',
      };
      if (request.method === 'HEAD') {
        return new Response(null, { status: 200, headers: { ...baseHeaders, 'Content-Length': String(row.bytes) } });
      }
      const rangeHeader = request.headers.get('range');
      if (rangeHeader) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader.trim());
        if (!match) return jsonResp({ error: 'Range 无效' }, 416);
        const start = Number(match[1]);
        const end = match[2] ? Math.min(Number(match[2]), row.bytes - 1) : row.bytes - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= row.bytes) {
          return jsonResp({ error: 'Range 超出范围' }, 416);
        }
        return new Response(bunFile(fullPath).slice(start, end + 1), {
          status: 206,
          headers: {
            ...baseHeaders,
            'Content-Range': `bytes ${start}-${end}/${row.bytes}`,
            'Content-Length': String(end - start + 1),
          },
        });
      }
      return new Response(bunFile(fullPath), {
        status: 200,
        headers: { ...baseHeaders, 'Content-Length': String(row.bytes) },
      });
    }

    if (request.method === 'PUT') {
      const id = url.searchParams.get('id') ?? '';
      if (!UUID_RE.test(id)) return jsonResp({ error: '传输标识无效' }, 400);
      const entry = stagedObjects.get(id);
      if (!entry || !allowed(entry.type, enabled)) return jsonResp({ error: '对象传输会话已失效' }, 404);
      const expectedBytes = entry.expectedBySha.get(sha);
      const targets = entry.pathsBySha.get(sha);
      if (expectedBytes === undefined || !targets?.length) return jsonResp({ error: '未知的文件对象' }, 400);
      if (entry.present.has(sha)) return jsonResp({ sha256: sha, bytes: expectedBytes, complete: true }, 200);

      const tmpFile = path.join(entry.dir, `.blob-${sha}-${crypto.randomUUID()}`);
      fs.mkdirSync(path.dirname(tmpFile), { recursive: true });
      const hash = crypto.createHash('sha256');
      let written = 0;
      let handleFd: any;
      try {
        handleFd = await fs.promises.open(tmpFile, 'w');
        const body = request.body;
        if (body) {
          const reader = body.getReader();
          const buffer = Buffer.allocUnsafe(256 * 1024);
          let buffered = 0;
          const flush = async () => {
            let offset = 0;
            while (offset < buffered && !closed) {
              const { bytesWritten } = await handleFd.write(buffer, offset, buffered - offset, null);
              demand(bytesWritten > 0, '对象写入失败');
              offset += bytesWritten;
            }
            buffered = 0;
          };
          try {
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (!value || value.byteLength === 0) continue;
              if (closed || written + value.byteLength > expectedBytes) {
                await reader.cancel().catch(() => {});
                return jsonResp({ error: '对象大小超出声明' }, 400);
              }
              hash.update(value);
              written += value.byteLength;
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
        await handleFd.close();
        handleFd = undefined;
        const actualSha = hash.digest('hex');
        if (written !== expectedBytes || actualSha !== sha) {
          fs.rmSync(tmpFile, { force: true });
          return jsonResp({ error: '对象校验失败' }, 400);
        }
        const firstDest = path.join(entry.dir, targets[0]);
        fs.mkdirSync(path.dirname(firstDest), { recursive: true });
        fs.rmSync(firstDest, { force: true });
        fs.renameSync(tmpFile, firstDest);
        for (const rel of targets.slice(1)) {
          linkOrCopySync(firstDest, path.join(entry.dir, rel));
        }
        entry.present.add(sha);
        entry.lastUsed = Date.now();
        return jsonResp({ sha256: sha, bytes: written, complete: true }, 200);
      } catch {
        fs.rmSync(tmpFile, { force: true });
        return jsonResp({ error: '对象上传失败' }, 400);
      } finally {
        if (handleFd) await handleFd.close().catch(() => {});
      }
    }

    return jsonResp({ error: '不支持的传输方法' }, 405);
  }

  function stop() {
    closed = true;
    fs.rmSync(root, { recursive: true, force: true });
    uploads.clear();
    downloads.clear();
    stagedObjects.clear();
  }

  return { handle, handleFile, handleObject, stop };
}

module.exports = { createPocketResources };

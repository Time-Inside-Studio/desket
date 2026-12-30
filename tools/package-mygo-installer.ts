import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  constants,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { createZstdCompress, constants as zlibConstants } from 'node:zlib';
import { licenseFiles } from './native-license-notices';
import { signWindowsFiles } from './windows-sign';

if (process.platform !== 'win32') throw Error('Build the Windows installer on Windows.');
const rawArgs = process.argv.slice(2);
const forceFlag = rawArgs.includes('--force') || rawArgs.includes('-f');
const [directory, output] = rawArgs.filter((arg) => arg !== '--force' && arg !== '-f');
const defaultPortable = resolve(import.meta.dirname, '..', 'dist', 'mygo-release', `windows-${process.arch}`);
const payload = resolve(directory || defaultPortable);
if (!existsSync(join(payload, 'desket-portable.json'))) {
  throw Error(`Packaged Desket directory not found: ${payload}. Run bun run build:mygo:portable first.`);
}
const { version, arch, openPetpkg } = JSON.parse(readFileSync(join(payload, 'desket-portable.json'), 'utf8'));
if (!openPetpkg || arch !== process.arch || !['x64', 'arm64'].includes(arch)) {
  throw Error('Rebuild the portable package with .petpkg support on the target architecture.');
}
if (typeof version !== 'string' || !/^[\w.-]+$/.test(version)) throw Error('Invalid Desket build version.');
const manifestPath = join(payload, 'package.json');
const product = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (product.version !== version) throw Error('Portable package versions differ.');
if (!['desket.exe', 'runtime.exe'].every((file) => existsSync(join(payload, file)))) {
  throw Error('Use a complete Desket portable build.');
}

const installId = process.env.DESKET_INSTALL_ID || 'Desket';
if (!/^Desket(?:-test-[a-f0-9]{8})?$/.test(installId)) throw Error('Invalid installation ID.');
const usingDefaultOutput = !output;
const target = resolve(output || join(dirname(payload), `Desket-${version}-${process.arch}-Setup.exe`));
const allowOverwrite = usingDefaultOutput || forceFlag;
if (existsSync(target) && !allowOverwrite) throw Error('Choose a new setup output path or pass --force.');
const outputRelative = relative(payload, target);
if (!isAbsolute(outputRelative) && outputRelative.split(/[\\/]/)[0] !== '..') {
  throw Error('Place setup outside its payload directory.');
}

const setupDir = join(import.meta.dirname, 'setup');
const thumbDir = join(import.meta.dirname, 'petpkg-thumbnail');
const triple = arch === 'arm64' ? 'aarch64-pc-windows-msvc' : 'x86_64-pc-windows-msvc';
const temporaryRoot = realpathSync(tmpdir());
const temporary = mkdtempSync(join(temporaryRoot, 'desket-installer-'));

function cleanTemporary(dir: string) {
  const checked = realpathSync(dir);
  if (
    dirname(checked).toLowerCase() !== temporaryRoot.toLowerCase() ||
    !basename(checked).startsWith('desket-installer-')
  ) {
    throw Error('Unsafe installer temporary cleanup path.');
  }
  rmSync(checked, { recursive: true, force: true });
}

interface ArchiveSourceFile {
  relPath: string;
  absPath: string;
  size: number;
  sha256: string;
  group?: string;
}

function sha256File(filePath: string): { size: number; sha256: string } {
  const stat = statSync(filePath);
  const hash = createHash('sha256').update(readFileSync(filePath)).digest('hex');
  return { size: stat.size, sha256: hash };
}

function writeSolidZstdStream(
  files: ArchiveSourceFile[],
  outPath: string,
  level: number,
): Promise<{ compressedBytes: number; payloadSha256: Buffer }> {
  return new Promise((resolveDone, rejectDone) => {
    const zstd = createZstdCompress({
      params: { [zlibConstants.ZSTD_c_compressionLevel]: level },
    });
    const out = createWriteStream(outPath);
    const hasher = createHash('sha256');
    let compressedBytes = 0;

    zstd.on('data', (chunk: Buffer) => {
      hasher.update(chunk);
      compressedBytes += chunk.length;
    });
    zstd.on('error', rejectDone);
    out.on('error', rejectDone);
    out.on('finish', () => {
      resolveDone({ compressedBytes, payloadSha256: hasher.digest() });
    });

    zstd.pipe(out);

    (async () => {
      for (const file of files) {
        await new Promise<void>((res, rej) => {
          const rs = createReadStream(file.absPath, { highWaterMark: 256 * 1024 });
          rs.on('error', rej);
          rs.on('data', (chunk: Buffer) => {
            if (!zstd.write(chunk)) {
              rs.pause();
              zstd.once('drain', () => rs.resume());
            }
          });
          rs.on('end', res);
        });
      }
      zstd.end();
    })().catch(rejectDone);
  });
}

function buildNoticesSummary(
  productName: string,
  publisher: string,
  thumbNotices: Array<{ name: string; version: string; license: string }>,
  setupNotices: Array<{ name: string; version: string; license: string }>,
): string {
  const seen = new Map<string, string>();
  for (const item of [...setupNotices, ...thumbNotices]) {
    const key = `${item.name} ${item.version}`;
    if (!seen.has(key)) seen.set(key, item.license || 'See license file');
  }
  const lines = [
    `${productName} · ${publisher}`,
    '',
    'Full third-party notices are installed to:',
    '  - dist/vendor/notices.json (JS dependencies)',
    '  - dist/vendor/native-notices.json (Go host)',
    '  - dist/vendor/bun-license.md (Bun runtime)',
    '  - thumbnail-notices.json (Explorer thumbnail handler)',
    '',
    'Bundled Rust installer & thumbnail crates:',
    ...[...seen.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([pkg, lic]) => `  - ${pkg} (${lic})`),
  ];
  return lines.join('\n');
}

function collectCrateNotices(cwd: string) {
  const raw = execFileSync('cargo', ['metadata', '--locked', '--format-version', '1', '--filter-platform', triple], {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 16 * 1024 * 1024,
  });
  const metadata = JSON.parse(raw);
  return metadata.packages
    .filter((pkg: { source: unknown }) => pkg.source)
    .map((pkg: { name: string; version: string; license: string; manifest_path: string }) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      files: licenseFiles(dirname(pkg.manifest_path)),
    }));
}

async function appendFile(dest: string, src: string) {
  await new Promise<void>((res, rej) => {
    const ws = createWriteStream(dest, { flags: 'a' });
    const rs = createReadStream(src, { highWaterMark: 256 * 1024 });
    rs.on('error', rej);
    ws.on('error', rej);
    ws.on('finish', res);
    rs.pipe(ws);
  });
}

try {
  const contents = readdirSync(payload, { recursive: true, withFileTypes: true });
  if (contents.some((entry) => !entry.isFile() && !entry.isDirectory())) {
    throw Error('Unexpected entry in installer payload.');
  }
  if (contents.some((entry) => /^(?:uninstall\.exe|node_modules)$/i.test(entry.name) && entry.parentPath === payload)) {
    throw Error('Build the compact portable package before generating setup.');
  }

  mkdirSync(dirname(target), { recursive: true });

  // 1. Build Explorer .petpkg thumbnail COM handler
  const thumbTargetDir = resolve(thumbDir, '../../dist/petpkg-thumbnail');
  execFileSync(
    'cargo',
    [
      'build',
      '--release',
      '--locked',
      '--target-dir',
      thumbTargetDir,
      '--target',
      triple,
      '--config',
      `target.${triple}.rustflags=["-Ctarget-feature=+crt-static"]`,
    ],
    { cwd: thumbDir, stdio: 'inherit', windowsHide: true },
  );
  const dllPath = join(thumbTargetDir, triple, 'release', 'desket_thumbnail.dll');
  signWindowsFiles([dllPath]);
  const thumbHash = createHash('sha256').update(readFileSync(dllPath)).digest('hex').slice(0, 16);
  const thumbDllName = `desket-thumbnail-${thumbHash}.dll`;
  const thumbNotices = collectCrateNotices(thumbDir);
  const noticeFile = join(temporary, 'thumbnail-notices.json');
  writeFileSync(noticeFile, JSON.stringify(thumbNotices, null, 2) + '\n', 'utf8');

  // 2. Build pure-Rust native Setup / Uninstaller executable
  const setupTargetDir = resolve(setupDir, '../../dist/setup');
  execFileSync(
    'cargo',
    [
      'rustc',
      '--release',
      '--locked',
      '--target-dir',
      setupTargetDir,
      '--target',
      triple,
      '--config',
      `target.${triple}.rustflags=["-Ctarget-feature=+crt-static"]`,
      '--',
      '-C',
      'link-arg=/MANIFEST:EMBED',
      '-C',
      `link-arg=/MANIFESTINPUT:${join(setupDir, 'setup.manifest')}`,
    ],
    {
      cwd: setupDir,
      stdio: 'inherit',
      windowsHide: true,
      env: { ...process.env, DESKET_SETUP_ID: installId, DESKET_SETUP_VERSION: version },
    },
  );
  const setupNotices = collectCrateNotices(setupDir);

  const builtSetup = join(setupTargetDir, triple, 'release', 'desket-setup.exe');
  const brandedSetup = join(temporary, 'DesketSetup.exe');
  const brandedUninstall = join(temporary, 'uninstall.exe');
  copyFileSync(builtSetup, brandedSetup, constants.COPYFILE_EXCL);
  copyFileSync(builtSetup, brandedUninstall, constants.COPYFILE_EXCL);

  // 3. Apply Windows icon and VERSIONINFO to both Setup and Uninstaller
  execFileSync(
    'go',
    [
      'run',
      './tools/windows-brand',
      '-package',
      manifestPath,
      '-assets',
      join(payload, 'assets'),
      brandedSetup,
      brandedUninstall,
    ],
    { cwd: resolve(import.meta.dirname, '..'), stdio: 'inherit', windowsHide: true },
  );
  // Sign uninstall.exe before compressing it into the overlay. DesketSetup.exe
  // is signed after the PE overlay and footer are appended.
  signWindowsFiles([brandedUninstall], { warnIfUnsigned: false });

  // 4. Collect payload files deterministically and compress as one solid Zstd stream
  const archiveFiles: ArchiveSourceFile[] = [];
  const payloadFilePaths = contents
    .filter((entry) => entry.isFile())
    .map((entry) => {
      const absPath = join(entry.parentPath, entry.name);
      const relPath = relative(payload, absPath).replaceAll('\\', '/');
      return { relPath, absPath };
    })
    .sort((a, b) => a.relPath.localeCompare(b.relPath));

  for (const item of payloadFilePaths) {
    const { size, sha256 } = sha256File(item.absPath);
    archiveFiles.push({ relPath: item.relPath, absPath: item.absPath, size, sha256 });
  }

  for (const extra of [
    { relPath: 'uninstall.exe', absPath: brandedUninstall, group: undefined },
    { relPath: thumbDllName, absPath: dllPath, group: 'packages' },
    { relPath: 'thumbnail-notices.json', absPath: noticeFile, group: 'packages' },
  ]) {
    const { size, sha256 } = sha256File(extra.absPath);
    archiveFiles.push({
      relPath: extra.relPath,
      absPath: extra.absPath,
      size,
      sha256,
      group: extra.group,
    });
  }

  const totalUncompressedBytes = archiveFiles.reduce((sum, f) => sum + f.size, 0);
  const zstdLevel = Number(process.env.DESKET_ZSTD_LEVEL || 14);
  const compressedPath = join(temporary, 'payload.zst');
  const { compressedBytes, payloadSha256 } = await writeSolidZstdStream(archiveFiles, compressedPath, zstdLevel);

  const archiveManifest = {
    version,
    arch,
    installId,
    publisher: product.author.name,
    productName: product.productName || 'Desket',
    thumbnailDll: thumbDllName,
    thumbnailHash: thumbHash,
    totalUncompressedBytes,
    compression: 'zstd',
    noticesSummary: buildNoticesSummary(
      product.productName || 'Desket',
      product.author.name,
      thumbNotices,
      setupNotices,
    ),
    files: archiveFiles.map((f) => ({
      path: f.relPath,
      size: f.size,
      sha256: f.sha256,
      ...(f.group ? { group: f.group } : {}),
    })),
  };

  // 5. Assemble single-file Setup executable with DSKTPK01 PE Overlay + 72-byte footer
  const manifestBytes = Buffer.from(JSON.stringify(archiveManifest), 'utf8');
  const peSize = statSync(brandedSetup).size;
  const manifestOffset = BigInt(peSize);
  const manifestLen = BigInt(manifestBytes.length);
  const payloadOffset = manifestOffset + manifestLen;
  const payloadLen = BigInt(compressedBytes);

  const footer = Buffer.alloc(72);
  footer.write('DSKTPK01', 0, 'ascii');
  footer.writeBigUInt64LE(manifestOffset, 8);
  footer.writeBigUInt64LE(manifestLen, 16);
  footer.writeBigUInt64LE(payloadOffset, 24);
  footer.writeBigUInt64LE(payloadLen, 32);
  payloadSha256.copy(footer, 40);

  const assembled = join(temporary, 'assembled-setup.exe');
  copyFileSync(brandedSetup, assembled, constants.COPYFILE_EXCL);
  writeFileSync(assembled, manifestBytes, { flag: 'a' });
  await appendFile(assembled, compressedPath);
  writeFileSync(assembled, footer, { flag: 'a' });
  signWindowsFiles([assembled], { warnIfUnsigned: false });

  if (existsSync(target)) rmSync(target, { force: true });
  copyFileSync(assembled, target, constants.COPYFILE_EXCL);
  console.log(target);
} finally {
  cleanTemporary(temporary);
}

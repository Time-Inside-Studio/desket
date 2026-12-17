const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function hash(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function safe(root: string, file: string): void {
  const relative = path.relative(root, file);
  if (relative.startsWith('..') || path.isAbsolute(relative)) throw Error('设置路径越界');
  let current = root;
  for (const part of ['', ...relative.split(path.sep).filter(Boolean)]) {
    if (part) current = path.join(current, part);
    try {
      const stat = fs.lstatSync(current);
      if (stat.isSymbolicLink() || stat.nlink > 1 && stat.isFile()) throw Error('设置路径包含链接');
    } catch (error: any) {
      if (error.code !== 'ENOENT') throw error;
    }
  }
}

function read(root: string, file: string): string | null {
  safe(root, file);
  try {
    if (fs.statSync(file).size > 8 * 1024 * 1024) throw Error('设置文件过大');
    return fs.readFileSync(file, 'utf8');
  } catch (error: any) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function parseConfig(text: string, file: string): any {
  try { return JSON.parse(text); } catch { throw Error('配置无法读取，原文件已保留：' + path.basename(file)); }
}

function json(root: string, file: string): any {
  const text = read(root, file);
  return text === null ? null : parseConfig(text, file);
}

function atomic(root: string, file: string, value: unknown, expected?: string): string {
  safe(root, file);
  safe(root, file + '.lock');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let descriptor: number | undefined, temporary: string | undefined, backupTemporary: string | undefined;
  try {
    descriptor = fs.openSync(file + '.lock', 'wx');
    const before = read(root, file);
    if (expected !== undefined && expected !== hash(before || '')) throw Error('设置已在其他位置修改，请重新载入');
    const candidate = file + '.tmp-' + crypto.randomUUID();
    safe(root, candidate);
    const bytes = JSON.stringify(value, null, 2) + '\n';
    if (Buffer.byteLength(bytes) > 8 * 1024 * 1024) throw Error('设置资料超过 8 MB，已有文件未修改');
    const output = fs.openSync(candidate, 'wx');
    temporary = candidate;
    try { fs.writeFileSync(output, bytes); fs.fsyncSync(output); } finally { fs.closeSync(output); }
    if (before !== null) {
      const backup = file + '.bak', backupCandidate = backup + '.tmp-' + crypto.randomUUID();
      safe(root, backup);
      safe(root, backupCandidate);
      const output = fs.openSync(backupCandidate, 'wx');
      backupTemporary = backupCandidate;
      try { fs.writeFileSync(output, before); fs.fsyncSync(output); } finally { fs.closeSync(output); }
      safe(root, backup);
      fs.renameSync(backupTemporary, backup);
      backupTemporary = undefined;
    }
    fs.renameSync(temporary, file);
    temporary = undefined;
    return hash(bytes);
  } finally {
    if (temporary) try { fs.unlinkSync(temporary); } catch {}
    if (backupTemporary) try { fs.unlinkSync(backupTemporary); } catch {}
    if (descriptor !== undefined) { fs.closeSync(descriptor); fs.unlinkSync(file + '.lock'); }
  }
}

module.exports = { safe, safePath: safe, read, readSafe: read, parseConfig, json, atomic };

import { createHash, randomUUID } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';

type FileGrant = { file: string; size: number; sha256?: string };
type Preview = FileGrant & { type: string; valid?: () => boolean };
const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
const prefix = '/_media/';

export function createWindowMedia() {
  const files = new Map<string, Preview>();
  const responses = new WeakMap<Response, FileGrant>();
  function url(file: string, type: string, bytes: Buffer, valid?: () => boolean) {
    const sha256 = digest(bytes);
    const target = realpathSync(file);
    if (!valid) {
      for (const [key, item] of files) {
        if (!item.valid && item.file === target && item.sha256 === sha256 && item.type === type) {
          files.delete(key);
          files.set(key, item);
          return key;
        }
      }
    }
    const key = prefix + randomUUID();
    if (files.size >= 4096) files.delete(files.keys().next().value!);
    files.set(key, { file: target, size: bytes.length, sha256, type, valid });
    return key;
  }
  function response(file: string, headers: Record<string, string>, bytes?: Buffer) {
    const target = realpathSync(file);
    const result = new Response(null, { headers });
    responses.set(result, { file: target, size: bytes?.length ?? statSync(target).size, sha256: bytes && digest(bytes) });
    return result;
  }
  function scope() {
    const grants = new Map<string, Preview>();
    function grant(value: unknown) {
      if (typeof value === 'string' && value.startsWith(prefix)) {
        const item = files.get(value);
        if (item) {
          grants.delete(value);
          if (grants.size >= 4096) grants.delete(grants.keys().next().value!);
          grants.set(value, item);
        }
      } else if (value && typeof value === 'object' && !ArrayBuffer.isView(value)) {
        for (const child of Object.values(value)) grant(child);
      }
    }
    function read(key: string) {
      const item = grants.get(key);
      if (!item || (item.valid && !item.valid())) return;
      const { file, size, sha256, type } = item;
      return { status: 200, headers: { 'content-type': type }, file, size, sha256 };
    }
    return { grant, read, clear: () => grants.clear() };
  }
  function nativeFile(key: string) {
    const item = files.get(key);
    if (!item || item.valid) return;
    const { file, size, sha256 } = item;
    return { file, size, sha256 };
  }
  return { url, response, scope, nativeFile, descriptor: (result: Response) => responses.get(result) };
}

import { createRequire } from 'node:module';
import { join } from 'node:path';
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

declare const DESKET_MAC_DEBUG: boolean;
const MAX_BYTES = 16 * 1024 * 1024;

export function createSafeStorage(appPath: string, packaged = false) {
  if (process.platform !== 'win32' && process.platform !== 'darwin') return unavailable();
  try {
    const require = createRequire(join(appPath, 'package.json'));
    const koffi = require(packaged ? './dist/vendor/koffi/src/koffi/index.cjs' : 'koffi');
    if (process.platform === 'darwin') return macStorage(koffi, typeof DESKET_MAC_DEBUG !== 'undefined' && DESKET_MAC_DEBUG);
    const crypt = koffi.load('Crypt32.dll');
    const kernel = koffi.load('Kernel32.dll');
    const blob = koffi.struct({ size: 'uint32_t', data: 'void *' });
    const blobPointer = koffi.pointer(blob);
    const outBlob = koffi.out(blobPointer);
    const args = [blobPointer, 'void *', 'void *', 'void *', 'void *', 'uint32_t', outBlob];
    const protect = crypt.func('__stdcall', 'CryptProtectData', 'int', args);
    const unprotect = crypt.func('__stdcall', 'CryptUnprotectData', 'int', args);
    const localFree = kernel.func('__stdcall', 'LocalFree', 'void *', ['void *']);
    const run = (operation: typeof protect, bytes: Buffer) => {
      if (bytes.length > MAX_BYTES) throw new Error('Credential exceeds the storage limit');
      const result = { size: 0, data: null as unknown };
      if (!operation({ size: bytes.length, data: bytes }, null, null, null, null, 1, result)) {
        throw new Error('Windows credential protection failed');
      }
      try {
        if (!result.size) return Buffer.alloc(0);
        if (result.size > MAX_BYTES) throw new Error('Credential exceeds the storage limit');
        return Buffer.from(koffi.decode(result.data, 'uint8_t', result.size));
      } finally {
        if (result.data) localFree(result.data);
      }
    };
    return {
      isEncryptionAvailable: () => true,
      encryptString: (value: string) => run(protect, Buffer.from(value, 'utf8')),
      decryptString: (value: Buffer) => run(unprotect, value).toString('utf8'),
    };
  } catch {
    return unavailable();
  }
}

const MAC_HEADER = Buffer.from('DSK1');
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const KEY_BYTES = 32;

export function createKeyedStorage(getKey: (create: boolean) => Buffer) {
  return {
    isEncryptionAvailable: () => true,
    prepareEncryption() { getKey(true); },
    encryptString(value: string) {
      const bytes = Buffer.from(value, 'utf8');
      if (bytes.length > MAX_BYTES) throw new Error('Credential exceeds the storage limit');
      const nonce = randomBytes(NONCE_BYTES);
      const cipher = createCipheriv('aes-256-gcm', getKey(true), nonce);
      cipher.setAAD(MAC_HEADER);
      const ciphertext = Buffer.concat([cipher.update(bytes), cipher.final()]);
      return Buffer.concat([MAC_HEADER, nonce, cipher.getAuthTag(), ciphertext]);
    },
    decryptString(value: Buffer) {
      const nonceEnd = MAC_HEADER.length + NONCE_BYTES;
      const dataOffset = nonceEnd + TAG_BYTES;
      if (value.length < dataOffset || value.length > dataOffset + MAX_BYTES ||
          !value.subarray(0, MAC_HEADER.length).equals(MAC_HEADER)) {
        throw new Error('Invalid Desket credential format');
      }
      const decipher = createDecipheriv('aes-256-gcm', getKey(false), value.subarray(MAC_HEADER.length, nonceEnd));
      decipher.setAAD(MAC_HEADER);
      decipher.setAuthTag(value.subarray(nonceEnd, dataOffset));
      return Buffer.concat([decipher.update(value.subarray(dataOffset)), decipher.final()]).toString('utf8');
    },
  };
}

class KeychainError extends Error {
  readonly code = 'ERR_DESKET_KEYCHAIN';
}

export function macStorage(koffi: any, debug = false) {
  const security = koffi.load('/System/Library/Frameworks/Security.framework/Security');
  const find = security.func('int SecKeychainFindGenericPassword(void *, uint32_t, str, uint32_t, str, _Out_ uint32_t *, _Out_ void **, void *)');
  const add = security.func('int SecKeychainAddGenericPassword(void *, uint32_t, str, uint32_t, str, uint32_t, const void *, void *)');
  const free = security.func('int SecKeychainItemFreeContent(void *, void *)');
  const service = debug ? 'Desket Debug Go Safe Storage' : 'Desket Go Safe Storage';
  const account = 'Desket';
  const attributes = [null, Buffer.byteLength(service), service, Buffer.byteLength(account), account];
  const ITEM_NOT_FOUND = -25300;
  const DUPLICATE_ITEM = -25299;
  let cached: Buffer | undefined;
  const read = () => {
    // Koffi writes primitive out parameters into existing array slots only.
    const size: [number] = [0];
    const data: [bigint | null] = [null];
    const status = find(...attributes, size, data, null);
    if (status === ITEM_NOT_FOUND) return;
    if (status !== 0) throw new KeychainError(`无法读取 macOS 钥匙串（${status}），请解锁钥匙串并允许 Desket 访问后重试`);
    try {
      if (!data[0] || size[0] !== KEY_BYTES) throw new KeychainError('macOS 钥匙串中的 Desket 密钥格式无效');
      return Buffer.from(koffi.decode(data[0], 'uint8_t', KEY_BYTES));
    } finally {
      if (data[0]) free(null, data[0]);
    }
  };
  return createKeyedStorage(create => {
    cached ??= read();
    if (!cached && create) {
      const key = randomBytes(KEY_BYTES);
      const status = add(...attributes, key.length, key, null);
      if (status !== 0 && status !== DUPLICATE_ITEM) throw new KeychainError(`无法写入 macOS 钥匙串（${status}），请检查默认钥匙串是否已解锁后重试`);
      cached = status === DUPLICATE_ITEM ? read() : key;
    }
    if (!cached) throw new KeychainError('未找到 Desket 密钥，请检查 macOS 登录钥匙串');
    return cached;
  });
}

function unavailable() {
  const fail = () => { throw new Error('Secure credential storage is unavailable'); };
  return { isEncryptionAvailable: () => false, encryptString: fail, decryptString: fail };
}

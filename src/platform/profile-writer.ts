import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { DesktopApp } from '../../sidecar/desktop-host';

type MutexHandle = number | bigint;
type NativeMutex = {
  create: (security: null, owner: number, name: string) => MutexHandle;
  wait: (handle: MutexHandle, timeout: number) => number;
  release: (handle: MutexHandle) => unknown;
  close: (handle: MutexHandle) => unknown;
};

export function mutexName(root: string): string {
  const identity = fs.realpathSync
    .native(root)
    .replace(/^\\\\\?\\/, '')
    .replace(/[\\/]+$/, '')
    .toUpperCase();
  return 'Global\\PetPlatformProfile_' + crypto.createHash('sha256').update(identity, 'utf8').digest('hex');
}

function windows(): NativeMutex {
  if (process.platform !== 'win32') throw Error('Profile writer protocol requires Windows');
  const ffi = require('koffi');
  const kernel = ffi.load('kernel32.dll');
  return {
    create: kernel.func('uintptr_t __stdcall CreateMutexW(void *, int, str16)'),
    wait: kernel.func('uint32_t __stdcall WaitForSingleObject(uintptr_t, uint32_t)'),
    release: kernel.func('int __stdcall ReleaseMutex(uintptr_t)'),
    close: kernel.func('int __stdcall CloseHandle(uintptr_t)'),
  };
}

export function acquire(root: string, { native = windows() }: { native?: NativeMutex } = {}) {
  const files = require(path.join(__dirname, '../../dist/runtime/platform/update-files.cjs'));
  root = files.safe(path.resolve(root), { missing: true, directory: true });
  fs.mkdirSync(root, { recursive: true });
  files.safe(root, { directory: true });
  const handle = native.create(null, 0, mutexName(root));
  if (!handle) throw Error('无法建立资料写入锁，已停止启动');
  const status = native.wait(handle, 0);
  if (status !== 0) {
    if (status === 0x80) native.release(handle);
    native.close(handle);
    throw Error(
      status === 0x80 ? '发现异常退出的资料写者，请先检查恢复状态。' : '资料正在由另一进程使用，已停止启动。',
    );
  }
  let closed = false;
  return Object.freeze({
    root,
    close() {
      if (closed) return;
      closed = true;
      native.release(handle);
      native.close(handle);
    },
  });
}

export function ordinary(
  app: Pick<DesktopApp, 'getPath'> & Partial<Pick<DesktopApp, 'desketProfileReady'>>,
  args: string[] = process.argv,
) {
  const options = args.filter((arg) => arg === '--profile-root' || arg.startsWith('--profile-root='));
  if (options.length > 1 || options.some((arg) => arg === '--profile-root')) throw Error('隔离资料目录参数无效');
  const explicit = options[0]?.slice(15);
  if (
    explicit !== undefined &&
    (!path.isAbsolute(explicit) || path.resolve(explicit) === path.parse(path.resolve(explicit)).root)
  ) {
    throw Error('隔离资料目录必须为绝对路径');
  }
  const root = explicit || app.getPath('userData');
  const lease = process.platform === 'darwin' ? acquireMac(root) : acquire(root);
  process.once('exit', () => lease.close());
  app.desketProfileReady?.();
  return lease;
}

function acquireMac(root: string) {
  const files = require(path.join(__dirname, '../../dist/runtime/platform/update-files.cjs'));
  root = files.safe(path.resolve(root), { missing: true, directory: true });
  fs.mkdirSync(root, { recursive: true });
  files.safe(root, { directory: true });
  const lockPath = path.join(root, '.desket-profile-writer');
  const { O_CREAT, O_RDWR, O_NOFOLLOW } = fs.constants;
  const file = fs.openSync(lockPath, O_CREAT | O_RDWR | O_NOFOLLOW, 0o600);
  try {
    const ffi = require('koffi');
    const libc = ffi.load('/usr/lib/libSystem.B.dylib');
    const flock = libc.func('int flock(int fd, int operation)');
    const LOCK_EX = 2;
    const LOCK_NB = 4;
    if (flock(file, LOCK_EX | LOCK_NB) !== 0) {
      throw Error('资料正在由另一进程使用，已停止启动。');
    }
  } catch (error) {
    fs.closeSync(file);
    throw error;
  }
  let closed = false;
  return Object.freeze({
    root,
    close() {
      if (closed) return;
      closed = true;
      fs.closeSync(file);
    },
  });
}

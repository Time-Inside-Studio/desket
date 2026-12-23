import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildWindowsSignArgs, resolveWindowsSignConfig, signWindowsFiles } from '../tools/windows-sign';

test('windows signing is skipped with a warning when unconfigured', () => {
  const warnings: string[] = [];
  let called = false;
  const signed = signWindowsFiles(['dist/mygo/runtime.exe'], {
    env: {},
    warn: (message) => warnings.push(message),
    run: () => {
      called = true;
    },
  });
  assert.equal(signed, false);
  assert.equal(called, false);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /unsigned/i);
});

test('windows signing can suppress repeated unsigned warnings', () => {
  const warnings: string[] = [];
  const signed = signWindowsFiles(['dist/mygo/uninstall.exe'], {
    env: {},
    warnIfUnsigned: false,
    warn: (message) => warnings.push(message),
  });
  assert.equal(signed, false);
  assert.equal(warnings.length, 0);
});

test('windows signing rejects conflicting or invalid configurations', () => {
  assert.throws(
    () => resolveWindowsSignConfig({ DESKET_WIN_SIGN_PFX: 'a.pfx', DESKET_WIN_SIGN_SHA1: '0'.repeat(40) }),
    /only one/i,
  );
  assert.throws(() => resolveWindowsSignConfig({ DESKET_WIN_SIGN_PASSWORD: 'secret' }), /requires DESKET_WIN_SIGN_PFX/);
  assert.throws(
    () => resolveWindowsSignConfig({ DESKET_WIN_SIGN_SHA1: 'not-a-thumbprint' }),
    /40-character hex/i,
  );
  assert.throws(
    () => resolveWindowsSignConfig({ DESKET_WIN_SIGN_ARGS: '{"bad":true}' }),
    /non-empty JSON array/i,
  );
  assert.throws(
    () => resolveWindowsSignConfig({ DESKET_WIN_SIGN_PFX: 'a.pfx', DESKET_WIN_SIGN_TIMESTAMP_URL: 'ftp://example.com' }),
    /http:\/\/ or https:\/\//i,
  );
});

test('windows signing builds signtool arguments for pfx, store, and custom modes', () => {
  const pfx = resolveWindowsSignConfig({
    DESKET_WIN_SIGN_TOOL: 'C:/SDK/signtool.exe',
    DESKET_WIN_SIGN_PFX: 'cert.pfx',
    DESKET_WIN_SIGN_PASSWORD: 'pw',
    DESKET_WIN_SIGN_DESCRIPTION: 'Desket',
  });
  assert.ok(pfx);
  assert.deepEqual(buildWindowsSignArgs(pfx, ['desket.exe', 'runtime.exe']), [
    'sign',
    '/fd',
    'SHA256',
    '/f',
    'cert.pfx',
    '/p',
    'pw',
    '/d',
    'Desket',
    '/tr',
    'http://timestamp.digicert.com',
    '/td',
    'SHA256',
    'desket.exe',
    'runtime.exe',
  ]);

  const store = resolveWindowsSignConfig({
    DESKET_WIN_SIGN_SHA1: 'aa:bb:cc:dd:ee:00:11:22:33:44:55:66:77:88:99:aa:bb:cc:dd:ee',
    DESKET_WIN_SIGN_TIMESTAMP_URL: '',
  });
  assert.ok(store);
  assert.deepEqual(buildWindowsSignArgs(store, ['runtime.exe']), [
    'sign',
    '/fd',
    'SHA256',
    '/sha1',
    'aabbccddee00112233445566778899aabbccddee',
    'runtime.exe',
  ]);

  const custom = resolveWindowsSignConfig({
    DESKET_WIN_SIGN_ARGS: JSON.stringify(['/dlib', 'Azure.CodeSigning.Dlib.dll', '/dmdf', 'metadata.json']),
    DESKET_WIN_SIGN_TIMESTAMP_URL: 'https://timestamp.example.com',
  });
  assert.ok(custom);
  assert.deepEqual(buildWindowsSignArgs(custom, ['DesketSetup.exe']), [
    'sign',
    '/fd',
    'SHA256',
    '/dlib',
    'Azure.CodeSigning.Dlib.dll',
    '/dmdf',
    'metadata.json',
    '/tr',
    'https://timestamp.example.com',
    '/td',
    'SHA256',
    'DesketSetup.exe',
  ]);
});

test('windows signing redacts pfx password from thrown errors', () => {
  const secret = 'super-secret-value';
  assert.throws(
    () =>
      signWindowsFiles(['runtime.exe'], {
        env: { DESKET_WIN_SIGN_PFX: 'cert.pfx', DESKET_WIN_SIGN_PASSWORD: secret },
        run: () => {
          throw new Error(`Command failed: signtool sign /p ${secret} runtime.exe`);
        },
      }),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(secret), false);
      assert.match(error.message, /\*\*\*/);
      return true;
    },
  );
});

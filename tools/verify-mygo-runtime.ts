import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export async function verifyRuntime(root: string, samplePack?: string) {
  const sample = samplePack ? JSON.parse(await readFile(join(samplePack, 'character-pack.json'), 'utf8')) : undefined;
  const made = await mkdtemp(join(await realpath(tmpdir()), 'desket-package-'));
  const archive = join(made, 'fixture.petpkg');
  if (samplePack) {
    try {
      const manifest = JSON.parse(await readFile(join(samplePack, '..', 'manifest.json'), 'utf8'));
      const require = createRequire(import.meta.url);
      await require(join(root, 'dist/runtime/platform/package-author.cjs')).pack({ source: samplePack, output: archive, manifest });
    } catch (error) {
      await rm(made, { recursive: true, force: true });
      throw error;
    }
  }
  const executable = join(root, process.platform === 'win32' ? 'desket-runtime.exe' : 'desket-runtime');
  const startTime = performance.now();
  const child = spawn(executable, ['--profile-root=' + join(made, 'profile')], { cwd: root, stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
  const timer = setTimeout(() => child.kill(), 15_000);
  const lines = createInterface({ input: child.stdout });
  const send = (message: unknown) => child.stdin.write(JSON.stringify(message) + '\n');
  let platformWindowId = 0;
  let petWindowId = 0;
  let panelWindowId = 0;
  let panelRequested = false;
  let rendered = false;
  let started = false;
  let platformReady = false;
  let shutdownRequested = false;
  let platformReadyMs = 0;
  let roleStartTime = 0;
  let firstRoleReadyMs: number | undefined;
  const requests: string[] = [];
  const invoke = (id: number, channel: string, command: string, input: object) => send({
    id, method: 'renderer.invoke',
    params: { id: platformWindowId, channel, args: [command, input] },
  });
  try {
    send({ id: 1, method: 'app.start', params: {} });
    for await (const line of lines) {
      const { method, params, id, error, result } = JSON.parse(line);
      if (method) requests.push(method + (params?.method ? ':' + params.method : ''));
      if (method === 'dialog.showErrorBox') throw Error(params.content || params.title);
      if (method === 'window.create' && params.options.desketNativePack) petWindowId = params.id;
      if (method === 'window.command' && params.method === 'ready-native') {
        send({ method: 'window.event', params: { id: params.id, event: 'did-finish-load' } });
        send({ method: 'window.event', params: { id: params.id, event: 'ready-to-show' } });
      }
      if (method === 'window.command' && params.method === 'loadURL') {
        const page = fileURLToPath(params.args[0]);
        assert.ok(existsSync(page), 'The runtime requested a missing renderer page');
        assert.doesNotMatch(page, /[\\/](?:empty-library|pet|toolbar|pet-menu)\.html$/, 'A native window requested a renderer page');
        if (/[\\/]platform\.html$/.test(page)) platformWindowId = params.id;
        if (/[\\/]panel\.html$/.test(page)) panelWindowId = params.id;
        send({ method: 'window.event', params: { id: params.id, event: 'did-finish-load' } });
      }
      if (method === 'window.send' && params.id === petWindowId && params.channel === 'native-pet:playback' && !rendered) {
        const [{ kind, payload: frame }] = params.args;
        if (kind === 'describe' && !frame.hidden && (frame.sprite || frame.layers.length)) {
          const paths = frame.sprite ? [frame.sprite] : frame.layers.map((layer: { path: string }) => layer.path);
          assert.ok(paths.every(existsSync), 'The native renderer requested missing role assets');
          rendered = true;
          send({ method: 'renderer.invoke', params: { id: petWindowId, channel: 'pet:rendered', kind: 'send', args: [{}] } });
        }
      }
      if (method && id) send({ id, result: params?.method === 'executeJavaScript' ? true : null });
      if (!method && id === 1) {
        assert.equal(error, undefined, error);
        started = true;
      }
      if (started && platformWindowId && !platformReady) {
        platformReady = true;
        platformReadyMs = performance.now() - startTime;
        if (samplePack) invoke(2, 'platform:packages', 'preview', { paths: [archive] });
        else {
          shutdownRequested = true;
          send({ method: 'app.shutdown' });
        }
      }
      if (!method && id === 2) {
        assert.ok(result?.token, error || result?.error || 'Role preview did not return an import token');
        invoke(3, 'platform:packages', 'install', { token: result.token });
      }
      if (!method && id === 3) {
        assert.ok(result?.ok, error || result?.error || 'Role installation failed');
        roleStartTime = performance.now();
        invoke(4, 'platform:library', 'start', { characterId: sample.characterId, version: sample.packageVersion });
      }
      if (!method && id === 4) {
        assert.ok(result?.ok, error || result?.error || 'Role startup failed');
        assert.ok(rendered, 'Role startup completed without a native pet frame');
        firstRoleReadyMs = performance.now() - roleStartTime;
        send({ method: 'renderer.invoke', params: { id: petWindowId, channel: 'panel:open', kind: 'send', args: ['companion'] } });
      }
      if (panelWindowId && !panelRequested) {
        panelRequested = true;
        const url = 'desket-asset://character/' + encodeURIComponent(sample.characterId) + '/' +
          sample.presentation.avatar.split('/').map(encodeURIComponent).join('/');
        send({ id: 5, method: 'protocol.request', params: { id: panelWindowId, url } });
      }
      if (!method && id === 5) {
        assert.equal(result?.status, 200, error || 'The role panel did not resolve its portrait asset');
        assert.equal(result.headers['content-type'], 'image/png');
        assert.ok(result.body, 'The portrait asset response was empty');
        shutdownRequested = true;
        send({ method: 'app.shutdown' });
      }
    }
    assert.equal(await exit, 0, 'Runtime requests: ' + requests.join(', '));
    assert.ok(shutdownRequested, 'The packaged runtime exited before startup verification completed');
  } finally {
    clearTimeout(timer);
    child.kill();
    await exit.catch(() => {});
    await rm(made, { recursive: true, force: true });
  }

  const plugin = spawn(executable, ['--desket-plugin-worker'], {
    cwd: root, stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'json', windowsHide: true,
  });
  const pluginExit = new Promise<number | null>((resolve, reject) => {
    plugin.once('exit', resolve);
    plugin.once('error', reject);
  });
  const pluginTimer = setTimeout(() => plugin.kill(), 10_000);
  let value: unknown;
  plugin.on('message', (message: { id: number; value: unknown }) => {
    if (message.id === 0) plugin.send({ type: 'command', id: 1, command: 'answer', args: {} });
    if (message.id === 1) {
      value = message.value;
      plugin.send({ type: 'dispose' });
    }
  });
  try {
    plugin.send({ type: 'init', entrypoint: 'payload/fixture.js', modules: {
      'payload/fixture.js': "import { commands } from '@pet/sdk'; commands.register('answer', () => 42);",
    } });
    assert.equal(await pluginExit, 0);
    assert.equal(value, 42);
  } finally {
    clearTimeout(pluginTimer);
    plugin.kill();
  }
  return { platformReadyMs, firstRoleReadyMs };
}

if (import.meta.main) {
  assert.ok(process.argv[2], 'Provide a staged application directory');
  const sample = process.argv[3] && !process.argv[3].startsWith('--') ? resolve(process.argv[3]) : undefined;
  const runs = Number(process.argv.find(arg => arg.startsWith('--runs='))?.slice(7) || 1);
  assert.ok(Number.isInteger(runs) && runs > 0 && runs <= 30, 'Use 1–30 runs');
  const timings = [];
  for (let run = 0; run < runs; run++) timings.push(await verifyRuntime(resolve(process.argv[2]), sample));
  console.log(JSON.stringify({ timings }, null, 2));
}

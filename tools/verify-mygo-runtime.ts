import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { constants, existsSync } from 'node:fs';
import { copyFile, mkdtemp, readFile, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export async function verifyRuntime(
  root: string,
  samplePack?: string,
  options: { wardrobe?: boolean; archive?: string; disconnect?: boolean } = {},
) {
  assert.ok(!options.wardrobe || samplePack, 'Wardrobe verification requires a sample role');
  assert.ok(!options.archive || samplePack, 'Archive verification requires a sample role');
  assert.ok(!options.disconnect || samplePack, 'Disconnect verification requires a sample role');
  assert.ok(!options.disconnect || !options.wardrobe, 'Disconnect and wardrobe checks run separately');
  const sample = samplePack ? JSON.parse(await readFile(join(samplePack, 'character-pack.json'), 'utf8')) : undefined;
  const temporaryRoot = await realpath(tmpdir());
  const made = await mkdtemp(join(temporaryRoot, 'desket-package-'));
  const removeFixture = async () => {
    const target = await realpath(made);
    assert.equal(dirname(target), temporaryRoot, 'The fixture must remain in the temporary directory');
    assert.ok(basename(target).startsWith('desket-package-'), 'The fixture must have the expected name');
    await rm(target, { recursive: true, force: true });
  };
  const archive = join(made, 'fixture.petpkg');
  if (samplePack) {
    try {
      if (options.archive) {
        await copyFile(options.archive, archive, constants.COPYFILE_EXCL);
      } else {
        const manifest = JSON.parse(await readFile(join(samplePack, '..', 'manifest.json'), 'utf8'));
        const require = createRequire(import.meta.url);
        await require(join(root, 'dist/runtime/platform/package-author.cjs')).pack({
          source: samplePack,
          output: archive,
          manifest,
        });
      }
    } catch (error) {
      await removeFixture();
      throw error;
    }
  }
  const executable = join(root, process.platform === 'win32' ? 'runtime.exe' : 'runtime');
  if (!existsSync(executable)) {
    await removeFixture();
    throw Error('The staged application is missing its runtime executable');
  }
  const startTime = performance.now();
  const child = spawn(executable, ['--profile-root=' + join(made, 'profile')], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
  const timer = setTimeout(() => child.kill(), 15_000);
  const lines = createInterface({ input: child.stdout });
  let hostDisconnected = false;
  const send = (message: unknown) => {
    if (!hostDisconnected) child.stdin.write(JSON.stringify(message) + '\n');
  };
  let platformWindowId = 0;
  let petWindowId = 0;
  let panelWindowId = 0;
  let createdSessionId = '';
  let packageToken = '';
  let panelRequested = false;
  let rendered = false;
  let started = false;
  let platformReady = false;
  let shutdownRequested = false;
  let platformReadyMs = 0;
  let profileReadyMs: number | undefined;
  let platformWindowMs: number | undefined;
  let navigationMs: number | undefined;
  let runtimeInitializedMs: number | undefined;
  let chatReadyMs: number | undefined;
  let roleStartTime = 0;
  let firstRoleReadyMs: number | undefined;
  let wardrobeWindowId = 0;
  let sceneWindowId = 0;
  let wardrobeTabs: unknown;
  let wardrobeSession = '';
  let wardrobeExpression = '';
  let wardrobeStage = options.wardrobe ? 'menu' : 'disabled';
  let wardrobeInvalidated = false;
  const requests: string[] = [];
  const invoke = (id: number, channel: string, command: string, input: object) =>
    send({
      id,
      method: 'renderer.invoke',
      params: { id: platformWindowId, channel, args: [command, input] },
    });
  const invokeRole = (id: number, channel: string, ...args: unknown[]) =>
    send({
      id,
      method: 'renderer.invoke',
      params: { id: panelWindowId, channel, args },
    });
  try {
    send({ id: 1, method: 'app.start', params: {} });
    for await (const line of lines) {
      const { method, params, id, error, result } = JSON.parse(line);
      if (method) requests.push(method + (params?.method ? ':' + params.method : ''));
      if (method === 'dialog.showErrorBox') throw Error(params.content || params.title);
      if (method === 'app.profile-ready') profileReadyMs ??= performance.now() - startTime;
      if (
        method === 'window.create' &&
        /(?:^|[\\/])platform-preload\.cjs$/.test(params.options?.webPreferences?.preload || '') &&
        platformWindowMs === undefined
      ) {
        platformWindowMs = performance.now() - startTime;
      }
      if (method === 'window.create' && params.options.desketNativePack) petWindowId = params.id;
      if (method === 'window.create' && params.options.desketNativeWardrobe) {
        assert.equal(wardrobeStage, 'creating', 'Unexpected native wardrobe creation');
        assert.equal(params.options.desketWardrobeOwner, petWindowId, 'The wardrobe must belong to the selected role');
        assert.ok(params.options.desketInstanceId, 'The wardrobe must have a role instance');
        wardrobeWindowId = params.id;
        wardrobeStage = 'outfit';
      }
      if (method === 'window.command' && params.method === 'ready-native') {
        send({ method: 'window.event', params: { id: params.id, event: 'did-finish-load' } });
        send({ method: 'window.event', params: { id: params.id, event: 'ready-to-show' } });
      }
      if (method === 'window.command' && params.method === 'loadURL') {
        const page = fileURLToPath(params.args[0]);
        assert.ok(existsSync(page), 'The runtime requested a missing renderer page');
        assert.doesNotMatch(
          page,
          /[\\/](?:empty-library|pet|toolbar|pet-menu)\.html$/,
          'A native window requested a renderer page',
        );
        if (/[\\/]platform\.html$/.test(page)) {
          platformWindowId = params.id;
          navigationMs ??= performance.now() - startTime;
        }
        if (/[\\/]panel\.html$/.test(page)) panelWindowId = params.id;
        if (/[\\/]scene\.html$/.test(page)) sceneWindowId = params.id;
        send({ method: 'window.event', params: { id: params.id, event: 'did-finish-load' } });
      }
      if (
        method === 'window.send' &&
        params.id === petWindowId &&
        params.channel === 'native-pet:playback' &&
        !rendered
      ) {
        const [{ kind, payload: frame }] = params.args;
        if (kind === 'describe' && !frame.hidden && (frame.sprite || frame.layers.length)) {
          const paths = frame.sprite ? [frame.sprite] : frame.layers.map((layer: { path: string }) => layer.path);
          assert.ok(paths.every(existsSync), 'The native renderer requested missing role assets');
          rendered = true;
          send({
            method: 'renderer.invoke',
            params: { id: petWindowId, channel: 'pet:rendered', kind: 'send', args: [{}] },
          });
        }
      }
      if (method === 'menu.popup' && options.wardrobe && wardrobeStage === 'menu') {
        const native = createRequire(import.meta.url)(join(root, 'dist/runtime/platform/native-dialog-i18n.cjs'));
        const labels = Object.keys(native.catalogs).map((locale) =>
          native.text(locale, ($: Record<string, string>) => $['native-change-outfit']),
        );
        const item = params.items.find((entry: { label: string }) => labels.includes(entry.label));
        assert.ok(item?.action && item.enabled !== false, 'The pet menu must offer the wardrobe action');
        wardrobeStage = 'creating';
        send({ id, result: item.action });
      } else if (method && id) {
        const dialogResult = method === 'dialog.showMessageBox' && wardrobeStage === 'closing' ? { response: 1 } : null;
        send({ id, result: params?.method === 'executeJavaScript' ? true : dialogResult });
      }
      if (!method && id === 1) {
        assert.equal(error, undefined, error);
        runtimeInitializedMs = performance.now() - startTime;
        started = true;
      }
      if (started && platformWindowId && !platformReady) {
        platformReady = true;
        platformReadyMs = performance.now() - startTime;
        invoke(11, 'platform:chat', 'view', {});
      }
      if (!method && id === 11) {
        assert.ok(result?.settings && !result.error, error || result?.error || 'Shared chat did not initialize');
        chatReadyMs = performance.now() - startTime;
        if (process.platform === 'win32' && existsSync(join(root, 'desket-portable.json'))) {
          invoke(30, 'platform:settings', 'platform', {});
          continue;
        }
      }
      if (!method && id === 30) {
        assert.ok(result && !result.error, error || result?.error || 'Platform settings did not initialize');
        invoke(31, 'platform:settings', 'connection-save', {
          revision: result.revision,
          connection: {
            name: 'Storage probe',
            type: 'chat',
            baseUrl: 'http://127.0.0.1:9876/v1',
            key: 'storage-probe',
          },
        });
      }
      if (!method && id === 31) {
        const probe = result?.connections?.find((row: { name: string }) => row.name === 'Storage probe');
        assert.ok(
          probe?.hasKey && probe.sessionOnly === false,
          error || result?.error || 'Packaged credential encryption unavailable',
        );
      }
      if (!method && (id === 11 || id === 31)) {
        if (samplePack) invoke(2, 'platform:packages', 'preview', { paths: [archive] });
        else {
          shutdownRequested = true;
          send({ method: 'app.shutdown' });
        }
      }
      if (!method && id === 2) {
        assert.ok(result?.token, error || result?.error || 'Role preview did not return an import token');
        assert.ok(Array.isArray(result.packages) && result.packages.length, 'Role preview did not return packages');
        packageToken = result.token;
        if (result.packages.some((entry: { trust: { status: string } }) => entry.trust.status !== 'trusted')) {
          invoke(32, 'platform:packages', 'review-install', { token: packageToken });
        } else {
          invoke(3, 'platform:packages', 'install', { token: packageToken });
        }
      }
      if (!method && id === 32) {
        assert.ok(result?.approval, error || result?.error || 'Role review did not return an approval');
        invoke(3, 'platform:packages', 'install', { token: packageToken, approval: result.approval });
      }
      if (!method && id === 3) {
        assert.ok(result?.ok, error || result?.error || 'Role installation failed');
        invoke(12, 'platform:library', 'portrait', { characterId: sample.characterId, version: sample.packageVersion });
      }
      if (!method && id === 12) {
        assert.match(
          result?.url,
          /^\/_media\/[a-f0-9-]{36}$/,
          error || result?.error || 'Expected a scoped portrait URL',
        );
        send({
          id: 13,
          method: 'protocol.request',
          params: { id: platformWindowId, url: 'desket://app' + result.url },
        });
      }
      if (!method && id === 13) {
        assert.equal(result?.status, 200, error || 'The library did not resolve its portrait');
        assert.ok(
          result.size > 0 && existsSync(result.file) && !result.body,
          'Expected a local portrait file descriptor',
        );
        assert.match(result.sha256, /^[a-f0-9]{64}$/);
        roleStartTime = performance.now();
        invoke(4, 'platform:library', 'start', { characterId: sample.characterId, version: sample.packageVersion });
      }
      if (!method && id === 4) {
        assert.ok(result?.ok, error || result?.error || 'Role startup failed');
        assert.ok(rendered, 'Role startup completed without a native pet frame');
        firstRoleReadyMs = performance.now() - roleStartTime;
        if (options.disconnect) {
          shutdownRequested = true;
          hostDisconnected = true;
          child.stdin.end();
        } else if (options.wardrobe)
          send({ method: 'renderer.invoke', params: { id: petWindowId, channel: 'pet:menu', kind: 'send', args: [] } });
        else
          send({
            method: 'renderer.invoke',
            params: { id: petWindowId, channel: 'panel:open', kind: 'send', args: ['companion'] },
          });
      }
      if (!method && options.wardrobe && [6, 7, 8, 9].includes(id)) assert.equal(error, undefined, error);
      if (method === 'window.send' && params.id === wardrobeWindowId && params.channel === 'wardrobe:update') {
        const [state] = params.args;
        if (wardrobeStage === 'outfit' && state.tab === 'outfit') {
          const card = state.cards.find(
            (entry: { enabled: boolean; frame?: { layers: { path: string }[] } }) =>
              entry.enabled && entry.frame?.layers.length,
          );
          assert.ok(card, 'The wardrobe must provide a previewable outfit');
          assert.ok(
            card.frame.layers.every((layer: { path: string }) => existsSync(layer.path)),
            'The wardrobe preview must use existing assets',
          );
          wardrobeSession = state.session;
          wardrobeTabs = state.tabs;
          wardrobeStage = 'selected-outfit';
          send({
            id: 6,
            method: 'renderer.invoke',
            params: {
              id: wardrobeWindowId,
              channel: 'wardrobe:command',
              args: [{ command: 'select', value: card.id }],
            },
          });
        } else if (wardrobeStage === 'selected-outfit' && state.tab === 'outfit' && state.dirty) {
          wardrobeStage = 'expression';
          send({
            id: 7,
            method: 'renderer.invoke',
            params: {
              id: wardrobeWindowId,
              channel: 'wardrobe:command',
              args: [{ command: 'tab', value: 'expression' }],
            },
          });
        } else if (wardrobeStage === 'expression' && state.tab === 'expression') {
          assert.equal(state.session, wardrobeSession, 'Outfits and expressions must share the same session');
          assert.equal(state.dirty, true, 'The outfit draft must survive the tab change');
          const card = state.cards.find(
            (entry: { id: string; enabled: boolean; frame?: { layers: unknown[] } }) =>
              entry.id.startsWith('expression:') &&
              entry.id !== 'expression:auto' &&
              entry.enabled &&
              entry.frame?.layers.length,
          );
          assert.ok(card, 'The expression tab must offer a previewable expression');
          wardrobeExpression = card.id;
          wardrobeStage = 'selected-expression';
          send({
            id: 8,
            method: 'renderer.invoke',
            params: {
              id: wardrobeWindowId,
              channel: 'wardrobe:command',
              args: [{ command: 'select', value: card.id }],
            },
          });
        } else if (
          wardrobeStage === 'selected-expression' &&
          state.tab === 'expression' &&
          state.dirty &&
          state.cards.some(
            (entry: { id: string; selected: boolean }) => entry.id === wardrobeExpression && entry.selected,
          )
        ) {
          assert.equal(state.session, wardrobeSession, 'The expression must update the existing draft');
          wardrobeStage = 'closing';
          send({
            id: 9,
            method: 'renderer.invoke',
            params: { id: wardrobeWindowId, channel: 'wardrobe:command', args: [{ command: 'close' }] },
          });
        } else if (wardrobeStage === 'scene-wardrobe') {
          assert.equal(state.scene, true);
          assert.notEqual(state.session, wardrobeSession);
          assert.deepEqual(state.tabs, wardrobeTabs);
          assert.equal(state.tab, 'outfit');
          assert.ok(state.cards.some((card: { frame?: { layers: unknown[] } }) => card.frame?.layers.length));
          wardrobeStage = 'scene-return';
          send({
            method: 'renderer.invoke',
            params: { id: sceneWindowId, channel: 'scene:close', kind: 'send', args: [] },
          });
        }
      }
      if (
        method === 'window.send' &&
        params.id === wardrobeWindowId &&
        params.channel === 'wardrobe:invalidate' &&
        wardrobeStage === 'closing'
      )
        wardrobeInvalidated = true;
      if (
        method === 'window.command' &&
        params.id === wardrobeWindowId &&
        params.method === 'hide' &&
        wardrobeStage === 'closing'
      ) {
        assert.ok(wardrobeInvalidated, 'Closing the wardrobe must clear its preview');
        wardrobeStage = 'scene';
        send({ id: 51, method: 'renderer.invoke', params: { id: petWindowId, channel: 'pet:part', args: ['crown'] } });
      }
      if (!method && (id === 51 || id === 52)) assert.equal(error, undefined, error);
      if (
        method === 'window.command' &&
        params.id === sceneWindowId &&
        params.method === 'show' &&
        wardrobeStage === 'scene'
      ) {
        wardrobeStage = 'scene-wardrobe';
        send({ id: 52, method: 'renderer.invoke', params: { id: sceneWindowId, channel: 'scene:wardrobe', args: [] } });
      }
      if (
        method === 'window.command' &&
        params.id === petWindowId &&
        params.method === 'showInactive' &&
        wardrobeStage === 'scene-return'
      ) {
        wardrobeStage = 'complete';
        send({
          method: 'renderer.invoke',
          params: { id: petWindowId, channel: 'panel:open', kind: 'send', args: ['companion'] },
        });
      }
      if (panelWindowId && !panelRequested) {
        panelRequested = true;
        const url =
          'desket-asset://character/' +
          encodeURIComponent(sample.characterId) +
          '/' +
          sample.presentation.avatar.split('/').map(encodeURIComponent).join('/');
        send({ id: 5, method: 'protocol.request', params: { id: panelWindowId, url } });
      }
      if (!method && id === 5) {
        assert.equal(result?.status, 200, error || 'The role panel did not resolve its portrait asset');
        assert.equal(result.headers['content-type'], 'image/png');
        assert.ok(
          result.size > 0 && existsSync(result.file) && !result.body,
          'Expected a local portrait file descriptor',
        );
        invokeRole(15, 'app:about');
      }
      if (!method && id === 15) {
        assert.equal(error, undefined, error);
        assert.ok(
          result?.version && Array.isArray(result.components),
          'The role panel must receive version information',
        );
        invokeRole(16, 'model-log:run', 'view');
      }
      if (!method && id === 16) {
        assert.equal(error, undefined, error);
        assert.ok(Array.isArray(result?.rows), 'The role panel must receive model logs');
        invokeRole(17, 'model-log:run', 'level', 'invalid');
      }
      if (!method && id === 17) {
        assert.equal(error, undefined, error);
        assert.equal(result?.code, 'model-log-invalid-request');
        send({
          id: 18,
          method: 'renderer.invoke',
          params: { id: petWindowId, channel: 'model-log:run', args: ['view'] },
        });
      }
      if (!method && id === 18) {
        assert.match(String(error), /Invalid panel window/);
        invokeRole(20, 'session:list');
      }
      if (!method && id === 20) {
        assert.equal(error, undefined, error);
        assert.equal(result?.activeSessionId, 'default');
        invokeRole(21, 'session:create', {});
      }
      if (!method && id === 21) {
        assert.equal(error, undefined, error);
        assert.ok(
          result?.active?.id && result.active.id !== 'default',
          'A new chat session must have its own identity',
        );
        createdSessionId = result.active.id;
        invokeRole(22, 'session:update', { id: createdSessionId, patch: { summary: 'Verification' } });
      }
      if (!method && id === 22) {
        assert.equal(error, undefined, error);
        assert.equal(result?.active?.summary, 'Verification');
        invokeRole(23, 'session:switch', 'default');
      }
      if (!method && id === 23) {
        assert.equal(error, undefined, error);
        assert.equal(result?.active?.id, 'default');
        invokeRole(24, 'session:delete', createdSessionId);
      }
      if (!method && id === 24) {
        assert.equal(error, undefined, error);
        assert.equal(result?.active?.id, 'default');
        assert.equal(result?.list?.sessions?.length, 1);
        invokeRole(25, 'data:run', 'inventory');
      }
      if (!method && id === 25) {
        assert.equal(error, undefined, error);
        assert.ok(
          Array.isArray(result?.files) && Number.isFinite(result.bytes),
          'The role panel must receive its backup inventory',
        );
        invokeRole(26, 'data:run', 'export', { groups: ['invalid'] });
      }
      if (!method && id === 26) {
        assert.equal(error, undefined, error);
        assert.equal(result?.code, 'backup-invalid-request');
        send({
          id: 27,
          method: 'renderer.invoke',
          params: { id: petWindowId, channel: 'data:run', args: ['inventory'] },
        });
      }
      if (!method && id === 27) {
        assert.equal(error, undefined, error);
        assert.ok(result?.error, 'The desktop pet must not read the panel backup inventory');
        invokeRole(28, 'data:run', 'export', { groups: [] });
      }
      if (!method && id === 28) {
        assert.equal(error, undefined, error);
        assert.equal(result?.code, 'backup-empty-selection');
        invokeRole(29, 'data:run', 'restore', { token: 'bad0', groups: ['state'] });
      }
      if (!method && id === 29) {
        assert.equal(error, undefined, error);
        assert.equal(result?.code, 'backup-preview-required');
        shutdownRequested = true;
        send({ method: 'app.shutdown' });
      }
    }
    assert.equal(await exit, 0, 'Runtime requests: ' + requests.join(', '));
    assert.ok(shutdownRequested, 'The packaged runtime exited before startup verification completed');
    assert.ok(
      !options.wardrobe || wardrobeStage === 'complete',
      'The wardrobe journey did not complete: ' + wardrobeStage,
    );
    if (options.disconnect) {
      const require = createRequire(import.meta.url);
      const { ProfileDatabase } = require(join(root, 'dist/runtime/platform/profile-database.cjs'));
      const database = new ProfileDatabase(join(made, 'profile', 'appdata', 'Desket', 'desket.db'), { readonly: true });
      try {
        const profile = database.db
          .query('SELECT profile_id FROM role_profiles WHERE character_id = ?')
          .get(sample.characterId);
        assert.ok(profile, 'The role profile must survive host disconnection');
        assert.ok(
          database.db.query('SELECT session_id FROM sessions WHERE profile_id = ?').get(profile.profile_id),
          'The role session must survive host disconnection',
        );
      } finally {
        database.close();
      }
      await verifyProfileReopen(executable, root, join(made, 'profile'));
    }
  } finally {
    clearTimeout(timer);
    child.kill();
    await exit.catch(() => {});
    await removeFixture();
  }

  const plugin = spawn(executable, ['--desket-plugin-worker'], {
    cwd: root,
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
    serialization: 'json',
    windowsHide: true,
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
    plugin.send({
      type: 'init',
      entrypoint: 'payload/fixture.js',
      modules: {
        'payload/fixture.js': "import { commands } from '@pet/sdk'; commands.register('answer', () => 42);",
      },
    });
    assert.equal(await pluginExit, 0);
    assert.equal(value, 42);
  } finally {
    clearTimeout(pluginTimer);
    plugin.kill();
  }
  return {
    profileReadyMs,
    platformWindowMs,
    navigationMs,
    runtimeInitializedMs,
    chatReadyMs,
    platformReadyMs,
    firstRoleReadyMs,
    ...(options.wardrobe ? { wardrobe: 'passed' } : {}),
    ...(options.disconnect ? { disconnect: 'passed', profileReopen: 'passed' } : {}),
  };
}

async function verifyProfileReopen(executable: string, root: string, profile: string) {
  const child = spawn(executable, ['--profile-root=' + profile], {
    cwd: root,
    stdio: ['pipe', 'pipe', 'inherit'],
    windowsHide: true,
  });
  const exit = new Promise<number | null>((resolve, reject) => {
    child.once('exit', resolve);
    child.once('error', reject);
  });
  const timer = setTimeout(() => child.kill(), 15_000);
  const lines = createInterface({ input: child.stdout });
  const send = (message: unknown) => child.stdin.write(JSON.stringify(message) + '\n');
  let started = false;
  try {
    send({ id: 1, method: 'app.start', params: {} });
    for await (const line of lines) {
      const { method, params, id, error } = JSON.parse(line);
      if (method === 'dialog.showErrorBox') throw Error(params.content || params.title);
      if (method === 'window.command' && params.method === 'loadURL') {
        send({ method: 'window.event', params: { id: params.id, event: 'did-finish-load' } });
      }
      if (method && id) send({ id, result: params?.method === 'executeJavaScript' ? true : null });
      if (!method && id === 1) {
        assert.equal(error, undefined, error);
        started = true;
        send({ method: 'app.shutdown' });
      }
    }
    assert.equal(await exit, 0, 'The profile must reopen after host disconnection');
    assert.ok(started, 'The profile reopen must finish startup');
  } finally {
    clearTimeout(timer);
    child.kill();
    await exit.catch(() => {});
  }
}

export function summarizeTimings(timings: Array<Record<string, number | string | undefined>>) {
  const names = [
    'profileReadyMs',
    'platformWindowMs',
    'navigationMs',
    'runtimeInitializedMs',
    'chatReadyMs',
    'platformReadyMs',
    'firstRoleReadyMs',
  ];
  return Object.fromEntries(
    names.flatMap((name) => {
      const values = timings
        .map((sample) => sample[name])
        .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
      if (!values.length) return [];
      const median = (samples: number[]) => {
        const ordered = [...samples].sort((left, right) => left - right),
          middle = Math.floor(ordered.length / 2);
        return ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
      };
      const ordered = [...values].sort((left, right) => left - right);
      return [
        [
          name,
          {
            firstMs: values[0],
            medianMs: median(values),
            remainingMedianMs: values.length > 1 ? median(values.slice(1)) : null,
            p95Ms: ordered[Math.ceil(ordered.length * 0.95) - 1],
          },
        ],
      ];
    }),
  );
}

if (import.meta.main) {
  assert.ok(process.argv[2], 'Provide a staged application directory');
  const sample = process.argv[3] && !process.argv[3].startsWith('--') ? resolve(process.argv[3]) : undefined;
  const runs = Number(process.argv.find((arg) => arg.startsWith('--runs='))?.slice(7) || 1);
  assert.ok(Number.isInteger(runs) && runs > 0 && runs <= 30, 'Use 1–30 runs');
  const timings = [];
  for (let run = 0; run < runs; run++)
    timings.push(
      await verifyRuntime(resolve(process.argv[2]), sample, {
        wardrobe: process.argv.includes('--wardrobe'),
        disconnect: process.argv.includes('--disconnect'),
      }),
    );
  console.log(JSON.stringify({ timings, summary: summarizeTimings(timings) }, null, 2));
}

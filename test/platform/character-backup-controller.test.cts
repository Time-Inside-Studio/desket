const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Backup = require('../../dist/runtime/data-backup.cjs');
const Native = require('../../dist/runtime/platform/native-dialog-i18n.cjs');
const { createCharacterBackupLease, registerCharacterBackup } = require('../../dist/runtime/platform/character-backup-controller.cjs');

function fixture(context) {
  const temp = fs.realpathSync(os.tmpdir()), root = fs.mkdtempSync(path.join(temp, 'desket-backup-controller-'));
  const data = path.join(root, 'profile'), documents = path.join(root, 'documents');
  fs.mkdirSync(data); fs.mkdirSync(documents);
  fs.writeFileSync(path.join(data, 'state.json'), JSON.stringify({ settings: {}, hunger: 70 }));
  const panel = { webContents: {}, isDestroyed: () => false }, handlers = new Map(), clipboard = [];
  const environment = { owner: panel, busy: false, save: async (_groups: string[]) => {}, savePath: path.join(documents, 'sample.bunji-backup'), openPath: '',
    open: async () => ({ canceled: false, filePaths: [environment.openPath] }) };
  const lease = createCharacterBackupLease();
  const register = (characterId = 'example.role') => {
    registerCharacterBackup({ handle: (name, handler) => handlers.set(name, handler), panel: () => environment.owner,
      root: data, documents, characterId, characterName: 'Role', displayName: () => 'Role', busy: () => environment.busy,
      save: groups => environment.save(groups), dialog: {
        showSaveDialog: async () => ({ canceled: false, filePath: environment.savePath }),
        showOpenDialog: () => environment.open(),
      }, translate: (selector, values) => Native.text('en', selector, values), backup: Backup, lease });
    return handlers.get('data:run');
  };
  context.after(() => {
    const target = fs.realpathSync(root);
    assert.equal(path.dirname(target).toLowerCase(), temp.toLowerCase());
    assert.ok(path.basename(target).startsWith('desket-backup-controller-'));
    fs.rmSync(target, { recursive: true, force: true });
  });
  return { root, data, documents, panel, environment, lease, register, clipboard };
}

test('backup export, preview and restore use a single-use character-bound archive', async context => {
  const f = fixture(context), invoke = f.register(), event = { sender: f.panel.webContents };
  assert.equal((await invoke({ sender: {} }, 'inventory')).error, 'Invalid request source.');
  assert.equal((await invoke(event, 'export', { groups: ['invalid'] })).code, 'backup-invalid-request');
  assert.equal((await invoke(event, 'export', { groups: [] })).code, 'backup-empty-selection');
  assert.equal((await invoke(event, 'inventory')).files.length, 1);
  assert.deepEqual(await invoke(event, 'export', { groups: ['state'] }), { ok: true });
  f.environment.openPath = f.environment.savePath;
  const preview = await invoke(event, 'preview');
  assert.equal(preview.files[0].path, 'state.json');
  assert.equal((await invoke(event, 'restore', { token: 'bad0', groups: ['state'] })).code, 'backup-preview-required');
  assert.deepEqual(await invoke(event, 'restore', { token: preview.token, groups: ['state'] }), { staged: true, files: 1 });
  assert.equal((await invoke(event, 'restore', { token: preview.token, groups: ['state'] })).code, 'backup-preview-required');
  const other = f.register('example.other');
  assert.match((await other(event, 'preview')).error, /其他角色/);
});

test('backup operations serialize and recheck activity and window after dialogs', async context => {
  const f = fixture(context), invoke = f.register(), event = { sender: f.panel.webContents };
  let release;
  f.environment.save = () => new Promise(resolve => { release = resolve; });
  const pending = invoke(event, 'export', { groups: ['state'] });
  assert.equal((await invoke(event, 'preview')).code, 'backup-busy');
  f.environment.busy = true; release();
  assert.match((await pending).error, /Wait for/);
  assert.equal(fs.existsSync(f.environment.savePath), false);
  assert.equal(f.lease.active, false);
  f.environment.busy = false;
  f.environment.save = async () => { f.environment.owner = undefined; };
  assert.equal((await invoke(event, 'export', { groups: ['state'] })).error, 'Invalid request source.');
  assert.equal(fs.existsSync(f.environment.savePath), false);
});

test('backup export checks resolved profile paths and failed previews invalidate old tokens', async context => {
  const f = fixture(context), invoke = f.register(), event = { sender: f.panel.webContents };
  f.environment.savePath = path.join(f.data, '..', 'profile', 'inside.bunji-backup');
  assert.match((await invoke(event, 'export', { groups: ['state'] })).error, /outside/);
  assert.equal(fs.existsSync(path.join(f.data, 'inside.bunji-backup')), false);
  f.environment.savePath = path.join(f.documents, 'sample.bunji-backup');
  assert.deepEqual(await invoke(event, 'export', { groups: ['state'] }), { ok: true });
  f.environment.openPath = f.environment.savePath;
  const preview = await invoke(event, 'preview');
  f.environment.openPath = path.join(f.documents, 'missing.bunji-backup');
  assert.ok((await invoke(event, 'preview')).error);
  assert.equal((await invoke(event, 'restore', { token: preview.token, groups: ['state'] })).code, 'backup-preview-required');
});

test('a pending file picker holds its lease and cannot publish after the role becomes busy', async context => {
  const f = fixture(context), invoke = f.register(), event = { sender: f.panel.webContents };
  assert.deepEqual(await invoke(event, 'export', { groups: ['state'] }), { ok: true });
  let release;
  f.environment.open = () => new Promise(resolve => { release = resolve; });
  const pending = invoke(event, 'preview');
  assert.equal((await invoke(event, 'inventory')).code, 'backup-busy');
  f.environment.busy = true;
  release({ canceled: false, filePaths: [f.environment.savePath] });
  assert.match((await pending).error, /Wait for/);
  f.environment.busy = false;
  assert.equal((await invoke(event, 'restore', { token: 'bad0', groups: ['state'] })).code, 'backup-preview-required');
  assert.equal(f.lease.active, false);
});

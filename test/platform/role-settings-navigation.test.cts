// @ts-nocheck — Exercise the runtime browser script with an isolated window.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

function fixture() {
  const nodes = new Map(['role-identity', 'role-name', 'role-setting-note', 'role-launch', 'role-open-panel'].map(id => [id, {}]));
  const role = {
    characterId: 'example', version: '1', name: 'Example', capabilities: { voice: true },
    schema: { common: { height: { type: 'number' }, voiceVolume: { type: 'number', group: 'sound' } }, behavior: {} },
    defaults: { height: 360, voiceVolume: 40 }, sources: { height: 'role', voiceVolume: 'platform' },
    effective: { height: 420, voiceVolume: 40 }, connections:[{id:'bot',type:'qq',name:'Example'}],
    meta: { character: {}, persona: {}, behavior: {}, models:{qq:{enabled:true,connectionId:'bot'}},qq:{player:'example'} },
  };
  const ui = { revision: 1, items: ['desktop', 'voice', 'care', 'relationship'].map(block => ({ kind: 'settings', scope: 'role', block })) };
  const running = { characterId: 'example', version: '2', phase: 'running' };
  let model, opened;
  const window = {
    platform: { settings: async (name, input) => {
      if (name === 'ui') return ui;
      if (name === 'qq-test') return {self:'companion'};
      if (name === 'role') return role;
      if (name === 'role-groups') return { groups: [] };
      if (name === 'open-content') { opened = input; return {}; }
      throw Error(name);
    } },
    renderPlatformSettings(_, next) { model = next; },
  };
  const document = { getElementById: id => nodes.get(id) };
  runInNewContext(readFileSync('dist/runtime/platform-settings.js', 'utf8'), { window, document, structuredClone });
  const settings = window.PlatformSettings;
  settings.connect({ runtime: () => running, status: () => {}, launch: () => {} });
  return { role, ui, settings, running, nodes, model: () => model, opened: () => opened };
}

test('character settings open with preferences and link to the notebook for the exact running version', async () => {
  const f = fixture();
  await f.settings.openRole('example', '1');
  assert.equal(f.settings.currentSection(), 'persona');
  const panel = f.nodes.get('role-open-panel');
  assert.equal(panel.hidden, true);
  f.running.version = '1';
  f.settings.refreshRuntime();
  assert.equal(panel.hidden, false);
  await panel.onclick();
  assert.deepEqual({ ...f.opened() }, { characterId: 'example', version: '1', tab: 'companion' });
  f.running.phase = 'stopping';
  f.settings.refreshRuntime();
  assert.equal(panel.hidden, true);
});

test('turning off a role override previews the global value while keeping an unsaved personal edit', async () => {
  const f = fixture();
  await f.settings.openRole('example', '1', 'desktop');
  const groups = f.model().controls.filter(block => block.kind === 'grid');
  assert.equal(groups.length, 2);
  const { field, override } = groups[0].blocks[0];
  assert.equal(field.value, 420);
  field.change(460);
  override.change(false);
  assert.equal(field.value, 360);
  assert.equal(field.disabled, true);
  assert.ok(f.settings.hasUnsavedChanges());
  override.change(true);
  assert.equal(field.value, 460);
  assert.equal(field.disabled, false);
  f.model().controls.at(-1).run();
  assert.equal(field.value, 360);
  assert.equal(override.value, false);
  override.change(true);
  assert.equal(field.value, 460);
});

test('QQ setup uses its own saved bot and a changed recipient invalidates the account check',async()=>{
  const f=fixture();
  await f.settings.openRole('example','1','models');
  const controls=f.model().controls;
  assert.equal(controls.find(row=>row.kind==='grid').blocks[0].value,'bot');
  const actions=controls.at(-1);
  assert.equal(actions.blocks.length,1);
  await actions.blocks[0].run();
  assert.equal(actions.blocks.length,2);
  const player=controls.at(-3).blocks[0];
  player.change('other');assert.equal(actions.blocks.length,1);
  player.change('');assert.equal(actions.blocks.length,0);
});

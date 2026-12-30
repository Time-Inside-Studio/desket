// @ts-nocheck — Exercise the runtime browser script with an isolated window.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { readFileSync } = require('node:fs');
const { runInNewContext } = require('node:vm');

function fixture(callbacks = {}) {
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
      if (name === 'worldbook-preview') return require('../../dist/runtime/worldbook.cjs').select(input.book,input.text);
      if (name === 'qq-test') return {self:'companion'};
      if (name === 'role') return role;
      if (name === 'role-save') {
        opened = input.changes;
        return { meta: { overrides: {}, ...role.meta, ...input.changes.character, ...input.changes.proactive }, revision: 2 };
      }
      if (name === 'pet-size') { opened = input; role.effective.height = input.height; return {ok:true}; }
      if (name === 'role-groups') return { groups: [] };
      if (name === 'open-content') { opened = input; return {}; }
      throw Error(name);
    } },
    renderPlatformSettings(_, next) { model = next; },
  };
  const document = { getElementById: id => nodes.get(id) };
  runInNewContext(readFileSync('dist/runtime/platform-settings.js', 'utf8'), { window, document, structuredClone, clearTimeout, setTimeout });
  const settings = window.PlatformSettings;
  settings.connect({ runtime: () => running, status: () => {}, launch: () => {}, ...callbacks });
  return { role, ui, settings, running, nodes, window, model: () => model, opened: () => opened };
}

test('adult content changes offer a restart only for the saved running instance', async () => {
  const notices = [], restarts = [];
  const f = fixture({
    status: (...args) => notices.push(args),
    restartRole(id) {
      restarts.push(id);
      f.running.instanceId = 'second';
      f.role.meta.appearance = f.opened().character.appearance;
      f.role.platformRevision = 'after-restart';
    },
  });
  const requests = [];
  const settings = f.window.platform.settings;
  f.window.platform.settings = (name, input) => {
    if (name === 'role-save') requests.push(input);
    return settings(name, input);
  };
  const catalog = new Proxy({}, { get: (_, key) => key });
  f.window.settingsTranslate = selector => selector(catalog);
  f.ui.items.push({ kind: 'settings', scope: 'role', block: 'appearance' });
  f.role.capabilities.adult = true;
  f.role.schema.appearance = { adultMode: { type: 'boolean' } };
  f.role.meta.appearance = { adultMode: false };
  Object.assign(f.running, { version: '1', instanceId: 'first' });
  await f.settings.openRole('example', '1', 'assets');
  const toggle = () => f.model().controls.find(block => block.kind === 'grid').blocks[0];
  assert.equal(toggle().help(catalog), 'settings-adult-mode-hint');
  let firstAction;
  for (const enabled of [true, false]) {
    toggle().change(enabled);
    assert.equal(await f.model().save(), true);
    assert.equal(f.opened().character.appearance.adultMode, enabled);
    const [message, error, action] = notices.at(-1);
    assert.equal(message, 'settings-adult-mode-saved');
    assert.equal(error, false);
    assert.equal(action.label, 'settings-restart-role');
    if (enabled) {
      assert.deepEqual(restarts, []);
      firstAction = action;
      await action.onClick();
      assert.equal(toggle().value, true);
    }
  }
  assert.equal(requests[1].platformRevision, 'after-restart');
  await firstAction.onClick();
  assert.deepEqual(restarts, ['first']);
  await f.model().save();
  assert.equal(notices.at(-1)[0], 'settings-settings-saved-locally');
  f.running.version = '2';
  toggle().change(true);
  await f.model().save();
  assert.equal(notices.at(-1)[2], undefined);
  f.running.version = '1';
  f.window.platform.settings = async () => ({ error: 'save failed' });
  toggle().change(false);
  assert.equal(await f.model().save(), false);
  assert.deepEqual(notices.at(-1), ['save failed', true]);
  assert.equal(f.settings.hasUnsavedChanges(), true);
});

test('saving a new Bot connection guides the user to choose a character', async () => {
  const destinations = [];
  const f = fixture({ navigate: page => destinations.push(page) });
  const original = f.window.platform.settings;
  const platform = { schema: {}, revision: 1, connections: [] };
  f.window.platform.settings = async (name, input) => {
    if (name === 'platform') return platform;
    if (name === 'connection-save') {
      assert.equal(input.connection.type, 'qq');
      return { ...platform, connections: [{ ...input.connection, id: 'new-bot' }] };
    }
    return original(name, input);
  };
  await f.settings.openPlatform('connections');
  assert.equal(f.model().content.some(row => row.kind === 'callout'), false);
  await f.model().save();
  const guide = f.model().content.find(row => row.kind === 'callout');
  assert.equal(guide.blocks[0].text({ 'settings-bot-saved-guide': 'guide' }), 'guide');
  guide.blocks[1].run();
  assert.deepEqual(destinations, ['library']);
});

test('selecting a scanned connection fills the private recipient and respects manual edits', async () => {
  const f = fixture();
  f.role.meta.models.qq = { enabled: false, connectionId: null };
  f.role.meta.qq = { targetKind: 'private' };
  Object.assign(f.role.connections[0], { adapter:'qq-official', hasScanTarget:true });
  const original = f.window.platform.settings;
  let resolveScan;
  f.window.platform.settings = (name,input) => name === 'qq-scan-target'
    ? new Promise(resolve => { resolveScan = resolve; }) : original(name,input);
  await f.settings.openRole('example','1','models');
  const controls = f.model().controls;
  const [connection,enabled] = controls.find(row=>row.kind==='grid').blocks;
  connection.change('bot');
  assert.equal(enabled.value,true);
  const [target,scope] = controls.at(-4).blocks;
  resolveScan({targetId:'scanner'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(target.value,'scanner');
  scope.change('group');
  assert.equal(target.value,'');
  scope.change('private');
  target.change('manual');
  resolveScan({targetId:'late'});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(target.value,'manual');
  await f.model().save();
  assert.equal(f.opened().models.useScanner,false);
  assert.equal(f.opened().models.qq.targetId,'manual');
});

test('QQ discovery saves, checks identity and binds in one action without a confirmation dialog',async()=>{
  const f=fixture();
  f.role.connections[0].adapter='qq-official';
  f.role.meta.qq={adapter:'qq-official',targetKind:'group',targetId:''};
  const original=f.window.platform.settings;
  const commands=[];
  f.window.platform.settings=async(name,input)=>{
    commands.push(name);
    if(name==='qq-discover')return {id:'local',targetId:'detected'};
    if(name==='qq-discover-cancel')return {};
    if(name==='role-save')f.role.meta.qq=input.changes.models.qq;
    if(name==='qq-bind')return {};
    return original(name,input);
  };
  await f.settings.openRole('example','1','models');
  const controls=()=>f.model().controls;
  assert.deepEqual(Object.keys(controls().at(-4).blocks[1].options),['private','group']);
  await controls().at(-2).blocks[0].run();
  assert.equal(controls().at(-4).blocks[0].value,'detected');
  assert.equal(commands.includes('qq-bind'),false);
  await controls().at(-1).blocks[0].run();
  assert.equal(f.role.meta.qq.targetId,'detected');
  assert.deepEqual(commands.filter(name=>['role-save','qq-test','qq-bind','confirm'].includes(name)),['role-save','qq-test','qq-bind']);
});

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

test('QQ setup offers binding only for a nonempty recipient',async()=>{
  const f=fixture();
  await f.settings.openRole('example','1','models');
  const controls=f.model().controls;
  assert.equal(controls.find(row=>row.kind==='grid').blocks[0].value,'bot');
  const actions=controls.at(-1);
  assert.equal(actions.blocks.length,1);
  const player=controls.at(-4).blocks[0];
  player.change('other');assert.equal(actions.blocks.length,1);
  player.change('');assert.equal(actions.blocks.length,0);
});

test('personal worldbook example uses draft keywords and drops stale hits after edits',async()=>{
  const f=fixture();
  f.ui.items.push({kind:'settings',scope:'role',block:'worldbook'});
  const book=require('../../dist/runtime/worldbook.cjs').empty('example');
  book.entries.push({id:'park',title:'Park',content:'Example path',enabled:true,priority:0,always:false,keywords:['park']});
  f.role.worldbook={book};
  await f.settings.openRole('example','1','worldbook');
  const control=id=>f.model().controls.find(block=>block.id===id);
  const keywords=control('personal-worldbook-entries').blocks[0].blocks.find(field=>field.id==='wb-park-keywords');
  keywords.change('garden');
  control('try-personal-keyword').run();
  assert.equal(control('worldbook-preview-text').value,'garden');
  await control('collection-book-preview').run();
  const selection=control('collection-book-selection');
  assert.match(control('collection-book-context').text,/Example path/);
  assert.match(selection.blocks[0].format((_,params)=>params?.title || 'local'),/garden/);
  keywords.change('lake');
  assert.equal(selection.blocks.length,0);
  assert.equal(control('collection-book-context').text,'');
  const pending=control('collection-book-preview').run();
  control('worldbook-preview-text').change('lake');
  await pending;
  assert.equal(selection.blocks.length,0);
});

test('role reality controls save independently of the proactive schedule', async () => {
  const f = fixture();
  const proactive = require('../../dist/runtime/proactive-config.cjs');
  f.ui.items.push({kind:'settings', scope:'role', block:'proactive'});
  f.role.meta.proactive = proactive.defaults();
  f.role.proactiveSchema = proactive.schema;
  await f.settings.openRole('example', '1', 'persona');
  const input = id => f.model().controls.flatMap(row => row.blocks || []).find(row => row.id === 'reality-' + id);
  assert.equal(input('location').disabled, true);
  input('enabled').change(true);
  assert.equal(input('location').disabled, false);
  assert.equal(input('weather').disabled, true);
  input('location').change(true);
  assert.equal(input('weather').disabled, false);
  input('city').change('虚构港');
  input('weather').change(true);
  assert.equal(await f.model().save(), true);
  const saved = proactive.config(f.opened().proactive.proactive);
  assert.equal(saved.enabled, false);
  assert.deepEqual(saved.reality, { enabled: true, location: true, city: '虚构港', weather: true, important: false, care: false });
  assert.equal(input('city').value, '虚构港');
});

test('proactive schedule responds to draft quiet hours and invalid intervals without a model call',async()=>{
  const f=fixture();
  f.ui.items.push({kind:'settings',scope:'role',block:'proactive'});
  f.role.meta.proactive={messagingEnabled:true,followupEnabled:true,checkInEnabled:false,careEnabled:true,maxOutputTokens:300,channel:'qq',quietStart:22,quietEnd:8,maxUnanswered:2,minHours:2,maxHours:4};
  f.role.proactiveSchema=Object.fromEntries(Object.entries(f.role.meta.proactive).map(([key,value])=>[key,{type:typeof value}]));
  await f.settings.openRole('example','1','persona');
  const input=id=>f.model().controls.flatMap(row=>row.blocks||[]).find(row=>row.id==='proactive-'+id);
  const plan=()=>f.model().controls.find(block=>block.id==='proactive-plan').format((key,data)=>key(new Proxy({}, {get:(_,name)=>name}))+(data?.channel||''));
  assert.match(plan(),/planQQ/);
  input('quietEnd').change(22);
  assert.match(plan(),/quiet/);
  input('quietEnd').change(8);
  input('minHours').change(5);
  assert.match(plan(),/invalid/);
  input('minHours').change(2);
  input('careEnabled').change(false);
  assert.equal(input('minHours').disabled,true);
  assert.match(plan(),/care-paused/);
  input('channel').change('desktop');
  assert.match(plan(),/followup-only/);
  input('checkInEnabled').change(true);
  assert.match(plan(),/both-followups/);
  input('followupEnabled').change(false);
  assert.match(plan(),/check-in-only/);
  input('messagingEnabled').change(false);
  assert.equal(input('careEnabled').disabled,true);
  assert.match(plan(),/off/);
});

test('the resize shortcut previews without saving and commits the chosen scope for this exact character', async () => {
  const f = fixture();
  Object.assign(f.role, {groupId:'first',profileId:'p',revision:'r',platformRevision:'v'});
  await f.settings.openRole('example','1','pet-size');
  assert.equal(f.settings.currentSection(), 'desktop');
  const size = f.model().petSize;
  assert.equal(size.open, true);
  assert.equal(size.grouped, true);
  assert.equal(size.height, 420);
  assert.equal(f.opened(), undefined);
  await size.save(510,'collection');
  assert.deepEqual({...f.opened()}, {characterId:'example',version:'1',profileId:'p',revision:'r',platformRevision:'v',uiRevision:1,groupId:'first',height:510,scope:'collection'});
  assert.equal(f.model().petSize.open, false);
  assert.equal(f.model().petSize.height, 510);
  f.role.groupId='ungrouped';
  await f.settings.openRole('example','1','desktop');
  assert.equal(f.model().petSize.grouped,false);
});

test('applying a saved height preserves the running pose and releases the managed write guard after errors', async () => {
  const { createSettings } = require('../../dist/runtime/role-settings.cjs');
  const live = {state:{settings:{pose:'sitting',height:360}},lastAppliedConfig:{settings:{height:360}}};
  const { applyManagedConfig } = createSettings({live,setSettings(patch){
    assert.equal(live.applyingManagedSettings,true);
    if (patch.height===600) return {error:'no space'};
    Object.assign(live.state.settings,patch);
  }});
  const apply = height => applyManagedConfig({settings:{pose:'standing',height}},live.lastAppliedConfig,{sizeOnly:true});
  await apply(410);
  assert.deepEqual(live.state.settings,{pose:'sitting',height:410});
  assert.equal(live.lastAppliedConfig.settings.height,410);
  await assert.rejects(apply(600),/no space/);
  assert.equal(live.applyingManagedSettings,false);
  assert.equal(live.lastAppliedConfig.settings.height,410);
});

test('independent behavior changes leave relationship text in the draft', async () => {
  const f = fixture();
  f.role.schema.behavior.careMode = { type: 'select', options: { light: 'Light', standard: 'Standard' } };
  f.role.meta.behavior.careMode = 'light';
  await f.settings.openRole('example', '1', 'persona');
  const fields = f.model().controls.flatMap(row => row.blocks ?? []);
  fields.find(field => field.id === 'address').change('Draft');
  await fields.find(field => field.id === 'careMode').change('standard');
  assert.equal(f.opened().behavior.careMode, 'standard');
  assert.equal(f.opened().character, undefined);
  assert.equal(f.settings.hasUnsavedChanges(), true);
  await f.model().save();
  assert.equal(f.opened().behavior, undefined);
  assert.equal(f.opened().character.character.address, 'Draft');
});

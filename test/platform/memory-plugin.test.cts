const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {PluginHost}=require('../../dist/runtime/platform/plugin-host.cjs');
const {Companion}=require('../fixtures/companion.cts');
const Events=require('../../dist/runtime/important-events.cjs');
const safe={isEncryptionAvailable:()=>false};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function directory(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-memory-plugin-'));t.after(()=>{const resolved=fs.realpathSync(dir);assert.equal(path.dirname(resolved).toLowerCase(),fs.realpathSync(os.tmpdir()).toLowerCase());assert.ok(path.basename(resolved).startsWith('bunji-memory-plugin-'));fs.rmSync(resolved,{recursive:true,force:true});});return dir;}
async function fixture(t){
  let data={plugins:{}},revision=0;const repo={core:()=>({data:structuredClone(data),revision}),writeCore(next,expected){assert.equal(expected,revision);data=structuredClone(next);return ++revision;}};
  const host=new PluginHost({repository:repo,plugins:[require('../../dist/runtime/plugins/memory.cjs'),require('../../dist/runtime/plugins/reminders.cjs')]});await host.ready;
  const dir=directory(t),sent=[],c=new Companion({root:dir,safe,getMemory:()=>host.get('character.memory','memory'),getReminders:()=>host.get('character.reminders','reminders'),deliver:async item=>{sent.push(item);return {status:'presented'};}});
  t.after(async()=>{c.stop();await c.drain();await host.dispose();});
  const command=(name,input={})=>c.command(name,{...input,memoryOwner:c.summary().memoryOwner,reminderOwner:c.summary().reminderOwner});
  return {host,c,dir,sent,command,toggle:enabled=>host.toggle('business.memory',enabled,repo.core().revision)};
}
function extraction(t,f){
  const result=deferred(),started=deferred(),original=f.c.moodRoutes.extract;let signal;
  f.c.moodRoutes.extract=(_config,_key,_rows,s)=>{signal=s;started.resolve();return result.promise;};t.after(()=>{f.c.moodRoutes.extract=original;});
  f.c.change(d=>{Object.assign(d.routes.memory,{enabled:true,baseUrl:'https://example.test',model:'journal'});d.automaticMemory=true;d.pending=[{id:'source',text:'我喜欢温水',time:Date.now()}];});
  f.c.change(data=>{data.memoryConsent=f.c.memoryTarget();});
  return {result,started,signal:()=>signal};
}
function previewInput(c,query='推荐饮料'){const v=c.view();return {query,memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,revision:v.revision};}
test('standalone compatibility runtime also requires its explicit preview owner',async t=>{
  const c=new Companion({root:directory(t),safe});t.after(async()=>{c.stop();await c.drain();});const input=previewInput(c);
  await assert.rejects(c.command('memory:preview',{...input,memoryOwner:undefined}),/入口已改变/);
  assert.deepEqual((await c.command('memory:preview',input)).items,[]);
});
test('read-only preview uses production recall and checks owner context revision without requesting models or mutating files',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'用户不能喝牛乳'});
  const before=structuredClone(f.c.store.data),bytes=fs.readFileSync(f.c.store.file),revision=f.c.store.revision,input=previewInput(f.c);
  const result=await f.c.command('memory:preview',input);assert.deepEqual(result.items.map(m=>m.id),f.c.memories(input.query).map(m=>m.id));assert.equal(result.revision,revision);assert.deepEqual(f.c.store.data,before);assert.deepEqual(fs.readFileSync(f.c.store.file),bytes);assert.equal(f.c.store.revision,revision);assert.deepEqual(f.c.store.data.usage,{});
  await assert.rejects(f.c.command('memory:preview',{...input,revision:revision-1}),/已改变/);
  await assert.rejects(f.c.command('memory:preview',{...input,memoryOwner:'old'}),/入口已改变/);
  const other=new Companion({root:directory(t),safe,getMemory:()=>f.host.get('character.memory','memory')});t.after(async()=>{other.stop();await other.drain();});
  await other.command('memory:save',{text:'乙的资料',memoryOwner:other.summary().memoryOwner});assert.equal(other.store.revision,revision);
  await assert.rejects(other.command('memory:preview',input),/角色已改变/);
  for(const query of ['',42,'x'.repeat(2001)])await assert.rejects(f.c.command('memory:preview',{...input,query}),/最多2000字/);
});
for(const transition of ['edit','forget','disable','stop'])test('late preview is rejected after '+transition+' and cannot restore a stale result',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'用户不能喝牛奶'});const input=previewInput(f.c),id=f.c.store.data.memories[0].id,done=deferred(),original=f.c.store.explain.bind(f.c.store),captured=original(input.query);
  f.c.store.explain=()=>done.promise;
  const task=f.c.command('memory:preview',input),rejected=assert.rejects(task,/已改变|停用/);let closing;
  if(transition==='edit')await f.command('memory:save',{id,text:'用户喜欢温水'});
  if(transition==='forget')await f.command('memory:delete',{id});
  if(transition==='disable')closing=f.toggle(false);
  if(transition==='stop')f.c.stop();
  const before=structuredClone(f.c.store.data);done.resolve(captured);await rejected;if(closing)await closing;
  assert.deepEqual(f.c.store.data,before);assert.equal(f.c.pendingJobs.size,0);
  if(transition==='disable'){await f.toggle(true);await assert.rejects(f.c.command('memory:preview',input),/入口已改变/);}
  if(['edit','forget'].includes(transition)){f.c.store.explain=original;const current=await f.c.command('memory:preview',previewInput(f.c,'牛奶'));assert.equal(current.items.some(m=>m.id===id&&m.text==='用户不能喝牛奶'),false);}
});
test('memory plugin owns save recall edit pin forget; disable preserves old data and rejects stale forms',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'我喜欢喝温水'});let m=f.c.store.data.memories[0];
  assert.equal(f.c.memories('温水')[0].id,m.id);await f.command('memory:save',{id:m.id,text:'我喜欢喝热茶',pinned:false});m=f.c.store.data.memories[0];assert.equal(m.pinned,false);
  const old=f.c.summary().memoryOwner,before=structuredClone(f.c.store.data);await f.toggle(false);
  assert.equal(f.c.summary().memoryEnabled,false);assert.deepEqual(f.c.memories('热茶'),[]);assert.deepEqual(f.c.store.data,before);
  await assert.rejects(f.command('memory:save',{text:'拒绝写入'}),/停用/);await assert.rejects(f.c.extract('拒绝提取'),/停用/);
  await f.toggle(true);assert.notEqual(f.c.summary().memoryOwner,old);assert.equal(f.c.memories('热茶')[0].id,m.id);
  await assert.rejects(f.c.command('memory:delete',{id:m.id,memoryOwner:old}),/入口已改变/);
  await f.command('memory:delete',{id:m.id});
  assert.equal(f.c.store.data.memories.length,0);
  assert.deepEqual(f.c.store.data.deletedIds,[m.id]);
  await f.command('memory:save',{text:'我喜欢喝热茶'});
  const reopened=new Companion({root:f.dir,safe});
  assert.equal(reopened.store.data.memories[0].text,'我喜欢喝热茶');
  assert.notEqual(reopened.store.data.memories[0].id,m.id);
  assert.deepEqual(reopened.store.data.deletedIds,[m.id]);
  reopened.stop();await reopened.drain();
});
test('disable aborts and drains a noncooperative extraction without late memory events pause usage or pending writes',async t=>{
  const f=await fixture(t),mock=extraction(t,f),work=f.c.extract();await mock.started.promise;const before=structuredClone(f.c.store.data);let closed=false;
  const stop=f.toggle(false).then(()=>closed=true);await new Promise(r=>setImmediate(r));assert.equal(mock.signal().aborted,true);assert.equal(closed,false);
  mock.result.resolve([{sourceId:'source',text:'迟到记忆',event:{title:'迟到事件',when:'2036-11-09T14:00'}}]);await assert.rejects(work,/取消/);await stop;
  assert.deepEqual(f.c.store.data,before);assert.equal(f.c.pendingJobs.size,0);await f.toggle(true);assert.deepEqual(f.c.store.data.pending,before.pending);
});
test('forget during extraction invalidates late results and does not pause or consume pending messages',async t=>{
  const f=await fixture(t);await f.command('memory:save',{text:'我喜欢温水'});const id=f.c.store.data.memories[0].id,mock=extraction(t,f),work=f.c.extract();await mock.started.promise;
  await f.command('memory:delete',{id});const before=structuredClone(f.c.store.data);mock.result.resolve([{sourceId:'source',text:'我喜欢温水'}]);await assert.rejects(work,/取消/);assert.deepEqual(f.c.store.data,before);
});
test('role shutdown drains memory extraction without writing to its stopped profile',async t=>{
  const f=await fixture(t),mock=extraction(t,f),work=f.c.extract();await mock.started.promise;const before=structuredClone(f.c.store.data);f.c.stop();let drained=false;const drain=f.c.drain().then(()=>drained=true);await new Promise(r=>setImmediate(r));assert.equal(drained,false);
  mock.result.resolve([]);await assert.rejects(work,/取消/);await drain;assert.deepEqual(f.c.store.data,before);
});
test('memory model probes are owned and drained independently of character memory writes',async t=>{
  const f=await fixture(t),done=deferred();let signal;const provider=f.host.get('character.memory','memory'),before=structuredClone(f.c.store.data);
  const probe=provider.probe(s=>{signal=s;return done.promise;});let closed=false;const stop=f.toggle(false).then(()=>closed=true);await new Promise(r=>setImmediate(r));assert.equal(signal.aborted,true);assert.equal(closed,false);
  done.resolve('late probe');await assert.rejects(probe,/取消/);await stop;assert.deepEqual(f.c.store.data,before);assert.equal(provider.view().pending,0);
});
test('disabled memory leaves independent chat presentation and confirmed reminders operational',async t=>{
  const f=await fixture(t);await f.command('event:save',{title:'独立提醒',when:'2026-11-09T14:00',enabled:true,generate:false});await f.toggle(false);
  assert.equal(await f.c.job('dialogue',async()=>'独立对话'),'独立对话');assert.equal(await f.c.job('presentation',async()=>'独立表现'),'独立表现');
  const pending=structuredClone(f.c.store.data.pending);f.c.afterChat({id:'new',text:'不收集此轮',time:Date.now()},{text:'回复'});assert.deepEqual(f.c.store.data.pending,pending);assert.ok(f.c.store.data.proactive.lastChat);
  await f.c.tick(Events.parse('2026-11-09T14:00'));assert.equal(f.sent[0].text,'备忘：独立提醒');
});
test('one provider separates synthetic profiles and failed persistence preserves existing memory',async t=>{
  const f=await fixture(t),other=new Companion({root:directory(t),safe,getMemory:()=>f.host.get('character.memory','memory')});t.after(async()=>{other.stop();await other.drain();});
  await f.command('memory:save',{text:'甲的资料'});await other.command('memory:save',{text:'乙的资料',memoryOwner:other.summary().memoryOwner});assert.equal(f.c.store.data.memories[0].text,'甲的资料');assert.equal(other.store.data.memories[0].text,'乙的资料');
  const before=structuredClone(f.c.store.data),change=f.c.store.change;f.c.store.change=()=>{throw Error('模拟写入失败');};try{await assert.rejects(f.command('memory:delete',{id:before.memories[0].id}),/写入失败/);assert.deepEqual(f.c.store.data,before);}finally{f.c.store.change=change;}
  await f.toggle(false);assert.deepEqual(other.memories('资料'),[]);await f.toggle(true);assert.equal(other.memories('乙的资料')[0].text,'乙的资料');
});

test('production sessions require consent for the exact service and support local undo', async t => {
  const { c, command } = await fixture(t);
  const session = { id: 'home', timelineId: 'default', timelineOrder: null, createdAt: 1, memoryPolicy: 'timeline' };
  c.memorySession = () => session;
  c.change(data => {
    data.onlineChat = true;
    Object.assign(data.routes.memory, { enabled: true, baseUrl: 'https://example.test', model: 'journal' });
  });
  await assert.rejects(c.extract('你好'), /允许在线整理/);
  await command('memory:settings', { allowOnline: true });
  assert.equal(c.view().memoryOnline, true);
  c.change(data => { data.routes.memory.model = 'second'; });
  assert.equal(c.view().memoryOnline, false);
  await assert.rejects(c.extract('你好'), /允许在线整理/);
  const prepared = c.localMemory({ id: 'user', time: 10, text: '记住：我们一起看过雪' }, session);
  assert.equal(c.store.data.memories.length, 0);
  prepared.commit();
  const { id } = c.memoryNotice();
  assert.equal(c.store.data.memories[0].kind, 'experience');
  session.memoryPolicy = 'isolated';
  assert.deepEqual((await command('memory:preview', previewInput(c, '看过雪'))).items, []);
  assert.equal(c.memoryNotice(), undefined);
  session.memoryPolicy = 'timeline';
  await command('memory:undo', { id });
  assert.deepEqual(c.store.data.memories, []);
  assert.deepEqual(c.store.data.deletedIds, [id]);
});

test('memory:retry rejects reentrancy and stale snapshots, drops late model-switch results, and applies after normal usage revision', async t => {
  const f = await fixture(t);
  const sessionA = { id: 'sA', timelineId: 't1', timelineOrder: 1, createdAt: 1, memoryPolicy: 'timeline' };
  f.c.memorySession = () => sessionA;
  const mock = extraction(t, f);
  const frozen = f.c.view();
  await assert.rejects(
    f.command('memory:retry', { memoryContext: frozen.memoryContext, revision: frozen.revision - 1 }),
    /已改变/,
  );

  // In-flight extraction: concurrent memory:retry is refused without pausing or starting another job.
  const first = f.c.extract();
  await mock.started.promise;
  await assert.rejects(f.command('memory:retry'), /正在进行/);
  assert.equal(f.c.store.data.memoryPaused, false);
  // Concurrent afterChat adding a new row must not start a second request or lose the new row.
  const originA = { sessionId: 'sA', timelineId: 't1', timelineOrder: 1, startedAt: 1 };
  f.c.change(d => {
    for (let i = 0; i < 6; i++) d.pending.push({ id: 'extra' + i, text: '新消息' + i, time: Date.now() + i, origin: originA });
  });
  const revBeforeUsage = f.c.store.revision;
  f.c.afterChat({ id: 'extra6', text: '在途新增', time: Date.now() + 9, origin: originA }, { id: 'r', text: '嗯' });
  mock.result.resolve([{ sourceId: 'source', text: '我喜欢温水' }]);
  await first;
  // Normal runJob usage write bumped revision, yet extraction still succeeded and did not touch concurrent rows.
  assert.ok(f.c.store.revision > revBeforeUsage);
  assert.equal(f.c.store.data.memories.some(m => m.text === '我喜欢温水'), true);
  assert.ok(f.c.store.data.pending.some(r => r.id === 'extra6'));

  // Model switch while extraction is in flight discards late result even after re-consenting to the new model.
  const late = deferred(), lateStarted = deferred();
  f.c.moodRoutes.extract = (_cfg, _key, _rows) => { lateStarted.resolve(); return late.promise; };
  f.c.change(d => { d.pending = [{ id: 'm-old', text: '旧模型消息', time: Date.now(), origin: originA }]; });
  const lateTask = f.c.extract();
  await lateStarted.promise;
  f.c.change(d => { d.routes.memory.model = 'new-model'; });
  f.c.change(d => { d.memoryConsent = f.c.memoryTarget(); });
  late.resolve([{ sourceId: 'm-old', text: '不应落库的旧模型结果' }]);
  await lateTask;
  assert.equal(f.c.store.data.memories.some(m => m.text === '不应落库的旧模型结果'), false);
  assert.equal(f.c.store.data.pending.some(r => r.id === 'm-old'), true);
});

test('companion panel retry button shows batch mode, count, busy/auth disabled states and freezes confirm snapshot', async _t => {
  const vm = require('node:vm');
  const { createRecallLabelTranslator } = await import('../../src/renderer/shared/companion-text.ts');
  const { createI18n } = require('../flat-i18n-helper.cts');
  const i18n = await createI18n(['companion', 'companionRecall']);
  await i18n.changeLanguage('zh-CN');
  const item = (): Record<string, any> => ({ value: '', checked: false, disabled: false, hidden: false, dataset: {}, textContent: '', attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; }, removeAttribute(k) { delete this.attributes[k]; }, querySelectorAll() { return []; }, addEventListener() {}, contains() { return false; }, closest() { return null; }, reset() {}, scrollIntoView() {} });
  const route = role => { const form = item(), nodes = Object.fromEntries(['.route-probe-status', '.route-results', '.route-model-picker', '.route-models', '.route-test', '.route-cancel', '.route-clear', '.route-state'].map(k => [k, item()])); form.dataset.role = role; form.elements = Object.fromEntries(['provider', 'baseUrl', 'model', 'apiKey', 'enabled', 'appearanceEnabled', 'maxOutputTokens', 'timeoutSeconds'].map(k => [k, item()])); form.querySelector = k => nodes[k]; return form; };
  const presentation = route('presentation'), memoryRoute = route('memory'), previewForm = item(), previewStatus = item(), submit = item();
  previewForm.elements = { query: item() }; previewForm.querySelector = () => submit;
  const preview = item(); preview.querySelector = k => k === 'form' ? previewForm : previewStatus;
  const memoryForm = item(); memoryForm.elements = { text: item() };
  const eventForm = item(); eventForm.elements = Object.fromEntries(['id', 'title', 'when', 'advanceHours', 'remindMinutes', 'channel', 'annual', 'generate', 'enabled'].map(k => [k, item()]));
  const search = item(), filter = item(); filter.value = 'all';
  const memoryAuto = item(), memorySummary = item(), memoryRetry = Object.assign(item(), { id: 'memory-retry' }), memoryCancel = item(), eventStatus = item(), memoryStatus = item(), mainStatus = item(), usage = item();
  const routes = item(), memoryRoutes = item(); routes.querySelectorAll = () => [presentation]; memoryRoutes.querySelectorAll = () => [memoryRoute]; routes.querySelector = () => null;
  const memoryHost = item();
  const memoryControls = [memoryRetry, memoryCancel, memoryAuto, search, filter];
  const memoryMap = { '#memory-notices': item(), '#memory-online': item(), '#memory-target': item(), '#memory-use': item(), '#memory-preview': preview, '#memory-search': search, '#memory-filter': filter, '#memory-routes': memoryRoutes, '#memory-add': memoryForm, '#memory-auto': memoryAuto, '#memory-summary-status': memorySummary, '#memory-retry': memoryRetry, '#memory-cancel': memoryCancel, '.section-operation-status': memoryStatus };
  memoryHost.querySelector = k => memoryMap[k] || null;
  memoryHost.querySelectorAll = () => memoryControls;
  const host = item(); host.querySelector = k => ({ '#companion-status': mainStatus, '#companion-routes': routes, '#companion-usage': usage })[k] || null;
  const eventHost = item(); eventHost.querySelector = k => ({ '#event-add': eventForm, '.section-operation-status': eventStatus })[k] || null;
  const document = { activeElement: null, getElementById: id => ({ 'companion-options': host, 'memory-options': memoryHost, 'event-options': eventHost, 'presentation-model-options': presentation, 'memory-model-options': memoryRoute })[id] };

  let snapshot = { memoryOwner: 'owner-1', memoryContext: 'ctx-1', revision: 7, memoryEnabled: true, memoryOnline: true, onlineChat: true, remindersEnabled: true, memoryPaused: false, pendingCount: 0, automaticMemory: true, usage: { dialogue: null, presentation: null, memory: null }, busy: [], routes: { presentation: { hasKey: false }, memory: { enabled: true, model: 'm', baseUrl: 'https://example.test', hasKey: false } }, memoryItems: [], eventItems: [], occurrences: {} };
  const calls = [];
  let onConfirm: (msg: string) => Promise<boolean> = async () => false;
  const api = {
    companion: async (cmd, input) => { calls.push({ cmd, input }); return snapshot; },
    get: async () => ({ settings: {} }),
    onUpdate() {},
    confirm: msg => onConfirm(msg),
  };
  const window = { desket: api, desketI18n: i18n, companionTranslate: (sel, vals) => i18n.t(sel, vals), companionRecallLabel: createRecallLabelTranslator(sel => i18n.t(sel)), renderCompanionRecords: { preview() {}, memories() {}, events() {} }, renderWindowOptions() {}, attachPromptEditor: () => ({ input: item(), set() {} }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../dist/runtime/companion-panel.js'), 'utf8'), { window, document, queueMicrotask });
  await new Promise(r => setImmediate(r));
  const openRefresh = async () => { memoryHost.open = true; memoryHost.ontoggle(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); };

  // 0 pending -> hidden.
  await openRefresh();
  assert.equal(memoryRetry.hidden, true);
  assert.equal(memoryRetry.disabled, true);

  // 3 pending, unpaused, online -> visible, '整理一批', count shown in status without trailing period.
  snapshot = { ...snapshot, pendingCount: 3 };
  await openRefresh();
  assert.equal(memoryRetry.hidden, false);
  assert.equal(memoryRetry.disabled, false);
  assert.equal(memoryRetry.textContent, '整理一批');
  assert.match(memorySummary.textContent, /3/);
  assert.equal(memorySummary.textContent.endsWith('。'), false);

  // Busy -> still visible and disabled (not overwritten by paint loop).
  snapshot = { ...snapshot, busy: ['memory'] };
  await openRefresh();
  assert.equal(memoryRetry.hidden, false);
  assert.equal(memoryRetry.disabled, true);

  // Not consented -> disabled.
  snapshot = { ...snapshot, busy: [], memoryOnline: false };
  await openRefresh();
  assert.equal(memoryRetry.disabled, true);

  // Plugin disabled -> disabled.
  snapshot = { ...snapshot, memoryOnline: true, memoryEnabled: false };
  await openRefresh();
  assert.equal(memoryRetry.disabled, true);

  // Cancel confirm -> zero memory:retry requests.
  snapshot = { ...snapshot, memoryEnabled: true, memoryOnline: true, memoryPaused: false, pendingCount: 3, revision: 10 };
  await openRefresh();
  calls.length = 0;
  let confirmPrompt = '';
  onConfirm = async msg => { confirmPrompt = msg; return false; };
  await memoryRetry.onclick();
  assert.match(confirmPrompt, /六条|6/);
  assert.match(confirmPrompt, /费用|计费/);
  assert.equal(calls.some(c => c.cmd === 'memory:retry'), false);

  // Role/revision changes during confirm -> sends frozen snapshot verbatim, ignores double click.
  let resolveConfirm;
  let confirmCount = 0;
  onConfirm = () => { confirmCount++; return new Promise(r => resolveConfirm = r); };
  const firstClick = memoryRetry.onclick();
  const secondClick = memoryRetry.onclick();
  assert.equal(confirmCount, 1);
  snapshot = { ...snapshot, memoryOwner: 'owner-2', memoryContext: 'ctx-2', revision: 99 };
  await openRefresh();
  calls.length = 0;
  resolveConfirm(true);
  await Promise.all([firstClick, secondClick]);
  const retryCall = calls.find(c => c.cmd === 'memory:retry');
  assert.ok(retryCall);
  assert.equal(retryCall.input.memoryOwner, 'owner-1');
  assert.equal(retryCall.input.memoryContext, 'ctx-1');
  assert.equal(retryCall.input.revision, 10);
});

test('MEM-03: companion panel distinguishes issue state, discards only frozen issue batch without model call', async _t => {
  const vm = require('node:vm');
  const { createRecallLabelTranslator } = await import('../../src/renderer/shared/companion-text.ts');
  const { createI18n } = require('../flat-i18n-helper.cts');
  const i18n = await createI18n(['companion', 'companionRecall']);
  await i18n.changeLanguage('zh-CN');
  const item = (): Record<string, any> => ({ value: '', checked: false, disabled: false, hidden: false, dataset: {}, textContent: '', attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; }, removeAttribute(k) { delete this.attributes[k]; }, querySelectorAll() { return []; }, addEventListener() {}, contains() { return false; }, closest() { return null; }, reset() {}, scrollIntoView() {} });
  const route = role => { const form = item(), nodes = Object.fromEntries(['.route-probe-status', '.route-results', '.route-model-picker', '.route-models', '.route-test', '.route-cancel', '.route-clear', '.route-state'].map(k => [k, item()])); form.dataset.role = role; form.elements = Object.fromEntries(['provider', 'baseUrl', 'model', 'apiKey', 'enabled', 'appearanceEnabled', 'maxOutputTokens', 'timeoutSeconds'].map(k => [k, item()])); form.querySelector = k => nodes[k]; return form; };
  const presentation = route('presentation'), memoryRoute = route('memory'), previewForm = item(), previewStatus = item(), submit = item();
  previewForm.elements = { query: item() }; previewForm.querySelector = () => submit;
  const preview = item(); preview.querySelector = k => k === 'form' ? previewForm : previewStatus;
  const memoryForm = item(); memoryForm.elements = { text: item() };
  const eventForm = item(); eventForm.elements = Object.fromEntries(['id', 'title', 'when', 'advanceHours', 'remindMinutes', 'channel', 'annual', 'generate', 'enabled'].map(k => [k, item()]));
  const search = item(), filter = item(); filter.value = 'all';
  const memoryAuto = item(), memorySummary = item(), memoryRetry = Object.assign(item(), { id: 'memory-retry' }), memoryDiscard = Object.assign(item(), { id: 'memory-discard-issues' }), memoryCancel = item(), eventStatus = item(), memoryStatus = item(), mainStatus = item(), usage = item();
  const routes = item(), memoryRoutes = item(); routes.querySelectorAll = () => [presentation]; memoryRoutes.querySelectorAll = () => [memoryRoute]; routes.querySelector = () => null;
  const memoryHost = item();
  const memoryControls = [memoryRetry, memoryDiscard, memoryCancel, memoryAuto, search, filter];
  const memoryMap = { '#memory-notices': item(), '#memory-online': item(), '#memory-target': item(), '#memory-use': item(), '#memory-preview': preview, '#memory-search': search, '#memory-filter': filter, '#memory-routes': memoryRoutes, '#memory-add': memoryForm, '#memory-auto': memoryAuto, '#memory-summary-status': memorySummary, '#memory-retry': memoryRetry, '#memory-discard-issues': memoryDiscard, '#memory-cancel': memoryCancel, '.section-operation-status': memoryStatus };
  memoryHost.querySelector = k => memoryMap[k] || null;
  memoryHost.querySelectorAll = () => memoryControls;
  const host = item(); host.querySelector = k => ({ '#companion-status': mainStatus, '#companion-routes': routes, '#companion-usage': usage })[k] || null;
  const eventHost = item(); eventHost.querySelector = k => ({ '#event-add': eventForm, '.section-operation-status': eventStatus })[k] || null;
  const document = { activeElement: null, getElementById: id => ({ 'companion-options': host, 'memory-options': memoryHost, 'event-options': eventHost, 'presentation-model-options': presentation, 'memory-model-options': memoryRoute })[id] };

  let snapshot: any = {
    memoryOwner: 'owner-1', memoryContext: 'ctx-1', revision: 12,
    memoryEnabled: true, memoryOnline: false, onlineChat: true, remindersEnabled: true,
    memoryPaused: false, pendingCount: 4, normalPendingCount: 2, issueCount: 2,
    issueReasons: ['invalid-source'],
    issueBatch: { count: 2, reasons: ['invalid-source'], snapshotHash: 'hash-a' },
    automaticMemory: true, usage: { dialogue: null, presentation: null, memory: null },
    busy: [], routes: { presentation: { hasKey: false }, memory: { enabled: true, model: 'm', baseUrl: 'https://example.test', hasKey: false } },
    memoryItems: [], eventItems: [], occurrences: {},
  };
  const calls: any[] = [];
  let onConfirm: (msg: string) => Promise<boolean> = async () => false;
  const api = {
    companion: async (cmd, input) => { calls.push({ cmd, input }); return snapshot; },
    get: async () => ({ settings: {} }),
    onUpdate() {},
    confirm: msg => onConfirm(msg),
  };
  const window = { desket: api, desketI18n: i18n, companionTranslate: (sel, vals) => i18n.t(sel, vals), companionRecallLabel: createRecallLabelTranslator(sel => i18n.t(sel)), renderCompanionRecords: { preview() {}, memories() {}, events() {} }, renderWindowOptions() {}, attachPromptEditor: () => ({ input: item(), set() {} }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../dist/runtime/companion-panel.js'), 'utf8'), { window, document, queueMicrotask });
  await new Promise(r => setImmediate(r));
  const openRefresh = async () => { memoryHost.open = true; memoryHost.ontoggle(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)); };

  await openRefresh();
  assert.equal(memoryRetry.hidden, false);
  assert.equal(memoryRetry.textContent, '重试异常消息');
  assert.equal(memoryRetry.disabled, true);
  assert.equal(memoryDiscard.hidden, false);
  assert.equal(memoryDiscard.disabled, false);
  assert.match(memorySummary.textContent, /2 条消息未能核对来源/);
  assert.equal(memorySummary.textContent.endsWith('。'), false);

  // Cancel confirm -> zero discard call.
  calls.length = 0;
  let confirmText = '';
  onConfirm = async msg => { confirmText = msg; return false; };
  await memoryDiscard.onclick();
  assert.match(confirmText, /2/);
  assert.match(confirmText, /不会删除聊天|不删除聊天/);
  assert.equal(calls.some(c => c.cmd === 'memory:discard-issues'), false);

  // Confirm with view mutation in flight -> sends frozen snapshot hash verbatim.
  let resolveConfirm: (v: boolean) => void = () => {};
  onConfirm = () => new Promise(r => { resolveConfirm = r; });
  const click = memoryDiscard.onclick();
  snapshot = { ...snapshot, revision: 99, issueBatch: { count: 1, reasons: ['invalid-quote'], snapshotHash: 'hash-b' } };
  await openRefresh();
  calls.length = 0;
  resolveConfirm(true);
  await click;
  const discardCall = calls.find(c => c.cmd === 'memory:discard-issues');
  assert.ok(discardCall);
  assert.deepEqual({ ...discardCall.input }, { memoryOwner: 'owner-1', memoryContext: 'ctx-1', revision: 12, snapshotHash: 'hash-a' });
});

test('MEM-05: companion panel shows waiting refs, uncollected count with manual hint, and enables retry/discard when pending is empty', async _t => {
  const vm = require('node:vm');
  const { createRecallLabelTranslator } = await import('../../src/renderer/shared/companion-text.ts');
  const { createI18n } = require('../flat-i18n-helper.cts');
  const i18n = await createI18n(['companion', 'companionRecall']);
  await i18n.changeLanguage('zh-CN');
  const item = (): Record<string, any> => ({ value: '', checked: false, disabled: false, hidden: false, dataset: {}, textContent: '', attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; }, removeAttribute(k) { delete this.attributes[k]; }, querySelectorAll() { return []; }, addEventListener() {}, contains() { return false; }, closest() { return null; }, reset() {}, scrollIntoView() {} });
  const route = role => { const form = item(), nodes = Object.fromEntries(['.route-probe-status', '.route-results', '.route-model-picker', '.route-models', '.route-test', '.route-cancel', '.route-clear', '.route-state'].map(k => [k, item()])); form.dataset.role = role; form.elements = Object.fromEntries(['provider', 'baseUrl', 'model', 'apiKey', 'enabled', 'appearanceEnabled', 'maxOutputTokens', 'timeoutSeconds'].map(k => [k, item()])); form.querySelector = k => nodes[k]; return form; };
  const presentation = route('presentation'), memoryRoute = route('memory'), previewForm = item(), previewStatus = item(), submit = item();
  previewForm.elements = { query: item() }; previewForm.querySelector = () => submit;
  const preview = item(); preview.querySelector = k => k === 'form' ? previewForm : previewStatus;
  const memoryForm = item(); memoryForm.elements = { text: item() };
  const eventForm = item(); eventForm.elements = Object.fromEntries(['id', 'title', 'when', 'advanceHours', 'remindMinutes', 'channel', 'annual', 'generate', 'enabled'].map(k => [k, item()]));
  const search = item(), filter = item(); filter.value = 'all';
  const memoryAuto = item(), memorySummary = item(), memoryRetry = Object.assign(item(), { id: 'memory-retry' }), memoryDiscard = Object.assign(item(), { id: 'memory-discard-issues' }), memoryCancel = item(), eventStatus = item(), memoryStatus = item(), mainStatus = item(), usage = item();
  const routes = item(), memoryRoutes = item(); routes.querySelectorAll = () => [presentation]; memoryRoutes.querySelectorAll = () => [memoryRoute]; routes.querySelector = () => null;
  const memoryHost = item();
  const memoryControls = [memoryRetry, memoryDiscard, memoryCancel, memoryAuto, search, filter];
  const memoryMap = { '#memory-notices': item(), '#memory-online': item(), '#memory-target': item(), '#memory-use': item(), '#memory-preview': preview, '#memory-search': search, '#memory-filter': filter, '#memory-routes': memoryRoutes, '#memory-add': memoryForm, '#memory-auto': memoryAuto, '#memory-summary-status': memorySummary, '#memory-retry': memoryRetry, '#memory-discard-issues': memoryDiscard, '#memory-cancel': memoryCancel, '.section-operation-status': memoryStatus };
  memoryHost.querySelector = k => memoryMap[k] || null;
  memoryHost.querySelectorAll = () => memoryControls;
  const host = item(); host.querySelector = k => ({ '#companion-status': mainStatus, '#companion-routes': routes, '#companion-usage': usage })[k] || null;
  const eventHost = item(); eventHost.querySelector = k => ({ '#event-add': eventForm, '.section-operation-status': eventStatus })[k] || null;
  const document = { activeElement: null, getElementById: id => ({ 'companion-options': host, 'memory-options': memoryHost, 'event-options': eventHost, 'presentation-model-options': presentation, 'memory-model-options': memoryRoute })[id] };

  let snapshot: any = {
    memoryOwner: 'owner-1', memoryContext: 'ctx-1', revision: 20,
    memoryEnabled: true, memoryOnline: true, onlineChat: true, remindersEnabled: true,
    memoryPaused: false, pendingCount: 0, normalPendingCount: 0, pendingRefCount: 3,
    issueCount: 1, issueRefCount: 1, issueReasons: ['missing'], uncollectedCount: 2,
    issueBatch: { count: 1, reasons: ['missing'], snapshotHash: 'ref-hash' },
    automaticMemory: true, usage: { dialogue: null, presentation: null, memory: null },
    busy: [], routes: { presentation: { hasKey: false }, memory: { enabled: true, model: 'm', baseUrl: 'https://example.test', hasKey: false } },
    memoryItems: [], eventItems: [], occurrences: {},
  };
  const calls: any[] = [];
  const api = {
    companion: async (cmd, input) => { calls.push({ cmd, input }); return snapshot; },
    get: async () => ({ settings: {} }),
    onUpdate() {},
    confirm: async () => true,
  };
  const window = { desket: api, desketI18n: i18n, companionTranslate: (sel, vals) => i18n.t(sel, vals), companionRecallLabel: createRecallLabelTranslator(sel => i18n.t(sel)), renderCompanionRecords: { preview() {}, memories() {}, events() {} }, renderWindowOptions() {}, attachPromptEditor: () => ({ input: item(), set() {} }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../dist/runtime/companion-panel.js'), 'utf8'), { window, document, queueMicrotask });
  await new Promise(r => setImmediate(r));
  memoryHost.open = true; memoryHost.ontoggle(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));

  assert.equal(memoryRetry.hidden, false);
  assert.equal(memoryRetry.disabled, false);
  assert.equal(memoryDiscard.hidden, false);
  assert.equal(memoryDiscard.disabled, false);
  assert.match(memorySummary.textContent, /等待补入 3 条/);
  assert.match(memorySummary.textContent, /未能采集 2 条/);
  assert.match(memorySummary.textContent, /记住/);
  assert.equal(memorySummary.textContent.endsWith('。'), false);

  calls.length = 0;
  await memoryRetry.onclick();
  assert.equal(calls.some(c => c.cmd === 'memory:retry'), true);
});

test('MEM-06: companion panel wires reference-assistant-reply switch, disables when online off, interpolates target and keeps copy period-free', async () => {
  const vm = require('node:vm');
  const { createRecallLabelTranslator } = await import('../../src/renderer/shared/companion-text.ts');
  const { createI18n } = require('../flat-i18n-helper.cts');
  const i18n = await createI18n(['companion', 'companionRecall']);
  await i18n.changeLanguage('zh-CN');
  const item = (): Record<string, any> => ({ value: '', checked: false, disabled: false, hidden: false, dataset: {}, textContent: '', attributes: {}, setAttribute(k, v) { this.attributes[k] = v; }, getAttribute(k) { return this.attributes[k]; }, removeAttribute(k) { delete this.attributes[k]; }, querySelectorAll() { return []; }, addEventListener() {}, contains() { return false; }, closest() { return null; }, reset() {}, scrollIntoView() {} });
  const route = role => { const form = item(), nodes = Object.fromEntries(['.route-probe-status', '.route-results', '.route-model-picker', '.route-models', '.route-test', '.route-cancel', '.route-clear', '.route-state'].map(k => [k, item()])); form.dataset.role = role; form.elements = Object.fromEntries(['provider', 'baseUrl', 'model', 'apiKey', 'enabled', 'appearanceEnabled', 'maxOutputTokens', 'timeoutSeconds'].map(k => [k, item()])); form.querySelector = k => nodes[k]; return form; };
  const presentation = route('presentation'), memoryRoute = route('memory'), previewForm = item(), previewStatus = item(), submit = item();
  previewForm.elements = { query: item() }; previewForm.querySelector = () => submit;
  const preview = item(); preview.querySelector = k => k === 'form' ? previewForm : previewStatus;
  const memoryForm = item(); memoryForm.elements = { text: item() };
  const eventForm = item(); eventForm.elements = Object.fromEntries(['id', 'title', 'when', 'advanceHours', 'remindMinutes', 'channel', 'annual', 'generate', 'enabled'].map(k => [k, item()]));
  const search = item(), filter = item(); filter.value = 'all';
  const memoryAuto = item(), memoryOnline = Object.assign(item(), { id: 'memory-online' }), memoryContext = Object.assign(item(), { id: 'memory-context' }), memoryContextHelp = item(), memorySummary = item(), memoryRetry = Object.assign(item(), { id: 'memory-retry' }), memoryDiscard = Object.assign(item(), { id: 'memory-discard-issues' }), memoryCancel = item(), eventStatus = item(), memoryStatus = item(), mainStatus = item(), usage = item();
  const routes = item(), memoryRoutes = item(); routes.querySelectorAll = () => [presentation]; memoryRoutes.querySelectorAll = () => [memoryRoute]; routes.querySelector = () => null;
  const memoryHost = item();
  const memoryControls = [memoryRetry, memoryDiscard, memoryCancel, memoryAuto, memoryOnline, memoryContext, search, filter];
  const memoryMap = { '#memory-notices': item(), '#memory-online': memoryOnline, '#memory-context': memoryContext, '#memory-context-help': memoryContextHelp, '#memory-target': item(), '#memory-use': item(), '#memory-preview': preview, '#memory-search': search, '#memory-filter': filter, '#memory-routes': memoryRoutes, '#memory-add': memoryForm, '#memory-auto': memoryAuto, '#memory-summary-status': memorySummary, '#memory-retry': memoryRetry, '#memory-discard-issues': memoryDiscard, '#memory-cancel': memoryCancel, '.section-operation-status': memoryStatus };
  memoryHost.querySelector = k => memoryMap[k] || null;
  memoryHost.querySelectorAll = () => memoryControls;
  const host = item(); host.querySelector = k => ({ '#companion-status': mainStatus, '#companion-routes': routes, '#companion-usage': usage })[k] || null;
  const eventHost = item(); eventHost.querySelector = k => ({ '#event-add': eventForm, '.section-operation-status': eventStatus })[k] || null;
  const document = { activeElement: null, getElementById: id => ({ 'companion-options': host, 'memory-options': memoryHost, 'event-options': eventHost, 'presentation-model-options': presentation, 'memory-model-options': memoryRoute })[id] };

  let snapshot: any = {
    memoryOwner: 'owner-1', memoryContext: 'ctx-1', revision: 1,
    memoryEnabled: true, memoryOnline: false, memoryContextAllowed: false, onlineChat: true, remindersEnabled: true,
    memoryPaused: false, pendingCount: 2, normalPendingCount: 2, pendingRefCount: 0,
    issueCount: 0, issueRefCount: 0, issueReasons: [], uncollectedCount: 0,
    issueBatch: { count: 0, reasons: [], snapshotHash: '' },
    automaticMemory: true, usage: { dialogue: null, presentation: null, memory: null },
    busy: [], routes: { presentation: { hasKey: false }, memory: { enabled: true, model: 'mem-m1', baseUrl: 'https://api.example.test', hasKey: false } },
    memoryItems: [], eventItems: [], occurrences: {},
  };
  const calls: any[] = [], confirms: string[] = [];
  const api = {
    companion: async (cmd, input) => { calls.push({ cmd, input }); return snapshot; },
    get: async () => ({ settings: {} }),
    onUpdate() {},
    confirm: async msg => { confirms.push(msg); return true; },
  };
  const window = { desket: api, desketI18n: i18n, companionTranslate: (sel, vals) => i18n.t(sel, vals), companionRecallLabel: createRecallLabelTranslator(sel => i18n.t(sel)), renderCompanionRecords: { preview() {}, memories() {}, events() {} }, renderWindowOptions() {}, attachPromptEditor: () => ({ input: item(), set() {} }) };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '../../dist/runtime/companion-panel.js'), 'utf8'), { window, document, queueMicrotask });
  await new Promise(r => setImmediate(r));
  memoryHost.open = true; memoryHost.ontoggle(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));

  // Unconsented online -> reference switch MUST be disabled & unchecked.
  assert.equal(memoryContext.checked, false);
  assert.equal(memoryContext.disabled, true);
  assert.match(memoryContextHelp.textContent, /https:\/\/api\.example\.test/);
  assert.match(memoryContextHelp.textContent, /mem-m1/);
  assert.match(memoryContextHelp.textContent, /可能增加费用/);
  assert.equal(memoryContextHelp.textContent.endsWith('。'), false);

  // Enable online consent -> reference switch becomes enabled, still unchecked by default.
  snapshot = { ...snapshot, memoryOnline: true, memoryContextAllowed: false };
  memoryHost.ontoggle(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  assert.equal(memoryContext.disabled, false);
  assert.equal(memoryContext.checked, false);

  // Toggle reference switch on -> sends memory:settings with allowContext: true.
  memoryContext.checked = true;
  await memoryContext.onchange();
  assert.deepEqual({ ...calls.find(c => c.cmd === 'memory:settings')?.input }, { allowContext: true, memoryOwner: 'owner-1' });

  // With allowContext enabled, retry confirmation mentions assistant replies may be included.
  snapshot = { ...snapshot, memoryContextAllowed: true };
  memoryHost.ontoggle(); await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r));
  await memoryRetry.onclick();
  assert.match(confirms[0], /角色回复/);
});

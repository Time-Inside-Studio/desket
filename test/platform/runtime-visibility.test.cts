// @ts-nocheck — These tests exercise the runtime broker contract.
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createRuntimeServices}=require('../../dist/runtime/platform/runtime-services.cjs');

test('visibility commands serialize when another role starts during a hide',async()=>{
  const ipc=new EventEmitter();ipc.handle=()=>{};ipc.removeHandler=()=>{};
  const services=createRuntimeServices({ipcMain:ipc,globalShortcut:{register:()=>true,unregister(){}}});
  const events=[],a=services.register('a');let finish;
  a.actions({hideAll:async()=>{events.push('a-hide');await new Promise(resolve=>{finish=resolve;});},showAll:()=>events.push('a-show')});
  const hide=services.toggleWindows();await new Promise(resolve=>setImmediate(resolve));
  const b=services.register('b');b.actions({hideAll:()=>events.push('b-hide'),showAll:()=>events.push('b-show')});
  const restore=services.toggleWindows();finish();await Promise.all([hide,restore]);
  assert.equal(services.windowsHidden(),false);assert.ok(events.indexOf('b-hide')<events.indexOf('b-show'));assert.ok(events.indexOf('a-hide')<events.indexOf('a-show'));
  assert.deepEqual(events.filter(event=>event==='b-hide'),['b-hide']);
  a.release();b.release();
});

test('shortcut status follows native confirmation, failed registration, retry and the last role closing',()=>{
  const app=new EventEmitter(),key='Control+Alt+H',changes=[];
  const services=createRuntimeServices({ipcMain:new EventEmitter(),app,globalShortcut:{register:()=>true,unregister(){}},
    onChange:()=>changes.push(services.shortcutStatus()[key])});
  assert.equal(services.shortcutStatus()[key],'idle');
  const first=services.register('a');first.actions({[key]:()=>{}});
  assert.equal(changes.at(-1),'pending');
  app.emit('desket:shortcut-rejected',key);assert.equal(changes.at(-1),'unavailable');
  const second=services.register('b');second.actions({[key]:()=>{}});
  assert.equal(changes.at(-1),'pending');
  app.emit('desket:shortcut-registered',key);assert.equal(changes.at(-1),'ready');
  first.release();assert.equal(changes.at(-1),'ready');
  second.release();assert.equal(changes.at(-1),'idle');
});

test('editing a shortcut updates focused roles and the tray, survives restart and ignores stale callbacks', async t => {
  const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
  const { SettingsRepository } = require('../../dist/runtime/platform/settings-repository.cjs');
  const { buildTrayTemplate } = require('../../dist/runtime/platform/tray-menu.cjs');
  const Native = require('../../dist/runtime/platform/native-dialog-i18n.cjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-shortcuts-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const settings = new SettingsRepository(root);
  const defaults = settings.shortcutBindings();
  const app = new EventEmitter(), keys = new Map(), events = [];
  const services = createRuntimeServices({
    app, ipcMain: new EventEmitter(), initialShortcuts: defaults,
    globalShortcut: {
      register(key, callback) {
        assert.ok(!keys.has(key));
        keys.set(key, callback);
        return true;
      },
      unregister: key => keys.delete(key),
    },
  });
  const first = services.register('first'), second = services.register('second');
  first.actions({ [defaults.quickChat]: () => events.push('first') });
  second.actions({ [defaults.quickChat]: () => events.push('second') });
  const stale = keys.get(defaults.quickChat);
  const patch = { action: 'quickChat', previous: defaults.quickChat, accelerator: 'Alt+Meta+K' };
  for (const accelerator of ['K', 'Shift+K', 'Alt+Alt+K', defaults.visibility, defaults.navigation]) {
    assert.throws(() => settings.saveShortcut({ ...patch, accelerator }));
  }
  const lock = path.join(root, 'platform-settings.json.lock');
  fs.writeFileSync(lock, '');
  assert.throws(() => settings.saveShortcut(patch));
  fs.unlinkSync(lock);
  assert.deepEqual(settings.shortcutBindings(), defaults);
  services.setShortcutBindings(settings.saveShortcut(patch));
  assert.throws(() => settings.saveShortcut(patch));
  assert.deepEqual(new SettingsRepository(root).shortcutBindings(), services.shortcutBindings());
  assert.deepEqual([...keys.keys()], [patch.accelerator]);
  app.emit('desket:shortcut-rejected', defaults.quickChat);
  assert.equal(services.shortcutStatus()[patch.accelerator], 'pending');
  app.emit('desket:shortcut-registered', patch.accelerator);
  assert.equal(services.shortcutStatus()[patch.accelerator], 'ready');
  second.focus();
  stale();
  keys.get(patch.accelerator)();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(events, ['second']);
  const role = { instanceId: 'second', characterId: 'example', phase: 'running', leaseHeld: true };
  const menu = buildTrayTemplate({
    controller: { view: () => ({ instances: [role], items: [], canManage: true }) },
    Language: { nativeText: Native.text }, currentLanguage: () => 'en', runtimeServices: services,
    nativeUi: selector => Native.text('en', selector),
  });
  const quick = menu.flatMap(item => item.submenu || []).find(item => item.id === 'role:second:quick-chat');
  assert.ok(quick.label.endsWith(services.shortcutLabels().quickChat));
  services.setShortcutBindings(settings.saveShortcut({ ...patch, previous: patch.accelerator, accelerator: defaults.quickChat }));
  assert.deepEqual(settings.shortcutBindings(), defaults);
  assert.deepEqual([...keys.keys()], [defaults.quickChat]);
  first.release();
  second.release();
  assert.equal(keys.size, 0);
});

test('an asynchronous shortcut registration rejection reaches running roles',()=>{
  const ipc=new EventEmitter(),app=new EventEmitter(),rejected=[];ipc.handle=()=>{};ipc.removeHandler=()=>{};
  const services=createRuntimeServices({ipcMain:ipc,app,globalShortcut:{register:()=>true,unregister(){}}});
  const role=services.register('a');role.actions({'Control+Alt+H':()=>{},shortcutRejected:key=>rejected.push(key)});
  app.emit('desket:shortcut-rejected','Control+Alt+H');assert.deepEqual(rejected,['Control+Alt+H']);role.release();
});

test('shortcut registration errors are reported without interrupting role startup',()=>{
  const ipc=new EventEmitter(),rejected=[];ipc.handle=()=>{};ipc.removeHandler=()=>{};
  const services=createRuntimeServices({ipcMain:ipc,globalShortcut:{register(){throw Error('shortcut unavailable');},unregister(){}}});
  const role=services.register('a');assert.doesNotThrow(()=>role.actions({'Control+Alt+H':()=>{},shortcutRejected:key=>rejected.push(key)}));
  assert.deepEqual(rejected,['Control+Alt+H']);role.release();
});

test('repeated menu requests keep their requested target while shortcuts toggle in order',async()=>{
  const ipc=new EventEmitter();ipc.handle=()=>{};ipc.removeHandler=()=>{};
  const services=createRuntimeServices({ipcMain:ipc,globalShortcut:{register:()=>true,unregister(){}}});
  let hidden=0,restored=0;const role=services.register('a');
  role.actions({hideAll:()=>hidden++,showAll:()=>restored++});
  await Promise.all([services.setWindowsHidden(true),services.setWindowsHidden(true)]);
  assert.equal(hidden,1);assert.equal(services.windowsHidden(),true);
  await Promise.all([services.toggleWindows(),services.toggleWindows()]);
  assert.equal(hidden,2);assert.equal(restored,1);assert.equal(services.windowsHidden(),true);
  role.release();
});

test('shortcut and tray visibility failures identify affected roles without interrupting other roles',async()=>{
  const ipc=new EventEmitter(),callbacks=new Map(),reported=[];ipc.handle=()=>{};ipc.removeHandler=()=>{};
  const services=createRuntimeServices({ipcMain:ipc,globalShortcut:{register:(key,callback)=>(callbacks.set(key,callback),true),unregister(){}},onVisibilityFailure:result=>reported.push(result)});
  let hidden=0,restored=0;const first=services.register('first'),second=services.register('second');
  first.actions({'Control+Alt+H':()=>{},hideAll:()=>[Error('window closed')],showAll:()=>{throw Error('unavailable');}});
  second.actions({hideAll:()=>{hidden++;},showAll:()=>{restored++;}});
  callbacks.get('Control+Alt+H')();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(hidden,1);assert.deepEqual(reported[0],{hidden:true,failures:[{instanceId:'first',count:1}]});
  const result=await services.setWindowsHidden(false);assert.equal(restored,1);
  assert.deepEqual(result.failures,[{instanceId:'first',count:1}]);assert.deepEqual(reported[1],{hidden:false,failures:result.failures});
  first.release();second.release();
});

test('a role started while windows are hidden reports its hide failure',async()=>{
  const ipc=new EventEmitter(),reported=[];ipc.handle=()=>{};ipc.removeHandler=()=>{};
  const services=createRuntimeServices({ipcMain:ipc,globalShortcut:{register:()=>true,unregister(){}},onVisibilityFailure:result=>reported.push(result)});
  await services.setWindowsHidden(true);const role=services.register('new');role.actions({hideAll:()=>[Error('unavailable')]});
  await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(reported,[{hidden:true,failures:[{instanceId:'new',count:1}]}]);role.release();
});

test('visibility feedback names the affected character in the current language',()=>{
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),Native=require('../../dist/runtime/platform/native-dialog-i18n.cjs');
  const source=fs.readFileSync(path.join(__dirname,'../../dist/runtime/platform-shell.cjs'),'utf8'),start=source.indexOf('  function visibilityFailure('),end=source.indexOf('  function stopInstance(',start);
  assert.ok(start>=0&&end>start);let dialogOptions;
  const context={controller:{view:()=>({instances:[{instanceId:'role-a',characterId:'character',version:'1'}],items:[{characterId:'character',version:'1',presentation:{localized:{en:{name:'Alice'}}}}]})},currentLanguage:()=> 'en',nativeUi:(selector,values)=>Native.text('en',selector,values),dialog:{showMessageBox:options=>(dialogOptions=options,Promise.resolve())}};
  vm.runInNewContext(source.slice(start,end),context);context.visibilityFailure({failures:[{instanceId:'role-a',count:1}]});
  assert.match(dialogOptions.message,/could not be updated/);assert.match(dialogOptions.detail,/Alice/);
});

test('tray targets the selected journal and scene without exposing a hidden desktop or mutating the scene',async()=>{
  const {buildTrayTemplate}=require('../../dist/runtime/platform/tray-menu.cjs');
  const Native=require('../../dist/runtime/platform/native-dialog-i18n.cjs');
  const calls=[],row={characterId:'example',instanceId:'instance',phase:'running',visible:false,leaseHeld:true,version:'1'};
  const controller={
    view:()=>({instances:[row],items:[],canManage:true}),
    command:input=>calls.push([input.instanceId,input.command]),
    show:input=>calls.push([input.instanceId,'show']),
  };
  let hidden=false;
  const menu=()=>buildTrayTemplate({controller,Language:{nativeText:Native.text},nativeUi:key=>Native.text('en',key),
    currentLanguage:()=> 'en',runtimeServices:{windowsHidden:()=>hidden,quiet:()=>false}})
    .find(item=>item.submenu?.some(entry=>entry.id==='role:instance:journal')).submenu;
  const item=id=>menu().find(entry=>entry.id==='role:instance:'+id);
  assert.equal(item('locate').enabled,false);assert.equal(item('show').enabled,true);
  item('journal').click();item('appearance').click();
  row.surface='scene';assert.equal(item('show'),undefined);assert.equal(item('hide'),undefined);
  item('locate').click();await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[['instance','journal'],['instance','normalAppearance'],['instance','show']]);
  hidden=true;
  for(const id of ['quick-chat','chat-window','journal','locate','appearance'])assert.equal(item(id).enabled,false);
});

test('independent chat visibility is serialized even without a running character',async()=>{
  const events=[],services=createRuntimeServices({ipcMain:new EventEmitter()});
  services.attachChatVisibility({hide(){events.push('hide');return [];},restore(){events.push('restore');return [];}});
  await Promise.all([services.setWindowsHidden(true),services.setWindowsHidden(true),services.toggleWindows()]);
  assert.deepEqual(events,['hide','restore']);
});

test('chat settings return is single use and never brings back a stale or hidden chat',()=>{
  const {createChatReturn}=require('../../dist/runtime/platform/chat-return.cjs');
  let token,session='a',hidden=false,focused=0;
  const source=Object.assign(new EventEmitter(),{isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false,focus:()=>focused++});
  const route=createChatReturn({navigate:target=>token=target.section.split(':')[1],hidden:()=>hidden});
  const open=()=>route.open(source,()=>session);
  open();const stale=token;open();assert.equal(route.finish(stale),false);
  assert.equal(route.finish(token),true);assert.equal(route.finish(token),false);
  open();session='b';assert.equal(route.finish(token),false);
  for(const event of ['closed','minimize','hide']){open();source.emit(event);assert.equal(route.finish(token),false);}
  open();hidden=true;assert.equal(route.finish(token),false);
  assert.equal(focused,1);assert.equal(source.listenerCount('hide'),0);
});

test('notebook returns are bound to the original panel and cannot consume a chat return',()=>{
  const {createChatReturn}=require('../../dist/runtime/platform/chat-return.cjs');
  let target,focused=0;
  const panel=Object.assign(new EventEmitter(),{isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false,focus:()=>focused++});
  const route=createChatReturn({navigate:next=>target=next,hidden:()=>false});
  let owner=panel;
  const open=()=>{route.openNotebook(panel,()=>owner);return target.section.split(':')[1];};
  const token=open();
  assert.match(target.section,/^memory-model:/);
  assert.equal(route.finish(token),false);
  assert.equal(route.finish(token,'notebook'),true);
  assert.equal(route.finish(token,'notebook'),false);
  const stale=open();owner={};
  assert.equal(route.finish(stale,'notebook'),false);
  const closed=open();panel.emit('closed');
  assert.equal(route.finish(closed,'notebook'),false);
  assert.equal(focused,1);
  assert.equal(panel.listenerCount('hide'),0);
});

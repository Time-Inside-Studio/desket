// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions, eslint/no-unused-vars, unicorn/no-useless-spread */
// Ordinary Electron, owned profile only. Diagnostic JS exercises production IPC;
// this is not native input or user desktop/fullscreen acceptance.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]),exe=process.argv[3]&&!process.argv[3].startsWith('--')?path.resolve(process.argv[3]):require('electron');
if(fs.existsSync(out))throw Error('Choose a fresh output directory');fs.mkdirSync(out,{recursive:true});
const delay=ms=>new Promise(r=>setTimeout(r,ms)),checks=[],errors=[],clients=new Set(),launches=[];
let child,ended=true,exited,main,page,panel,identity,renderPort,inspectPort,log='';
const scenarios=[];let current='';const scenario=id=>{current=id;scenarios.push(id);};
const check=(name,value)=>{assert.ok(value,name);checks.push({scenario:current,name});fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
async function port(){const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const n=server.address().port;await new Promise(r=>server.close(r));return [2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080].includes(n)?port():n;}
async function wait(fn,label){for(let n=0;n<200;n++){if(ended)throw Error('Owned process exited: '+label);try{const value=await fn();if(value)return value;}catch(error){if(error.message.startsWith('Owned process'))throw error;}await delay(80);}throw Error('Timeout: '+label);}
async function connect(url){const ws=new WebSocket(url),pending=new Map();let id=0;await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}};
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Owned target closed'));}pending.clear();};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP timeout: '+method));},20000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
  await send('Runtime.enable');const c={send,async js(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;},close(){ws.close();clients.delete(c);}};clients.add(c);return c;
}
const invoke=expression=>main.js(expression),targets=()=>fetch('http://127.0.0.1:'+renderPort+'/json/list').then(r=>r.json());
const platform=()=>page.js("window.platform.command('view')");
const settings=(action,input={})=>page.js(`window.platform.settings(${JSON.stringify(action)},${JSON.stringify(input)})`);
const view=()=>panel.js("window.desket.companion('view')");
async function command(action,input={}){const v=await view();return panel.js(`window.desket.companion(${JSON.stringify(action)},${JSON.stringify({memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,revision:v.revision,...input})})`);}
async function launch({short=false,startHeld=false}={}){
  renderPort=await port();inspectPort=await port();const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;
  const args=[...(exe===require('electron')?['.']:[]),'--profile-root='+path.join(out,'profile'),'--inspect=127.0.0.1:'+inspectPort,'--remote-debugging-port='+renderPort];
  child=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});ended=false;
  const record={pid:child.pid,args};launches.push(record);exited=new Promise(resolve=>child.once('exit',(code,signal)=>{ended=true;record.code=code;record.signal=signal;resolve();}));
  child.stdout.on('data',b=>log=(log+b).slice(-24000));child.stderr.on('data',b=>log=(log+b).slice(-24000));
  await attach({short,startHeld});
  await installBackupFaults();
}
async function attach({short=false,startHeld=false}={}){
  const t=await wait(async()=>(await targets()).find(t=>t.url.endsWith('/platform.html')),'platform');page=await connect(t.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'platform ready');
  const mt=await fetch('http://127.0.0.1:'+inspectPort+'/json/list').then(r=>r.json());main=await connect(mt[0].webSocketDebuggerUrl);
  // Patch only this owned diagnostic process, before it constructs its role.
  await invoke(`(()=>{const e=process.mainModule.require('electron'),p=process.mainModule.require('node:path'),fs=process.mainModule.require('node:fs'),fsp=process.mainModule.require('node:fs/promises');
    const appRoot=e.app.getAppPath();
    const load=name=>{const file=p.join(appRoot,'dist/runtime',name);return process.mainModule.require(fs.existsSync(file)?file:p.join(appRoot,'src',name));};
    e.app.once('quit',(event,code)=>fs.writeFileSync(p.join(${JSON.stringify(out)},'quit-'+process.pid+'.json'),JSON.stringify({pid:process.pid,code})));
    global.__b03={fault:'',storyCalls:0,disposeCalls:0,goodCalls:0,saveCalls:0,stopFinished:0,lateWrites:0,short:${short},startHeld:${startHeld}};const t=global.__b03;t.load=load;
    const write=fs.writeFileSync,openSync=fs.openSync,append=fsp.appendFile;t.openFiles=new Map();
    fs.openSync=function(file,...args){const fd=openSync.call(this,file,...args);t.openFiles.set(fd,String(file));return fd;};
    fs.writeFileSync=function(file,...args){const name=typeof file==='number'?t.openFiles.get(file)||'':String(file);if(t.fault&&(name.endsWith(t.fault+'.tmp')||name.includes(t.fault+'.tmp-')))throw Error('Owned B03 disk fault');return write.call(this,file,...args);};
    fsp.appendFile=async function(file,...args){if(t.fault==='journal'&&String(file).endsWith('.jsonl'))throw Error('Owned B03 append fault');return append.call(this,file,...args);};
    const J=load('journal.cjs'),appendRows=J.Journal.prototype.append;J.Journal.prototype.append=function(...args){t.journal=this;return appendRows.apply(this,args);};
    const C=load('companion-store.cjs'),change=C.Store.prototype.change;C.Store.prototype.change=function(...args){t.store=this;return change.apply(this,args);};
    const M=load('model-log.cjs'),init=M.init,createLogger=M.createLogger;M.init=(...args)=>{t.logs=init(...args);return t.logs;};if(createLogger)M.createLogger=options=>{const logger=createLogger(options);if(options.store){t.logs=options.store;t.logger=logger;}return logger;};
    const story=load('platform/story-service.cjs'),createStory=story.createStoryHandle;story.createStoryHandle=(...args)=>{const h=createStory(...args);const wrapper=Object.create(h);Object.defineProperty(wrapper,'dispose',{value:async()=>{t.storyCalls++;if(t.fault==='quiesce')throw Error('Owned B03 stop fault');return h.dispose();}});return wrapper;};
    const S=load('state.cjs'),saveState=S.save;S.save=(file,state)=>{t.state=state;t.stateFile=file;return saveState(file,state);};
    const T=load('touch-library-factory.cjs'),touch=T.createTouchLibrary;T.createTouchLibrary=o=>{const api=touch(o),Base=api.TouchLibrary;t.touch=api;api.TouchLibrary=class extends Base{constructor(...args){super(...args);t.library=this;}};return api;};
    const D=load('story-dlc-factory.cjs'),dlc=D.createStoryDLC;D.createStoryDLC=o=>{const api=dlc(o),Base=api.Store;t.dlc=api;api.Store=class extends Base{constructor(...args){super(...args);t.storyStore=this;}};return api;};
    const H=load('platform/legacy-host.cjs'),host=H.createLegacyHost;H.createLegacyHost=o=>{const h=host({...o,...(t.short?{timeoutMs:1200}:{}),create:scope=>{
      t.scope=scope;scope.own(()=>{t.disposeCalls++;if(t.fault==='resource')throw Error('Owned B03 release fault');});scope.own(()=>{t.goodCalls++;});
      const a=o.create(scope),save=a.save;a.save=async(...args)=>{t.saveCalls++;return save(...args);};
      if(t.startHeld){const start=a.start;a.start=async()=>{await new Promise(r=>t.releaseStart=r);return start();};}return a;}});const wrapped={...h,stop:async options=>{try{return await h.stop(options);}finally{t.stopFinished++;}}};t.host=h;t.hostStop=wrapped.stop;return wrapped;};
    // Deterministic dialog responses only in this process.
    const message=e.dialog.showMessageBox;e.dialog.showMessageBox=(w,o)=>['取消','否'].includes(o.buttons?.[0])?Promise.resolve({response:1}):message.call(e.dialog,w,o);
    return true;})()`);
  const state=await platform();identity={characterId:state.items[0].characterId,version:state.items[0].version};
}
async function start(){const r=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);assert.ok(r.ok,JSON.stringify(r));
  await settings('open-content',{...identity,tab:'memory'});const p=await wait(async()=>(await targets()).find(t=>t.url.includes('/panel.html')),'panel');panel=await connect(p.webSocketDebuggerUrl);await wait(()=>panel.js('window.__panelReady===true&&window.__companionReady===true'),'panel ready');
}
async function stopRole(){return invoke('global.__b03.hostStop({relaunch:false})');}
async function stopProcess(){await invoke("setImmediate(()=>process.mainModule.require('electron').app.quit());true");for(const c of [...clients])c.close();await Promise.race([exited,delay(8000)]);assert.ok(ended,'normal process exit');if(launches.at(-1).relaunched)launches.at(-1).code=JSON.parse(fs.readFileSync(path.join(out,'quit-'+launches.at(-1).pid+'.json'),'utf8')).code;assert.equal(launches.at(-1).code,0);await delay(250);}
async function crash(){launches.at(-1).forced=true;for(const c of [...clients])c.close();child.kill();await Promise.race([exited,delay(5000)]);assert.ok(ended);await delay(250);}
function locate(directory,name){for(const e of fs.readdirSync(directory,{withFileTypes:true})){assert.ok(!e.isSymbolicLink());const f=path.join(directory,e.name);if(e.isFile()&&e.name===name)return f;if(e.isDirectory()){const found=locate(f,name);if(found)return found;}}}
const fault=value=>invoke(`global.__b03.fault=${JSON.stringify(value)};true`);
const stats=()=>invoke('(()=>{const t=global.__b03;return {storyCalls:t.storyCalls,disposeCalls:t.disposeCalls,goodCalls:t.goodCalls,saveCalls:t.saveCalls,stopFinished:t.stopFinished,lateWrites:t.lateWrites,view:t.host.view()};})()');
async function failedQuit(expected){const before=(await stats()).stopFinished;await invoke("setImmediate(()=>process.mainModule.require('electron').app.quit());true");await wait(async()=>(await stats()).stopFinished>before&&(await platform()).runtime.phase===expected,'quit '+expected);const v=(await platform()).runtime;check(expected+' retains writer and shows retry feedback',v.leaseHeld&&!!v.error);return stats();}
async function roleSave(section,patch){const r=await settings('role',identity),result=await settings('role-save',{...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section,patch});assert.ok(!result.error,JSON.stringify(result));return result;}
async function setGlobalChat(connectionId){const p=await settings('platform'),models=structuredClone(p.api.models);models.chat={...models.chat,connectionId,model:'b03-local-disabled',enabled:false};const result=await settings('api-save',{revision:p.revision,candidateId:'new',models});assert.ok(!result.error,JSON.stringify(result));}
async function seed(){
  let p=await settings('platform');assert.ok(!(await settings('defaults',{revision:p.revision,patch:{height:410,voiceVolume:31}})).error);
  await roleSave('desktop',{height:420,lockPosition:true,voiceSound:false});await roleSave('behavior',{autoSleep:false,proactive:false,careMode:'light'});
  p=await settings('platform');p=await settings('connection-save',{revision:p.revision,connection:{name:'B03 local unused',type:'chat',baseUrl:'http://127.0.0.1:9/v1',key:String.fromCharCode(66,48,51,45,102,97,107,101)}});assert.ok(!p.error,JSON.stringify(p));const connection=p.connections.at(-1);
  await setGlobalChat(connection.id);const r=await settings('role',identity);
  const book=r.worldbook.book;book.entries=[{id:'b03-world',title:'合成地点',content:'合成地点：测试小屋。',keywords:['测试小屋'],always:false,enabled:true,priority:5}];assert.ok(!(await settings('worldbook-save',{...identity,profileId:r.profileId,revision:r.worldbook.revision,book})).error);
  await start();
  await command('memory:save',{text:'用户喜欢热茶',pinned:true});await command('memory:save',{text:'用户喜欢游泳'});const forgotten=(await view()).memoryItems.find(m=>m.text==='用户喜欢游泳');assert.ok(!(await command('memory:delete',{id:forgotten.id})).error);
  await command('event:save',{title:'B03合成提醒',when:'2030-11-10T09:00',generate:false});
  const diagnostic=await invoke(`(()=>{const t=global.__b03,fs=process.mainModule.require('node:fs'),p=process.mainModule.require('node:path'),dataRoot=p.dirname(t.stateFile);
    t.scope.commit(()=>{t.state.history.push({role:'user',content:'B03已提交聊天'});t.load('state.cjs').save(t.stateFile,t.state);});
    t.store.change(d=>{d.pending.push({id:'b03-pending',text:'合成待整理',time:Date.now()});d.occurrences['b03-receipt']={generation:'done',delivery:'delivered',delivered:true,channels:{desktop:{status:'delivered'}}};d.occurrences['b03-interrupted']={generation:'running',delivery:'sending',channels:{desktop:{status:'sending'}}};d.proactive.task={id:'b03-active',channel:'desktop',status:'generating',created:Date.now(),expires:Date.now()+86400000};});
    const context=t.touch.contextFor(t.state,t.state.settings.pose,{prompt:'',persona:'',notes:'',address:'',relationship:'',catchphrase:''},'home');t.fixtureContext=context;
    const text='嗯。',id=t.touch.textId(text),next=structuredClone(t.library.data);next.retained.push({id:'b03-once',text,textId:id,context,part:'crown',category:'special'});if(!t.library.save(next))throw Error(t.library.error);
    const picked=t.library.pick(context,'crown',()=>0);if(picked?.id!=='b03-once')throw Error('B03 once fixture not playable');
    const art=p.join(dataRoot,'workshop'),image='user-'+ 'b'.repeat(32)+'.png';fs.mkdirSync(p.join(art,'images'),{recursive:true});fs.mkdirSync(p.join(art,'projects'),{recursive:true});
    fs.writeFileSync(p.join(art,'images',image),Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1sAAAAASUVORK5CYII=','base64'));
    fs.writeFileSync(p.join(art,'projects','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json'),JSON.stringify({id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',name:'B03 diagnostic reference fixture',image}));
    const book=t.dlc.template();t.storyStore.import(book,t.storyStore.read().revision);t.logs.start('b03-fixture',{service:'local diagnostic; no request'}).end('success');
    return {dataRoot,context,consumed:id,encrypted:process.mainModule.require('electron').safeStorage.isEncryptionAvailable()};})()`);
  const state=await panel.js('window.desket.get()');const play=await panel.js(`window.desket.story('start',${JSON.stringify({id:'evening-example',storyOwner:state.storyOwner,uiRevision:state.storyUiRevision})})`);assert.ok(!play.error,JSON.stringify(play));
  await wait(async()=>(await panel.js('window.desket.get()')).storyPlayback?.phase==='ready','stable story checkpoint');
  await invoke("(()=>{const e=process.mainModule.require('electron');e.BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/scene.html'))?.close();return true;})()");
  await wait(async()=>!(await panel.js('window.desket.get()')).storyPlayback,'story closed');
  await invoke('global.__b03.journal.flush()');const inv=await invoke('global.__b03.load("data-backup.cjs").inventory(global.__b03.storyStore.root)');
  check('seven backup groups are populated; platform identity credentials and logs remain separate',new Set(inv.files.map(f=>f.group)).size===7&&!inv.files.some(f=>/model-logs|credentials|platform-settings/.test(f.path)));
  fs.writeFileSync(path.join(out,'fixture.json'),JSON.stringify({...diagnostic,forgottenId:forgotten.id,connectionId:connection.id,inventory:inv,provenance:{productionIPC:['platform and role settings','connection reference','worldbook','memory forgetting','event','story playback checkpoint'],diagnostic:['state history','pending and receipt/interrupted jobs','touch once fixture (real pick/save)','existing art file/reference','validated story import','model log (no model call)']}},null,2));
  return {...diagnostic,forgottenId:forgotten.id,connectionId:connection.id};
}
const groups=['state','companion','library','art','journal','worldbook','story'];
const data=(action,input={})=>panel.js(`window.desket.data(${JSON.stringify(action)},${JSON.stringify(input)})`);
const digest=b=>require('node:crypto').createHash('sha256').update(b).digest('hex');
const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
async function installBackupFaults(){await invoke(`(()=>{const t=global.__b03,fs=process.mainModule.require('node:fs'),e=process.mainModule.require('electron'),p=process.mainModule.require('node:path');
  const save=e.dialog.showSaveDialog,open=e.dialog.showOpenDialog,message=e.dialog.showMessageBox,write=fs.writeFileSync,rename=fs.renameSync;
  Object.assign(t,{exportFile:${JSON.stringify(path.join(out,'all.bunji-backup'))},importFile:${JSON.stringify(path.join(out,'all.bunji-backup'))},applyFault:'',rollbackFault:'',crashRestore:false,restoreWrites:0});
  e.dialog.showSaveDialog=(w,o)=>o.filters?.[0]?.extensions?.includes('bunji-backup')?Promise.resolve(t.cancelSave?{canceled:true}:{filePath:t.exportFile}):save.call(e.dialog,w,o);
  e.dialog.showOpenDialog=(w,o)=>o.filters?.[0]?.extensions?.includes('bunji-backup')?Promise.resolve(t.cancelOpen?{canceled:true}:{filePaths:[t.importFile]}):open.call(e.dialog,w,o);
  e.dialog.showMessageBox=(w,o)=>o.message?.includes('安排在下次启动时恢复')?Promise.resolve({response:t.cancelConfirm?0:1}):message.call(e.dialog,w,o);
  fs.writeFileSync=function(file,...args){const name=typeof file==='number'?t.openFiles.get(file)||'':String(file);if(t.rollbackFault&&name.startsWith(t.rollbackFault+'-')&&Buffer.isBuffer(args[0])&&args[0].equals(Buffer.from(t.rollbackBytes,'base64')))throw Error('Owned rollback fault');return write.call(this,file,...args);};
  fs.renameSync=function(from,to){if(t.pendingRename&&String(to).endsWith('restore-pending.json'))throw Error('Owned pending rename fault');
    if(String(from).includes('.restore-tmp-')){if(t.applyFault&&String(to).endsWith(t.applyFault))throw Error('Owned restore rename fault');const r=rename.call(this,from,to);t.restoreWrites++;
      if(t.crashRestore){write.call(fs,p.join(${JSON.stringify(out)},'interrupted-'+process.pid+'.json'),JSON.stringify({pid:process.pid,restored:p.basename(to)}));Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15000);throw Error('Owned interruption supervisor did not terminate in time');}return r;}
    return rename.call(this,from,to);};return true;})()`);}
async function exportFile(name,selected=groups){const file=path.join(out,name+'.bunji-backup');await invoke(`global.__b03.exportFile=${JSON.stringify(file)};true`);return {file,result:await data('export',{groups:selected})};}
async function preview(file){await invoke(`global.__b03.importFile=${JSON.stringify(file)};true`);return data('preview');}
async function stage(file,selected=groups){const p=await preview(file);assert.ok(!p.error,JSON.stringify(p));const r=await data('restore',{token:p.token,groups:selected});assert.ok(r.staged,JSON.stringify(r));return p;}
async function baseline(){
  scenario('12-export-save-failure');const f=await seed(),before=fs.readFileSync(path.join(f.dataRoot,'state.json'));
  await invoke("global.__b03.state.history.push({role:'user',content:'backup-unsaved-marker'});true");await fault('state.json');const e=await exportFile('failed-state');await fault('');
  const archive=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(e.file))),state=JSON.parse(Buffer.from(archive.files.find(f=>f.path==='state.json').data,'base64'));
  check('baseline: state save failure reports export success with old content',e.result.ok===true&&fs.readFileSync(path.join(f.dataRoot,'state.json')).equals(before)&&!state.history.some(x=>x.content==='backup-unsaved-marker'));
  scenario('04-first-start-config');const good=await exportFile('old-config');await roleSave('desktop',{height:460,lockPosition:true});await stage(good.file,['state']);await stopProcess();await launch();await start();
  const actual=await panel.js('window.desket.get()'),disk=read(path.join(f.dataRoot,'profile-settings.json'));
  check('baseline: restored disk preference is overridden in the first process by stale managed config',disk.overrides.height===420&&actual.settings.height===460);
  await stopProcess();return {ok:true,baseline:true,fixture:f,exportResult:e.result,restoredDiskHeight:disk.overrides.height,firstProcessHeight:actual.settings.height};
}
function inspect(file){return JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync(file)));}
async function snapshotFiles(){return invoke(`(()=>{const t=global.__b03,fs=process.mainModule.require('node:fs'),p=process.mainModule.require('node:path'),root=p.dirname(t.stateFile),h=b=>process.mainModule.require('node:crypto').createHash('sha256').update(b).digest('hex');return Object.fromEntries(t.load('data-backup.cjs').inventory(root).files.map(r=>[r.path,h(fs.readFileSync(p.join(root,r.path)))]));})()`);}
async function changeFixture(f){
  await roleSave('desktop',{height:460,lockPosition:true,voiceSound:false});
  const p=await settings('platform'),saved=await settings('connection-save',{revision:p.revision,connection:{name:'B03 current installation',type:'chat',baseUrl:'http://127.0.0.1:9/current'}});assert.ok(!saved.error,JSON.stringify(saved));
  f.currentConnection=saved.connections.at(-1).id;await setGlobalChat(f.currentConnection);
  const v=await view(),tea=v.memoryItems.find(m=>m.text==='用户喜欢热茶');if(tea)await command('memory:delete',{id:tea.id});await command('memory:save',{text:'B03 newer snapshot marker'});
  await invoke(`(()=>{const t=global.__b03,fs=process.mainModule.require('node:fs'),p=process.mainModule.require('node:path');
    t.state.history.push({role:'user',content:'newer snapshot state'});t.load('state.cjs').save(t.stateFile,t.state);
    const next=structuredClone(t.library.data);next.last.newer='newer';t.library.save(next);
    const s=t.storyStore.read();s.data.stories[0].progress.nodeId='choose';t.storyStore.save(s.data,s.revision);
    const art=p.join(p.dirname(t.stateFile),'workshop/projects/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json');fs.writeFileSync(art,JSON.stringify({name:'newer-project'}));
    fs.writeFileSync(p.join(p.dirname(t.stateFile),'journal/2031-01-01.jsonl'),JSON.stringify({id:'extra-file',text:'not in archive'})+'\\n');return true;})()`);
  const role=await settings('role',identity),book=role.worldbook.book;book.entries[0].content='newer-world';assert.ok(!(await settings('worldbook-save',{...identity,profileId:role.profileId,revision:role.worldbook.revision,book})).error);
}
async function verifyRestored(f,old,{partial=false}={}){
  const s=await panel.js('window.desket.get()'),r=await settings('role',identity),runtime=(await platform()).runtime;
  check('first restored process uses restored preferences and a new instance of same profile',s.settings.height===420&&r.effective.height===420&&runtime.profileId===old.profileId&&runtime.instanceId!==old.instanceId&&launches.at(-1).pid!==launches.at(-2).pid);
  check('restore keeps current installation connection and profile identity',(await settings('platform')).api.models.chat.connectionId===f.currentConnection&&r.profileId===old.profileId);
  check('worldbook snapshot restores selected content',r.worldbook.book.entries[0].content==='合成地点：测试小屋。');
  if(!partial){
    const v=await view();check('explicit companion snapshot restore reinstates old memory while dropping newer records',v.memoryItems.some(m=>m.text==='用户喜欢热茶')&&!v.memoryItems.some(m=>m.text==='B03 newer snapshot marker')&&!v.memoryItems.some(m=>m.id===f.forgottenId));
    check('snapshot special stays consumed and does not become playable',await invoke(`global.__b03.library.data.usedSpecial.includes(${JSON.stringify(f.consumed)})&&global.__b03.library.pick(${JSON.stringify(f.context)},'crown',()=>0)===null&&!global.__b03.library.data.last.newer`));
    check('archive state and stable story checkpoint restore',s.history.some(r=>r.content==='B03已提交聊天')&&!s.history.some(r=>r.content==='newer snapshot state')&&read(path.join(f.dataRoot,'story-dlc.json')).stories[0].progress.nodeId==='intro');
    check('art bytes and stored reference restore (no visual/editor acceptance)',fs.readFileSync(path.join(f.dataRoot,'workshop/projects/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json')).equals(fs.readFileSync(path.join(out,'project-original.json'))));
  }
  check('unlisted extra journal file remains',fs.existsSync(path.join(f.dataRoot,'journal/2031-01-01.jsonl')));
  check('completed pending task moves to original backup directory',!fs.existsSync(path.join(f.dataRoot,'restore-pending.json'))&&fs.readdirSync(path.join(f.dataRoot,'restore-backups')).some(n=>fs.existsSync(path.join(f.dataRoot,'restore-backups',n,'completed-restore.json'))));
}
async function failedStart(f,mode){
  const before=Object.fromEntries(['state.json','companion.json','worldbook.json'].map(n=>[n,fs.readFileSync(path.join(f.dataRoot,n))]));
  await invoke(`Object.assign(global.__b03,${JSON.stringify({applyFault:'worldbook.json',...(mode==='rollback'?{rollbackFault:path.join(f.dataRoot,'state.json.restore-tmp'),rollbackBytes:before['state.json'].toString('base64')}:{})})});true`);
  const r=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`),v=(await platform()).runtime;
  fs.writeFileSync(path.join(out,'failed-start-'+mode+'.json'),JSON.stringify({result:r,runtime:v},null,2));
  check(mode+' failure blocks role startup with an actionable error',!!r.error&&v.phase==='failed'&&v.reasonCode==='restore-failed'&&v.error.includes('恢复未完成'));
  check(mode+' failure keeps pending task and never saves partial state',fs.existsSync(path.join(f.dataRoot,'restore-pending.json'))&&(await stats()).saveCalls===0);
  if(mode==='apply')for(const [name,b]of Object.entries(before))check('original rolled back '+name,fs.readFileSync(path.join(f.dataRoot,name)).equals(b));
  const copies=fs.readdirSync(path.join(f.dataRoot,'restore-backups')).map(n=>path.join(f.dataRoot,'restore-backups',n));
  check(mode+' failure retains original snapshots',Object.entries(before).every(([n,b])=>copies.some(c=>fs.existsSync(path.join(c,n))&&fs.readFileSync(path.join(c,n)).equals(b))));
  await stopProcess();
}
async function verify(){
  scenario('00-backup-directory-collision');await require('./verify-restore-backup-collision.cts')({main,check,out});
  scenario('01-full-export');const f=await seed(),old=(await platform()).runtime;fs.copyFileSync(path.join(f.dataRoot,'workshop/projects/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json'),path.join(out,'project-original.json'));
  await invoke("global.__b03.store.change(d=>{d.outbox.push({id:'backup-old-send',text:'synthetic unsent',status:'pending',expires:Date.now()+86400000});d.qqInbox.push({id:'backup-old-input',text:'synthetic pending',status:'pending'});});true");
  const all=await exportFile('all');assert.ok(all.result.ok,JSON.stringify(all.result));const a=inspect(all.file);check('production export contains all seven groups and excludes credentials logs and core identity',new Set(a.files.map(x=>x.group)).size===7&&!a.files.some(x=>/credential|model-logs|platform-profiles|platform-settings/.test(x.path)));
  scenario('02-selected-export');for(const selected of [['state'],['worldbook','story']]){const e=await exportFile('selected-'+selected.join('-'),selected);check('ordinary selected export '+selected.join(','),e.result.ok&&inspect(e.file).files.every(r=>selected.includes(r.group)));}check('empty export selection is refused',!!(await data('export',{groups:[]})).error);
  scenario('03-preview-cancel');const before=await snapshotFiles();await invoke('global.__b03.cancelOpen=true;true');check('cancel import dialog creates no pending task',(await data('preview')).cancelled&&!fs.existsSync(path.join(f.dataRoot,'restore-pending.json')));await invoke('global.__b03.cancelOpen=false;global.__b03.cancelSave=true;true');check('cancel export dialog returns explicit cancellation',(await data('export',{groups:['worldbook']})).cancelled);await invoke('global.__b03.cancelSave=false;global.__b03.cancelConfirm=true;true');
  await panel.js("document.getElementById('data-options').open=true;document.getElementById('data-preview').click();true");await wait(()=>panel.js("!document.getElementById('data-restore').disabled"),'preview ready');
  check('real backup page renders overwrite preview',await panel.js("document.getElementById('data-files').textContent.includes('覆盖同名文件')"));await panel.js("document.getElementById('data-restore').click();true");await wait(()=>panel.js("!document.getElementById('data-restore').disabled"),'cancel confirmation');
  check('cancel recovery confirmation leaves originals and pending untouched',!fs.existsSync(path.join(f.dataRoot,'restore-pending.json'))&&JSON.stringify(await snapshotFiles())===JSON.stringify(before));await invoke('global.__b03.cancelConfirm=false;true');
  scenario('10-corrupt-archive');const bad=path.join(out,'broken.bunji-backup');fs.writeFileSync(bad,'broken gzip');check('ordinary corrupt archive preview fails without staging',!!(await preview(bad)).error&&!fs.existsSync(path.join(f.dataRoot,'restore-pending.json')));
  const cross=structuredClone(a);cross.characterId='other.role';const crossFile=path.join(out,'other-role.bunji-backup');fs.writeFileSync(crossFile,require('node:zlib').gzipSync(Buffer.from(JSON.stringify(cross))));scenario('06-identity');check('ordinary cross-character preview is refused',!!(await preview(crossFile)).error);
  scenario('12-export-failure');await invoke("global.__b03.state.history.push({role:'user',content:'backup accepted memory marker'});true");const oldState=fs.readFileSync(path.join(f.dataRoot,'state.json'));await fault('state.json');const failed=await exportFile('must-not-export');check('selected state save error refuses export and preserves original',!!failed.result.error&&!fs.existsSync(failed.file)&&fs.readFileSync(path.join(f.dataRoot,'state.json')).equals(oldState));
  check('unselected state failure does not block worldbook export',(await exportFile('worldbook-under-state-fault',['worldbook'])).result.ok);await fault('journal');await invoke("global.__b03.journal.append({id:'backup-pending',kind:'chat',role:'user',time:Date.now(),text:'pending journal'}).catch(()=>false)");const j=await exportFile('must-not-export-journal',['journal']);check('pending journal failure refuses export and retains batch',!!j.result.error&&!fs.existsSync(j.file)&&await invoke("global.__b03.journal.pending.has('backup-pending')"));await fault('model-logs.json');check('unselected diagnostic log failure does not block worldbook export',(await exportFile('worldbook-under-log-fault',['worldbook'])).result.ok);await fault('');await invoke('global.__b03.journal.flush()');
  await changeFixture(f);scenario('13-stage-failure');const p=await stage(all.file,['worldbook']),pendingFile=path.join(f.dataRoot,'restore-pending.json'),pendingBefore=fs.readFileSync(pendingFile);
  await fault('restore-pending.json');const pv=await preview(all.file),blocked=await data('restore',{token:pv.token,groups});check('pending write failure preserves earlier task',!!blocked.error&&fs.readFileSync(pendingFile).equals(pendingBefore));await fault('');await invoke('global.__b03.pendingRename=true;true');const pv2=await preview(all.file);check('pending rename failure preserves earlier task',!!(await data('restore',{token:pv2.token,groups})).error&&fs.readFileSync(pendingFile).equals(pendingBefore));await invoke('global.__b03.pendingRename=false;true');
  scenario('04-full-first-start');await stage(all.file);await stopProcess();await launch();await start();await verifyRestored(f,old);
  scenario('07-memory-consumption');check('forgotten snapshot fingerprint prevents reimport',!(await command('memory:save',{text:'用户喜欢游泳'})).memoryItems.some(m=>m.id===f.forgottenId));
  scenario('08-archive-story');check('restored journal archive IDs remain unique',await invoke("(async()=>{const r=await global.__b03.journal.list();return new Set(r.items.map(x=>x.id)).size===r.items.length;})()"));
  scenario('09-no-auto-send');check('restored pending external jobs are never blindly replayed',await invoke("global.__b03.store.data.outbox.find(x=>x.id==='backup-old-send').status==='uncertain'&&global.__b03.store.data.qqInbox.find(x=>x.id==='backup-old-input').status==='failed'&&global.__b03.store.data.occurrences['b03-interrupted'].delivery==='uncertain'&&global.__b03.store.data.proactive.task.status==='uncertain'"));
  const again=(await platform()).runtime;await stopProcess();await launch();await start();scenario('04-next-start');check('following restart retains the same restored effective preference',(await panel.js('window.desket.get()')).settings.height===420&&(await platform()).runtime.instanceId!==again.instanceId);
  scenario('05-partial-restore');await changeFixture(f);const companionBefore=fs.readFileSync(path.join(f.dataRoot,'companion.json')),artBefore=fs.readFileSync(path.join(f.dataRoot,'workshop/projects/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json'));const prePartial=(await platform()).runtime;await stage(all.file,['state','worldbook']);await stopProcess();await launch();await start();await verifyRestored(f,prePartial,{partial:true});
  check('unselected companion memories and existing art remain newer',!(await view()).memoryItems.some(m=>m.text==='用户喜欢热茶')&&(await view()).memoryItems.some(m=>m.text==='B03 newer snapshot marker')&&fs.readFileSync(path.join(f.dataRoot,'workshop/projects/bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.json')).equals(artBefore));
  scenario('14-apply-rollback');await stage(all.file);await invoke("global.__b03.state.history.push({role:'user',content:'before apply failure'});true");await stopProcess();await launch();await failedStart(f,'apply');await launch();await start();check('next process retries retained task after apply fault removal',!fs.existsSync(pendingFile));
  scenario('15-second-rollback-fault');await changeFixture(f);await stage(all.file);await stopProcess();await launch();await failedStart(f,'rollback');await launch();await start();check('new process can finish retained task after rollback fault removal',!fs.existsSync(pendingFile));
  scenario('16-interruption-retry');await changeFixture(f);await stage(all.file);await stopProcess();const oldBytes=Object.fromEntries(a.files.filter(r=>fs.existsSync(path.join(f.dataRoot,r.path))).map(r=>[r.path,fs.readFileSync(path.join(f.dataRoot,r.path)).toString('base64')]));await launch();await invoke('global.__b03.crashRestore=true;true');launches.at(-1).forced=true;
  const interruptedStart=page.js(`window.platform.command('start',${JSON.stringify(identity)}).catch(()=>{});true`).catch(()=>{});await wait(()=>fs.existsSync(path.join(out,'interrupted-'+launches.at(-1).pid+'.json')),'restore boundary');await crash();await interruptedStart;check('deterministic owned interruption leaves pending and a traceable boundary',fs.existsSync(pendingFile)&&fs.existsSync(path.join(out,'interrupted-'+launches.at(-1).pid+'.json')));
  const dirs=fs.readdirSync(path.join(f.dataRoot,'restore-backups')).map(n=>path.join(f.dataRoot,'restore-backups',n));check('all pre-interruption originals exist before first replacement',Object.entries(oldBytes).every(([file,b])=>dirs.some(d=>fs.existsSync(path.join(d,file))&&fs.readFileSync(path.join(d,file)).toString('base64')===b)));
  await launch();await start();check('interrupted restore replays pending without deleting old original snapshots',!fs.existsSync(pendingFile)&&(await panel.js('window.desket.get()')).settings.height===420&&dirs.every(d=>fs.existsSync(d)));
  await stopProcess();check('renderer exceptions remain zero',errors.length===0);return {ok:true,fixture:f,archive:{sha256:digest(fs.readFileSync(all.file)),files:a.files.map(r=>({path:r.path,group:r.group,sha256:r.sha256}))},actualCmdVerified:false,storageFormatVersion:1,newPersistentPaths:false,scope:'B03 second batch representative backup/restore; module contract supplies remaining fine-grained cases'};
}
(async()=>{let report;try{await launch();report=process.argv.includes('--baseline')?await baseline():await verify();}
catch(error){report={ok:false,error:error.stack};}
finally{for(const c of [...clients])c.close();if(!ended){launches.at(-1).cleanupForced=true;child.kill();await Promise.race([exited,delay(5000)]);}fs.writeFileSync(path.join(out,'process.log'),log);report={...report,checks,scenarios,rendererErrors:errors,launches,processAlive:!ended,mode:process.argv[3]&&!process.argv[3].startsWith('--')?'ordinary-exe':'ordinary-source'};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));}
console.log(JSON.stringify({ok:report.ok,checks:checks.length,scenarios:scenarios.length,error:report.error,report:path.join(out,'report.json')}));process.exitCode=report.ok?0:1;
})().catch(error=>{console.error(error);process.exitCode=1;});

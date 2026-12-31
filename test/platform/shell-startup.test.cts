// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable typescript/no-this-alias */
const test=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),os=require('node:os');
const {EventEmitter}=require('node:events');
const {pathToFileURL}=require('node:url');
const {captureProbe}=require('../../dist/runtime/platform/probe-capture.cjs');
const source=fs.readFileSync(path.resolve(__dirname,'../../dist/runtime/platform-shell.cjs'),'utf8');
async function runShell({platform='win32',trayRegistered=false,smoke=true,loadError=false,captureError=false,frontendDev=false,isPackaged=false,packageService,applicationData,plugins,memoryEngine,diagnostics,savePath,previewLanguage,startupTasks,general,items=[],history=[],launch=()=>{},betaNotice=true}={}){
  const windows=[],handlers=new Map(),choices=[];
  const settingsData={ui:{general}};
  const writes=[],dialogs=[];let captures=0,finish;
  const navigation={};
  const ipcMain=Object.assign(new EventEmitter(),{handle:(name,handler)=>handlers.set(name,handler),removeHandler:name=>handlers.delete(name)});
  const exited=new Promise(resolve=>{finish=resolve;});
  const app=new EventEmitter();
  Object.assign(app,{isPackaged,requestSingleInstanceLock:()=>true,disableHardwareAcceleration(){},whenReady:()=>Promise.resolve(),exit:finish,quit(){},getVersion:()=> 'test',getFileIcon:async()=>({})});
  class Window extends EventEmitter{
    static fromWebContents(contents){return windows.find(win=>win.webContents===contents);}
    constructor(options){super();this.options=options;this.messages=[];windows.push(this);this.webContents=new EventEmitter();Object.assign(this.webContents,{
      setWindowOpenHandler(){},send:(...args)=>this.messages.push(args),executeJavaScript:async()=>true,
      capturePage:async()=>{captures++;if(captureError)throw Error('UnknownVizError');return {isEmpty:()=>false,toPNG:()=>Buffer.from('PNG')};}
    });}
    async loadFile(file,options){
      this.hash=options?.hash;
      if(loadError)throw Error('Window load failed');
      const currentUrl=pathToFileURL(file).href;
      this.webContents.getURL=()=>currentUrl;
      for(const [name,url] of Object.entries({reload:currentUrl,otherFile:new URL('other.html',currentUrl).href,external:'https://example.org/'})){
        let prevented=false;
        this.webContents.emit('will-navigate',{url,preventDefault(){prevented=true;}});
        navigation[name]=prevented;
      }
    }
    showInactive(){}show(){this.visible=true;}hide(){this.visible=false;}focus(){}isDestroyed(){return !!this.destroyed;}isMinimized(){return !!this.minimized;}
    destroy(){this.destroyed=true;this.visible=false;this.emit('closed');}
    isVisible(){return !!this.visible;}
    minimize(){this.minimized=true;}restore(){this.minimized=false;}
    setHideOnFullscreen(enabled){this.hideOnFullscreen=enabled;}
  }
  const mockRequire=id=>{
    if(id==='desket-host')return {Tray:class extends EventEmitter{async isRegistered(){return trayRegistered;}isDestroyed(){return false;}setContextMenu(){}setToolTip(){}},Menu:{buildFromTemplate:x=>x},nativeImage:{createFromPath:()=>({})},BrowserWindow:Window,ipcMain,dialog:{showErrorBox:(...args)=>dialogs.push(args),showMessageBox:async(parent,options)=>{dialogs.push([parent,options]);return choices.shift()??{response:1};},showSaveDialog:async()=>({canceled:!savePath,filePath:savePath})}};
    if(id==='node:fs')return {existsSync:()=>true,mkdirSync(){},writeFileSync:(file,value)=>writes.push({file,value})};
    if(id==='./renderer-page.cjs')return require('../../dist/runtime/renderer-page.cjs');
    if(id==='./product.cjs')return require('../../dist/runtime/product.cjs');
    if(id==='./platform/beta-notice.cjs')return {SHOW_BETA_NOTICE:betaNotice};
    if(id==='../../src/desktop/platform-window.json')return require('../../src/desktop/platform-window.json');
    if(id==='./platform/ui-contributions.cjs')return require('../../dist/runtime/platform/ui-contributions.cjs');
    if(id==='./platform/probe-capture.cjs')return {captureProbe};
    if(id.startsWith('./platform/')||id==='./role-window-visibility.cjs'||id==='./model-usage.cjs')return require('../../dist/runtime/'+id.slice(2));
    return require(id);
  };
  mockRequire.cache={};
  const argv=smoke?['--platform-startup-probe']:[];
  if(frontendDev)argv.push('--frontend-dev');
  const context={module:{exports:{}},require:mockRequire,__dirname:path.resolve(__dirname,'../../src'),process:{argv,platform,versions:process.versions},setTimeout,clearTimeout,setInterval,clearInterval,Buffer};
  vm.runInNewContext(source,context);
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-shell-'));
  app.once('will-quit',()=>fs.rmSync(root,{recursive:true,force:true}));
  const shell=context.module.exports({app,packageService,applicationData,plugins,diagnostics,previewLanguage,startupTasks,settings:{root,_memoryEngine:memoryEngine,core:()=>({data:structuredClone(settingsData)}),writeCore:data=>Object.assign(settingsData,data),getLive:()=>undefined,liveRoles:new Map(),multiRole:()=>({version:1,maxInstances:4,autoRestore:false,roster:[]}),launchHistory:()=>history,saveMultiRole(){},recordLaunch(){}},characterLibrary:{view:()=>({items,extensions:[]}),resolve:characterId=>({manifest:{characterId}}),select(){}},launch,smoke,QA:'isolated-qa',ROOT:'isolated-root'});
  if(packageService){
    await new Promise(resolve=>setImmediate(resolve));
    return {app,windows,handlers,shell,dialogs,ipcMain,choices,settingsData};
  }
  const code=await exited;
  fs.rmSync(root,{recursive:true,force:true});
  const report=writes.find(entry=>entry.file.endsWith('.json'));
  return {code,writes,dialogs,captures,navigation,report:report&&JSON.parse(report.value)};
}
test('Windows applies the general fullscreen preference at launch and after saving',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const general={silentMode:'off',backgroundMode:'off',hideOnFullscreen:true};
  const {app,windows:[main],handlers}=await runShell({smoke:false,packageService,general});
  t.after(()=>app.emit('will-quit'));
  assert.equal(main.hideOnFullscreen,true);
  const event={sender:main.webContents,senderFrame:main.webContents.mainFrame};
  const result=await handlers.get('platform:settings')(event,'general-save',{general:{...general,hideOnFullscreen:false}});
  assert.equal(result.error,undefined);
  assert.equal(main.hideOnFullscreen,false);
});
test('macOS releases the management window only while the menu bar can restore it',async t=>{
  for(const trayRegistered of [true,false]){
    const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
    const {app,windows}=await runShell({platform:'darwin',trayRegistered,smoke:false,packageService});
    const main=windows[0];
    t.after(()=>app.emit('will-quit'));
    let quit=false;
    app.quit=()=>{quit=true;};
    assert.equal(main.options.titleBarStyle,'hidden');
    assert.equal(main.options.titleBarOverlay.height,46);
    main.emit('close',{preventDefault(){}});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(quit,false);
    assert.equal(main.isMinimized(),!trayRegistered);
    assert.equal(main.isDestroyed(),trayRegistered);
    if(trayRegistered){
      app.emit('window-all-closed');
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(quit,false);
      app.emit('second-instance');
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(windows[1].visible,true);
    }
  }
});
test('closing remembers the tray choice only after confirmation and restores without prompting again',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,choices,dialogs,settingsData}=await runShell({smoke:false,trayRegistered:true,packageService,general:{backgroundMode:'off'}});
  const main=windows[0];
  t.after(()=>app.emit('will-quit'));
  async function close(){windows.at(-1).emit('close',{preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));}
  choices.push({response:2,checkboxChecked:true},{response:1,checkboxChecked:true});
  await close();
  assert.ok(dialogs[0][1].checkboxLabel);
  assert.equal(main.visible,true);
  assert.equal(settingsData.ui.general.closeAction,undefined);
  await close();
  assert.deepEqual(settingsData.ui.general,{backgroundMode:'off',closeAction:'tray'});
  assert.ok(main.isDestroyed());
  app.emit('second-instance');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(windows[1].visible,true);
  await close();
  assert.equal(dialogs.length,2);
  assert.ok(windows[1].isDestroyed());
});
test('a role menu restores one window and delivers the latest target after its first refresh',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,shell,windows,ipcMain,handlers}=await runShell({smoke:false,trayRegistered:true,packageService,general:{closeAction:'tray',hideOnFullscreen:true}});
  t.after(()=>app.emit('will-quit'));
  const original=windows[0];
  const sender=win=>({sender:win.webContents,senderFrame:win.webContents.mainFrame});
  ipcMain.emit('platform:startup',sender(original),'data-ready',10);
  original.emit('close',{preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(shell.window(),undefined);
  const target={page:'settings',section:'chat-setup'};
  shell.navigate({page:'library'});
  shell.navigate(target);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(windows.length,2);
  const restored=windows[1];
  assert.ok(restored.visible&&restored.hideOnFullscreen);
  assert.ok((await handlers.get('platform:library')(sender(original),'view')).error);
  const navigations=()=>restored.messages.filter(([channel])=>channel==='platform:navigate');
  ipcMain.emit('platform:startup',sender(original),'data-ready',10);
  assert.deepEqual(navigations(),[]);
  ipcMain.emit('platform:startup',sender(restored),'data-ready',10);
  assert.deepEqual(navigations(),[['platform:navigate',target]]);
});
test('a failed management page reload releases its window and allows another tray activation',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,shell,windows,dialogs}=await runShell({smoke:false,trayRegistered:true,packageService,general:{closeAction:'tray'}});
  t.after(()=>app.emit('will-quit'));
  const main=windows[0];
  main.emit('close',{preventDefault(){}});
  await new Promise(resolve=>setImmediate(resolve));
  const prototype=main.constructor.prototype;
  const load=prototype.loadFile;
  prototype.loadFile=async()=>{throw Error('load failed');};
  shell.show();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(windows[1].isDestroyed());
  assert.equal(dialogs.length,1);
  prototype.loadFile=load;
  shell.show();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(windows[2].visible);
});
test('closing to tray retains pending work and releases the WebView after it clears',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,shell,windows:[main]}=await runShell({smoke:false,trayRegistered:true,packageService,general:{closeAction:'tray'}});
  t.after(()=>app.emit('will-quit'));
  async function close(){main.emit('close',{preventDefault(){}});await new Promise(resolve=>setImmediate(resolve));}
  main.webContents.executeJavaScript=async script=>!script.includes('PlatformSettings?.leave');
  await close();
  assert.equal(main.visible,true);
  main.webContents.executeJavaScript=async script=>!script.includes('__desketCanRelease');
  await close();
  assert.equal(main.visible,false);
  assert.equal(shell.window(),main);
  shell.show();
  main.webContents.executeJavaScript=async()=>true;
  await close();
  assert.equal(main.isDestroyed(),true);
});
test('remembering quit respects cancellation of unsaved work and the normal shutdown sequence',async t=>{
  const packageService={onChange(){},restore(){},close(){},registry:{state:{records:[]}}};
  const {app,windows:[main],choices,settingsData}=await runShell({smoke:false,trayRegistered:true,packageService});
  t.after(()=>app.emit('will-quit'));
  let quit=false;
  app.quit=()=>{
    const event={preventDefault(){this.prevented=true;}};
    app.emit('before-quit',event);
    if(!event.prevented)quit=true;
  };
  async function requestQuit(leave){
    choices.push({response:0,checkboxChecked:true});
    main.webContents.executeJavaScript=async()=>leave;
    main.emit('close',{preventDefault(){}});
    await new Promise(resolve=>setImmediate(resolve));
  }
  await requestQuit(false);
  assert.equal(quit,false);
  assert.equal(settingsData.ui.general,undefined);
  await requestQuit(true);
  assert.equal(quit,true);
  assert.equal(settingsData.ui.general.closeAction,'quit');
});
test('an import update asks before stopping characters and aborts on a failed save',async t=>{
  const item={characterId:'test.role',version:'1',current:true};
  let stops=0,activated=false;
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}},async activateImport(_token,prepare){
    if(!await prepare())return {cancelled:true};
    activated=true;
    return {ok:true};
  }};
  const launch=()=>({context:{profile:{profileId:'role'}},ready:Promise.resolve({phase:'ready'}),
    view:()=>({phase:'ready',writable:true}),stop:async()=>({closed:++stops>1,phase:'save-failed'})});
  const {app,shell,handlers,windows:[main],choices}=await runShell({smoke:false,packageService,items:[item],launch});
  t.after(()=>app.emit('will-quit'));
  await shell.controller.start(item);
  const activate=()=>handlers.get('platform:packages')({sender:main.webContents,senderFrame:main.webContents.mainFrame},'activate-import',{token:'import'});
  choices.push({response:1},{response:0},{response:0});
  assert.ok((await activate()).cancelled);
  assert.equal(stops,0);
  assert.ok((await activate()).error);
  assert.equal(activated,false);
  assert.ok((await activate()).ok);
  assert.equal(activated,true);
  assert.equal(shell.controller.view().instances.length,0);
});
test('only the main window can synchronize the native palette and appearance',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,handlers}=await runShell({smoke:false,packageService});
  t.after(()=>app.emit('will-quit'));
  const main=windows[0],invoke=handlers.get('platform:appearance'),changes=[];
  main.setBackgroundColor=()=>{};
  main.setWindowButtonsTheme=()=>{};
  main.setNativeTheme=(...args)=>changes.push(args);
  const trusted={sender:main.webContents,senderFrame:main.webContents.mainFrame};
  const palette={accent:'#59aaff',background:'#18181c'};
  invoke({sender:{}},'dark',palette);
  invoke({...trusted,senderFrame:{}},'dark',palette);
  invoke(trusted,'system',palette);
  invoke(trusted,'dark',palette);
  assert.deepEqual(changes,[['dark',palette]]);
});
test('auxiliary windows receive the current appearance and one update per change until closed', async t => {
  const packageService = { onChange() {}, restore() {}, registry: { state: { records: [] } } };
  const { app, windows, handlers } = await runShell({ smoke: false, packageService });
  t.after(() => app.emit('will-quit'));
  const main = windows[0];
  main.setBackgroundColor = () => {};
  main.setWindowButtonsTheme = () => {};
  const auxiliary = new main.constructor({});
  const colors = [];
  auxiliary.setBackgroundColor = color => colors.push(color);
  auxiliary.webContents.mainFrame = {};
  const sender = { sender: auxiliary.webContents, senderFrame: auxiliary.webContents.mainFrame };
  const get = handlers.get('appearance:get');
  const change = mode => handlers.get('platform:appearance')({
    sender: main.webContents, senderFrame: main.webContents.mainFrame,
  }, mode, {}, 'system');
  assert.equal(get({ ...sender, senderFrame: {} }), null);
  change('dark');
  assert.equal(get(sender), 'dark');
  assert.equal(get(sender), 'dark');
  change('light');
  auxiliary.emit('closed');
  change('dark');
  assert.deepEqual(colors, ['#18181c', '#f4f4f6']);
  assert.deepEqual(auxiliary.messages, [['appearance:changed', 'light']]);
});
test('silent startup waits for services and launches the last version without creating a WebView',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const items=[{characterId:'test.role',version:'2',current:true},{characterId:'test.role',version:'1'}];
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const launches=[];
  const {app,windows}=await runShell({smoke:false,packageService,items,general:{silentMode:'recent'},history:[items[1]],startupTasks:[pending],betaNotice:false,launch:selection=>{
    launches.push(selection);
    return {context:{profile:{profileId:'test'}},ready:Promise.resolve({phase:'ready'}),view:()=>({phase:'ready',writable:true})};
  }});
  t.after(()=>app.emit('will-quit'));
  assert.equal(windows.length,0);assert.equal(launches.length,0);
  release();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(launches.length,1);assert.equal(launches[0].version,'1');assert.equal(windows.length,0);
  app.emit('second-instance');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(windows[0].visible,true);
});
test('beta notice shows the main window during silent startup without stopping role launch',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const items=[{characterId:'test.role',version:'1',current:true}];
  const launches=[];
  const {app,windows}=await runShell({smoke:false,packageService,items,general:{silentMode:'recent'},history:items,launch:selection=>{
    launches.push(selection);
    return {context:{profile:{profileId:'test'}},ready:Promise.resolve({phase:'ready'}),view:()=>({phase:'ready',writable:true})};
  }});
  t.after(()=>app.emit('will-quit'));
  assert.equal(windows[0].visible,true);
  assert.equal(launches.length,1);
  assert.equal(launches[0].version,'1');
});
test('silent startup opens the main window for missing history, missing characters and launch failures',async t=>{
  const items=[{characterId:'test.role',version:'1'},{characterId:'test.role',version:'2',current:true}];
  const attempts=[];
  for(const general of [{silentMode:'recent'},{silentMode:'character',characterId:'missing'},{silentMode:'character',characterId:'test.role'}]){
    const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
    const {app,windows}=await runShell({smoke:false,packageService,general,items,betaNotice:false,launch:selection=>{attempts.push(selection.version);throw Error('failed');}});
    t.after(()=>app.emit('will-quit'));
    assert.equal(windows[0].visible,true);
  }
  assert.deepEqual(attempts,['2']);
});
test('diagnostic queries require the management window and return the selected incident trace',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-diagnostic-shell-'));
  const {createSystemLogger}=require('../../dist/runtime/platform/system-logger.cjs'),diagnostics=createSystemLogger({root});
  const failure=await diagnostics.operation('package','preview',async()=>({error:'private content'}));
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,handlers}=await runShell({smoke:false,packageService,diagnostics});
  t.after(async()=>{app.emit('will-quit');await diagnostics.close();fs.rmSync(root,{recursive:true,force:true});});
  const invoke=handlers.get('platform:diagnostics'),main=windows[0];
  assert.ok((await invoke({sender:{}},'query',{})).error);
  const result=await invoke({sender:main.webContents,senderFrame:main.webContents.mainFrame},'incident',{incidentId:failure.incidentId});
  assert.equal(result.incident.incidentId,failure.incidentId);assert.ok(result.events.some(row=>row.code==='operation.started'));
  assert.equal(JSON.stringify(result).includes('private content'),false);
});
test('renderer resource diagnostics accept only the management window and preserve safe metadata',async context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-renderer-diagnostics-'));
  const {createSystemLogger}=require('../../dist/runtime/platform/system-logger.cjs'),diagnostics=createSystemLogger({root});
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,ipcMain}=await runShell({smoke:false,packageService,diagnostics});
  context.after(async()=>{app.emit('will-quit');await diagnostics.close();fs.rmSync(root,{recursive:true,force:true});});
  const main=windows[0],detail={kind:'resource',count:1,resourceType:'image',resourceScheme:'character',resource:'payload/body.png'};
  ipcMain.emit('platform:renderer-error',{sender:{},senderFrame:{}},detail);
  ipcMain.emit('platform:renderer-error',{sender:main.webContents,senderFrame:main.webContents.mainFrame},detail);
  const events=(await diagnostics.query({code:'renderer.error'})).events;
  assert.equal(events.length,1);assert.equal(events[0].details.resource,'payload/body.png');
  assert.equal(events[0].details.resourceType,'image');assert.equal(events[0].details.resourceScheme,'character');
});
test('startup timing reports accept only bounded first reports from the management window',async context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-startup-diagnostics-'));
  const {createSystemLogger}=require('../../dist/runtime/platform/system-logger.cjs'),diagnostics=createSystemLogger({root});
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,ipcMain}=await runShell({smoke:false,packageService,diagnostics});
  context.after(async()=>{app.emit('will-quit');await diagnostics.close();fs.rmSync(root,{recursive:true,force:true});});
  const main=windows[0],trusted={sender:main.webContents,senderFrame:main.webContents.mainFrame};
  ipcMain.emit('platform:startup',{sender:{},senderFrame:{}},'paint',10);
  ipcMain.emit('platform:startup',trusted,'paint',-1);
  ipcMain.emit('platform:startup',trusted,'unrecognized',10);
  const sourceTime=Date.now()-50;
  ipcMain.emit('platform:startup',trusted,'paint',123.7,undefined,sourceTime);
  ipcMain.emit('platform:startup',trusted,'paint',124);
  ipcMain.emit('platform:startup',trusted,'page-ready',42,'invalid');
  ipcMain.emit('platform:startup',trusted,'page-ready',45,'graph');
  ipcMain.emit('platform:startup',trusted,'page-ready',50,'graph');
  const events=(await diagnostics.query({code:'platform.startup.paint'})).events;
  assert.equal(events.length,1);
  assert.equal(events[0].details.durationMs,124);
  assert.equal(events[0].process,'renderer');
  assert.equal(events[0].details.sourceEpochMs,sourceTime);
  const pages=(await diagnostics.query({code:'platform.startup.page-ready'})).events;
  assert.equal(pages.length,1);
  assert.equal(pages[0].details.stage,'graph');
  assert.equal(pages[0].details.durationMs,45);
});
test('package activation restores the management window and only hands off files once',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,handlers}=await runShell({smoke:false,packageService});
  t.after(()=>app.emit('will-quit'));
  const main=windows[0],event={sender:main.webContents,senderFrame:main.webContents.mainFrame};
  main.hide();
  const file='C:\\角色 包\\示例.petpkg';
  app.packageOpens=new Set([file]);
  app.emit('second-instance');
  assert.equal(main.visible,true);
  const invoke=handlers.get('platform:library');
  assert.equal((await invoke(event,'view')).hasPackageOpens,true);
  assert.ok((await invoke({},'take-package-opens')).error);
  assert.deepEqual(Array.from((await invoke(event,'take-package-opens')).paths),[file]);
  assert.equal((await invoke(event,'take-package-opens')).paths.length,0);
});
test('management window loads while plugin restoration is pending and commands wait for it',async t=>{
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const packageService={onChange(){},restore:()=>pending,registry:{state:{records:[]}}};
  const {app,windows,handlers}=await runShell({smoke:false,packageService});
  t.after(()=>app.emit('will-quit'));
  assert.equal(windows.length,1);
  assert.equal(windows[0].visible,true);
  const main=windows[0],event={sender:main.webContents,senderFrame:main.webContents.mainFrame};
  const view=await handlers.get('platform:library')(event,'view',{});
  assert.equal(view.error,undefined);
  assert.deepEqual(view.items,[]);
  let finished=false;
  const opening=handlers.get('platform:packages')(event,'open-character-editor').then(result=>{finished=true;return result;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(finished,false);
  assert.equal(windows.length,1);
  release();
  assert.equal((await opening).ok,true);
  assert.equal(windows.length,2);
  await new Promise(resolve=>setTimeout(resolve,60));
  assert.ok(main.messages.some(([channel])=>channel==='platform:changed'));
});

test('shutdown waits for an in-flight plugin restoration before closing the package service',async t=>{
  let release,closed=false;
  const pending=new Promise(resolve=>{release=resolve;});
  const packageService={onChange(){},restore:()=>pending,close:async()=>{closed=true;},registry:{state:{records:[]}}};
  const {app,shell}=await runShell({smoke:false,packageService});
  t.after(()=>app.emit('will-quit'));
  const stopping=shell.closeForQuit();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(closed,false);
  release();
  assert.equal((await stopping).closed,true);
  assert.equal(closed,true);
});
test('shutdown retries unfinished service cleanup before closing the application database',async t=>{
  const calls=[];let attempts=0;
  const packageService={onChange(){},restore(){},close:async()=>calls.push('package'),registry:{state:{records:[]}}};
  const plugins={ready:Promise.resolve(),dispose:async()=>{calls.push('plugins');if(++attempts===1)throw Error('retry');}};
  const memoryEngine={close:async()=>calls.push('memory')},applicationData={close:()=>calls.push('database')};
  const {app,shell}=await runShell({smoke:false,packageService,plugins,memoryEngine,applicationData});
  t.after(()=>app.emit('will-quit'));
  assert.equal((await shell.closeForQuit()).closed,false);
  assert.deepEqual(calls,['package','plugins']);
  assert.equal((await shell.closeForQuit()).closed,true);
  assert.deepEqual(calls,['package','plugins','plugins','memory','database']);
});
test('host disconnect saves and stops roles without waiting for unavailable window confirmations',async t=>{
  const calls=[],item={characterId:'test.role',version:'1',current:true};
  const packageService={onChange(){},restore(){},close:async()=>calls.push('package'),registry:{state:{records:[]}}};
  const launch=()=>({context:{profile:{profileId:'test'}},ready:Promise.resolve({phase:'ready'}),view:()=>({phase:'ready',writable:true}),
    prepareClose:async()=>{calls.push('confirm');return false;},stop:async options=>{calls.push(['stop',options.confirmed]);return {closed:true};}});
  const {app,shell,windows}=await runShell({smoke:false,packageService,items:[item],launch});
  t.after(()=>app.emit('will-quit'));
  windows[0].webContents.executeJavaScript=async()=>{calls.push('form');return true;};
  assert.equal((await shell.controller.start(item)).ok,true);
  assert.equal((await shell.closeForQuit()).cancelled,true);
  const previous=[...calls];
  app.emit('desket:host-disconnected');
  assert.equal((await shell.closeForQuit()).closed,true);
  assert.deepEqual(calls,[...previous,['stop',true],'package']);
});
test('home data stays available while background chat initialization is pending',async t=>{
  let release,restored=false;
  const pending=new Promise(resolve=>{release=resolve;});
  const packageService={onChange(){},restore(){restored=true;},registry:{state:{records:[]}}};
  const {app,windows,handlers}=await runShell({smoke:false,packageService,startupTasks:[pending]});
  t.after(()=>app.emit('will-quit'));
  const main=windows[0],event={sender:main.webContents,senderFrame:main.webContents.mainFrame};
  assert.equal((await handlers.get('platform:library')(event,'view',{})).error,undefined);
  assert.equal(restored,false);
  let opened=false;
  const opening=handlers.get('platform:packages')(event,'open-character-editor').then(result=>{opened=true;return result;});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(opened,false);
  release();
  assert.equal((await opening).ok,true);
  assert.equal(restored,true);
});
test('diagnostic export uses the exact preview even when new events arrive before saving',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-diagnostic-preview-')),file=path.join(root,'report.zip');
  const {createSystemLogger}=require('../../dist/runtime/platform/system-logger.cjs'),diagnostics=createSystemLogger({root});
  const failure=await diagnostics.operation('package','preview',async()=>({error:'private content'}));
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,handlers}=await runShell({smoke:false,packageService,diagnostics,savePath:file,previewLanguage:{get:()=> 'en'}});
  t.after(async()=>{app.emit('will-quit');await diagnostics.close();fs.rmSync(root,{recursive:true,force:true});});
  const invoke=handlers.get('platform:diagnostics'),main=windows[0],event={sender:main.webContents,senderFrame:main.webContents.mainFrame};
  const preview=await invoke(event,'export-preview',{incidentId:failure.incidentId});assert.ok(preview.token);
  preview.events[0].details.password='private-injected';
  await diagnostics.event('task.after-preview',{module:'task'}).persisted;
  assert.equal((await invoke(event,'export',{token:preview.token})).ok,true);
  const yauzl=require('yauzl');
  const content=await new Promise((resolve,reject)=>yauzl.open(file,{lazyEntries:true},(error,zip)=>{
    if(error)return reject(error);let result='';zip.on('error',reject);zip.on('close',()=>resolve(result));zip.on('entry',entry=>{
      if(entry.fileName!=='events.jsonl'){zip.readEntry();return;}
      zip.openReadStream(entry,(streamError,stream)=>{if(streamError)return reject(streamError);const chunks=[];stream.on('data',chunk=>chunks.push(chunk));stream.on('error',reject);stream.on('end',()=>{result=Buffer.concat(chunks).toString('utf8');zip.readEntry();});});
    });zip.readEntry();
  }));
  assert.equal(content.includes('task.after-preview'),false);assert.equal(content.includes('private-injected'),false);
  assert.equal((await invoke(event,'export',{token:preview.token})).error!==undefined,true);
});
test('the character editor reuses its window, isolates commands and allows cancellation on quit',async t=>{
  const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
  const {app,windows,handlers,shell,dialogs}=await runShell({smoke:false,packageService});
  t.after(()=>app.emit('will-quit'));
  const send=(window,command,input)=>handlers.get('platform:packages')({sender:window.webContents,senderFrame:window.webContents.mainFrame},command,input);
  const main=windows[0];
  assert.equal((await send(main,'open-character-editor')).ok,true);
  const editor=windows[1];
  assert.equal(editor.hash,'character-editor');
  assert.equal(editor.options.titleBarStyle,'hidden');
  assert.equal(editor.options.titleBarOverlay.height,46);
  assert.deepEqual(editor.options.titleBarOverlay,main.options.titleBarOverlay);
  assert.ok((await send(editor,'view')).error);
  assert.ok((await send(main,'character-editor:view')).error);
  editor.webContents.takeUpload=token=>token==='drop'?fs.readFileSync(path.resolve(__dirname,'../../docs/package-examples/character/payload/body.png')):null;
  const draft=await send(editor,'character-editor:new',{upload:'drop',fileName:'body.png',name:'伙伴'});
  assert.ok(draft.token);
  editor.webContents.executeJavaScript=async script=>!script.includes('__desketCanRelease');
  editor.emit('close',{preventDefault(){}});
  assert.equal(editor.visible,false);
  await send(main,'open-character-editor');
  assert.equal(windows.length,2);
  assert.equal(editor.visible,true);
  assert.equal((await send(editor,'character-editor:view')).token,draft.token);
  editor.webContents.executeJavaScript=async()=> 'Discard changes?';
  editor.hide();
  assert.equal((await shell.closeForQuit()).cancelled,true);
  assert.equal(editor.visible,true);
  assert.equal(dialogs.at(-1)[0],editor);
  assert.equal(dialogs.at(-1)[1].message,'Discard changes?');
});
test('only frontend development lets the main window edit guide flags',async t=>{
  for(const [frontendDev,isPackaged] of [[true,false],[false,false],[true,true]]){
    const packageService={onChange(){},restore(){},registry:{state:{records:[]}}};
    const {app,windows:[main],handlers}=await runShell({smoke:false,frontendDev,isPackaged,packageService});
    t.after(()=>app.emit('will-quit'));
    const guide=input=>handlers.get('platform:library')({sender:main.webContents,senderFrame:main.webContents.mainFrame},'operation-guide',input);
    await guide({action:'dismiss',task:'models'});
    const result=await guide({action:'dev',flag:'models',value:true});
    const allowed=frontendDev&&!isPackaged;
    assert.equal(!!result.error,!allowed);
    assert.deepEqual((await guide({action:'read'})).dismissed,allowed?[]:['models']);
  }
});
test('only frontend development allows the platform renderer to reload its own page',async()=>{
  const dev=await runShell({frontendDev:true});
  assert.deepEqual(dev.navigation,{reload:false,otherFile:true,external:true});
  const standard=await runShell();
  assert.deepEqual(standard.navigation,{reload:true,otherFile:true,external:true});
  const packaged=await runShell({frontendDev:true,isPackaged:true});
  assert.deepEqual(packaged.navigation,standard.navigation);
});
test('packaged probe records success only after the screenshot has been written',async()=>{
  const result=await runShell();
  assert.equal(result.code,0);assert.equal(result.report.ok,true);
  assert.ok(result.writes[0].file.endsWith('.png'));
  assert.ok(result.writes[1].file.endsWith('.json'));
  assert.equal(result.dialogs.length,0);
});
test('persistent compositor failure exits the probe with failure and no user dialog',async()=>{
  const result=await runShell({captureError:true});
  assert.equal(result.code,1);assert.equal(result.report.ok,false);
  assert.equal(result.report.stage,'probe-capture');assert.match(result.report.error,/UnknownVizError/);
  assert.equal(result.captures,4);assert.equal(result.dialogs.length,0);
  assert.equal(result.writes.some(entry=>entry.file.endsWith('.png')),false);
});
test('a real non-smoke window load failure still displays a startup error',async()=>{
  const result=await runShell({smoke:false,loadError:true});
  assert.equal(result.code,1);assert.equal(result.dialogs.length,1);
  assert.equal(result.dialogs[0][0],'平台未能打开');assert.equal(result.writes.length,0);
});
test('a transient compositor failure can recover without accepting an empty image',async()=>{
  let calls=0;
  const png=await captureProbe({webContents:{capturePage:async()=>{
    calls++;
    if(calls===1)throw Error('UnknownVizError');
    return {isEmpty:()=>calls===2,toPNG:()=>Buffer.from('ready')};
  }}});
  assert.equal(calls,3);assert.equal(png.toString(),'ready');
});
test('platform quit barrier survives partial role disposal and coalesces duplicate quits until lease release',async()=>{
  const {createLegacyHost}=require('../../dist/runtime/platform/legacy-host.cjs'),{ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs'),{randomUUID}=require('node:crypto');
  const app=new EventEmitter(),handlers=new Map();let allowed=0,pluginDisposals=0,host,window,releaseFault=true,saves=0,successfulRelease=0;
  Object.assign(app,{requestSingleInstanceLock:()=>true,whenReady:()=>Promise.resolve(),getFileIcon:async()=>({}),quit(){const event={preventDefault(){this.prevented=true;}};app.emit('before-quit',event);if(!event.prevented)allowed++;}});
  class Window extends EventEmitter{
    constructor(){super();window=this;this.webContents={setWindowOpenHandler(){},on(){},send(){},executeJavaScript:async()=>true};}
    async loadFile(){}show(){}focus(){}isDestroyed(){return false;}isMinimized(){return false;}
  }
  const mockRequire=id=>id==='desket-host'?{Tray:class extends EventEmitter{isDestroyed(){return false;}setContextMenu(){}setToolTip(){}},Menu:{buildFromTemplate:x=>x},nativeImage:{createFromPath:()=>({})},BrowserWindow:Window,ipcMain:Object.assign(new EventEmitter(),{handle:(name,fn)=>handlers.set(name,fn)}),dialog:{showErrorBox(){}}}:id==='./renderer-page.cjs'?require('../../dist/runtime/renderer-page.cjs'):id==='./product.cjs'?require('../../dist/runtime/product.cjs'):id==='../../src/desktop/platform-window.json'?require('../../src/desktop/platform-window.json'):id.startsWith('./platform/')||id==='./role-window-visibility.cjs'||id==='./model-usage.cjs'?require('../../dist/runtime/'+id.slice(2)):require(id);
  const context={module:{exports:{}},require:mockRequire,__dirname:path.resolve(__dirname,'../../src'),process:{argv:[]},setTimeout,clearTimeout,setInterval,clearInterval,Buffer};vm.runInNewContext(source,context);
  const pack={schemaVersion:1,characterId:'test.b03',packageVersion:'1.0.0'},profile={schemaVersion:1,characterId:pack.characterId,profileId:randomUUID()};
  context.module.exports({app,settings:{liveRoles:new Map(),multiRole:()=>({version:1,maxInstances:4,autoRestore:false,roster:[]}),saveMultiRole(){},recordLaunch(){}},characterLibrary:{view:()=>({items:[]}),resolve:()=>({manifest:pack}),select(){}},plugins:{ready:Promise.resolve(),ui:()=>({revision:0,items:[{kind:'action',command:'launch'}]}),get:()=>true,dispose:async()=>{pluginDisposals++;}},launch:()=>host=createLegacyHost({binding:{pack,profile,instance:{...pack,profileId:profile.profileId,instanceId:randomUUID(),worldId:randomUUID()}},leases:new ProfileLeases(),create:scope=>{
    scope.own(()=>{if(releaseFault)throw Error('owned release fault');});scope.own(()=>{successfulRelease++;});return {start(){},save(){saves++;}};
  },restart(){}}),ROOT:'isolated-root'});
  await new Promise(r=>setImmediate(r));const event={sender:window.webContents,senderFrame:window.webContents.mainFrame};
  assert.equal((await handlers.get('platform:library')(event,'start',{...pack,version:'1.0.0'})).ok,true);
  app.quit();app.quit();await new Promise(r=>setImmediate(r));await new Promise(r=>setImmediate(r));
  assert.equal(host.view().phase,'dispose-failed');assert.equal(host.view().writable,true);assert.equal(allowed,0);assert.equal(pluginDisposals,0);assert.equal(saves,1);assert.equal(successfulRelease,1);
  releaseFault=false;app.quit();app.quit();for(let i=0;i<5;i++)await new Promise(r=>setImmediate(r));
  assert.equal(host.view().writable,false);assert.equal(saves,1);assert.equal(successfulRelease,1);assert.equal(pluginDisposals,1);assert.equal(allowed,1);
});

test('locate targets the requested running character even when another character has focus', async t => {
  const commands = [];
  const packageService = { onChange() {}, restore() {}, registry: { state: { records: [] } } };
  const { app, windows, handlers } = await runShell({
    smoke: false, packageService,
    launch: ({ characterId }) => ({
      context: { profile: { profileId: characterId } },
      ready: Promise.resolve({ phase: 'ready' }),
      view: () => ({ phase: 'ready', writable: true }),
      command(name) { commands.push([characterId, name]); return { ok: true }; },
    }),
  });
  t.after(() => app.emit('will-quit'));
  const sender = windows[0].webContents;
  const invoke = (name, input) => handlers.get('platform:library')({sender, senderFrame: sender.mainFrame}, name, input);
  const first = await invoke('start', { characterId: 'example.first', version: '1' });
  const second = await invoke('start', { characterId: 'example.second', version: '1' });
  assert.ok(first.ok && second.ok);
  assert.equal((await invoke('locate', { instanceId: first.instanceId })).ok, true);
  assert.deepEqual(commands, [['example.first', 'locate']]);
});

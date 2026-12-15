// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {rendererPage}=require('./renderer-page.cjs');
const {BrowserWindow,ipcMain,dialog,Tray,Menu,nativeImage,shell}=require('desket-host'),path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const Product=require('./product.cjs');const platformWindowOptions=require('../../src/desktop/platform-window.json');
const {createMultiRoleController}=require('./platform/multi-role-controller.cjs');
const UI=require('./platform/ui-contributions.cjs');
const windowColors={light:{color:'#f4f4f6',symbolColor:'#18181b'},dark:{color:'#18181c',symbolColor:'#f0f0f4'}};
module.exports=function({app,characterLibrary,settings,plugins,content,packageService,launch,singleInstanceOwned=false,smoke=false,restartProbe=false,startupProbe=false,connectionsProbe=false,resourcesProbe=false,QA,ROOT,runtimeServices,requestBudget,worldCoordinator,previewLanguage,diagnostics,startupTasks=[]}){
  let window,controller,tray,exiting=false,startupStage='window',identified=null;
  let currentAppearance='light';
  const caption=appearance=>process.platform==='win32'?{titleBarStyle:'hidden',titleBarOverlay:{...windowColors[appearance],height:46}}:{};  let editorWindow, editorLoading;
  const fromEditor=event=>editorWindow&&!editorWindow.isDestroyed()&&event.sender===editorWindow.webContents&&event.senderFrame===editorWindow.webContents.mainFrame;
  async function showEditor(title){
    if(!editorWindow || editorWindow.isDestroyed()){
      const editor=new BrowserWindow({
        title:typeof title==='string'?title.slice(0,80):Product.DISPLAY_NAME,
        width:1200,height:850,minWidth:820,minHeight:600,show:false,autoHideMenuBar:true,
        backgroundColor:windowColors[currentAppearance].color,
        ...caption(currentAppearance),        webPreferences:{preload:path.join(ROOT,'dist/host/platform-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false},
      });
      editorWindow=editor;
      if(process.platform==='win32')editor.setWindowButtonsTheme?.(currentAppearance);      editor.webContents.setWindowOpenHandler(()=>({action:'deny'}));
      editor.webContents.on('will-navigate',event=>event.preventDefault());
      editor.on('close',event=>{
        if(shutdown.view().phase==='ready')return;
        event.preventDefault();
        editor.hide();
      });
      editor.once('closed',()=>{if(editorWindow===editor)editorWindow=null;});
      editorLoading=editor.loadFile(rendererPage('platform.html'),{hash:'character-editor'}).catch(error=>{
        editor.destroy();
        throw error;
      });
    }
    await editorLoading;
    if(editorWindow.isMinimized())editorWindow.restore();
    editorWindow.show();
    editorWindow.focus();
    return {ok:true};
  }
  async function confirmEditor(message){
    if(typeof message!=='string'||!message||message.length>1000)return {approved:false};
    const result=await dialog.showMessageBox(editorWindow,{type:'question',message,
      buttons:[native(($)=>$['native-unsaved-settings-discard']),native(($)=>$['native-confirm-cancel'])],defaultId:1,cancelId:1});
    return {approved:result.response===0};
  }
  const errors=[];let changeTimer,collectionImport=null,multiChat=null;
  const openMultiChat=async()=>{if(!multiChat)throw Error('共同聊天服务尚未就绪');if(!controller.view().canManage)throw Error('平台正在停止');navigate({page:'runtime',section:'chat'});return {ok:true};};
  function notifyChanged(){if(changeTimer)return;changeTimer=setTimeout(()=>{changeTimer=null;updateTray();if(window&&!window.isDestroyed())window.webContents.send('platform:changed');},40);changeTimer.unref?.();}
  // Management probes are platform-owned and must not borrow a role's log store.
  let probeLogger;
  const show=()=>{exiting=false;if(!window||window.isDestroyed())return;if(window.isMinimized())window.restore();window.show();window.focus();};
  const navigate=target=>{show();if(window&&!window.isDestroyed())window.webContents.send('platform:navigate',target);};
  const leaveGraph=()=>!window||window.isDestroyed()?true:window.webContents.executeJavaScript('window.RelationGraph?.leave() ?? true');
  if(!smoke&&!singleInstanceOwned&&!app.requestSingleInstanceLock()){app.quit();return {show};}
  if(smoke&&!app.isReady?.())app.disableHardwareAcceleration();
  controller=createMultiRoleController({library:characterLibrary,launch,config:()=>settings.multiRole(),saveConfig:value=>settings.saveMultiRole(value),onFocus:id=>{runtimeServices?.focus(id);const live=settings.liveRoles.get(id);if(live)settings.live=live;},onStarted:selection=>settings?.recordLaunch(selection),onChange:notifyChanged,diagnostics});
  if(packageService){packageService.runtimeView=()=>controller.view();packageService.onChange(notifyChanged);}
  const trusted=event=>window&&!window.isDestroyed()&&event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame;  const devTools=!app.isPackaged&&process.argv.includes('--frontend-dev');  if(devTools){    const sampleMemory=require('./platform/memory-diagnostics.cjs').createMemoryDiagnostics({app,BrowserWindow,runtimeServices,packageService,characterLibrary});    ipcMain.handle('platform:dev-memory',(event,detail)=>{      if(!trusted(event))throw Error('DevTools is available from the platform window.');      return sampleMemory(detail===true);    });    app.once('will-quit',()=>ipcMain.removeHandler('platform:dev-memory'));  }
  const Language=require('./platform/language.cjs');let languageStore;
  const language=()=>languageStore||=Language.createLanguageStore(settings.root);
  const currentLanguage=()=>previewLanguage?.get()||language().get();
  const native=key=>{let locale;try{locale=currentLanguage();}catch{locale=Language.DEFAULT;}return Language.nativeText(locale,key);};
  const nativeUi=(source,values)=>{let locale;try{locale=currentLanguage();}catch{locale=Language.DEFAULT;}return require('./platform/native-dialog-i18n.cjs').text(locale,source,values);};  if(diagnostics){    const pendingExports=new Map();    const forgetExport=token=>{const item=pendingExports.get(token);if(item?.timer)clearTimeout(item.timer);pendingExports.delete(token);};    const rendererError=(event,detail)=>{      if(!trusted(event)||!['script','resource','unhandled-rejection'].includes(detail?.kind))return;      diagnostics.event('renderer.error',{module:'renderer',process:'renderer',category:'error',level:'error',status:'failed',details:{reason:detail.kind,count:detail.count,windowId:event.sender.id,resourceType:detail.resourceType,resourceScheme:detail.resourceScheme,resource:detail.resource}});    };    ipcMain.on('platform:renderer-error',rendererError);    ipcMain.handle('platform:diagnostics',async(event,command,input={})=>{      if(!trusted(event))return {error:'Diagnostic access denied'};      try{        if(command==='overview'){          const snapshot=await diagnostics.query({limit:1},{overview:true});return snapshot.overview;        }        if(command==='runs')return {runs:await diagnostics.runs()};        if(command==='snapshot')return diagnostics.query(input,{overview:true});        if(command==='query')return diagnostics.query(input);        if(command==='trace')return diagnostics.query({traceId:input.traceId,limit:1000});        if(command==='incident'){          const match=await diagnostics.query({incidentId:input.incidentId,limit:1}),incident=match.events[0];          return incident?.traceId?{incident,...await diagnostics.query({traceId:incident.traceId,limit:1000})}:{incident:incident||null,...match};        }        if(command==='copy-incident'){          const report=await require('./platform/diagnostic-export.cjs').prepareExport(diagnostics,{incidentId:input.incidentId});          require('desket-host').clipboard.writeText(JSON.stringify({incidentId:report.incidentId,gaps:report.gaps,events:report.events},null,2));return {ok:true};        }        if(command==='settings')return input.level?diagnostics.setLevel(input.level):{health:diagnostics.health()};        if(command==='clear'){          const zh=currentLanguage().startsWith('zh');          const choice=await dialog.showMessageBox(window,{type:'question',message:zh?'清理已结束的历史日志？':'Clear logs from completed sessions?',buttons:zh?['清理','取消']:['Clear','Cancel'],defaultId:1,cancelId:1});          return choice.response===0?diagnostics.clearHistory({runId:input.runId}):{cancelled:true};        }        if(command==='export-preview'){          const report=await require('./platform/diagnostic-export.cjs').prepareExport(diagnostics,input),token=require('node:crypto').randomUUID();          for(const [key,value] of pendingExports)if(value.expires<Date.now())forgetExport(key);          if(pendingExports.size>=2)forgetExport(pendingExports.keys().next().value);          const timer=setTimeout(()=>forgetExport(token),300000);timer.unref?.();          pendingExports.set(token,{report:JSON.parse(JSON.stringify(report)),expires:Date.now()+300000,busy:false,timer});return {...report,token};        }        if(command==='export'){          if(!input||Object.keys(input).some(key=>key!=='token'))throw Error('Invalid diagnostic export');          const prepared=pendingExports.get(input.token);if(!prepared||prepared.expires<Date.now()||prepared.busy)throw Error('Diagnostic preview expired');          prepared.busy=true;          try{          const zh=currentLanguage().startsWith('zh'),selected=await dialog.showSaveDialog(window,{title:zh?'导出诊断包':'Export diagnostics',defaultPath:'desket-diagnostics-'+new Date().toISOString().slice(0,10)+'.zip',filters:[{name:zh?'诊断包':'Diagnostics',extensions:['zip']}]});          if(selected.canceled||!selected.filePath)return {cancelled:true};          const result=await require('./platform/diagnostic-export.cjs').writeExport(selected.filePath,prepared.report,{version:app.getVersion()});          forgetExport(input.token);          diagnostics.event('diagnostics.exported',{module:'log',category:'action',details:{count:result.count}});          return result;          }finally{prepared.busy=false;}        }        throw Error('Invalid diagnostic command');      }catch(error){        diagnostics.event('diagnostics.command.failed',{module:'log',category:'error',level:'error',status:'failed',details:{command},error});        return {error:currentLanguage().startsWith('zh')?'诊断操作未完成。':'The diagnostic operation could not be completed.'};      }    });    app.once('will-quit',()=>{for(const token of pendingExports.keys())forgetExport(token);ipcMain.removeListener('platform:renderer-error',rendererError);ipcMain.removeHandler('platform:diagnostics');});  }
  Language.registerLanguage({ipcMain,BrowserWindow,store:{get:currentLanguage,set:value=>previewLanguage?previewLanguage.set(value):language().set(value)},trusted,onChange:value=>{app.emit('desket:language-changed',value);updateTray();}});
  ipcMain.handle('platform:appearance',(event,appearance)=>{
    if(!trusted(event)||(appearance!=='light'&&appearance!=='dark'))return;
    currentAppearance=appearance;
    if(editorWindow&&!editorWindow.isDestroyed()){      editorWindow.setBackgroundColor(windowColors[appearance].color);      if(process.platform==='win32')editorWindow.setWindowButtonsTheme?.(appearance);    }    app.emit('desket:appearance-changed',appearance);
    const colors=windowColors[appearance];
    window.setBackgroundColor(colors.color);
    if (process.platform === 'win32') {      if (window.setWindowButtonsTheme) window.setWindowButtonsTheme(appearance);      else window.setTitleBarOverlay({ ...colors, height: 46 });    }
  });
  const activity=require('./platform/activity-gate.cjs').createActivityGate();  const startupMark=stage=>diagnostics?.event('platform.startup.'+stage,{module:'platform',category:'performance',details:{durationMs:Math.round(require('node:perf_hooks').performance.now())}});  const startupCore=Promise.resolve(plugins?.ready).then(()=>startupMark('core-ready'));  const startupServices=Promise.all([startupCore,...startupTasks]).then(()=>packageService?.restore()).then(()=>{startupMark('services-ready');notifyChanged();});  startupServices.catch(()=>{});  if(diagnostics){    const seen=new Set();    const reportStartup=(event,stage,durationMs,page,sourceEpochMs)=>{      if(!trusted(event)||!['paint','data-ready','interactive','page-ready'].includes(stage)||!Number.isFinite(durationMs)||durationMs<0||durationMs>300000)return;      if(stage==='page-ready'&&!['home','library','graph','runtime','role','settings','plugins','packages','diagnostics','archive','devtools'].includes(page))return;      const key=stage==='page-ready'?stage+':'+page:stage;if(seen.has(key))return;seen.add(key);      const sourceTime=Number.isFinite(sourceEpochMs)&&sourceEpochMs>=Date.now()-300000&&sourceEpochMs<=Date.now()+5000?Math.round(sourceEpochMs):undefined;      diagnostics.event('platform.startup.'+stage,{module:'platform',process:'renderer',category:'performance',details:{durationMs:Math.round(durationMs),windowId:event.sender.id,sourceEpochMs:sourceTime,...(stage==='page-ready'?{stage:page}:{})}});    };    ipcMain.on('platform:startup',reportStartup);    app.once('will-quit',()=>ipcMain.removeListener('platform:startup',reportStartup));  }
  const formCommands=new Set(['confirm','unsaved','defaults','appearance-mode','connection-save','api-save','extensions-save','role-save','worldbook-save','collection-book-save']);
  const reads=new Set(['ui','plugins','view','portrait','theme','collection-theme','scenario-backdrop','inspect-settings-probe','quit','status']);
  const graphReads=new Set(['initialize','group','view','canon-page','evidence']);
  const chatCommands=new Set(['view','visibility','ack','start','stop','insert','scenario-backdrop','scenario-stage-focus','retry-round','settings','preferences','summary','cancel-summary','confirm','retry-save','rebind','delete','clear','backup','restore']);
  const packageTraces=new Map();  const passiveCommands=new Set(['view','ui','status','portrait','theme','collection-theme','scenario-backdrop','inspect-settings-probe','ack','visibility','initialize','group','canon-page','evidence','diagnostic-log']);  const diagnosticModules={'platform:library':'instance','platform:packages':'package','platform:settings':'settings','platform:chat':'chat','platform:archive':'storage','platform:graph':'graph'};  const bind=(channel,handler)=>ipcMain.handle(channel,async(event,command,input={})=>{
    const editing=channel==='platform:packages'&&typeof command==='string'&&command.startsWith('character-editor:');
    if(editing?!fromEditor(event):!trusted(event))return {error:nativeUi(($) => $['native-use-platform-management-window-action'])};    try{await (channel==='platform:library'&&command==='view'?startupCore:startupServices);}catch(error){return {error:error.message||nativeUi(($) => $['native-error-platform-operation-failed'])};}    if(channel==='platform:chat'&&command==='visibility'&&input?.visible===false){multiChat?.stopText();return {ok:true};}
    const execute=async()=>{      let ticket;      try{ticket=activity.enter({read:reads.has(command)||channel==='platform:graph'&&graphReads.has(command)||channel==='platform:chat'&&command==='ack',form:channel==='platform:settings'&&formCommands.has(command)||channel==='platform:graph'&&command==='write'});return require('./platform/native-dialog-i18n.cjs').translateErrorResult(await handler(event,command,input,ticket),nativeUi);}      catch(error){diagnostics?.event('operation.exception',{module:diagnosticModules[channel]||'platform',category:'error',level:'error',status:'failed',details:{command},error});return {error:error.message?require('./platform/native-dialog-i18n.cjs').translateKnownMessage(error.message,nativeUi):nativeUi(($) => $['native-error-platform-operation-failed']),...(error.code?{code:error.code,details:error.details}:{})};}      finally{ticket?.close();}    };    if(!diagnostics||typeof command!=='string'||passiveCommands.has(command))return execute();    const remembered=channel==='platform:packages'&&command==='install'?packageTraces.get(input?.token):null;    if(remembered&&remembered.expires<Date.now())packageTraces.delete(input.token);    const scope={characterId:input?.characterId,instanceId:input?.instanceId,packageVersion:input?.version,...(remembered&&remembered.expires>=Date.now()?{traceId:remembered.traceId}:{})};    return diagnostics.operation(diagnosticModules[channel]||'platform',command,async()=>{      const result=await execute();      if(channel==='platform:packages'&&command==='preview'&&typeof result?.token==='string'){        if(packageTraces.size>=64)packageTraces.delete(packageTraces.keys().next().value);        packageTraces.set(result.token,{traceId:diagnostics.context().traceId,expires:Date.now()+600000});      }      if(channel==='platform:packages'&&command==='install')packageTraces.delete(input?.token);      return result;    },scope);
  });
  bind('platform:chat',async(_event,name,input,ticket)=>{
    if(!multiChat||!chatCommands.has(name)||!input||typeof input!=='object'||Array.isArray(input))throw Error('共同聊天操作不可用');
    const cancel=()=>{if(name==='summary')multiChat.cancelSummary();};
    ticket.signal.addEventListener('abort',cancel,{once:true});
    try{return await multiChat.command(name,input,ticket);}finally{ticket.signal.removeEventListener('abort',cancel);}
  });
  function graphService(input){
    const ui=plugins?.ui();
    const service=plugins?.get('graph.readonly','graph');
    if(!service||!ui?.items.some(item=>item.kind==='navigation'&&item.page==='graph'))throw Error('请先在插件启用人物关系网。');
    UI.assertRevision(ui,input.uiRevision);
    return service;
  }
  bind('platform:graph',async(_event,command,input,ticket)=>{
    await plugins?.ready;
    ticket.check();
    if(command==='open'){
      const service=graphService(input);
      if(!input.characterId)return service.open();
      const pack=characterLibrary.resolve(input.characterId,input.version);
      const self=settings.series.self(input.characterId,input.version,pack.read('profile'));
      const groupId=content.groupFor(input.characterId);
      return service.open({groupId,nodeId:'entity:'+groupId+':'+self.entityId});
    }
    if(command==='write'){
      const service=plugins?.get('graph.profiles','profiles');
      if(!service)throw Error('人物关系网插件已停用。');
      return service.write(input);
    }
    const service=plugins?.get('graph.readonly','graph');
    if(!service)throw Error('人物关系网插件已停用。');
    return service.read(command,input);
  });
  bind('platform:library',async(event,command,input={},ticket)=>{
    if(!trusted(event))return {error:'请从平台管理窗口操作。'};
    try{
      await plugins?.ready;
      ticket.check();
      if(command==='multi-chat')return openMultiChat();
      if(command==='collection-theme'&&content)return require('./platform/ui-theme.cjs').resolveCollection(characterLibrary,content,input);
      if(command==='view')return {collectionRevision:packageService?.registry.state.generation,multiChat:multiChat?.status(),...(content?content.decorate(controller.view()):controller.view()),world:worldCoordinator?.view(),pluginInteractions:(packageService?.plugins?.view().runtime||[]).filter(r=>r.running).flatMap(r=>(r.interactions||[]).map(i=>({hash:r.contentHash,packageId:r.packageId,id:i.id,title:i.title}))),budget:requestBudget?.view(),launchHistory:settings?.launchHistory()||[],shutdown:shutdown.view(),ui:plugins?.ui(),libraryAvailable:!plugins||!!plugins.get('library.service','library'),canLaunch:!plugins||!!plugins.get('character.runtime','desktop'),version:app.getVersion()};
      if(command==='portrait'){
        const pack=characterLibrary.resolve(input.characterId,input.version),relative=pack.manifest.presentation?.avatar;
        if(!relative)return {url:null};const file=pack.file(relative),type={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}[path.extname(file).toLowerCase()];
        if(!type||fs.statSync(file).size>2*1024*1024)return {url:null};return {url:'data:'+type+';base64,'+fs.readFileSync(file).toString('base64')};
      }
      if(command==='theme')return require('./platform/ui-theme.cjs').resolve(characterLibrary,input);
      if(command==='identify'||command==='select-import-folder'){
        identified=null;controller.cancelPreview();
        if(!controller.view().canManage)throw Error('请先保存并返回平台，再导入资源。');
        if(plugins&&!plugins.get('library.service','library'))throw Error('请先启用角色与素材库。');
        let folder=command==='identify'?input.path:undefined;
        if(folder!==undefined&&(typeof folder!=='string'||folder.length>4096))throw Error('资源路径无效。');
        if(smoke&&folder){const rel=path.relative(path.resolve(QA),path.resolve(folder));if(rel.startsWith('..')||path.isAbsolute(rel))throw Error('隔离资源必须位于本次验证目录。');}
        if(!folder){const selected=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-import-character-or-media-folder']),properties:['openDirectory']});ticket.check();if(selected.canceled)return {cancelled:true};folder=selected.filePaths[0];}
        if(command==='select-import-folder')return {path:folder};
        folder=path.resolve(folder);if(!fs.statSync(folder).isDirectory())throw Error('请拖入或选择资源文件夹。');
        if(fs.existsSync(path.join(folder,'character-pack.json')))throw Error('角色资源请在资源包页面导入 v4 .petpkg。');
        const inventory=require('./platform/content-library.cjs').inspect(folder),token=require('node:crypto').randomUUID();
        identified={folder,token,time:Date.now()};return {kind:'media',token,name:path.basename(folder),files:inventory.files.length,bytes:inventory.bytes};
      }
      if(command==='identify-bind'){
        if(!controller.view().canManage)throw Error('请先保存并返回平台，再导入资源。');
        if(!identified||identified.token!==input.token||Date.now()-identified.time>600000)throw Error('识别结果已过期，请重新选择文件夹。');
        return content.preview(identified.folder,input);
      }
      if(command==='quit'){setImmediate(()=>app.quit());return {ok:true};}
      if(command==='graph'){
        graphService(input);
        navigate({page:'graph',characterId:input.characterId,version:input.version});
        return {ok:true};
      }
      if(command==='inspect-settings-probe'&&smoke&&process.argv.includes('--platform-settings-probe')){
        const loaded=Object.keys(require.cache);return {roleModulesLoaded:loaded.some(file=>/[\\/]dist[\\/]runtime[\\/](?:state|canon)\.cjs$/.test(file)),libraryModulesLoaded:loaded.some(file=>/[\\/](?:character-library|content-library)\.cjs$/.test(file)),sceneModuleLoaded:loaded.some(file=>/[\\/]plugins[\\/]scene-runtime\.cjs$/.test(file)),presentationModuleLoaded:loaded.some(file=>/[\\/]plugins[\\/]presentation-runtime\.cjs$/.test(file)),interactionModuleLoaded:loaded.some(file=>/[\\/]plugins[\\/]interaction-runtime\.cjs$/.test(file)),routineModuleLoaded:loaded.some(file=>/[\\/]plugins[\\/]routine-(?:runtime|policy)\.cjs$/.test(file))};
      }
      if(command==='exit-settings-probe'&&smoke&&process.argv.includes('--platform-settings-probe')){if(controller.view().runtime.leaseHeld)throw Error('角色仍持有写入租约');setImmediate(()=>app.quit());return {ok:true};}
      if(command==='hide-settings-probe'&&smoke&&process.argv.includes('--platform-settings-probe')){setTimeout(()=>window.close(),10);return {ok:true};}
      if(command==='preview'&&smoke){
        if(!controller.view().canManage)throw Error('请先保存并返回平台，再导入资源。');
        controller.cancelPreview();
        const fixture=smoke&&process.argv.find(arg=>arg.startsWith('--character-import-root='))?.slice(24);
        if(fixture)return controller.preview(fixture);
        if(smoke)throw Error('隔离验证未指定测试资源包。');
        const chosen=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-choose-character-extension-assets-folder']),properties:['openDirectory']});
        ticket.check();
        if(window.isDestroyed())return {cancelled:true};
        return chosen.canceled?controller.cancelPreview():controller.preview(chosen.filePaths[0]);
      }
      if(command==='cancel'){identified=null;return controller.cancelPreview();}
      if(command==='install'&&smoke)return controller.install(input.token);
      if(command==='start'||command==='restore'){if(settings?.busy)throw Error('正在保存设置，请稍后再启动角色');if(plugins){UI.assertRevision(plugins.ui(),input.uiRevision);if(!plugins.get('character.runtime','desktop')||!plugins.ui().items.some(i=>i.kind==='action'&&i.command==='launch'&&(!input.actionId||i.id===input.actionId)))throw Error('请先在插件启用“桌面陪伴”及其依赖');}return command==='restore'?await controller.restore():await controller.start(input);}
      if(['show','hide','chat'].includes(command))return await controller[command](input);
      if(command==='select'){controller.focus(input.instanceId);return {ok:true};}
      if(command==='budget')return requestBudget?.view();
      if(command==='world-start'){if(!controller.view().canManage)throw Error('平台正在停止');return worldCoordinator.start({instanceIds:input.instanceIds,kind:input.kind});}
      if(command==='world-plugin-start'){if(!controller.view().canManage||!packageService?.plugins||!worldCoordinator)throw Error('插件互动暂不可用');return packageService.operation(()=>packageService.plugins.startInteraction(input.hash,input.id,input.instanceIds,worldCoordinator));}
      if(command==='world-cancel')return worldCoordinator.cancel(input.sessionId);
      if(command==='series')return settings.series.view(input);
      if(command==='series-bind'||command==='series-unbind'){
        const involved=new Set([input.characterId,input.targetCharacterId,...settings.series.bindingTargets(input)]);
        if(controller.view().instances.some(r=>r.leaseHeld&&involved.has(r.characterId)))throw Error('请先停止绑定涉及的角色再更新系列身份');
        const result=command==='series-bind'?settings.series.bind(input):settings.series.unbind(input);controller.changed();return result;
      }
      if(command==='runtime-inspect')return runtimeServices?.inspect();
      if(command==='capacity'){if(input.revision!==settings.core().revision)throw Error('设置已改变，请重新载入');if(!Number.isInteger(input.maxInstances)||input.maxInstances<controller.view().instances.filter(r=>r.leaseHeld).length)throw Error('请先停止多余角色再降低容量');const saved=settings.saveMultiRole({...settings.multiRole(),maxInstances:input.maxInstances});controller.changed();return saved;}
      if(command==='resync'){const row=controller.view().instances.find(r=>r.instanceId===input.instanceId),live=row&&settings.liveRoles.get(row.instanceId);if(!live)throw Error('运行角色不存在');await live.run(()=>live.apply(settings.resolve(live.characterId,live.version),live.config?.()));requestBudget?.resume(live.instanceId);controller.markSync(live.instanceId,'');return {ok:true};}
      if(command==='stop'){if(!await window.webContents.executeJavaScript('window.PlatformSettings.leave()'))return {cancelled:true};return await controller.stop(input);}
      if(command==='restart'){ticket.close();const prepared=await shutdown.prepare('quit');if(!prepared.ready)return prepared;if(smoke)return {ok:true,restarting:true};app.relaunch();app.quit();return {ok:true,restarting:true};}
      return {error:'未知的平台操作。'};
    }catch(error){diagnostics?.event('library.operation.failed',{module:'instance',category:'error',level:'error',status:'failed',details:{command},error});return {error:error.message};}
  });
  if(packageService){
    // The same trusted main-frame/activity boundary as settings and role control.
    bind('platform:packages',async(event,command,input,ticket)=>{
      await plugins?.ready;ticket.check();
      if(command==='open-character-editor')return showEditor(input.title);
      if(command.startsWith('character-editor:')){
        if(command==='character-editor:confirm')return confirmEditor(input.message);
        const result=await runEditor(command,input,()=>ticket.check());
        ticket.check();
        return result;
      }
      return packageCommands(command,input,ticket);
    });
    const runPackages=require('./platform/package-controller.cjs').createPackageController({
      service:packageService,dialog,window:()=>window,copyText:text=>require('desket-host').clipboard.writeText(text),translate:nativeUi,
    });
    const runEditor=require('./platform/package-controller.cjs').createPackageController({
      service:packageService,dialog,window:()=>editorWindow,translate:nativeUi,onClose:close=>app.once('will-quit',close)
    });
    async function packageCommands(command,input,ticket){const result=await runPackages(command,input,()=>ticket.check());ticket.check();return result;}
  }
  let readArchive;
  bind('platform:archive',async(event,command,input={},ticket)=>{await plugins?.ready;ticket.check();readArchive??=require('./character-archive.cjs').createLibraryArchive({library:characterLibrary,content,shell});return readArchive(command,input);});
  bind('platform:settings',async(event,command,input={},ticket)=>{
    if(!trusted(event)||!settings)return {error:'请从平台管理窗口操作。'};    input??={};
    if(command==='confirm'){if(typeof input.message!=='string'||input.message.length>1000)return {approved:false};const result=await dialog.showMessageBox(window,{type:'question',message:input.message,buttons:[native(($) => $['native-confirm-continue']),native(($) => $['native-confirm-cancel'])],defaultId:1,cancelId:1});return {approved:result.response===0};}
    if(command==='unsaved'){const result=await dialog.showMessageBox(window,{type:'question',message:native(($) => $['native-unsaved-settings-title']),detail:native(($) => $['native-unsaved-settings-detail']),buttons:[native(($) => $['native-unsaved-settings-save']),native(($) => $['native-unsaved-settings-discard']),native(($) => $['native-confirm-cancel'])],defaultId:0,cancelId:2});return {choice:result.response};}
    await plugins?.ready;
    ticket.check();
    if(command==='ui')return plugins.ui();
    if(command==='plugins')return plugins.view();
    if(settings.busy)return {error:'设置操作正在进行，请稍后重试。'};
    if(command==='plugin-toggle'){
      if(!input.enabled&&!await window.webContents.executeJavaScript('window.PlatformSettings.leave()'))return {error:'已取消插件变更'};
      if(settings.busy)return {error:'设置操作正在进行，请稍后重试。'};
      settings.busy=true;let stopped=false;
      try{
        let revision=input.revision;
        if(input.id==='business.relationship-graph'&&!input.enabled){
          if(plugins.view().revision!==revision)throw Error('插件设置已改变，请重新载入');
          if(!await leaveGraph())return {error:'已保留人物关系网草稿。'};
          revision=plugins.view().revision;
        }
        const result=await plugins.toggle(input.id,input.enabled,revision,{beforeStop:async id=>{
          if(plugins.view().items.find(item=>item.id===id)?.inUse){
            const result=await controller.stopAll({preserveRoster:true});
            if(!result?.closed)throw Error(result?.error||'角色尚未正常保存停止，插件保持启用');stopped=true;
          }
        }});
        for(const live of settings.liveRoles.values())live.pluginsChanged?.(input.id);
        if(window&&!window.isDestroyed())window.webContents.send('platform:changed');
        return {...result,restarting:stopped};
      }catch(error){diagnostics?.event('plugin.change.failed',{module:'plugin',category:'error',level:'error',status:'failed',details:{command},error});return {error:error.message||'插件变更未完成，资料已保留',restarting:stopped};}
      finally{settings.busy=false;}
    }
    const live=settings.getLive(input.characterId,input.version);
    const phase=controller.view().instances.find(r=>r.instanceId===live?.instanceId)?.phase||'idle';
    if(!['idle','running'].includes(phase)&&!['platform','role','assets','appearance-mode'].includes(command))return {error:'所选角色正在启动或停止，请完成该角色操作后重试。'};
    settings.busy=true;
    const execute=async()=>{
      const policy=plugins?UI.guard(plugins.ui(),command,input):{};
      if(command==='ui-action'){
        const item=plugins.ui().items.find(i=>i.id===input.id&&i.kind==='action'&&i.command==='library');
        if(!item)throw Error('角色操作入口已撤销，请重新打开角色设置');
        if(live?.characterId!==input.characterId||live?.version!==input.version)throw Error('请先启动这个角色及所选版本，再打开互动资料');
        live.open(item.command);return {ok:true};
      }
      if(command==='assets')return content.view();
      if(command==='extension-toggle'){
        if(!controller.view().canManage)throw Error('请先保存并返回平台，再调整扩展素材。');
        const entry=characterLibrary.view().extensions.find(e=>e.packageId===input.packageId&&e.targetCharacterId===input.characterId);
        if(!entry)throw Error('扩展素材不属于此角色。');if(controller.view().instances.some(r=>r.characterId===entry.targetCharacterId&&r.leaseHeld))throw Error('请先停止受影响角色再调整扩展素材');return characterLibrary.enable(input.packageId,input.enabled);
      }
      if(command==='group-save')return content.saveGroup(input);
      if(command==='role-group'){
        if(controller.view().instances.some(r=>r.characterId===input.characterId&&r.leaseHeld))throw Error('请先停止此角色，再改变其作品归属。');
        const result=content.assign(input);if(window&&!window.isDestroyed())window.webContents.send('platform:changed');return result;
      }
      if(command==='asset-preview'){
        if(smoke&&process.argv.includes('--platform-settings-probe')&&input.fixture){const fixture=path.resolve(input.fixture),relative=path.relative(path.resolve(QA),fixture);if(relative.startsWith('..')||path.isAbsolute(relative))throw Error('隔离素材必须位于本次验证目录');return content.preview(fixture,input);}
        const selected=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-choose-asset-folder-images-music']),properties:['openDirectory']});ticket.check();if(selected.canceled)return {cancelled:true};return content.preview(selected.filePaths[0],input);
      }
      if(command==='asset-install')return content.install(input.token);
      if(command==='platform')return {...settings.platform(),displays:require('desket-host').screen.getAllDisplays().map(d=>({id:String(d.id),label:d.label||`${d.size.width} × ${d.size.height}`}))};      if(command==='appearance-mode'){settings.saveAppearanceMode(input.mode,input.revision);notifyChanged();return settings.platform();}
      if(command==='shared-scope'){settings.memoryEngine().authorize(input.key,input.scope,input.seq);return settings.platform();}
      if(command==='shared-export'){
        const chosen=await dialog.showSaveDialog(window,{title:nativeUi(($) => $['native-export-shared-memories-deletion-ledger']),defaultPath:'shared.pet-memory-backup'});ticket.check();if(chosen.canceled)return {cancelled:true};
        const target=path.resolve(chosen.filePath),rel=path.relative(settings.root,target);if(!rel.startsWith('..')&&!path.isAbsolute(rel))throw Error('请选择应用资料目录之外的位置');fs.writeFileSync(target,JSON.stringify(settings.memoryEngine().backup(),null,2)+'\n');return {ok:true};
      }
      if(command==='shared-import'){
        if(controller.view().instances.some(r=>r.leaseHeld))throw Error('请先停止全部角色，再恢复平台共享记忆');const chosen=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-restore-shared-memory-title']),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-shared-memory-backup']),extensions:['pet-memory-backup']}]});ticket.check();if(chosen.canceled)return {cancelled:true};const file=chosen.filePaths[0];if(fs.statSync(file).size>8*1024*1024)throw Error('共享记忆备份过大');const data=JSON.parse(fs.readFileSync(file,'utf8'));const ext=settings.extensions();ext.data.backend.enabled=false;settings.saveExtensions({revision:ext.revision,data:ext.data});await settings.memoryEngine().quiesce();settings.memoryEngine().restore(data);return settings.platform();
      }
      if(command==='role')return settings.role(input.characterId,input.version);
      if(command==='collection-book-sources'){if(content.groupFor(input.characterId)!=='example-work')throw Error('角色已移出示例作品集合');return settings.collectionBook().sources(input.id,{spoilers:input.spoilers===true});}
      if(command==='collection-book-get')return settings.collectionView(input);
      if(command==='collection-book-preview')return settings.collectionPreview(input);
      if(command==='collection-book-save'){const result=settings.collectionSave(input);collectionImport=null;notifyChanged();return result;}
      if(command==='collection-book-export'){
        if(content.groupFor(input.characterId)!=='example-work')throw Error('角色已移出示例作品集合');const archive=settings.collectionBook().backup();
        const result=await dialog.showSaveDialog(window,{title:nativeUi(($) => $['native-export-collection-worldbook-backup-including-personal-additions']),defaultPath:'示例作品-集合世界书.json',filters:[{name:nativeUi(($) => $['native-collection-worldbook-backup']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};
        const target=path.resolve(result.filePath),rel=path.relative(settings.root,target);if(!rel.startsWith('..')&&!path.isAbsolute(rel))throw Error('请选择平台资料目录之外的位置导出');require('./collection-worldbook.cjs').safe(target);
        const raw=JSON.stringify(archive)+'\n';require('./collection-worldbook-model.cjs').importWorkspace(raw);fs.writeFileSync(target,raw);return {ok:true};
      }
      if(command==='collection-book-import-preview'){
        collectionImport=null;if(!require('./collection-worldbook.cjs').available)throw Error('集合共享世界书资料尚未安装');if(content.groupFor(input.characterId)!=='example-work')throw Error('角色已移出示例作品集合');const result=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-choose-collection-worldbook-backup']),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-collection-worldbook-backup']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};
        const file=result.filePaths[0],C=require('./collection-worldbook.cjs');C.safe(file);if(fs.statSync(file).size>C.Model.MAX_BYTES)throw Error('集合备份超过1 MB');const raw=fs.readFileSync(file,'utf8'),workspace=C.Model.importWorkspace(raw),token=require('node:crypto').randomUUID();
        collectionImport={token,raw,revision:settings.collectionBook().revision()};return {token,entries:workspace.overrides.length+workspace.additions.length,conflicts:C.Model.effective(C.BASE,workspace).filter(r=>r.conflict).length};
      }
      if(command==='collection-book-import-apply'){
        if(content.groupFor(input.characterId)!=='example-work'||!collectionImport||collectionImport.token!==input.token)throw Error('请重新选择并检查集合备份');const stage=collectionImport;
        settings.collectionBook().restore(stage.raw,stage.revision,input.baseVersion);collectionImport=null;notifyChanged();return settings.collectionView(input);
      }
      if(command==='worldbook-preview')return require('./worldbook.cjs').select(require('./worldbook.cjs').validate(input.book,input.characterId),String(input.text||''));
      if(command==='worldbook-import'){
        const result=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-import-character-s-worldbook']),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-worldbook-json']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};const file=result.filePaths[0],Worldbook=require('./worldbook.cjs');if(fs.statSync(file).size>Worldbook.MAX_BYTES)throw Error('世界书文件超过 1 MB');const raw=JSON.parse(fs.readFileSync(file,'utf8'));return {book:Worldbook.validate(raw,input.characterId,{rebind:true}),sourceCharacterId:raw.characterId};
      }
      if(command==='worldbook-export'){
        const ctx=settings.context(input.characterId,input.version);try{const {book}=new (require('./worldbook.cjs').WorldbookStore)(ctx.dataRoot,input.characterId,{database:settings.database,profileId:ctx.profile.profileId}).read(),result=await dialog.showSaveDialog(window,{title:nativeUi(($) => $['native-export-worldbook']),defaultPath:ctx.pack.manifest.name+'-世界书.json',filters:[{name:nativeUi(($) => $['native-worldbook-json']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};const relative=path.relative(settings.root,path.resolve(result.filePath));if(!relative.startsWith('..')&&!path.isAbsolute(relative))throw Error('请选择应用资料目录之外的位置导出');fs.writeFileSync(result.filePath,JSON.stringify(book,null,2)+'\n');return {ok:true};}finally{ctx.dispose();}
      }
      if(command==='open-content'){
        if(live?.characterId!==input.characterId||input.version&&live?.version!==input.version)throw Error('请先启动这个角色及所选版本，再打开互动资料。');
        if(!['memory','library','bunji','chat','logs'].includes(input.tab))throw Error('资料页面无效');live.open(input.tab);return {ok:true};
      }
      if(command==='care-preview'){
        const role=settings.role(input.characterId,input.version);
        return live?.characterId===input.characterId&&live?.version===input.version?live.care():{enabled:!!plugins.get('character.care','care'),reason:'启动角色后查看实时数值',careMode:role.meta.behavior.careMode};
      }
      if(command==='proactive-preview'){
        if(live?.characterId===input.characterId&&live?.version===input.version)return live.proactive(input);
        settings.role(input.characterId,input.version);return {reason:'请先启动此角色查看运行状态'};
      }
      if(['qq-test','qq-bind','bot-media'].includes(command)){
        if(live?.characterId!==input.characterId)throw Error('请先启动这个角色，再测试或绑定 QQ。');
        return live.run(()=>live.qq(command==='qq-test'?'qq:test':command==='qq-bind'?'qq:bind':'bot:media',input));
      }
      const globalChange=['defaults','connection-save','connection-delete','api-save','extensions-save','vision-test'].includes(command);
      const affected=globalChange?[...settings.liveRoles.values()]:['role-save','worldbook-save'].includes(command)&&live?[live]:[];
      const stripPerformance=value=>Object.fromEntries(Object.entries(value||{}).filter(([key])=>key!=='performanceMode').sort(([a],[b])=>a.localeCompare(b)));
      const defaultPerformanceOnly=command==='defaults'&&Object.hasOwn(input.patch||{},'performanceMode')&&Object.entries(input.patch).every(([key,value])=>key==='performanceMode'||JSON.stringify(value)===JSON.stringify(settings.platform().defaults[key]));
      let rolePerformanceOnly=false;if(command==='role-save'&&input.section==='desktop'){const before=settings.role(input.characterId,input.version).meta.overrides;const after=policy.desktopFields?{...Object.fromEntries(Object.entries(before).filter(([key])=>!policy.desktopFields.includes(key))),...input.patch}:input.patch;rolePerformanceOnly=JSON.stringify(stripPerformance(before))===JSON.stringify(stripPerformance(after));}
      const performanceOnly=defaultPerformanceOnly||rolePerformanceOnly;
      if(!performanceOnly)for(const role of affected)role.validate?.();
      const previous=new Map(affected.map(role=>[role.instanceId,settings.resolve(role.characterId,role.version)]));
      const applyLives=async()=>{const failures=[];for(const role of affected){try{const before=previous.get(role.instanceId),next=settings.resolve(role.characterId,role.version);if(performanceOnly&&(before?.settings.performanceMode||'balanced')===(next.settings.performanceMode||'balanced'))continue;await role.run(()=>role.apply(next,before,performanceOnly?{performanceOnly:true}:undefined));requestBudget?.resume(role.instanceId);controller.markSync(role.instanceId,'');}catch(error){diagnostics?.event('settings.apply.failed',{module:'settings',category:'error',level:'error',status:'failed',scope:{instanceId:role.instanceId,characterId:role.characterId,packageVersion:role.version},details:{command,reason:'live-sync-failed'},error});requestBudget?.pause(role.instanceId);role.invalidate?.();controller.markSync(role.instanceId,error.message);failures.push(role.characterId);}}if(failures.length)throw Error(nativeUi(($) => $['native-notice-settings-resync'],{names:failures.join('、')}));};
      let result;
      if(globalChange)await settings._memoryEngine?.quiesce();
      try{
      if(command==='defaults')result=settings.defaults(input.patch,input.revision,input.appearanceMode);
      else if(command==='connection-save')result=settings.saveConnection(input.connection,input.revision);
      else if(command==='connection-delete')result=settings.deleteConnection(input.id,input.revision);
      else if(command==='api-save'){settings.saveApi(input);result=settings.platform();}
      else if(command==='extensions-save'){result=settings.saveExtensions(input);}
      else if(command==='role-save')result=settings.saveRole(input,policy);
      else if(command==='worldbook-save')result=settings.worldbook(input);
      else if(command==='models-list'||command==='model-test'||command==='vision-test'){
        const revision=settings.core().revision,row=command==='models-list'&&Object.hasOwn(input,'connectionId')?settings.resolveApiService(input.purpose,input.connectionId):settings.resolveApi(input.purpose);if(!row.baseUrl)throw Error('请先在“设置 → 链接”保存用途连接与模型');
        if(command!=='models-list'&&input.confirmed!==true)throw Error('请先确认接口测试可能产生费用');
        const controller=new AbortController(),timeout=requestBudget?null:setTimeout(()=>controller.abort(),60000);
        try{
          if(!['chat','memory','presentation'].includes(input.purpose))throw Error('该用途不支持文字模型测试');
          probeLogger??=require('./model-log.cjs').createLogger({store:null});
          const Probe=require('./ai-diagnostics.cjs');
          const Models=require('./model-routes.cjs');
          const memory=input.purpose==='memory'?plugins?.get('character.memory','memory'):null;
          const dialogue=['chat','presentation'].includes(input.purpose)?plugins?.get('character.dialogue','dialogue'):null;
          const provider=memory||dialogue;
          const owned=run=>provider?provider.probe(signal=>run(AbortSignal.any([signal,controller.signal,ticket.signal]))):run(AbortSignal.any([controller.signal,ticket.signal]));
          if(command==='models-list')return {models:await owned(signal=>Models.listModels(row,row.key,signal,probeLogger))};
          if(command==='vision-test'){
            if(input.purpose!=='chat')throw Error('仅聊天模型可以验证图片理解');
            await owned(signal=>Probe.testVision({baseUrl:row.baseUrl,provider:row.provider,model:row.model,key:row.key,maxOutputTokens:row.maxOutputTokens,timeoutMs:row.timeoutMs,signal,logger:probeLogger}));
            ticket.check();
            settings.verifyApiVision(require('./vision-config.cjs').identity(row,row.key),revision);
            await applyLives();
            return {platform:settings.platform()};
          }
          if(input.purpose==='presentation')return {result:await owned(signal=>Models.presentation({...row,enabled:true},row.key,'我今天终于把工作做好了。','仅为模拟测试',signal,undefined,probeLogger))};
          if(input.purpose==='memory')return {result:await owned(signal=>Models.extract(row,row.key,[{id:'probe',text:'我喜欢喝温水。',time:Date.now()}],signal,probeLogger))};
          return {result:await owned(signal=>Probe.testConnection({baseUrl:row.baseUrl,provider:row.provider,model:row.model,key:row.key,maxOutputTokens:row.maxOutputTokens,timeoutMs:row.timeoutMs,signal,logger:probeLogger}))};
        }finally{clearTimeout(timeout);}
      }else throw Error('未知的设置操作');
      try{diagnostics?.event('settings.persisted',{module:'settings',category:'state',scope:{characterId:input.characterId,packageVersion:input.version},details:{command,revision:settings.core().revision,activeCount:affected.length}});}catch{}      await applyLives();      diagnostics?.event('settings.applied',{module:'settings',category:'state',scope:{characterId:input.characterId,packageVersion:input.version},details:{command,count:affected.length}});
      return result;
      }finally{if(globalChange)settings._memoryEngine?.resume();}
    };
    try{return requestBudget?await requestBudget.scope('platform',ticket.signal,execute,2):await execute();}catch(error){diagnostics?.event('settings.operation.failed',{module:'settings',category:'error',level:'error',status:'failed',details:{command},error});return {error:error.message||'设置操作未完成，资料已保留'};}finally{settings.busy=false;}
  });

  let loaded=false;
  app.on('second-instance',()=>{if(loaded)show();});
  const shutdown=require('./platform/shutdown-coordinator.cjs').createShutdownCoordinator({gate:activity,onState:(state,error)=>diagnostics?.event('shutdown.phase.changed',{module:'platform',category:error?'error':'state',level:error?'error':'info',status:error?'failed':state.phase==='idle'?'cancelled':'succeeded',details:{phase:state.phase,count:state.stage,...(state.purpose?{operation:state.purpose}:{})},error}),
    prepareForms:async()=>{
      if(!loaded)return true;      if(window&&!window.isDestroyed()&&!await window.webContents.executeJavaScript('window.PlatformSettings.leave()'))return false;
      if(!await leaveGraph())return false;
      if(editorWindow&&!editorWindow.isDestroyed()){
        const message=await editorWindow.webContents.executeJavaScript('document.querySelector("[data-editor-unsaved]")?.dataset.editorUnsaved || ""');
        if(message){
          await showEditor();
          if(!(await confirmEditor(message)).approved)return false;
        }
      }
      return true;
    },
    stopRole:()=>{multiChat?.pause();return controller.stopAll({preserveRoster:true});},
    disposePlugins:async()=>{try{await startupServices;}catch{}try{await packageService?.close();await plugins?.dispose();await settings._memoryEngine?.close();}catch{throw Error('插件资源未能完整释放，请重试退出。');}}
  });
  const closeForQuit=async()=>{multiChat?.pause();const result=await shutdown.prepare('quit');if(result.cancelled)multiChat?.resume();return {...result,closed:result.ready===true};};
  let quitPending=false;
  app.on('before-quit',event=>{
    exiting=true;
    if(shutdown.view().phase==='ready')return;
    event.preventDefault();if(quitPending)return;quitPending=true;
    closeForQuit().then(result=>{
      if(result.closed)app.quit();else{if(result.cancelled)multiChat?.resume();show();window?.webContents.send('platform:changed');}
    }).catch(()=>show()).finally(()=>{quitPending=false;});
  });
  const hasRuntime=()=>controller.view().instances.some(r=>r.leaseHeld);
  app.on('window-all-closed',()=>{if(!hasRuntime())app.quit();});
  app.whenReady().then(async()=>{
    window=new BrowserWindow({...platformWindowOptions,title:Product.DISPLAY_NAME,backgroundColor:windowColors.light.color,
      ...caption('light'),
      webPreferences:{preload:path.join(ROOT,'dist/host/platform-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,offscreen:smoke,        ...(devTools?{additionalArguments:['--desket-devtools']}:{}),}});
    if (process.platform === 'win32') window.setWindowButtonsTheme?.('light');    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    const platformPage=rendererPage('platform.html');
    const developmentPageUrl=!app.isPackaged&&process.argv.includes('--frontend-dev')?pathToFileURL(platformPage).href:null;
    window.webContents.on('will-navigate',event=>{
      // Rsbuild reloads the current document when a hot update cannot be applied.
      if(!developmentPageUrl||event.url!==developmentPageUrl||window.webContents.getURL()!==developmentPageUrl)event.preventDefault();
    });
    for(const event of ['hide','minimize','closed'])window.on(event,()=>multiChat?.stopText());
    window.webContents.on('did-start-loading',()=>multiChat?.stopText());
    window.webContents.on('render-process-gone',()=>multiChat?.stopText());
    if(smoke)window.webContents.on('console-message',(_event,details)=>{if(details.level>=3)errors.push(details.message);});
    let closing=false;
    window.on('close',event=>{
      if(exiting)return;
      event.preventDefault();
      if(closing)return;
      closing=true;
      void (async()=>{
        const keepInTray=process.platform==='win32'&&await tray?.isRegistered?.().catch(()=>false);
        if(!keepInTray&&!hasRuntime()){app.quit();return;}
        if(!await window.webContents.executeJavaScript('window.PlatformSettings.leave()')||!await leaveGraph())return;
        if(keepInTray||hasRuntime())window.hide();
        else app.quit();
      })().catch(()=>{}).finally(()=>{closing=false;});
    });
    startupMark('window-created');    const pageReady=window.loadFile(platformPage);    startupMark('navigation-started');    if(!smoke)show();    if(!smoke)startupMark('window-shown');    await Promise.all([pageReady,startupCore]);    if(exiting||window.isDestroyed())return;    if(!smoke){      const iconPath=path.join(ROOT,'assets/icon.png');      const icon=!fs.existsSync(iconPath)?await app.getFileIcon(process.execPath,{size:'small'}):nativeImage.createFromPath(iconPath);      if(exiting||window.isDestroyed())return;      tray=new Tray(icon);tray.setToolTip(Product.DISPLAY_NAME);tray.on('double-click',show);updateTray();    }
    startupStage='loaded';    diagnostics?.event('platform.window.loaded',{module:'platform',category:'state'});
    loaded=true;
    if(smoke)window.showInactive();    await startupServices;    if(exiting||window.isDestroyed())return;

    if(smoke&&process.argv.includes('--platform-smoke-test')){
      require(path.join(ROOT,'tools/platform-shell-smoke.cts'))({app,characterLibrary,controller,QA,window,errors});
    }
    if(restartProbe){
      require(path.join(ROOT,'tools/platform-restart-smoke.cts'))({app,characterLibrary,controller,QA,window,errors});
    }
    if(startupProbe){
      require(path.join(ROOT,'tools/platform-failure-smoke.cts'))({app,characterLibrary,controller,QA,window,errors,plugins});
    }
    if(connectionsProbe){
      require(path.join(ROOT,'tools/platform-connections-smoke.cts'))({app,characterLibrary,controller,QA,window,errors});
    }
    if(resourcesProbe){
      require(path.join(ROOT,'tools/platform-resources-smoke.cts'))({app,characterLibrary,controller,QA,window,errors});
    }
    if(smoke&&process.argv.includes('--platform-startup-probe')){
      // Self-contained packaged startup probe: tools/ is intentionally absent
      // from release archives. This branch never reads a real user profile.
      startupStage='probe-ready';
      for(let n=0;n<100;n++){
        if(await window.webContents.executeJavaScript('window.__platformReady === true'))break;
        await new Promise(resolve=>setTimeout(resolve,50));
      }
      await window.webContents.executeJavaScript('document.fonts.ready.then(()=>true)');
      const ready=await window.webContents.executeJavaScript('window.__platformReady === true');
      let emptyManagement=null;
      if(controller.view().items.length===0){
        emptyManagement=await window.webContents.executeJavaScript(`(async()=>{
          const results={};
          for(const name of ['settings','plugins','library']){
            document.querySelector('[data-page='+name+']').click();
            for(let n=0;n<100&&document.getElementById('page-'+name).hidden;n++)await new Promise(resolve=>setTimeout(resolve,25));
            results[name]=!document.getElementById('page-'+name).hidden;
          }
          const platform=await window.platform.settings('platform');
          const plugins=await window.platform.settings('plugins');
          const assets=await window.platform.settings('assets');
          results.services=!platform.error&&!!platform.schema&&Array.isArray(platform.connections)&&!plugins.error&&Array.isArray(plugins.items)&&!assets.error&&Array.isArray(assets.groups);
          return results;
        })()`);
      }
      const noRoleModules=!Object.keys(require.cache).some(file=>/[\\/]dist[\\/]runtime[\\/](?:state|canon)\.cjs$/.test(file));
      const report={ok:ready&&noRoleModules&&errors.length===0&&(!emptyManagement||Object.values(emptyManagement).every(Boolean)),ready,noRoleModules,emptyManagement,characters:controller.view().items.length,phase:controller.view().runtime.phase,rendererErrors:errors.length};
      startupStage='probe-capture';
      fs.mkdirSync(QA,{recursive:true});
      fs.writeFileSync(path.join(QA,'platform-startup.png'),await require('./platform/probe-capture.cjs').captureProbe(window));
      fs.writeFileSync(path.join(QA,'platform-startup.json'),JSON.stringify(report,null,2));
      app.exit(report.ok?0:1);
    }
  }).catch(async error=>{    if(exiting)return;    diagnostics?.event('platform.start.failed',{module:'platform',category:'error',level:'error',status:'failed',details:{stage:startupStage},error});


    // An automated diagnostic failure must never block on a native modal or
    // report a successful startup before all of its checks have completed.
    if(smoke){
      try{fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'platform-startup.json'),JSON.stringify({ok:false,stage:startupStage,error:String(error.stack||error),rendererErrors:errors},null,2));}catch{}
    }else dialog.showErrorBox(nativeUi(($) => $['native-could-not-open-platform']),nativeUi(($) => $['native-platform-start-failure-detail']));
    app.exit(1);
  });
  function trayTemplate(){
    const view=controller.view();
    let locale;try{locale=currentLanguage();}catch{locale=Language.DEFAULT;}const tr=key=>Language.nativeText(locale,key);
    const roles=view.instances.filter(row=>row.leaseHeld).map(row=>({
      label:(()=>{const item=view.items.find(item=>item.characterId===row.characterId);return item?.presentation?.localized?.[locale]?.name||item?.name||row.characterId;})()+' · '+require('./platform/native-dialog-i18n.cjs').translatePhase(row.phase,nativeUi),
      submenu:[
        {label:tr(($) => $['native-tray-locate']),click:()=>{try{controller.show({instanceId:row.instanceId});}catch{show();}}},
        {label:tr(($) => $['native-tray-chat']),click:()=>{try{controller.chat({instanceId:row.instanceId});}catch{show();}}},
        {label:tr(($) => $['native-tray-hide']),click:()=>{try{controller.hide({instanceId:row.instanceId});}catch{show();}}},
        {label:tr(($) => $['native-tray-settings']),click:()=>navigate({page:'role',characterId:row.characterId,version:row.version})},
        {label:tr(($) => $['native-tray-stop']),click:()=>{void controller.stop({instanceId:row.instanceId}).then(result=>{updateTray();if(result?.error)show();}).catch(()=>{updateTray();show();});}},
      ],
    }));
    return [{label:tr(($) => $['native-tray-open']),click:show},...roles,{type:'separator'},{label:tr(($) => $['native-tray-quit']),click:()=>app.quit()}];
  }
  function buildTrayTemplate(){    const view=controller.view();let locale;try{locale=currentLanguage();}catch{locale=Language.DEFAULT;}    const tr=key=>Language.nativeText(locale,key),hidden=runtimeServices?.windowsHidden()===true,quiet=runtimeServices?.quiet()===true;    const active=view.instances.filter(row=>row.leaseHeld),canManage=view.canManage&&!hidden;    const displayName=row=>{const item=view.items.find(candidate=>candidate.characterId===row.characterId&&candidate.version===row.version)||view.items.find(candidate=>candidate.characterId===row.characterId);return item?.presentation?.localized?.[locale]?.name||item?.name||row.characterId;};    const run=(row,command,value)=>{void Promise.resolve().then(()=>controller.command({instanceId:row.instanceId,command,value})).then(result=>{if(result?.error)show();}).catch(()=>show());};    const runSimple=(row,command)=>{void Promise.resolve().then(()=>controller[command]({instanceId:row.instanceId})).catch(()=>show());};    const roleItems=row=>{      const ready=row.phase==='running'&&canManage,prefix='role:'+row.instanceId+':';      const settings=[['alwaysOnTop',($)=>$['native-always-top']],['lockPosition',($)=>$['native-lock-position']],['lockSize',($)=>$['native-lock-size']],['focusMode',($)=>$['native-focus-mode-ctrl-alt-f']],['clickThrough',($)=>$['native-click-through-disable-from-tray']]].map(([key,label])=>({id:prefix+key+':'+!row[key],label:tr(label),type:'checkbox',checked:!!row[key],enabled:ready,click:()=>run(row,'settings',{[key]:!row[key]})}));      return [        ...((row.focusMode||row.clickThrough)?[{id:prefix+'restore-input:'+!row.visible,label:tr(!row.visible&&row.surface!=='scene'?($)=>$['native-tray-show-restore-input']:($)=>$['native-tray-restore-input']),enabled:ready,click:()=>run(row,'restoreInteraction',{show:!row.visible&&row.surface!=='scene'})}]:[]),        {id:prefix+(row.visible?'hide':'show'),label:tr(row.visible?($)=>$['native-tray-hide-pet']:($)=>$['native-tray-show-pet']),enabled:ready,click:()=>runSimple(row,row.visible?'hide':'show')},        {id:prefix+'locate',label:tr(($)=>$['native-tray-locate']),enabled:ready,click:()=>run(row,'locate')},        {id:prefix+'quick-chat',label:tr(($)=>$['native-tray-quick-chat']),enabled:ready,click:()=>runSimple(row,'chat')},        {id:prefix+'chat-window',label:tr(($)=>$['native-tray-chat-window']),enabled:ready,click:()=>run(row,'chatWindow')},        {label:tr(($)=>$['native-tray-window-controls']),enabled:ready,submenu:settings},        ...(row.pendingOutfit?[{id:prefix+'pending',label:tr(($)=>$['native-wardrobe-pending']),enabled:ready,click:()=>run(row,'wardrobe','outfit')},{id:prefix+'cancel-pending',label:tr(($)=>$['native-wardrobe-cancel-pending']),enabled:ready,click:()=>run(row,'cancelPending')}]:[]),        {id:prefix+'settings',label:tr(($)=>$['native-tray-settings']),click:()=>navigate({page:'role',characterId:row.characterId,version:row.version})},        {id:prefix+'stop',label:tr(row.phase==='save-failed'?($)=>$['native-tray-retry-stop']:($)=>$['native-tray-stop']),enabled:view.canManage,click:()=>{void controller.stop({instanceId:row.instanceId}).then(result=>{updateTray();if(result?.error)show();}).catch(()=>{updateTray();show();});}},      ];    };    const roles=active.map(row=>({row,label:displayName(row)+' · '+(row.phase==='running'&&!row.visible&&row.surface!=='scene'?tr(($)=>$['native-tray-hidden']):require('./platform/native-dialog-i18n.cjs').translatePhase(row.phase,nativeUi))}));    const choices=view.items.filter(item=>item.current||item.builtin||!view.items.some(other=>other.characterId===item.characterId&&(other.current||other.builtin))).filter(item=>!active.some(row=>row.characterId===item.characterId));    const launchRole=item=>{void Promise.resolve().then(async()=>{await startupServices;if(settings?.busy)throw Error('正在保存设置');if(plugins&&!plugins.get('character.runtime','desktop'))throw Error('桌面陪伴不可用');return controller.start({characterId:item.characterId,version:item.version});}).then(result=>{if(result?.error)show();}).catch(()=>show());};    return [      {id:'platform:open',label:tr(($)=>$['native-tray-open']),click:show},      ...((active.length||hidden)?[{id:'platform:visibility:'+hidden,label:tr(hidden?($)=>$['native-tray-restore-all']:($)=>$['native-tray-hide-all']),click:()=>{void runtimeServices.setWindowsHidden(!hidden);}}]:[]),      {id:'platform:quiet:'+!quiet,label:tr(($)=>$['native-tray-quiet']),type:'checkbox',checked:quiet,click:()=>runtimeServices.allowQuiet(quiet,!quiet)},      {type:'separator'},      ...(active.length>1?[{id:'platform:chat',label:tr(($)=>$['native-tray-multi-chat']),click:()=>{void openMultiChat().catch(()=>show());}},{type:'separator'}]:[]),      ...roles.map(({row,label})=>({label,submenu:[...(row.error?[{label:row.error,enabled:false}]:[]),...roleItems(row)]})),      ...(roles.length?[{type:'separator'}]:[]),      ...(choices.length?[{label:tr(($)=>$['native-tray-launch']),enabled:view.canStart&&view.canManage,submenu:choices.map(item=>({id:'launch:'+item.characterId+':'+item.version,label:displayName(item),click:()=>launchRole(item)}))}]:[]),      ...(view.lastRoster?.length?[{id:'platform:restore-roster',label:tr(($)=>$['native-tray-restore-roster']),enabled:view.canStart&&view.canManage,click:()=>{void controller.restore().then(result=>{if(!result.ok)navigate({page:'runtime'});}).catch(()=>navigate({page:'runtime'}));}}]:[]),      {id:'platform:library',label:tr(($)=>$['native-character-library']),click:()=>navigate({page:'library'})},      {id:'platform:settings',label:tr(($)=>$['native-platform-settings']),click:()=>navigate({page:'settings'})},      {type:'separator'},{id:'platform:quit',label:tr(($)=>$['native-tray-quit']),click:()=>app.quit()}    ];  }  function updateTray(){if(!tray||tray.isDestroyed()||!controller)return;tray.setContextMenu(Menu.buildFromTemplate(buildTrayTemplate()));}
  function visibilityFailure(result){    const view=controller.view(),locale=currentLanguage(),names=result.failures.map(failure=>{      const row=view.instances.find(candidate=>candidate.instanceId===failure.instanceId),item=row&&view.items.find(candidate=>candidate.characterId===row.characterId&&candidate.version===row.version);      return item?.presentation?.localized?.[locale]?.name||item?.name||row?.characterId||failure.instanceId;    });    const message=nativeUi(($)=>$['native-visibility-partial']),detail=nativeUi(($)=>$['native-visibility-partial-detail'],{names:names.join('、')});    void dialog.showMessageBox({type:'warning',message,detail}).catch(()=>{});  }  function stopInstance(id){return controller.stop({instanceId:id}).catch(error=>{show();return {error:error.message?require('./platform/native-dialog-i18n.cjs').translateKnownMessage(error.message,nativeUi):nativeUi(($) => $['native-error-character-stop-failed'])};});}
  return {show,navigate,appearance:()=>currentAppearance,openMultiChat,setMultiChat:value=>{multiChat=value;if(shutdown.view().phase!=='idle')multiChat?.pause();notifyChanged();},enterActivity:options=>activity.enter(options),nativeUi,visibilityFailure,window:()=>window,rendererErrors:()=>errors,changed:notifyChanged,focus:id=>controller.focus(id),stopInstance,controller,cancelQuit:()=>{exiting=false;},closeForQuit,prepareUpdate:()=>shutdown.prepare('update'),shutdownStatus:shutdown.view};
};

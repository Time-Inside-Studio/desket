// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {rendererPage}=require('./renderer-page.cjs');
const {BrowserWindow,ipcMain,dialog,Tray,Menu,nativeImage,shell}=require('desket-host'),path=require('node:path'),fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const Product=require('./product.cjs');
const {SHOW_BETA_NOTICE}=require('./platform/beta-notice.cjs');
const platformWindowOptions=require('../../src/desktop/platform-window.json');
const {createMultiRoleController}=require('./platform/multi-role-controller.cjs');
const UI=require('./platform/ui-contributions.cjs');
const TrayMenu=require('./platform/tray-menu.cjs');
const windowColors={light:{color:'#f4f4f6',symbolColor:'#18181b'},dark:{color:'#18181c',symbolColor:'#f0f0f4'}};
module.exports=function({app,characterLibrary,settings,plugins,content,packageService,applicationData,launch,launchChat,singleInstanceOwned=false,smoke=false,restartProbe=false,startupProbe=false,connectionsProbe=false,resourcesProbe=false,QA,ROOT,runtimeServices,requestBudget,worldCoordinator,previewLanguage,diagnostics,startupTasks=[]}){
  let window,controller,tray,inbox,exiting=false,startupStage='window';
  const modelUsage = require('./model-usage.cjs');
  if(settings?.root)modelUsage.openGlobal(settings.root);
  let currentAppearance='light',vibrancySupported=false;
  function applyGeneralSettings(general) {
    if (!window || window.isDestroyed()) return;
    window.setVibrancy?.(vibrancySupported ? General.nativeVibrancy(general?.windowBackdrop) : '');
    if (process.platform === 'win32') window.setHideOnFullscreen?.(general?.hideOnFullscreen === true);
  }
  const caption=appearance=>['win32','darwin'].includes(process.platform)?{titleBarStyle:'hidden',titleBarOverlay:{...windowColors[appearance],height:46}}:{};
  const trayAvailable=async()=>['win32','darwin'].includes(process.platform)&&await tray?.isRegistered?.().catch(()=>false);
  const editor=require('./platform/editor-window.cjs').createEditorWindow({
    BrowserWindow,root:ROOT,defaultTitle:Product.DISPLAY_NAME,rendererPage,appearance:()=>currentAppearance,
    caption,colors:windowColors,isQuitting:()=>shutdown.view().phase==='ready',isWindows:process.platform==='win32',
    native:selector=>native(selector),dialog,
  });
  const {fromEditor,show:showEditor,confirm:confirmEditor}=editor;
  const errors=[];let changeTimer,collectionImport=null,multiChat=null;
  const openMultiChat=async()=>{if(!multiChat)throw Error('共同聊天服务尚未就绪');if(!controller.view().canManage)throw Error('平台正在停止');navigate({page:'runtime',section:'chat'});return {ok:true};};
  function notifyChanged(){if(changeTimer)return;changeTimer=setTimeout(()=>{changeTimer=null;updateTray();inbox?.changed();if(window&&!window.isDestroyed())window.webContents.send('platform:changed');},40);changeTimer.unref?.();}
  // Management probes are platform-owned and must not borrow a role's log store.
  let probeLogger;
  const managementRelease = require('./platform/window-release.cjs').createWindowRelease();
  let shellReady = false, activationPending = false;
  let managementReady = false, pendingNavigation, managementBounds;
  function show() {
    managementRelease.cancel();
    exiting = false;
    if (!window) {
      if (shellReady) void reopenManagementWindow();
      else activationPending = true;
      return;
    }
    if (window.isDestroyed() || (shellReady && window.webContents.isLoading?.())) return;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
  }
  function navigate(target) {
    show();
    if (managementReady) window.webContents.send('platform:navigate', target);
    else pendingNavigation = target;
  }
  const chatsHidden = () => runtimeServices?.windowsHidden?.() === true;
  const chatVisibility = require('./role-window-visibility.cjs').createRoleWindowVisibility();
  runtimeServices?.attachChatVisibility?.({
    hide() {
      const errors = chatVisibility.hide([inbox?.get(), multiChat?.stageWindow?.()]);
      multiChat?.hideChats?.();
      return errors;
    },
    restore: chatVisibility.restore,
  });
  const chatReturn = require('./platform/chat-return.cjs').createChatReturn({navigate, hidden:()=>runtimeServices?.windowsHidden?.()});
  const leaveGraph=()=>!window||window.isDestroyed()?true:window.webContents.executeJavaScript('window.RelationGraph?.leave() ?? true');
  if(!smoke&&!singleInstanceOwned&&!app.requestSingleInstanceLock()){app.quit();return {show};}
  if(smoke&&!app.isReady?.())app.disableHardwareAcceleration();
  let activatingImport=false;
  function checkPackageActivation(){
    if(activatingImport)throw Error(native($=>$['native-package-activating']));
  }
  async function beforeStart(id){
    checkPackageActivation();
    if(id)await inbox?.stopTextRole(id);
    checkPackageActivation();
  }
  let desktopRoles = new Set();
  const onBotError = error => diagnostics?.event('bot.restore.failed', { module: 'bot', level: 'error', status: 'failed', error });
  function restoreBots() {
    if (!smoke && !activatingImport && !closingPocket && multiChat && shutdown.view().phase === 'idle') {
      void inbox.restoreBots().catch(onBotError);
    }
  }
  function rolesChanged() {
    notifyChanged();
    const roles = new Set(controller.view().instances.filter(row => row.leaseHeld).map(row => row.characterId));
    if ([...desktopRoles].some(id => !roles.has(id))) restoreBots();
    desktopRoles = roles;
  }
  controller=createMultiRoleController({library:characterLibrary,launch,beforeStart,config:()=>settings.multiRole(),saveConfig:value=>settings.saveMultiRole(value),onFocus:id=>{runtimeServices?.focus(id);const live=settings.liveRoles.get(id);if(live)settings.live=live;},onStarted:selection=>settings?.recordLaunch(selection),onChange:rolesChanged,diagnostics});
  if(packageService){packageService.runtimeView=()=>controller.view();packageService.onChange(notifyChanged);}
  const trusted=event=>window&&!window.isDestroyed()&&event.sender===window.webContents&&event.senderFrame===window.webContents.mainFrame;
  const shellCleanup = [];
  const onShellClose = close => shellCleanup.push(close);
  app.once('will-quit', () => {
    for (const close of shellCleanup.splice(0).reverse()) {
      try { close(); }
      catch (error) { diagnostics?.event('platform.cleanup.failed', { module: 'platform', level: 'error', error }); }
    }
  });
  const devTools=!app.isPackaged&&process.argv.includes('--frontend-dev');
  if(devTools){
    const sampleMemory=require('./platform/memory-diagnostics.cjs').createMemoryDiagnostics({app,BrowserWindow,runtimeServices,packageService,characterLibrary});
    ipcMain.handle('platform:dev-memory',(event,detail)=>{
      if(!trusted(event))throw Error('DevTools is available from the platform window.');
      return sampleMemory(detail===true);
    });
    onShellClose(()=>ipcMain.removeHandler('platform:dev-memory'));
  }
  const Language=require('./platform/language.cjs');let languageStore;
  const language=()=>languageStore||=Language.createLanguageStore(settings.root);
  const currentLanguage=()=>previewLanguage?.get()||language().get();
  const native=key=>{let locale;try{locale=currentLanguage();}catch{locale=Language.DEFAULT;}return Language.nativeText(locale,key);};
  const nativeUi=(source,values)=>{let locale;try{locale=currentLanguage();}catch{locale=Language.DEFAULT;}return require('./platform/native-dialog-i18n.cjs').text(locale,source,values);};
  if(diagnostics)require('./platform/diagnostics-controller.cjs').registerDiagnosticsController({
    app,ipcMain,diagnostics,trusted,window:()=>window,native,dialog,
    writeClipboard:text=>require('desket-host').clipboard.writeText(text),
  });
  Language.registerLanguage({ipcMain,BrowserWindow,store:{get:currentLanguage,set:value=>previewLanguage?previewLanguage.set(value):language().set(value)},trusted,onChange:value=>{app.emit('desket:language-changed',value);updateTray();}});
  const appearanceWindows = new Set();
  let currentAccentPair: { light: string; dark: string } | null = null;
  let currentTypography: {
    fontMode: 'preset' | 'system';
    fontPreset: 'default' | 'system' | 'serif' | 'mono';
    systemFontFamily: string;
    fontSize: 'compact' | 'default' | 'comfortable' | 'large' | 'xlarge';
  } | null = null;
  const hexAccent = /^#[a-f0-9]{6}$/i;
  const fontPresetIds = new Set(['default', 'system', 'serif', 'mono']);
  const fontSizeScaleIds = new Set(['compact', 'default', 'comfortable', 'large', 'xlarge']);
  function isValidTypography(value) {
    return (
      !!value &&
      typeof value === 'object' &&
      (value.fontMode === 'preset' || value.fontMode === 'system') &&
      typeof value.fontPreset === 'string' &&
      fontPresetIds.has(value.fontPreset) &&
      typeof value.systemFontFamily === 'string' &&
      value.systemFontFamily.length <= 128 &&
      typeof value.fontSize === 'string' &&
      fontSizeScaleIds.has(value.fontSize)
    );
  }
  function syncWindowColors(target) {
    if (target === editor.get()) return;
    target.setBackgroundColor(windowColors[currentAppearance].color);
    if (process.platform === 'win32') target.setWindowButtonsTheme?.(currentAppearance);
  }
  function registerAppearanceWindow(event) {
    const target = BrowserWindow.fromWebContents(event.sender);
    if (!target || target === window || target.isDestroyed() || target.webContents !== event.sender ||
      event.senderFrame !== event.sender.mainFrame) return null;
    if (!appearanceWindows.has(target)) {
      appearanceWindows.add(target);
      target.once('closed', () => appearanceWindows.delete(target));
      syncWindowColors(target);
    }
    return target;
  }
  ipcMain.handle('appearance:get', event => {
    if (!registerAppearanceWindow(event)) return null;
    return currentAppearance;
  });
  ipcMain.handle('accent:get', event => {
    if (!registerAppearanceWindow(event)) return null;
    return currentAccentPair;
  });
  ipcMain.handle('typography:get', event => {
    if (!registerAppearanceWindow(event)) return null;
    return currentTypography;
  });
  ipcMain.handle('platform:system-fonts', async event => {
    if (!trusted(event)) return { fonts: [], error: 'untrusted' };
    if (typeof app.listSystemFonts !== 'function') return { fonts: [], error: 'unavailable' };
    try {
      const result = await app.listSystemFonts();
      const fonts = Array.isArray(result) ? result.filter(name => typeof name === 'string') : [];
      return { fonts };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      diagnostics?.event('platform.system_fonts.failed', {
        module: 'platform',
        category: 'error',
        level: 'error',
        status: 'failed',
        error,
      });
      return { fonts: [], error: message };
    }
  });
  onShellClose(() => {
    ipcMain.removeHandler('appearance:get');
    ipcMain.removeHandler('accent:get');
    ipcMain.removeHandler('typography:get');
    ipcMain.removeHandler('platform:system-fonts');
    appearanceWindows.clear();
  });
  ipcMain.handle('platform:appearance',(event,appearance,palette,preference,accentPair,typography)=>{
    if(!trusted(event)||(appearance!=='light'&&appearance!=='dark'))return;
    currentAppearance=appearance;
    if (accentPair && typeof accentPair === 'object' && hexAccent.test(accentPair.light) && hexAccent.test(accentPair.dark)) {
      currentAccentPair = { light: accentPair.light.toUpperCase(), dark: accentPair.dark.toUpperCase() };
    }
    let typographyUpdated = false;
    if (isValidTypography(typography)) {
      currentTypography = {
        fontMode: typography.fontMode,
        fontPreset: typography.fontPreset,
        systemFontFamily: typography.systemFontFamily,
        fontSize: typography.fontSize,
      };
      typographyUpdated = true;
    }
    window.setNativeTheme?.(appearance,palette);
    window.setThemeSource?.(preference==='system'||preference==='light'||preference==='dark'?preference:appearance);
    editor.setAppearance(appearance);
    for (const target of appearanceWindows) {
      if (target.isDestroyed()) continue;
      syncWindowColors(target);
      target.webContents.send('appearance:changed', currentAppearance);
      if (currentAccentPair) target.webContents.send('accent:changed', currentAccentPair);
      if (typographyUpdated && currentTypography) target.webContents.send('typography:changed', currentTypography);
    }
    inbox?.setAppearance(appearance);
    app.emit('desket:appearance-changed',appearance);
    const colors=windowColors[appearance];
    window.setBackgroundColor(colors.color);
    if (process.platform === 'win32') {
      if (window.setWindowButtonsTheme) window.setWindowButtonsTheme(appearance);
      else window.setTitleBarOverlay({ ...colors, height: 46 });
    }
  });
  const activity=require('./platform/activity-gate.cjs').createActivityGate();
  inbox=require('./platform/inbox.cjs').createInbox({
    BrowserWindow,ipcMain,dialog,app,root:ROOT,rendererPage,appearance:()=>currentAppearance,colors:windowColors,caption,
    settings,launch:selection=>{checkPackageActivation();return launchChat(selection);},chat:()=>multiChat,controller,activity,navigate,native,openChatSettings:chatReturn.open,chatsHidden,chatVisibility,
    onBotError,
    onClosed:async()=>{
      const keepInTray=await trayAvailable();
      if(!exiting&&!keepInTray&&!hasRuntime()&&!window?.isVisible())app.quit();
    },
  });
  const startupMark=stage=>diagnostics?.event('platform.startup.'+stage,{module:'platform',category:'performance',details:{durationMs:Math.round(require('node:perf_hooks').performance.now())}});
  const startupCore=Promise.resolve(plugins?.ready).then(()=>startupMark('core-ready'));
  const startupServices=Promise.all([startupCore,...startupTasks]).then(()=>packageService?.restore()).then(()=>{startupMark('services-ready');notifyChanged();});
  startupServices.catch(()=>{});
  // The workspace subscribes to navigation and loads its role list after the document loads.
  const workspaceReady = (event, stage) => {
    if (stage !== 'data-ready' || !trusted(event)) return;
    managementReady = true;
    if (pendingNavigation) {
      window.webContents.send('platform:navigate', pendingNavigation);
      pendingNavigation = undefined;
    }
  };
  ipcMain.on('platform:startup', workspaceReady);
  onShellClose(() => ipcMain.removeListener('platform:startup', workspaceReady));
  if(diagnostics){
    const seen=new Set();
    const reportStartup=(event,stage,durationMs,page,sourceEpochMs)=>{
      if(!trusted(event)||!['paint','data-ready','interactive','page-ready'].includes(stage)||!Number.isFinite(durationMs)||durationMs<0||durationMs>300000)return;
      if(stage==='page-ready'&&!['home','library','graph','runtime','role','settings','plugins','packages','diagnostics','archive','devtools','pocket','usage','about','changelog','shortcuts','tutorials'].includes(page))return;
      const key=stage==='page-ready'?stage+':'+page:stage;if(seen.has(key))return;seen.add(key);
      const sourceTime=Number.isFinite(sourceEpochMs)&&sourceEpochMs>=Date.now()-300000&&sourceEpochMs<=Date.now()+5000?Math.round(sourceEpochMs):undefined;
      diagnostics.event('platform.startup.'+stage,{module:'platform',process:'renderer',category:'performance',details:{durationMs:Math.round(durationMs),windowId:event.sender.id,sourceEpochMs:sourceTime,...(stage==='page-ready'?{stage:page}:{})}});
    };
    ipcMain.on('platform:startup',reportStartup);
    onShellClose(()=>ipcMain.removeListener('platform:startup',reportStartup));
  }
  const General=require('./platform/general-settings.cjs');
  let pendingBackground;
  const chatCommands=new Set(['view','visibility','ack','start','stop','insert','scenario-backdrop','scenario-stage-focus','retry-round','settings','preferences','summary','cancel-summary','confirm','retry-save','rebind','delete','clear','backup','restore']);
  const {bind}=require('./platform/command-router.cjs').createPlatformCommandRouter({
    app,ipcMain,trusted,fromEditor,startupCore,startupServices,activity,diagnostics,translate:nativeUi,
    stopChatText:()=>multiChat?.stopText(),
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
      const pack=characterLibrary.sourcePack?.(input.characterId,input.version)??characterLibrary.resolve(input.characterId,input.version);
      const self=settings.series.self(input.characterId,input.version,pack.read('profile'));
      const groupId=content.groupFor(input.characterId);
      return service.open({groupId,nodeId:'entity:'+groupId+':'+self.entityId,selection:{characterId:input.characterId,version:input.version??characterLibrary.registry.activeVersion}});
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
  let updates;
  function appUpdates() {
    if (!updates) {
      const installed = fs.existsSync(path.join(app.getAppPath(), 'uninstall.exe'));
      const suffix = process.platform === 'darwin' ? 'macos-' + process.arch + '.dmg'
        : 'windows-' + process.arch + (installed ? '-setup.exe' : '-portable.zip');
      updates = require('./platform/app-update.cjs').createAppUpdates({
        current: app.getVersion(), suffix, packaged: app.isPackaged, root: settings.root,
        downloads: app.getPath('downloads'), reveal: file => shell.showItemInFolder(file),
        notify: () => { if (window && !window.isDestroyed()) window.webContents.send('platform:app-update'); },
      });
      onShellClose(updates.close);
    }
    return updates;
  }
  bind('platform:library',async(event,command,input={},ticket)=>{
    if(!trusted(event))return {error:'请从平台管理窗口操作。'};
    try{
      await plugins?.ready;
      ticket.check();
      if(command==='guide-chat-status'){
        const {data}=settings.core();
        const chat=data.api?.models?.chat;
        return {available:!plugins||!!plugins.get('character.dialogue','dialogue'),configured:!!(chat?.enabled&&chat.model?.trim()&&data.connections.some(item=>item.id===chat.connectionId&&['chat','responses','messages','interactions'].includes(item.type)))};
      }
      if(command==='operation-guide'){
        if(input.action==='dev'&&!devTools)throw Error('invalid-guide-action');
        return require('./platform/operation-guide.cjs').operate(settings.root,input);
      }
      if(command==='return-to-notebook')return {returned:chatReturn.finish(input.token,'notebook')};
      if(command==='return-to-chat')return {returned:chatReturn.finish(input.token)};
      if(command==='open-inbox') {
        if (chatsHidden()) {
          const answer = await dialog.showMessageBox(window, {type:'question',message:nativeUi($=>$['native-restore-windows-prompt']),
            buttons:[nativeUi($=>$['native-tray-restore-all']),nativeUi($=>$['native-confirm-cancel'])],cancelId:1});
          if (answer.response !== 0) return { cancelled:true };
          await runtimeServices.setWindowsHidden(false);
        }
        return inbox.show();
      }
      if(command==='multi-chat')return openMultiChat();
      if(command==='collection-theme'&&content)return require('./platform/ui-theme.cjs').resolveCollection(characterLibrary,content,input);
      if(command==='immersive-background')return {url:General.background(settings,characterLibrary)};
      if(command==='app-update')return appUpdates().command(input.action,input.enabled,input.proxies);
      if(command==='beta-notice-dismiss'){
        if(typeof input.version==='string'){
          const target=path.join(settings.root,'beta-notice.json');
          fs.writeFileSync(target + '.tmp',JSON.stringify({version:input.version}),'utf8');
          fs.renameSync(target + '.tmp',target);
        }
        return {ok:true};
      }
      if(command==='open-external'){
        if(typeof input.url!=='string')throw Error('无效的链接地址');
        let parsed:URL;
        try{parsed=new URL(input.url);}catch{throw Error('无效的链接地址');}
        if((parsed.protocol!=='https:'&&parsed.protocol!=='http:')||!parsed.host)throw Error('不支持打开此链接');
        await shell.openExternal(parsed.toString());
        return {ok:true};
      }
      if(command==='take-package-opens'){
        const paths=Array.from(app.packageOpens||[]);
        app.packageOpens?.clear();
        return {paths};
      }
      if(command==='view')return {guidesPaused:chatsHidden(),shortcutBindings:runtimeServices?.shortcutBindings?.(),shortcutStatus:runtimeServices?.shortcutStatus?.(),hasPackageOpens:!!app.packageOpens?.size,general:General.read(settings),vibrancySupported,platform:process.platform,collectionRevision:packageService?.registry.state.generation,multiChat:multiChat?.status(),bots:settings?.botSummary?.(),pocketSync:pocketSync?.summary()??(settings?pocket().summary():undefined),...(content?content.decorate(controller.view()):controller.view()),world:worldCoordinator?.view(),pluginInteractions:(packageService?.plugins?.view().runtime||[]).filter(r=>r.running).flatMap(r=>(r.interactions||[]).map(i=>({hash:r.contentHash,packageId:r.packageId,id:i.id,title:i.title}))),budget:requestBudget?.view(),launchHistory:settings?.launchHistory()||[],shutdown:shutdown.view(),ui:plugins?.ui(),libraryAvailable:!plugins||!!plugins.get('library.service','library'),canLaunch:!plugins||!!plugins.get('character.runtime','desktop'),version:app.getVersion(),buildId:require('../../package.json').desketBuildId,bunVersion:process.versions.bun};
      if(command==='portrait'){
        const portrait=characterLibrary.portrait(input.characterId,input.version,2*1024*1024);
        if(!portrait)return {url:null};
        const type={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'}[path.extname(portrait.file).toLowerCase()];
        return {url:type?require('./window-media.cjs').url(portrait.file,type,portrait.data):null};
      }
      if(command==='theme')return require('./platform/ui-theme.cjs').resolve(characterLibrary,input);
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
      if(command==='start'||command==='restore'){if(settings?.busy)throw Error('正在保存设置，请稍后再启动角色');if(plugins){UI.assertRevision(plugins.ui(),input.uiRevision);if(!plugins.get('character.runtime','desktop')||!plugins.ui().items.some(i=>i.kind==='action'&&i.command==='launch'&&(!input.actionId||i.id===input.actionId)))throw Error('请先在插件启用“桌面陪伴”及其依赖');}return command==='restore'?await controller.restore():await controller.start(input);}
      if(command==='locate')return await controller.command({instanceId:input.instanceId,command:'locate'});
      if(command==='wardrobe')return await controller.command({instanceId:input.instanceId,command:'wardrobe',value:input.tab||'outfit'});
      if(command==='chat-window')return await controller.command({instanceId:input.instanceId,command:'chatWindow'});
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
    async function preparePackageUpdate(ticket){
      const hasDesktopRoles=()=>controller.view().instances.some(row=>row.leaseHeld||row.phase==='starting');
      if(!hasDesktopRoles()&&!inbox.hasTextRole())return true;
      const choice=await dialog.showMessageBox(window,{
        type:'question',message:native($=>$['native-package-stop-title']),detail:native($=>$['native-package-stop-detail']),
        buttons:[native($=>$['native-package-stop-update']),native($=>$['native-confirm-cancel'])],defaultId:1,cancelId:1,
      });
      ticket.check();
      if(choice.response!==0||!await window.webContents.executeJavaScript('window.PlatformSettings.leave()'))return false;
      ticket.check();
      await inbox.stopTextRole();
      if(!hasDesktopRoles())return true;
      const result=await controller.stopAll({preserveRoster:true});
      if(result.cancelled)return false;
      if(!result.closed)throw Error(result.error||native($=>$['native-error-character-stop-failed']));
      return true;
    }
    // The same trusted main-frame/activity boundary as settings and role control.
    bind('platform:packages',async(event,command,input,ticket)=>{
      await plugins?.ready;ticket.check();
      if(command==='open-character-editor')return showEditor(input.title);
      if(command==='activate-import'){
        checkPackageActivation();
        activatingImport=true;
        try{
          const result=await packageService.activateImport(input.token,()=>preparePackageUpdate(ticket),()=>ticket.check());
          if(result.characters?.length)settings.updateLaunchVersions(result.characters);
          return result;
        }finally{activatingImport=false;restoreBots();}
      }
      if(command.startsWith('character-editor:')){
        if(command==='character-editor:guide')return require('./platform/operation-guide.cjs').operate(settings.root,input,true);
        if(command==='character-editor:confirm')return confirmEditor(input.message);
        const result=await runEditor(command,input,()=>ticket.check());
        ticket.check();
        return result;
      }
      return packageCommands(command,input,ticket);
    });
    const runPackages=require('./platform/package-controller.cjs').createPackageController({
      service:packageService,dialog,window:()=>window,copyText:text=>require('desket-host').clipboard.writeText(text),translate:nativeUi,onClose:onShellClose,
    });
    const runEditor=require('./platform/package-controller.cjs').createPackageController({
      service:packageService,dialog,window:()=>editor.get(),translate:nativeUi,onClose:onShellClose
    });
    async function packageCommands(command,input,ticket){const result=await runPackages(command,input,()=>ticket.check());ticket.check();return result;}
  }
  let readArchive;
  let pocketSync,pocketTimer,closingPocket=false;
  // Internal callbacks for transient interactions and authenticated nearby links.
  const deviceEvents = {
    onEvent: undefined as ((peer: string, topic: string, body: string) => void) | undefined,
    sendNearby: undefined as ((peer: string, frame: string) => boolean) | undefined,
    send(peer: string, topic: string, body: string, ttlMs: number) {
      return pocketSync?.sendEvent(peer, topic, body, ttlMs) ?? false;
    },
    receiveNearby(peer: string, frame: Record<string, unknown>) {
      return pocketSync?.receiveEvent(peer, frame) ?? false;
    },
  };
  const transfers = new Map();
  function transferFor(peerId) {
    if (!transfers.has(peerId)) transfers.set(peerId, require('./platform/pocket-resources.cjs').createPocketResources({packageService}));
    return transfers.get(peerId);
  }
  if(settings)settings.reservePocketTurn=(characterId,version,id)=>pocketSync?.reserveTurn(characterId,version,id);
  if(settings)settings.checkPocketTurn=(characterId,version,id)=>pocketSync?.checkTurn(characterId,version,id);
  if(settings)settings.careChanged=()=>pocketSync?.changed('care');
  if(settings)settings.wardrobeChanged=()=>pocketSync?.changed('wardrobe');
  if(settings)settings.chatChanged=()=>{pocketSync?.changed('messages');if(inbox.get())notifyChanged();};
  if(settings?.database)settings.database.onDataChanged=(kind:string)=>{if(!settings._pocketApplying)pocketSync?.changed(kind);};
  if(packageService){
    let previous=packageService.registry?.state?.generation;
    packageService.onChange(()=>{
      const next=packageService.registry?.state?.generation;
      if(next===previous)return;
      previous=next;
      pocketSync?.changed('characters');
      pocketSync?.changed('collections');
    });
  }
  function pocket(){
    return pocketSync??=require('./platform/pocket-sync.cjs').createPocketSync(settings,(scope,writing)=>{
      if(writing&&(settings.liveRoles.size||controller.view().instances.some(row=>row.leaseHeld)))throw Error('请先保存并停止电脑上的角色，再确认接收');
      if(plugins&&scope.kind==='worldbook')UI.guard(plugins.ui(),'worldbook-save',{});
      if(plugins&&scope.kind==='preferences')UI.guard(plugins.ui(),'role-save',{section:'character',patch:{character:{address:''}}});
    },undefined,{
      get onDeviceEvent() { return deviceEvents.onEvent; },
      get sendNearbyEvent() { return deviceEvents.sendNearby; },
      groups(input){
        const result=require('./platform/pocket-groups.cjs').exchangeGroups(settings,multiChat,input);
        if(result.added)notifyChanged();
        return result;
      },
      resources:packageService?{
        handle(route, input, scopes, peerId) { return transferFor(peerId).handle(route, input, scopes); },
        handleFile(request, scopes, peerId) { return transferFor(peerId).handleFile(request, scopes); },
        handleObject(request, scopes, peerId) { return transferFor(peerId).handleObject(request, scopes); },
        stop(peerId) {
          for (const [id, service] of transfers) {
            if (peerId && peerId !== id) continue;
            service.stop();
            transfers.delete(id);
          }
        },
      }:undefined,
      onStatusChange(){notifyChanged();},
      onDiagnostic(stage, member, failures, systemCode){
        diagnostics?.event('pocket.connection',{module:'platform',category:'state',level:stage.endsWith('failed')?'warn':'info',
          details:{stage,reason:'member-'+member,count:failures,systemCode}});
      },
      async write(apply,scope){
        if(settings.busy||closingPocket)throw Error('电脑正在处理设置');
        settings.busy=true;
        settings._pocketApplying=(settings._pocketApplying||0)+1;
        try{
          await settings._memoryEngine?.quiesce();
          const affected=[...settings.liveRoles.values()].filter(role=>!scope.characterId||role.characterId===scope.characterId);
          const previous=affected.map(role=>{role.validate?.();return role.config?.()??settings.resolve(role.characterId,role.version);});
          apply();notifyChanged();
          for(const [index,role] of affected.entries()){
            try{
              const next=settings.resolve(role.characterId,role.version);
              await role.run(()=>role.apply(next,previous[index]));
              requestBudget?.resume(role.instanceId);controller.markSync(role.instanceId,'');
            }catch(error){requestBudget?.pause(role.instanceId);role.invalidate?.();controller.markSync(role.instanceId,error.message);}
          }
        }finally{settings._pocketApplying=Math.max(0,(settings._pocketApplying||1)-1);settings.busy=false;settings._memoryEngine?.resume();}
      },
    });
  }
  if(settings&&!smoke)startupServices.then(()=>{
    if(closingPocket)return;
    const resume=async()=>{if(!settings.busy&&!closingPocket)try{await pocket().resume();}catch{}};
    void resume();pocketTimer=setInterval(resume,30000);pocketTimer.unref?.();
  }).catch(()=>{});
  bind('platform:archive',async(event,command,input={},ticket)=>{await plugins?.ready;ticket.check();readArchive??=require('./character-archive.cjs').createLibraryArchive({library:characterLibrary,content,shell});return readArchive(command,input);});
  let qqPairing;
  function pairing() {
    return qqPairing ??= new (require('./qq-pairing.cjs').QQPairing)(undefined,
      appId => runtimeServices?.hasConnection?.('qq-official:' + appId));
  }
  if (settings) {
    settings.releaseScanGateway = appId => qqPairing?.releaseGateway(appId);
    settings.botChanged = notifyChanged;
  }
  app.once('will-quit', () => {
    closingPocket = true;
    clearInterval(pocketTimer);
    qqPairing?.cancel();
    pocketSync?.stop();
  });
  bind('platform:settings',async(event,command,input={},ticket)=>{
    if(!trusted(event)||!settings)return {error:'请从平台管理窗口操作。'};
    input??={};
    if(command==='confirm'){if(typeof input.message!=='string'||input.message.length>1000)return {approved:false};const result=await dialog.showMessageBox(window,{type:'question',message:input.message,buttons:[native(($) => $['native-confirm-continue']),native(($) => $['native-confirm-cancel'])],defaultId:1,cancelId:1});return {approved:result.response===0};}
    if(command==='unsaved'){const result=await dialog.showMessageBox(window,{type:'question',message:native(($) => $['native-unsaved-settings-title']),detail:native(($) => $['native-unsaved-settings-detail']),buttons:[native(($) => $['native-unsaved-settings-save']),native(($) => $['native-unsaved-settings-discard']),native(($) => $['native-confirm-cancel'])],defaultId:0,cancelId:2});return {choice:result.response};}
    await plugins?.ready;
    ticket.check();
    if(command==='ui')return plugins.ui();
    if(command==='qq-scan-status')return qqPairing?.view(input.id) ?? { expired: true };
    if(command==='qq-scan-cancel'){if(input.id)qqPairing?.cancel(input.id);return {ok:true};}
    if(command==='model-usage')return modelUsage.globalUsage(input.page);
    if(command==='plugins')return plugins.view();
    if(command==='role-groups')return content.groups();
    if(command.startsWith('pocket-')){
      const nonBlocking=['pocket-status','pocket-options','pocket-exchange','pocket-invite','pocket-cancel-invite'].includes(command);
      if(!nonBlocking&&settings.busy)return {error:'设置操作正在进行，请稍后重试。'};
      const writing=command==='pocket-approve';
      if(!nonBlocking)settings.busy=true;
      try{
        if(writing)await settings._memoryEngine?.quiesce();
        ticket.check();
        const result=await pocket().command(command,input);
        notifyChanged();
        return result;
      }finally{if(!nonBlocking)settings.busy=false;if(writing)settings._memoryEngine?.resume();}
    }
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
    const displays=()=>require('desket-host').screen.getAllDisplays().map(d=>({id:String(d.id),label:d.label||`${d.size.width} × ${d.size.height}`}));
    const live=settings.getLive(input.characterId,input.version);
    const phase=controller.phase(live?.instanceId);
    if(!['idle','running'].includes(phase)&&!['platform','role','assets','appearance-mode'].includes(command))return {error:'所选角色正在启动或停止，请完成该角色操作后重试。'};
    settings.busy=true;
    const execute=async()=>{
      const policy=plugins?UI.guard(plugins.ui(),command,input):{};
      if(command==='ui-action'){
        const item=plugins.ui().items.find(i=>i.id===input.id&&i.kind==='action'&&i.command==='library');
        if(!item)throw Error('角色操作入口已撤销，请重新打开角色设置');
        if(live?.textOnly||live?.characterId!==input.characterId||live?.version!==input.version)throw Error('请先启动这个角色及所选版本，再打开互动资料');
        live.open(item.command);return {ok:true};
      }
      if(command==='assets')return content.view(input.characterId);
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
      if(command==='platform')return {...settings.platform(),runningDefaults:[...(settings.liveRoles?.values()||[])].flatMap(role=>{
        if(role.textOnly)return [];
        const overrides=role.config?.()?.view?.meta?.overrides;
        return [{characterId:role.characterId,version:role.version,overrides:overrides?Object.keys(overrides):null}];
      }),displays:displays(),general:General.read(settings),vibrancySupported,platform:process.platform,collections:characterLibrary.collections?.({refresh:false}).filter(item=>item.active).map(item=>({id:item.collectionId,name:item.name}))||[]};
      if(command==='background-import'){
        const chosen=await dialog.showOpenDialog(window,{properties:['openFile'],filters:[{name:'PNG, JPEG, WebP',extensions:['png','jpg','jpeg','webp']}]});
        ticket.check();
        if(chosen.canceled)return {cancelled:true};
        const file=chosen.filePaths[0];
        const image=await General.prepareImage(file,nativeImage);
        ticket.check();
        pendingBackground=image;
        return {imageId:image.id,name:path.basename(file)};
      }
      if(command==='shortcut-save'){
        const bindings = settings.saveShortcut(input);
        runtimeServices.setShortcutBindings(bindings);
        return { ok: true };
      }
      if(command==='general-save'){
        const result=General.save(settings,characterLibrary,input,pendingBackground);
        if(!result.missingBackground){
          pendingBackground=null;
          applyGeneralSettings(result.general);
          for (const role of settings.liveRoles.values()) role.setChatDebugInfo?.(result.general.showChatDebugInfo);
          notifyChanged();
        }
        return result;
      }
      if(command==='appearance-mode'){settings.saveAppearanceMode(input.mode,input.revision);notifyChanged();return settings.platform();}
      if(command==='chat-assist-defaults'){const updated=settings.saveChatAssistDefaults(input,input.revision);notifyChanged();return updated;}
      if(command==='quick-menu'){settings.saveQuickMenu(input.actions,input.revision);notifyChanged();for(const role of settings.liveRoles.values()){if(!role.textOnly){try{const before=role.config?.(),next=settings.resolve(role.characterId,role.version);await role.run(()=>role.apply(next,before));}catch{}}}return settings.platform();}
      if(command==='shared-scope'){settings.memoryEngine().authorize(input.key,input.scope,input.seq);return settings.platform();}
      if(command==='shared-export'){
        const chosen=await dialog.showSaveDialog(window,{title:nativeUi(($) => $['native-export-shared-memories-deletion-ledger']),defaultPath:'shared.pet-memory-backup'});ticket.check();if(chosen.canceled)return {cancelled:true};
        const target=path.resolve(chosen.filePath),rel=path.relative(settings.root,target);if(!rel.startsWith('..')&&!path.isAbsolute(rel))throw Error('请选择应用资料目录之外的位置');fs.writeFileSync(target,JSON.stringify(settings.memoryEngine().backup(),null,2)+'\n');return {ok:true};
      }
      if(command==='shared-import'){
        if(controller.view().instances.some(r=>r.leaseHeld))throw Error('请先停止全部角色，再恢复平台共享记忆');const chosen=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-restore-shared-memory-title']),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-shared-memory-backup']),extensions:['pet-memory-backup']}]});ticket.check();if(chosen.canceled)return {cancelled:true};const file=chosen.filePaths[0];if(fs.statSync(file).size>8*1024*1024)throw Error('共享记忆备份过大');const data=JSON.parse(fs.readFileSync(file,'utf8'));const ext=settings.extensions();ext.data.backend.enabled=false;settings.saveExtensions({revision:ext.revision,data:ext.data});await settings.memoryEngine().quiesce();settings.memoryEngine().restore(data);return settings.platform();
      }
      if(command==='role'){
        const role=settings.role(input.characterId,input.version,input.section);
        return input.section==='desktop'?{...role,displays:displays()}:role;
      }
      const collectionFor=()=>{const group=content.groupFor(input.characterId);if(!group||group==='ungrouped')throw Error('角色当前不属于集合');return settings.collectionBook(group);};
      if(command==='collection-book-sources')return collectionFor().sources(input.id,{spoilers:input.spoilers===true});
      if(command==='collection-book-get')return settings.collectionView(input);
      if(command==='collection-book-preview')return settings.collectionPreview(input);
      if(command==='collection-book-save'){const result=settings.collectionSave(input);collectionImport=null;notifyChanged();return result;}
      if(command==='collection-book-export'){
        const book=collectionFor(),archive=book.backup();
        const result=await dialog.showSaveDialog(window,{title:nativeUi(($) => $['native-export-collection-worldbook-backup-including-personal-additions']),defaultPath:'集合世界书.json',filters:[{name:nativeUi(($) => $['native-collection-worldbook-backup']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};
        const target=path.resolve(result.filePath),rel=path.relative(settings.root,target);if(!rel.startsWith('..')&&!path.isAbsolute(rel))throw Error('请选择平台资料目录之外的位置导出');require('./collection-worldbook.cjs').safe(target);
        if(content.groupFor(input.characterId)!==book.collectionId)throw Error('角色集合已改变，请重新导出');const raw=JSON.stringify(archive)+'\n';require('./collection-worldbook-model.cjs').importWorkspace(raw,book.collectionId);fs.writeFileSync(target,raw);return {ok:true};
      }
      if(command==='collection-book-import-preview'){
        collectionImport=null;const initial=collectionFor();const result=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-choose-collection-worldbook-backup']),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-collection-worldbook-backup']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};
        const book=collectionFor();if(book.collectionId!==initial.collectionId)throw Error('角色集合已改变，请重新选择备份');const file=result.filePaths[0],C=require('./collection-worldbook.cjs');C.safe(file);if(fs.statSync(file).size>C.Model.MAX_BYTES)throw Error('集合备份超过1 MB');const raw=fs.readFileSync(file,'utf8'),workspace=C.Model.importWorkspace(raw,book.collectionId),token=require('node:crypto').randomUUID();
        collectionImport={token,raw,groupId:book.collectionId,baseVersion:book.base.version,revision:book.revision()};return {token,entries:workspace.overrides.length+workspace.additions.length,conflicts:C.Model.effective(book.base,workspace).filter(r=>r.conflict).length};
      }
      if(command==='collection-book-import-apply'){
        const book=collectionFor();if(!collectionImport||collectionImport.token!==input.token||collectionImport.groupId!==book.collectionId||collectionImport.baseVersion!==input.baseVersion)throw Error('请重新选择并检查集合备份');const stage=collectionImport;
        book.restore(stage.raw,stage.revision,input.baseVersion);collectionImport=null;notifyChanged();return settings.collectionView(input);
      }
      if(command==='worldbook-preview')return require('./worldbook.cjs').select(require('./worldbook.cjs').validate(input.book,input.characterId),String(input.text||''));
      if(command==='worldbook-import'){
        const result=await dialog.showOpenDialog(window,{title:nativeUi(($) => $['native-import-character-s-worldbook']),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-worldbook-json']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};const file=result.filePaths[0],Worldbook=require('./worldbook.cjs');if(fs.statSync(file).size>Worldbook.MAX_BYTES)throw Error('世界书文件超过 1 MB');const raw=JSON.parse(fs.readFileSync(file,'utf8'));return {book:Worldbook.validate(raw,input.characterId,{rebind:true}),sourceCharacterId:raw.characterId};
      }
      if(command==='worldbook-export'){
        const ctx=settings.context(input.characterId,input.version);try{const {book}=new (require('./worldbook.cjs').WorldbookStore)(ctx.dataRoot,input.characterId,{database:settings.database,profileId:ctx.profile.profileId}).read(),result=await dialog.showSaveDialog(window,{title:nativeUi(($) => $['native-export-worldbook']),defaultPath:ctx.pack.manifest.name+'-世界书.json',filters:[{name:nativeUi(($) => $['native-worldbook-json']),extensions:['json']}]});ticket.check();if(result.canceled)return {cancelled:true};const relative=path.relative(settings.root,path.resolve(result.filePath));if(!relative.startsWith('..')&&!path.isAbsolute(relative))throw Error('请选择应用资料目录之外的位置导出');fs.writeFileSync(result.filePath,JSON.stringify(book,null,2)+'\n');return {ok:true};}finally{ctx.dispose();}
      }
      if(command==='open-content'){
        if(live?.textOnly||live?.characterId!==input.characterId||input.version&&live?.version!==input.version)throw Error('请先启动这个角色及所选版本，再打开互动资料。');
        if(!['companion','memory','library','archive','chat','logs'].includes(input.tab))throw Error('资料页面无效');live.open(input.tab);return {ok:true};
      }
      if(command==='care-preview'){
        const role=settings.role(input.characterId,input.version);
        return live?.characterId===input.characterId&&live?.version===input.version?live.care():{enabled:!!plugins.get('character.care','care'),reason:'启动角色后查看实时数值',careMode:role.meta.behavior.careMode};
      }
      if(command==='proactive-preview'){
        if(live?.characterId===input.characterId&&live?.version===input.version)return live.proactive(input);
        settings.role(input.characterId,input.version);return {reason:'请先启动此角色查看运行状态'};
      }
      if(command==='qq-scan')return pairing().start();
      if(command==='qq-scan-target') {
        const connection = settings.core().data.connections.find(c => c.type === 'qq' && c.id === input.connectionId);
        return { targetId: settings.scanTarget(connection) };
      }
      if(['qq-test','qq-bind','qq-discover','qq-discover-status','qq-discover-cancel','bot-media'].includes(command)){
        return inbox.botCommand(input,command);
      }
      const globalChange=['defaults','connection-save','connection-delete','api-save','extensions-save','vision-test'].includes(command);
      const size=command==='pet-size'?settings.preparePetSize(input):null;
      const affected=size?[...settings.liveRoles.values()].filter(size.includes):globalChange?[...settings.liveRoles.values()]:['role-save','worldbook-save'].includes(command)&&live?[live]:[];
      const stripPerformance=value=>Object.fromEntries(Object.entries(value||{}).filter(([key])=>key!=='performanceMode').sort(([a],[b])=>a.localeCompare(b)));
      const roleSave=command==='role-save';
      const defaultSettings=command==='defaults'?settings.core().data.defaults:{};
      let performanceOnly=command==='defaults'&&Object.hasOwn(input.patch||{},'performanceMode')&&Object.entries(input.patch).every(([key,value])=>key==='performanceMode'||JSON.stringify(value)===JSON.stringify(defaultSettings[key]));
      if(!roleSave&&!performanceOnly)for(const role of affected)role.validate?.();
      const previous=new Map(affected.map(role=>[role.instanceId,role.config?.()??settings.resolve(role.characterId,role.version)]));
      const applyLives=async()=>{const failures=[];for(const role of affected){try{const before=previous.get(role.instanceId),next=settings.resolve(role.characterId,role.version);if(performanceOnly&&(before?.settings.performanceMode||'balanced')===(next.settings.performanceMode||'balanced'))continue;await role.run(()=>role.apply(next,before,size?{sizeOnly:true}:performanceOnly?{performanceOnly:true}:undefined));requestBudget?.resume(role.instanceId);controller.markSync(role.instanceId,'');}catch(error){diagnostics?.event('settings.apply.failed',{module:'settings',category:'error',level:'error',status:'failed',scope:{instanceId:role.instanceId,characterId:role.characterId,packageVersion:role.version},details:{command,reason:'live-sync-failed'},error});requestBudget?.pause(role.instanceId);role.invalidate?.();controller.markSync(role.instanceId,error.message);failures.push(role.characterId);}}if(failures.length)throw Error(nativeUi(($) => $['native-notice-settings-resync'],{names:failures.join('、')}));};
      let result;
      if(globalChange)await settings._memoryEngine?.quiesce();
      try{
      if(size){size.save();result={ok:true};}
      else if(command==='defaults')result=settings.defaults(input.patch,input.revision,input.appearanceMode,input.quickMenu);
      else if(command==='connection-save')result=input.connection.scanId?pairing().save(settings,input):settings.saveConnection(input.connection,input.revision);
      else if(command==='connection-delete')result=settings.deleteConnection(input.id,input.revision);
      else if(command==='api-save'){settings.saveApi(input);result=settings.platform();}
      else if(command==='extensions-save'){result=settings.saveExtensions(input);}
      else if(roleSave){
        let wrote=false;
        result=settings.saveRole(input,policy,(before,after)=>{
          const sections=Object.keys(input.changes??{[input.section]:true});
          performanceOnly=sections.length===1&&sections[0]==='desktop'&&JSON.stringify(stripPerformance(before.overrides))===JSON.stringify(stripPerformance(after.overrides))&&JSON.stringify(before.quickMenu)===JSON.stringify(after.quickMenu);
          if(!performanceOnly)for(const role of affected)role.validate?.();
          wrote=true;
        });
        if(!wrote)return result;
      }
      else if(command==='worldbook-save')result=settings.worldbook(input);
      else if(command==='models-list'||command==='model-test'||command==='vision-test'){
        const revision=settings.core().revision,row=command==='models-list'&&Object.hasOwn(input,'connectionId')?settings.resolveApiService(input.purpose,input.connectionId):settings.resolveApi(input.purpose);if(!row.baseUrl)throw Error('请先在“设置 → AI 聊天”保存用途连接与模型');
        if(command!=='models-list'&&input.confirmed!==true)throw Error('请先确认接口测试可能产生费用');
        const controller=new AbortController(),timeout=requestBudget?null:setTimeout(()=>controller.abort(),60000);
        try{
          if(!['chat','memory','presentation'].includes(input.purpose))throw Error('该用途不支持文字模型测试');
          probeLogger??=require('./model-log.cjs').createLogger({store:null,diagnostics});
          const Probe=require('./ai-diagnostics.cjs');
          const Models=require('./model-routes.cjs');
          const memory=input.purpose==='memory'?plugins?.get('character.memory','memory'):null;
          const dialogue=['chat','presentation'].includes(input.purpose)?plugins?.get('character.dialogue','dialogue'):null;
          const provider=memory||dialogue;
          const owned=run=>provider?provider.probe(signal=>run(AbortSignal.any([signal,controller.signal,ticket.signal]))):run(AbortSignal.any([controller.signal,ticket.signal]));
          if(command==='models-list')return {models:await owned(signal=>Models.listModels(row,row.key,signal,probeLogger))};
          if(command==='vision-test'){
            if(input.purpose!=='chat')throw Error('仅聊天模型可以验证图片理解');
            await owned(signal=>Probe.testVision({baseUrl:row.baseUrl,provider:row.provider,model:row.model,key:row.key,reasoningEffort:row.reasoningEffort,maxOutputTokens:row.maxOutputTokens,timeoutMs:row.timeoutMs,signal,logger:probeLogger}));
            ticket.check();
            settings.verifyApiVision(require('./vision-config.cjs').identity(row,row.key),revision);
            await applyLives();
            return {platform:settings.platform()};
          }
          if(input.purpose==='presentation')return {result:await owned(signal=>Models.presentation({...row,enabled:true},row.key,'我今天终于把工作做好了。','仅为模拟测试',signal,undefined,probeLogger))};
          if(input.purpose==='memory')return {result:await owned(signal=>Models.extract(row,row.key,[{id:'probe',text:'我喜欢喝温水。',time:Date.now()}],signal,probeLogger))};
          return {result:await owned(signal=>Probe.testConnection({baseUrl:row.baseUrl,provider:row.provider,model:row.model,key:row.key,reasoningEffort:row.reasoningEffort,maxOutputTokens:row.maxOutputTokens,timeoutMs:row.timeoutMs,signal,logger:probeLogger}))};
        }finally{clearTimeout(timeout);}
      }else throw Error('未知的设置操作');
      if (roleSave || command === 'connection-save' || command === 'connection-delete') notifyChanged();
      if(['connection-save','connection-delete','api-save'].includes(command))pocketSync?.changed('model');
      if(roleSave&&(input.section==='character'||input.changes?.character))pocketSync?.changed('preferences');
      if(command==='worldbook-save')pocketSync?.changed('worldbook');
      try{diagnostics?.event('settings.persisted',{module:'settings',category:'state',scope:{characterId:input.characterId,packageVersion:input.version},details:{command,revision:settings.core().revision,activeCount:affected.length}});}catch{}
      try{await applyLives();}catch(error){
        if(size||roleSave&&input.changes)return {...result,syncError:error.message};
        throw error;
      }
      if ((roleSave && input.changes?.models) || command === 'connection-save') restoreBots();
      diagnostics?.event('settings.applied',{module:'settings',category:'state',scope:{characterId:input.characterId,packageVersion:input.version},details:{command,count:affected.length}});
      return result;
      }finally{if(globalChange)settings._memoryEngine?.resume();}
    };
    try{return requestBudget?await requestBudget.scope('platform',ticket.signal,execute,2):await execute();}catch(error){diagnostics?.event('settings.operation.failed',{module:'settings',category:'error',level:'error',status:'failed',details:{command},error});return {error:error.message||'设置操作未完成，资料已保留'};}finally{settings.busy=false;}
  });

  app.on('second-instance',()=>{show();notifyChanged();});
  let hostDisconnected=false,rememberQuit=false;
  async function rememberCloseAction(action){
    try{
      General.rememberCloseAction(settings,action);
      if(action==='tray'&&shellReady)await window.webContents.executeJavaScript('window.PlatformSettings.refreshPlatform()');
    }catch(error){
      diagnostics?.event('settings.operation.failed',{module:'settings',category:'error',level:'error',status:'failed',details:{command:'close-action'},error});
      if(!hostDisconnected)await dialog.showMessageBox(window,{type:'warning',message:native($=>$['native-error-settings-operation-failed'])});
    }
  }
  app.on('desket:host-disconnected',()=>{hostDisconnected=true;});
  const disposeServices=require('./platform/application-data.cjs').createServiceDisposer({packageService,plugins,settings,applicationData});
  const shutdown=require('./platform/shutdown-coordinator.cjs').createShutdownCoordinator({gate:activity,onState:(state,error)=>{
      if (state.phase === 'idle') {
        inbox.resume();
        restoreBots();
      }
      diagnostics?.event('shutdown.phase.changed',{module:'platform',category:error?'error':'state',level:error?'error':'info',status:error?'failed':state.phase==='idle'?'cancelled':'succeeded',details:{phase:state.phase,count:state.stage,...(state.purpose?{operation:state.purpose}:{})},error});
    },
    prepareForms:async()=>{
      if(!shellReady||hostDisconnected)return true;
      if(window&&!window.isDestroyed()&&!await window.webContents.executeJavaScript('window.PlatformSettings?.leave() ?? true'))return false;
      if(!await leaveGraph())return false;
      if(!await editor.prepareQuit())return false;
      return true;
    },
    stopRole:async()=>{
      multiChat?.pause();await inbox.close();
      const result=await controller.stopAll({preserveRoster:true,confirmed:hostDisconnected});
      if(result.closed&&rememberQuit)await rememberCloseAction('quit');
      return result;
    },
    disposePlugins:async()=>{try{await startupServices;}catch{}try{await disposeServices();}catch{throw Error('插件资源未能完整释放，请重试退出。');}}
  });
  const closeForQuit=async()=>{multiChat?.pause();const result=await shutdown.prepare('quit');if(result.cancelled&&!hostDisconnected)multiChat?.resume();return {...result,closed:result.ready===true};};
  let quitPending=false;
  app.on('before-quit',event=>{
    exiting=true;
    if(shutdown.view().phase==='ready')return;
    event.preventDefault();if(quitPending)return;quitPending=true;
    closeForQuit().then(result=>{
      if(result.closed)app.quit();else if(hostDisconnected){const timer=setTimeout(()=>app.quit(),200);timer.unref?.();}else{if(result.cancelled)multiChat?.resume();show();window?.webContents.send('platform:changed');}
    }).catch(()=>{if(hostDisconnected){const timer=setTimeout(()=>app.quit(),200);timer.unref?.();}else show();}).finally(()=>{quitPending=false;rememberQuit=false;});
  });
  const hasRuntime=()=>!!inbox.get()||controller.view().instances.some(r=>r.leaseHeld);
  app.on('window-all-closed',async()=>{
    if(exiting||window||hasRuntime()||await trayAvailable())return;
    if(!exiting&&!window&&!hasRuntime())app.quit();
  });
  function createManagementWindow(){
    const created=new BrowserWindow({...platformWindowOptions,...managementBounds,title:Product.DISPLAY_NAME,backgroundColor:windowColors[currentAppearance].color,
      ...caption(currentAppearance),
      webPreferences:{preload:path.join(ROOT,'dist/host/platform-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,offscreen:smoke,
        ...(devTools?{additionalArguments:['--desket-devtools']}:{}),}});
    window=created;
    if (process.platform === 'win32') created.setWindowButtonsTheme?.(currentAppearance);
    created.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    const platformPage=rendererPage('platform.html');
    const developmentPageUrl=!app.isPackaged&&process.argv.includes('--frontend-dev')?pathToFileURL(platformPage).href:null;
    created.webContents.on('will-navigate',event=>{
      // Rsbuild reloads the current document when a hot update cannot be applied.
      if(!developmentPageUrl||event.url!==developmentPageUrl||created.webContents.getURL()!==developmentPageUrl)event.preventDefault();
    });
    for(const event of ['move','resize'])created.on(event,()=>{
      if(window===created&&!created.isMinimized())managementBounds=created.getBounds();
    });
    created.once('closed',()=>{
      if(window!==created)return;
      window=undefined;
      managementReady=false;
      pendingNavigation=undefined;
      multiChat?.stopText();
    });
    for(const event of ['hide','minimize'])created.on(event,()=>multiChat?.stopText());
    created.webContents.on('did-start-loading',()=>multiChat?.stopText());
    created.webContents.on('render-process-gone',()=>multiChat?.stopText());
    if(smoke)created.webContents.on('console-message',(_event,details)=>{if(details.level>=3)errors.push(details.message);});
    let closing=false;
    created.on('close',event=>{
      if(exiting&&shutdown.view().phase==='ready')return;
      event.preventDefault();
      if(closing||exiting||window!==created)return;
      closing=true;
      void (async()=>{
        const canHide=await trayAvailable();
        let action=smoke?(hasRuntime()?'tray':'quit'):General.read(settings).closeAction;
        let remember=false;
        if(action==='ask'){
          const minimize=canHide
            ? native(process.platform==='darwin'?$=>$['native-close-menu']:$=>$['native-close-tray'])
            : native($=>$['native-close-minimize']);
          const choice=await dialog.showMessageBox(created,{
            type:'question',message:native($=>$['native-close-title']),detail:native($=>$['native-close-detail']),
            buttons:[native($=>$['native-tray-quit']),minimize,native($=>$['native-confirm-cancel'])],
            defaultId:1,cancelId:2,checkboxLabel:native($=>$['native-close-remember']),
          });
          if(exiting||![0,1].includes(choice.response))return;
          action=choice.response===0?'quit':'tray';
          remember=choice.checkboxChecked===true;
        }
        if(action==='quit'){rememberQuit=remember;app.quit();return;}
        if(shellReady&&(!await created.webContents.executeJavaScript('window.PlatformSettings?.leave() ?? true')||!await leaveGraph()))return;
        if(exiting||window!==created)return;
        if(remember)await rememberCloseAction('tray');
        if(smoke)created.hide();
        else if(!canHide)created.minimize();
        else await managementRelease.hide(created);
      })().catch(error=>diagnostics?.event('platform.close.failed',{module:'platform',category:'error',level:'error',status:'failed',error})).finally(()=>{closing=false;});
    });
    if(!shellReady)startupMark('window-created');
    const pageReady=created.loadFile(platformPage);
    if(!shellReady)startupMark('navigation-started');
    return pageReady;
  }
  async function reopenManagementWindow() {
    let created;
    try {
      const pageReady = createManagementWindow();
      created = window;
      await pageReady;
      if (exiting || window !== created) return;
      applyGeneralSettings(General.read(settings));
      show();
    } catch (error) {
      if (created && window !== created) return;
      window?.destroy();
      diagnostics?.event('platform.window.reopen.failed', { module: 'platform', category: 'error', level: 'error', status: 'failed', error });
      if (!exiting) dialog.showErrorBox(nativeUi($ => $['native-could-not-open-platform']), nativeUi($ => $['native-platform-start-failure-detail']));
    }
  }
  app.whenReady().then(async()=>{
    const startupPreferences=smoke?null:General.read(settings);
    const silent=startupPreferences&&startupPreferences.silentMode!=='off'&&!app.packageOpens?.size;
    let betaNoticePending=SHOW_BETA_NOTICE;
    try{betaNoticePending=SHOW_BETA_NOTICE&&JSON.parse(fs.readFileSync(path.join(settings.root,'beta-notice.json'),'utf8')).version!==app.getVersion();}catch{}
    const pageReady=!silent||betaNoticePending?createManagementWindow():null;
    vibrancySupported=!smoke&&await app.supportsVibrancy?.().catch(()=>false)===true;
    applyGeneralSettings(startupPreferences);
    if(!smoke&&window){show();startupMark('window-shown');}
    await Promise.all([pageReady,startupCore]);
    if(exiting)return;
    if(!smoke){
      const iconPath=path.join(ROOT,'assets/icon.png');
      const icon=!fs.existsSync(iconPath)?await app.getFileIcon(process.execPath,{size:'small'}):nativeImage.createFromPath(iconPath);
      if(exiting)return;
      tray=new Tray(icon);tray.setToolTip(Product.DISPLAY_NAME);tray.on('double-click',show);updateTray();
    }
    startupStage='loaded';
    if(window)diagnostics?.event('platform.window.loaded',{module:'platform',category:'state'});
    shellReady=true;
    if(activationPending||app.packageOpens?.size){show();notifyChanged();}
    if(smoke)window.showInactive();
    await startupServices;
    if(exiting)return;
    restoreBots();
    if(silent){
      try{
        const {silentMode,characterId}=startupPreferences;
        const role=General.roleFor(silentMode,characterId,settings,characterLibrary);
        if(role&&!settings.busy&&(!plugins||plugins.get('character.runtime','desktop'))){
          const result=await controller.start({characterId:role.characterId,version:role.version});
          if(result.ok)return;
        }
      }catch(error){
        diagnostics?.event('platform.startup.silent.failed',{module:'platform',category:'error',level:'warn',status:'failed',error});
      }
      if(!exiting){show();startupMark('window-shown');}
    }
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
  }).catch(async error=>{
    if(exiting)return;
    diagnostics?.event('platform.start.failed',{module:'platform',category:'error',level:'error',status:'failed',details:{stage:startupStage},error});


    // An automated diagnostic failure must never block on a native modal or
    // report a successful startup before all of its checks have completed.
    if(smoke){
      try{fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'platform-startup.json'),JSON.stringify({ok:false,stage:startupStage,error:String(error.stack||error),rendererErrors:errors},null,2));}catch{}
    }else dialog.showErrorBox(nativeUi(($) => $['native-could-not-open-platform']),nativeUi(($) => $['native-platform-start-failure-detail']));
    app.exit(1);
  });
  function updateTray(){
    if(!tray||tray.isDestroyed()||!controller)return;
    const template=TrayMenu.buildTrayTemplate({
      controller, Language, runtimeServices, currentLanguage, show, updateTray, nativeUi,
      navigate, startupServices, openMultiChat, settings, plugins, app,
    });
    tray.setContextMenu(Menu.buildFromTemplate(template));
  }
  function visibilityFailure(result){
    const view=controller.view(),locale=currentLanguage(),names=result.failures.map(failure=>{
      const row=view.instances.find(candidate=>candidate.instanceId===failure.instanceId),item=row&&view.items.find(candidate=>candidate.characterId===row.characterId&&candidate.version===row.version);
      return item?.presentation?.localized?.[locale]?.name||item?.name||row?.characterId||failure.instanceId;
    });
    const message=nativeUi(($)=>$['native-visibility-partial']),detail=nativeUi(($)=>$['native-visibility-partial-detail'],{names:names.join('、')});
    void dialog.showMessageBox({type:'warning',message,detail}).catch(()=>{});
  }
  function stopInstance(id){return controller.stop({instanceId:id}).catch(error=>{show();return {error:error.message?require('./platform/native-dialog-i18n.cjs').translateKnownMessage(error.message,nativeUi):nativeUi(($) => $['native-error-character-stop-failed'])};});}
  return {deviceEvents,show,navigate,chatsHidden,openChatSettings:chatReturn.open,openNotebookSettings:chatReturn.openNotebook,appearance:()=>currentAppearance,inboxWindow:inbox.get,openMultiChat,setMultiChat:value=>{multiChat=value;if(multiChat?.store)multiChat.store.onGroupFinished=()=>pocketSync?.changed('groups');if(shutdown.view().phase!=='idle')multiChat?.pause();notifyChanged();},enterActivity:options=>activity.enter(options),nativeUi,visibilityFailure,window:()=>window,rendererErrors:()=>errors,changed:notifyChanged,focus:id=>controller.focus(id),stopInstance,controller,cancelQuit:()=>{exiting=false;},closeForQuit,prepareUpdate:()=>shutdown.prepare('update'),shutdownStatus:shutdown.view};
};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {rendererPage}=require('./renderer-page.cjs');
const {app,BrowserWindow,ipcMain,Tray,Menu,screen,nativeImage,safeStorage,dialog,protocol,globalShortcut,powerMonitor,clipboard,shell}=require('electron');
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {pathToFileURL}=require('node:url');
const Product=require('./product.cjs');
const ROOT=path.join(__dirname,'../..'),smoke=process.argv.includes('--smoke-test');
function startApplication(){return (async()=>{
const managedLocation=require('./platform/update-layout.cjs').detect(process.execPath);
if(managedLocation){const explicit=process.argv.find(a=>a.startsWith('--profile-root='));if(!explicit)throw Error('请通过稳定启动器打开此版本。');require('./platform/update-layout.cjs').ordinaryGuard(process.execPath,explicit.slice(15));}
const supervisorSession=require('./platform/update-client.cjs').bootstrap();
const DesktopVisibility=require('./desktop-visibility.cjs');
DesktopVisibility.configureRendering(app);
const DevelopmentPaths=require('./development-paths.cjs');
DevelopmentPaths.configure(app,ROOT);
const restartProbe=smoke&&!app.isPackaged&&process.argv.includes('--platform-restart-probe');
const startupProbe=smoke&&!app.isPackaged&&process.argv.includes('--platform-failure-probe');
const connectionsProbe=smoke&&!app.isPackaged&&process.argv.includes('--platform-connections-probe');
const resourcesProbe=smoke&&!app.isPackaged&&process.argv.includes('--platform-resources-probe');
const persistentSmoke=smoke&&(restartProbe||startupProbe||connectionsProbe||resourcesProbe||process.argv.includes('--character-library-smoke-test')||process.argv.includes('--platform-settings-probe'));
const qaOverride=smoke&&process.argv.find(a=>a.startsWith('--qa-dir='))?.slice(9);
const QA=qaOverride?path.resolve(qaOverride):app.isPackaged?path.join(app.getPath('temp'),'ExampleCharacterPet-qa'):path.join(ROOT,'qa');
app.setPath('userData',smoke?path.join(QA,'smoke-data'):path.join(app.getPath('appData'),DevelopmentPaths.APP_NAME));
const globalDir=app.getPath('userData');
// Route ordinary duplicate entries before trying to acquire the profile writer.
// A launcher activation probe must never start an unsupervised replacement host.
if(!smoke&&!app.requestSingleInstanceLock()){app.quit();return;}
if(process.argv.includes('--activate-existing')){app.exit(1);return;}
// This process retains the profile writer through shutdown and late callbacks;
// the OS releases it on process death. It precedes all persistent repositories.
require('./platform/profile-writer.cjs').ordinary(app);
require('./platform/update-layout.cjs').ordinaryGuard(process.execPath,process.argv.find(a=>a.startsWith('--profile-root='))?.slice(15)||globalDir);
protocol.registerSchemesAsPrivileged([{scheme:'desket-asset',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}},{scheme:'petstory',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
if(!app.isPackaged&&process.argv.includes('--frontend-dev')){
  if(smoke)app.disableHardwareAcceleration();
  try{await require(path.join(ROOT,'tools/dev-frontend.cts')).startFrontendDev(app,ROOT);}
  catch(error){console.error(error);app.exit(1);return;}
}
await supervisorSession;
const platformHosted=!smoke||restartProbe||startupProbe||connectionsProbe||resourcesProbe||process.argv.includes('--platform-smoke-test')||process.argv.includes('--platform-startup-probe')||process.argv.includes('--platform-settings-probe')||process.argv.includes('--multi-chat-probe')||process.argv.includes('--appearance-adaptation-probe')||process.argv.includes('--archive-probe');
const CharacterPacks=require('./character-pack.cjs');
let platformPlugins=null;
const libraryHandles=platformHosted?require('./platform/library-service.cjs').createLibraryHandles(()=>platformPlugins?.get('library.service','library')):null;
const characterLibrary=platformHosted?libraryHandles.library:new (require('./character-library.cjs').CharacterLibrary)(globalDir,smoke&&process.argv.includes('--platform-empty')?{builtinRoot:null}:undefined);
const profiles=platformHosted?new (require('./platform/profile-repository.cjs').ProfileRepository)(globalDir):null;
const platformWorldId=platformHosted?crypto.randomUUID():null;
const profileLeases=platformHosted?new (require('./platform/ownership.cjs').ProfileLeases)():null;
const requestBudget=require('./platform/request-budget.cjs').createRequestBudget({onChange:()=>platformHost?.changed()});
const runtimeServices=require('./platform/runtime-services.cjs').createRuntimeServices({app,ipcMain,globalShortcut,onFocus:id=>{const live=platformSettings?.liveRoles.get(id);if(live)platformSettings.live=live;platformHost?.focus(id);},onChange:()=>platformHost?.changed()});
let platformHost;
const worldCoordinator=platformHosted?require('./platform/world-coordinator.cjs').createWorldCoordinator({onChange:()=>platformHost?.changed(),audio:id=>runtimeServices.reserveAudio(id)}):null;
const speechLayerRefreshers=new Set();
const refreshSpeechLayers=()=>{for(const refresh of speechLayerRefreshers)refresh();};
if(worldCoordinator)app.whenReady().then(()=>{
  let resumeTimer;
  const pause=()=>{clearTimeout(resumeTimer);worldCoordinator.pause();};
  const resume=()=>{clearTimeout(resumeTimer);resumeTimer=setTimeout(()=>worldCoordinator.resume(),80);};
  powerMonitor.on('suspend',pause);powerMonitor.on('lock-screen',pause);powerMonitor.on('resume',resume);powerMonitor.on('unlock-screen',resume);
  app.once('will-quit',()=>{clearTimeout(resumeTimer);worldCoordinator.close();powerMonitor.removeListener('suspend',pause);powerMonitor.removeListener('lock-screen',pause);powerMonitor.removeListener('resume',resume);powerMonitor.removeListener('unlock-screen',resume);});
});
const platformSettings=platformHosted?new (require('./platform/settings-repository.cjs').SettingsRepository)(globalDir,{library:characterLibrary,safeStorage,profiles}):null;
const packageService=platformHosted?new (require('./platform/package-service.cjs').PackageService)({root:globalDir,hostVersion:app.getVersion(),settings:platformSettings,worldId:platformWorldId,empty:!smoke||process.argv.includes('--platform-empty')}):null;
if(platformHosted)platformPlugins=new (require('./platform/plugin-host.cjs').PluginHost)({repository:platformSettings,plugins:[
  require('./plugins/worldbook.cjs'),
  require('./plugins/resource-library.cjs')({root:globalDir,empty:smoke&&process.argv.includes('--platform-empty'),settings:platformSettings,packageService}),
  require('./plugins/presentation.cjs'),
  require('./plugins/routine.cjs'),
  require('./plugins/reminders.cjs'),
  require('./plugins/memory.cjs'),
  require('./plugins/proactive.cjs'),
  require('./plugins/dialogue.cjs'),
  require('./plugins/care.cjs'),
  require('./plugins/relationship-graph.cjs')(),
  require('./plugins/interaction.cjs')({BrowserWindow,sourceDir:path.join(ROOT,'src')}),
  require('./plugins/desktop-companion.cjs')({launch:startCharacter}),
  require('./plugins/scene.cjs')({root:ROOT,sourceDir:path.join(ROOT,'src')})
]});
const platformContent=platformHosted?libraryHandles.content:null;
if(platformSettings){platformSettings.content=platformContent;platformSettings.series=new (require('./platform/series-index.cjs').SeriesIndex)({settings:platformSettings,library:characterLibrary,content:platformContent});}
// Production uses background profile resolution; smoke runs opt in explicitly.
let genericProbeHost=null;
if(worldCoordinator&&platformSettings&&(!smoke||process.argv.includes('--generic-interaction-probe'))){
 const route=purpose=>{try{const capability=purpose==='chat'?['character.dialogue','dialogue']:['character.presentation','presentation'];if(!platformPlugins.get(...capability))return null;const value=platformSettings.resolveApi(purpose);return value.enabled&&value.baseUrl&&value.model?value:null;}catch{return null;}};
 const background=!smoke||process.argv.includes('--generic-background-probe');
 const resolveProfiles=background?(process.argv.includes('--generic-background-fail-probe')?()=>Promise.reject(Error('controlled profile failure')):require('./platform/generic-interaction/profile-worker-client.cjs').resolveProfilesOffThread):null;
 const getPackageGeneration=background?()=>{if(!platformPlugins.get('library.service','library'))throw Error('角色库不可用');return packageService.registry.load().generation;}:null;
 const installed=require('./platform/generic-interaction/production-install.cjs').installProductionInteractions({world:worldCoordinator,settings:platformSettings,library:characterLibrary,budget:requestBudget,config:()=>route('presentation'),chatConfig:()=>route('chat'),resolveProfiles,getPackageGeneration});
 genericProbeHost=installed.host;app.once('will-quit',()=>installed.close());
}
if(platformHosted)platformHost=require('./platform-shell.cjs')({app,characterLibrary,settings:platformSettings,plugins:platformPlugins,content:platformContent,packageService,launch:selection=>platformPlugins.launch(selection),singleInstanceOwned:true,smoke,restartProbe,startupProbe,connectionsProbe,resourcesProbe,QA,ROOT,runtimeServices,requestBudget,worldCoordinator});
else startCharacter();
const multiChat=platformHost?.controller?require('./shared-chat/host.cjs').attach({app,host:platformHost,library:characterLibrary,settings:platformSettings,plugins:platformPlugins,world:worldCoordinator,profiles,leases:profileLeases,worldId:platformWorldId,budget:requestBudget,root:globalDir,ROOT,runtimeServices}):null;
if(smoke&&multiChat&&process.argv.includes('--multi-chat-probe'))void require('./shared-chat/probe.cjs').run({app,host:platformHost,multiChat,library:characterLibrary,settings:platformSettings,plugins:platformPlugins,world:worldCoordinator,genericProbeHost,profiles,root:globalDir,ROOT,QA});
if(smoke&&platformHost&&process.argv.includes('--appearance-adaptation-probe'))void require('./appearance-adaptation-probe.cjs').run({app,host:platformHost,library:characterLibrary,settings:platformSettings,plugins:platformPlugins,root:globalDir,ROOT,QA});
if(smoke&&platformHost&&process.argv.includes('--archive-probe'))void require('./character-archive-probe.cjs').run({app,host:platformHost,library:characterLibrary,settings:platformSettings,plugins:platformPlugins,root:globalDir,ROOT,QA});
// Keep legacy singleton modules dormant until an explicit selection. Their
// removal is still required before enabling another runtime in this process.
function startCharacter(selection){

const requestedCharacter=smoke&&process.argv.find(a=>a.startsWith('--character-id='))?.slice(15);
const initialPack=selection?characterLibrary.resolve(selection.characterId,selection.version):smoke&&!persistentSmoke?(requestedCharacter?characterLibrary.resolve(requestedCharacter,characterLibrary.registry.packages[requestedCharacter]?.current):characterLibrary.builtin||characterLibrary.selected()):characterLibrary.selected();
const profileBinding=profiles&&initialPack?profiles.bindPrimary({schemaVersion:1,characterId:initialPack.manifest.characterId,packageVersion:initialPack.manifest.packageVersion},{worldId:platformWorldId,...(selection?.instanceId?{instanceId:selection.instanceId}:{})}):null;
if(!platformHosted)return createLegacyCharacter(initialPack,null,null,null);
const {createLegacyHost,createRuntimeResources}=require('./platform/legacy-host.cjs');
return createLegacyHost({binding:profileBinding.binding,leases:profileLeases,multi:true,onChange:()=>platformHost?.changed(),
  create:scope=>{const owned=createRuntimeResources(scope),run=owned.run;owned.run=fn=>run(()=>requestBudget.scope(scope.context.instance.instanceId,scope.signal,fn));return createLegacyCharacter(initialPack,profileBinding,scope,owned,selection);},
  restart:()=>{if(!smoke||restartProbe||startupProbe)return require('./platform/update-client.cjs').relaunch(app);}
});
}
function createLegacyCharacter(initialPack,profileBinding,lifecycle,owned,selection){
const characterPack=platformHosted?initialPack:initialPack?CharacterPacks.activate(initialPack):null;
const roleSession=platformHosted?require('electron').session.fromPartition('role-'+lifecycle.context.instance.instanceId):null;
const roleProtocol=roleSession?.protocol||protocol;
const roleRoutes=platformHosted?runtimeServices.register(lifecycle.context.instance.instanceId,{run:fn=>owned.run(fn)}):null;
const roleIPC=roleRoutes?.ipc||ipcMain;
owned?.own(()=>require('./platform/runtime-services.cjs').releaseRoleResources(roleRoutes,requestBudget,lifecycle.context.instance.instanceId));
if(!characterPack){require('./empty-library.cjs')({app,characterLibrary,smoke,QA,ROOT});}else{
const presentationService=platformPlugins?platformPlugins.get('character.presentation','presentation'):require('./plugins/presentation-runtime.cjs').createPresentationRuntime();
if(!presentationService)throw Error('请先在插件启用“角色表现”');
const rolePresentation=presentationService.create({pack:characterPack});
owned?.own(()=>rolePresentation.dispose());
const dialogueComposition=rolePresentation.composition,Appearance=dialogueComposition;
const fallbackRoutine=platformPlugins?null:require('./plugins/routine-runtime.cjs').createRoutineRuntime();
const roleRoutine=require('./platform/routine-service.cjs').createRoutineHandle(()=>platformPlugins?platformPlugins.get('character.routine','routine'):fallbackRoutine);
owned?.own(()=>roleRoutine.dispose());
const sharedSettings=platformHosted?null:new (require('./shared-settings.cjs').SharedSettings)(globalDir);
const settingsVersion=selection?.version||(initialPack?.manifest?characterLibrary.view().items.find(item=>item.characterId===initialPack.manifest.characterId&&item.packageVersion===initialPack.manifest.packageVersion)?.version:null);
let managedConfig=platformSettings?platformSettings.resolve(characterPack.manifest.characterId,settingsVersion):null,applyingManagedSettings=false,lastAppliedConfig=managedConfig;
const characterAppearance=rolePresentation.appearance,art=characterAppearance.composition;
const G=require('./geometry.cjs');
const AIProbe=require('./ai-diagnostics.cjs');
const ModelLog=require('./model-log.cjs');
const dataDir=profileBinding?.dataRoot||CharacterPacks.storageRoot(app.getPath('userData'),characterPack.manifest.characterId);
const modelLogs=new ModelLog.Store(path.join(dataDir,'model-logs.json'),{version:app.getVersion(),onChange:revision=>{if(panel&&!panel.isDestroyed())panel.webContents.send('model-log:update',revision);}});
const logger=ModelLog.createLogger({store:modelLogs});
owned?.own(()=>modelLogs.dispose());
const ModelPrompts=require('./model-prompts.js');
const PromptRules=require('./prompt-rules.cjs');
const ChatInput=require('./chat-input.js');
const QQMedia=require('./qq-media.cjs'),VisionConfig=require('./vision-config.cjs');
const Canon=require('./canon-factory.cjs').createCanon({pack:characterPack});
const ArchiveBridge=require('./character-archive-bridge.cjs');
const {AppearancePresets}=require('./appearance-presets.cjs');
const aiProbes=new Map();
let visionProof=null;
const dialogueInteraction=require('./interaction.js').createInteraction({rules:characterPack.read('interactionRules')});
owned?.own(()=>dialogueInteraction.dispose());
const Mood=require('./mood-plan-factory.cjs').createMood({pack:characterPack,canon:Canon});
const fallbackDialogue=platformPlugins?null:require('./plugins/dialogue-runtime.cjs').createDialogueRuntime();
const roleDialogue=require('./platform/dialogue-service.cjs').createDialogueHandle(()=>platformPlugins?platformPlugins.get('character.dialogue','dialogue'):fallbackDialogue,{
  aiOptions:{pack:characterPack,canon:Canon,mood:Mood,logger,touchDialogue:require('./touch-dialogue-factory.cjs').createTouchDialogue({pack:characterPack,interaction:dialogueInteraction})},
  identity:profileBinding?.binding.instance||{characterId:characterPack.manifest.characterId},
  signal:lifecycle?.signal,
  ports:dialoguePorts
});
function dialoguePorts(){return {
    get replyInteraction(){return replyInteraction;},
    get clearingChat(){return clearingChat;},
    get lastInteraction(){return lastInteraction;},set lastInteraction(value){lastInteraction=value;},
    get ChatInput(){return ChatInput;},
    get characterPack(){return characterPack;},
    get chatController(){return chatController;},set chatController(value){chatController=value;},
    get companion(){return companion;},
    get sceneWindow(){return sceneWindow;},
    get sceneSession(){return sceneSession;},
    get ensureDesktopAppearance(){return ensureDesktopAppearance;},
    get currentPose(){return currentPose;},
    get appearanceSnapshot(){return appearanceSnapshot;},
    get chatDelivery(){return chatDelivery;},
    get resolveDelivery(){return resolveDelivery;},
    get careEnabled(){return roleCare.enabled;},
    get S(){return S;},
    get state(){return state;},
    get doAction(){return doAction;},
    get ensureChatSession(){return ensureChatSession;},get sessionStore(){return ensureSessionStore();},
    get activeChatChannel(){return activeChatChannel;},set activeChatChannel(value){activeChatChannel=value;},
    get chatEpoch(){return chatEpoch;},set chatEpoch(value){chatEpoch=value;},
    get chatPending(){return chatPending;},set chatPending(value){chatPending=value;},
    get broadcast(){return broadcast;},
    get key(){return key;},
    get QQMedia(){return QQMedia;},
    get appearanceTask(){return appearanceTask;},
    get pet(){return pet;},
    get activeAppearance(){return activeAppearance;},
    get Presentation(){return Presentation;},
    get Mood(){return Mood;},
    get chatRevision(){return chatRevision;},set chatRevision(value){chatRevision=value;},
    get chatSession(){return chatSession;},
    get writeJournal(){return writeJournal;},
    get journalContext(){return journalContext;},
    get speak(){return speak;},
    get notify(){return notify;},
    get Canon(){return Canon;},
    get smoke(){return smoke;},
    get persist(){return persist;},
    get sceneStats(){return sceneStats;},
    get seriesIdentity(){const rows=platformSettings?.series?.snapshot()||[];return rows.find(r=>r.characterId===characterPack.manifest.characterId);},
    get managedConfig(){return managedConfig;},get characterProfile(){return characterProfile;},
    get platformPlugins(){return platformPlugins;},get worldbook(){return worldbook;},
    get collectionWorldbook(){return platformSettings?new (require('./collection-worldbook.cjs').Store)(platformSettings.root).snapshot(platformContent.groupFor(characterPack.manifest.characterId)):null;},
    get roleDialogue(){return roleDialogue;},get AI(){return AI;},get aiConfig(){return aiConfig;},
    onInvalidate(){chatEpoch++;chatController?.abort();companion?.cancel('dialogue');companion?.cancel('presentation');cancelTouchLibrary();companion?.proactiveService()?.cancel(companion,'对话服务或配置已改变');},
    get quitting(){return quitting;}
  };}
const AI=roleDialogue.ai;
owned?.own(()=>roleDialogue.dispose());
const Dialogue=require('./dialogue-factory.cjs').createDialogue({pack:characterPack,canon:Canon,composition:dialogueComposition,interaction:dialogueInteraction});
const touchSubstates=rolePresentation.substates;
const TouchCache=require('./touch-library-factory.cjs').createTouchLibrary({pack:characterPack,canon:Canon,dialogue:Dialogue,composition:dialogueComposition,interaction:dialogueInteraction,substates:touchSubstates,presets:rolePresentation.presets});

const EdgeEvents=require('./edge-events-factory.cjs').createEdgeEvents({behavior:characterPack.read('behavior')});
const {EdgeInteraction,PoseHold}=require('./edge-interaction.cjs');
const PeekGeometry=require('./edge-peek.js'),EdgeMotion=require('./edge-motion.js'),EdgeEmerge=require('./edge-emerge.cjs');
let edgePeek=null,headSeatVisual=null,headSeatWaiter=null;
const poseHold=new PoseHold();let lastEdgeSpeech=-Infinity,lastEdgeEvent=null;
const poseRepeat=new (require('./pose-repeat.cjs').PoseRepeat)();
const Daily=require('./daily-factory.cjs').createDaily({behavior:characterPack.read('behavior'),canon:Canon});
const fallbackCare=platformPlugins?null:require('./plugins/care-runtime.cjs').createCareRuntime();
const roleCare=require('./platform/care-service.cjs').createCareHandle(()=>platformPlugins?platformPlugins.get('character.care','care'):fallbackCare,{
  epoch:()=>platformSettings?.core().data.careResumedAt||0,signal:lifecycle?.signal,
  state:()=>state,save:()=>{saveState();if(saveError)throw Error(saveError);},sleeping:(s,now)=>S.sleeping(s,now)
});
owned?.own(()=>roleCare.dispose());
const S=require('./state.cjs').createStateContext({characterId:characterPack.manifest.characterId,adapter:characterPack.manifest.runtime.adapter,appearance:characterAppearance,persona:characterPack.read('persona'),appearanceRules:characterPack.read('appearanceRules'),services:{canon:Canon,dialogue:Dialogue,daily:Daily},sleepPolicy:roleRoutine.automaticSleep,care:roleCare});
owned?.own(()=>S.dispose());
const {Motion}=require('./motion.cjs');
const {behavior,orientation}=roleRoutine;
const visualEffects=rolePresentation.effects;
const Presentation=require('./presentation.js');
const {characterState,feedback:AppearanceDialogue,clothingMenu,expressionMenu}=rolePresentation.attach(S);
const {CharacterSession}=characterState;
const promptRules=PromptRules.createPromptRules({mood:Mood,characterState});
const {Companion}=require('./companion-runtime.cjs');
const {BotRuntime}=require('./bot-runtime.cjs');
const {chatDelivery,resolveDelivery,readySpeech}=require('./speech-delivery.cjs');

const ModelRoutes=require('./model-routes.cjs');
const NativeWindow=require('./native-window.cjs');
const {ReplyInteractionGuard}=require('./reply-interaction.cjs');
const replyInteraction=new ReplyInteractionGuard();
const DesktopInteraction=require('./desktop-interaction.js');
const desktopInteraction=new DesktopInteraction.Player();
const {Journal}=require('./journal.cjs');const {floatingLayout}=require('./ui-layout.cjs');
const {quitHandler}=require('./quit-handler.cjs');
const {scrubBackups}=require('./chat-cleanup.cjs');
const confirmDialog=require('./confirmation.cjs').createConfirmation(dialog,nativeUi);
const manualDragTest=smoke&&process.argv.includes('--manual-drag-test');
const locked=platformHosted||smoke||app.requestSingleInstanceLock();if(!locked)app.quit();
let pet,panel,tray,state,hit=null,drag=null,ignored=false,customPack=null,key='',keyPersisted=false,chatController=null,chatEpoch=0,saveError='',quitting=false,characterProfile=null;
// Renderer receipts may outlive a cancelled drag. Never reuse a shape revision.
let dragPoseRevision=0;
let direction=1,lastTick=Date.now(),lastMotion='',sceneWindow=null,sceneContext=null;
let sceneRestore=null,sceneSession=null,desktopSession=null;
function activeAppearance(){return sceneSession||desktopSession;}
function ensureDesktopAppearance(){if(!desktopSession)desktopSession=new CharacterSession(state.settings,state.sceneLocation||'home',currentPose(),'desktop');return desktopSession;}
function sceneStats(){return {...require('./role-context.cjs').effective(state,activeAppearance()).stats,careEnabled:roleCare.enabled};}
let mini=null,mover=new Motion(),roamAnchor=null,suspended=false,lastHover=null,lastSpeech=null,lastInteraction=Date.now(),shortcutErrors=[];
let resizeAnimation=null,nativePeekBounds=null,nativePeek=null;
let worldRole=null,worldVisual=null;
const worldPressure=new Map(),worldSpeechReceipts=new Map();let worldSilent=null,worldSilentWaiter=null;
let portraitPose=null;
let windowMover=null,displays=[],loopTimer=null;
let speechWindow=null,journal=null,composerWanted=false,composerDraft='',composerActionDraft='',speechWanted=false,speechHovered=false,uiAnchors=null,settledAuthorFoot=null,composerHeight=78,speechHeight=142,systemNotice='';
let longChat=null,homeCard=null,chatSession=null,sessionStore=null;
let chatRevision=0,chatPending=null,chatClearRevision=0;
let clearingChat=false,toolbarWindow=null,toolbarWanted=false,toolbarTimer=null,toolbarHovered=false;
const ToolbarLayout=require('./toolbar-layout.cjs');
const toolbarUI=new ToolbarLayout.Runtime({badge:characterPack.manifest.presentation.badge,screen,refresh:()=>syncFloats(),labels:()=>({badge:nativeUi(($) => $['core-toolbar-badge']),feed:nativeUi(($) => $['core-toolbar-feed']),rest:nativeUi(($) => $['core-toolbar-rest']),chat:nativeUi(($) => $['core-toolbar-quick']),search:nativeUi(($) => $['core-toolbar-find']),hide:nativeUi(($) => $['core-toolbar-hide'])})});
const fileSearch=require('./file-search-window.cjs').createFileSearchWindow({text:nativeUi});
owned?.own(fileSearch.close);
let touchLibrary=null,touchGenerator=null,stoppingTouchTask=null;
const fallbackInteraction=platformPlugins?null:require('./plugins/interaction-runtime.cjs').createInteractionRuntime({BrowserWindow,sourceDir:path.join(ROOT,'src')});
const roleInteraction=require('./platform/interaction-service.cjs').createInteractionHandle(()=>platformPlugins?platformPlugins.get('character.interaction','interaction'):fallbackInteraction,{
  get careOwner(){return roleCare.owner;},
  get dialogueEnabled(){return roleDialogue.enabled;},
  get Canon(){return Canon;},
  get Daily(){return Daily;},
  get Dialogue(){return Dialogue;},
  get S(){return S;},
  get activeAppearance(){return activeAppearance;},
  get appearanceSnapshot(){return appearanceSnapshot;},
  get behavior(){return behavior;},
  get broadcast(){return broadcast;},
  get cancelDesktopInteraction(){return cancelDesktopInteraction;},
  get characterPack(){return characterPack;},
  get roleTitle(){return roleTitle;},
  get chatController(){return chatController;},
  get dialogueEnabled(){return roleDialogue.enabled;},
  get chatDelivery(){return chatDelivery;},
  get currentPose(){return currentPose;},
  get desktopSession(){return desktopSession;},
  get desktopUnavailable(){return desktopUnavailable;},
  get dialogueComposition(){return dialogueComposition;},
  get dialogueInteraction(){return dialogueInteraction;},
  get hugUnavailable(){return ()=>localizedReason(hugUnavailable());},
  get notify(){return notify;},
  get persist(){return persist;},
  get pet(){return pet;},
  get poseHold(){return poseHold;},
  get prefs(){return prefs;},
  get quitting(){return quitting;},
  get refreshHome(){return refreshHome;},
  get replyInteraction(){return replyInteraction;},
  get revealPanel(){return revealPanel;},
  get sceneStats(){return sceneStats;},
  get sceneWindow(){return sceneWindow;},
  get secureWindow(){return secureWindow;},
  get smoke(){return smoke;},
  get snapshot(){return snapshot;},
  get speak(){return speak;},
  get state(){return state;},
  get suspended(){return suspended;},
  get touchGenerator(){return touchGenerator;},
  get touchLibrary(){return touchLibrary;},
  get touchSetup(){return touchSetup;},
  get visualEffects(){return visualEffects;},
  get lastInteraction(){return lastInteraction;},set lastInteraction(value){lastInteraction=value;},
  get sceneContext(){return sceneContext;},set sceneContext(value){sceneContext=value;},
  signal:lifecycle?.signal,cancelGeneration:()=>{stoppingTouchTask||=touchGenerator?.current?.promise;touchGenerator?.cancel();},cancelPlayback:cancelLocalPlayback
});
owned?.own(()=>roleInteraction.dispose());
const floatingMovers=new Map();
const smokeConsoleErrors=[];
const stateFile=path.join(dataDir,'state.json');
fs.mkdirSync(dataDir,{recursive:true});
const worldbook=new (require('./worldbook.cjs').WorldbookStore)(dataDir,characterPack.manifest.characterId);

const {ExpressionLabelStore,EDITOR_ENABLED}=require('./expression-label-store.cjs');
let workshop,workshopComposition;
let expressionLabelStore;
function expressionNames(){return expressionLabelStore||=new ExpressionLabelStore(dataDir,characterAppearance);}
let companion;let switchingCharacter=false;
function aiConfig(...args){return require('./plugins/dialogue-transaction.cjs').aiConfig(dialoguePorts(),...args);}
async function backgroundReply(...args){return roleDialogue.backgroundReply(...args);}

function publishPresentation(update){
  const row=chatSession?.find(r=>r.id===update.id);if(row){row.presentation=update.segments;chatRevision++;}
  if(lastSpeech?.id===update.id)lastSpeech.presentation=update.segments;
  for(const w of windows())if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed())w.webContents.send('pet:presentation',update);
}
const appearanceFlushes=new Map();
const appearanceTasks=new Map();
function appearanceTask(window,mode,payload,signal){
  if(!window||window.isDestroyed()||signal?.aborted)return Promise.resolve(false);
  const token=crypto.randomUUID();return new Promise(resolve=>{
    const finish=ok=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);appearanceTasks.delete(token);resolve(ok===true);};
    const abort=()=>{if(!window.isDestroyed())window.webContents.send('appearance:cancel');finish(false);};
    const stages=(payload.line?.appearanceEvents||[]).reduce((n,e)=>n+(e.transition?.stages?.length||0),0);
    const timer=setTimeout(abort,mode==='advance'?24000+stages*1200:8000);
    appearanceTasks.set(token,{sender:window.webContents,finish});signal?.addEventListener('abort',abort,{once:true});
    window.webContents.send('appearance:task',{token,mode,...payload});
  });
}
let activeChatChannel=null;
async function sendChat(text,options={}){
  try{return await roleDialogue.sendChat(text,options);}catch(error){return {error:error.message||'角色对话不可用'};}
}

function workshopStore(){
  // A failed constructor may be retried by motion/snapshot reads. Keep one
  // role-owned context across attempts instead of retaining a new one per tick.
  if(!workshop){const composition=workshopComposition||(workshopComposition=rolePresentation.createComposition());workshop=new AppearancePresets(dataDir,characterAppearance,rolePresentation.presets,{composition,file:relative=>characterPack.file(relative)});}
  return workshop;
}
function appearanceSnapshot(){try{const store=workshopStore();return {appearanceEdits:store.appearanceEdits,appearanceEditError:store.presetError};}catch{return {appearanceEdits:{revision:0,entries:{}},appearanceEditError:'服饰修改目录无法读取，已保留原版显示。'};}}
function packRestricted(){if(!customPack)return false;if(customPack.restricted)return true;if(customPack.assetIds?.some(id=>workshopStore().assetRestricted(id)))return true;if(customPack.workshopId){try{return workshopStore().load(customPack.workshopId).restricted;}catch{return true;}}return false;}
function interfaceLocale(){try{return require('./platform/language.cjs').createLanguageStore(platformSettings?.root||app.getPath('userData')).get();}catch{return 'zh-CN';}}
function nativeTextFor(locale=interfaceLocale()){return (source,values)=>require('./platform/native-dialog-i18n.cjs').text(locale,source,values);}
function nativeUi(source,values){return nativeTextFor()(source,values);}
function roleName(locale=interfaceLocale()){return characterPack.display?.(locale)?.name||characterPack.manifest.name;}
function roleTitle(source){return nativeUi(source,{name:roleName()});}
function localizedReason(reason,text=nativeTextFor()){
  if(!reason)return '';
  const original=characterPack.manifest.name,name=roleName();
  if(reason===original+'正在休息')return text(($) => $['native-name-resting'],{name});
  if(reason==='等'+original+'说完再抱')return text(($) => $['native-wait-name-finish-speaking'],{name});
  return require('./platform/native-dialog-i18n.cjs').translateKnownMessage(reason,text);
}
function refreshRoleLanguage(){
  const titles=[[pet,($) => $['native-window-character-companion']],[toolbarWindow,($) => $['native-window-character-controls']],[speechWindow,($) => $['native-window-character-speech']],[mini,($) => $['native-window-character-quick-chat']],[longChat,($) => $['native-window-character-chat']],[panel,($) => $['native-window-character-journal']],[sceneWindow,($) => $['native-window-character-scene']],[roleInteraction.bathWindow,($) => $['native-window-character-bath']]];
  for(const [window,source] of titles)try{if(window&&!window.isDestroyed())window.setTitle(roleTitle(source));}catch{/* Closing windows will use the current language when reopened. */}
  try{fileSearch.setLanguage();updateTray();if(state&&!quitting)broadcast();}catch{/* Other roles must still receive the language update. */}
}
function clothesMenu(text=nativeTextFor(),validateChoices=true){  const locale=interfaceLocale();  const apply=validateChoices?applyLiveSettings:async patch=>{    try{const result=await applyLiveSettings(patch);if(result?.error)notify(result.error);}    catch(error){notify(error.message);}  };  return clothingMenu(sceneStats().settings,appearanceSnapshot().appearanceEdits,apply,()=>openPanel('workshop'),()=>{if(S.sleeping(state))doAction('rest');},currentPose(),characterPack.manifest.presentation.localized?.[locale]?.labels||{},text,{validateChoices});}
const nativeDesktop=!!globalThis[Symbol.for('desket.electron')];
const webPages=['panel.html','scene.html','mini.html','speech.html','long-chat.html','bath.html','toolbar.html'];
if(!nativeDesktop)webPages.push('pet.html');
const allowed=new Set(webPages.map(f=>pathToFileURL(rendererPage(f)).href));
function trusted(event){
  if(quitting)return false;
  try{
    if(event.sender.isDestroyed()||event.senderFrame!==event.sender.mainFrame)return false;
    if(nativeDesktop&&(event.sender===pet?.webContents&&pet.nativeFrames||event.sender===toolbarWindow?.webContents&&toolbarWindow.nativeToolbar))return true;
    return allowed.has(event.senderFrame?.url?.split('#')[0]);
  }catch{return false;}
}
function fromPet(event){return !!pet&&!pet.isDestroyed()&&event.sender===pet.webContents;}
function handle(name,fn){
  const handler=(e,...args)=>{if(!trusted(e))throw new Error('无效窗口');if(['chat:send','appearance:manual','appearance:normal','pet:action','pet:part','pet:touch','story:run'].includes(name))worldRole?.interrupt('用户操作');return owned?owned.run(()=>require('./platform/request-budget.cjs').foreground(()=>fn(e,...args))):fn(e,...args);};
  if(owned)owned.handle(roleIPC,name,handler);else ipcMain.handle(name,handler);
}
function listen(name,fn){
  const handler=(e,...args)=>{if(trusted(e)){if(owned)owned.run(()=>fn(e,...args)).catch(()=>{});else fn(e,...args);}};
  if(owned)owned.listen(roleIPC,name,handler);else ipcMain.on(name,handler);
}
function persist(){if(lifecycle?.signal.aborted)return;saveState();}
function saveState(){try{S.save(stateFile,state);if((!smoke||persistentSmoke)&&sharedSettings)sharedSettings.capture(state,companion?.store.data);saveError='';}catch{saveError='存档或公共设置写入失败，请检查磁盘空间和用户目录权限。';}}
const saveBoundary=require('./platform/save-boundary.cjs').createSaveBoundary({
  state:({closing})=>{if(closing){S.advance(state);remember();saveState();}else persist();if(saveError)throw Error(saveError);},
  logs:()=>{modelLogs.flush();if(modelLogs.error)throw Error(modelLogs.error);},
  journal:async()=>{await journal?.flush();if(journal?.error)throw Error(journal.error);}
});
function windows(){return [pet,panel,sceneWindow,mini,speechWindow,longChat,roleInteraction.bathWindow,toolbarWindow];}
function compatiblePose(pose){
  const session=desktopSession&&!sceneSession?desktopSession:sceneSession,settings=session?.settings||state.settings;
  if(session?.locks.pose)return settings.pose;
  if(settings.mode==='custom')return pose;
  return art.poses[pose]?.bodies[settings.outfit]&&dialogueComposition.poseSettings(appearanceSnapshot().appearanceEdits,settings,pose)?pose:settings.pose;
}
function currentPose(){return compatiblePose(requestedPose());}
function requestedPose(){
  if(S.sleeping(state))return art.poses.sitting?.bodies[state.settings.outfit]?'sitting':dialogueComposition.defaults.pose;
  if(drag?.active)return drag.pose;
  if(edgePeek)return edgePeek.pose;
  if(headSeatVisual)return headSeatVisual.pose;
  if(worldVisual?.pose&&canEdgePose(worldVisual.pose))return worldVisual.pose;
  const held=poseHold.get(Date.now());if(held)return held;
  if(sceneWindow)return sceneSession?.settings.pose||sceneRestore?.pose||state.settings.pose;
  if(desktopSession&&(desktopSession.poseOwned||desktopSession.body.arousal!=='normal'||desktopSession.body.surface!=='dry'))return desktopSession.settings.pose;
  return state.settings.behaviorMode==='free'?portraitPose||state.settings.pose:state.settings.pose;
}
function snapshot(){return {...state,worldSilent,worldInteraction:worldRole?.view()||null,careEnabled:roleCare.enabled,careOwner:roleCare.owner,characterPack:characterPack.summary(),settings:desktopSession&&!sceneSession?desktopSession.effective(state).settings:state.settings,desktopAppearance:desktopSession?.view()||null,appearanceDiagnostic:activeAppearance()?.lastPreparation||null,appearanceNotice:require('./appearance-outcome.cjs').notice(activeAppearance()?.lastPreparation),aiVisionStatus:QQMedia.capabilityText(state.ai),expressionLabels:expressionNames().data,expressionLabelError:expressionNames().error,expressionEditorEnabled:EDITOR_ENABLED,...appearanceSnapshot(),visualEffects:visualEffects.snapshot(Date.now(),{sleeping:S.sleeping(state),bathing:!!roleInteraction.bathSession}),renderPose:currentPose(),homeCard,bathSession:roleInteraction.bathSession,chatRevision,chatClearRevision,chatPending,sceneContext,sceneState:sceneSession?.view()||null,lastSpeech,composerOpen:composerWanted,composerDraft,composerActionDraft,journalRevision:journal?.revision||0,journalError:journal?.error||'',version:app.getVersion(),build:require('../../assets/release.json').build,systemNotice,recoveryNotice:state.recoveryNotice||'',shortcutErrors,displays:screen.getAllDisplays().map(d=>({id:String(d.id),label:d.label||`${d.size.width} × ${d.size.height}`,primary:d.id===screen.getPrimaryDisplay().id})),greeting:homeCard?.text||'哦，来了。',sleeping:S.sleeping(state),customPack,dialogueEnabled:roleDialogue.enabled,dialogueOwner:roleDialogue.owner,busy:!!chatController,desktopInteraction:desktopInteraction.active,hugUnavailable:localizedReason(hugUnavailable()),interactionOwner:roleInteraction.owner,interactionEnabled:roleInteraction.enabled,bodyInteractionBlocked:!roleInteraction.enabled||replyInteraction.blocked(chatController)||!!roleInteraction.touchWaiter.pending,interactionLocked:replyInteraction.exclusive(),touchReplyPending:!!roleInteraction.touchWaiter.pending,touchReplyError:'',touchLibrary:touchLibraryStatus(),companion:companion?.summary(),hasKey:!!key,keyPersisted,saveError};}
function refreshHome(){homeCard=Daily.chooseHome({...sceneStats(),careEnabled:roleCare.enabled},homeCard?.id);}
const stateTransport=new (require('./state-transport.cjs').StateTransport)();
function sendState(w,full){  if(w===pet&&w.nativeFrames)full={...full,nativeDrag:!edgePeek&&!headSeatVisual&&!worldRole?.view().seat,    nativeWorldHeld:!!worldRole?.busy(),nativeAllowPeek:state.settings.mode==='original'&&roleInteraction.enabled,    nativePoses:Object.keys(dialogueComposition.poseNames).filter(canEdgePose)};  w.webContents.send('state:update',stateTransport.packet(w.webContents,full));}
function broadcast(){if(quitting)return;desktopSession?.sync(state.settings,appearanceSnapshot().appearanceEdits);if(sceneSession){sceneSession.sync(state.settings,appearanceSnapshot().appearanceEdits);if(sceneContext)sceneContext={...sceneContext,outfit:sceneSession.settings.outfit,helmet:sceneSession.settings.outfit==='work'&&sceneSession.settings.helmet,pose:currentPose(),scene:sceneSession.location};}else if(sceneContext&&(sceneContext.outfit!==state.settings.outfit||sceneContext.helmet!==(state.settings.outfit==='work'&&state.settings.helmet)))sceneContext=Dialogue.part(state,sceneContext.part,currentPose());const full=snapshot();for(const w of windows())if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed())sendState(w,full);syncFloats();updateTray();}
function journalContext(result={}){return {outfit:result.outfit||sceneStats().settings.outfit,pose:result.pose||currentPose(),scene:result.scene||sceneStats().sceneLocation,...(result.part?{part:result.part}:{}),...(result.event?{event:result.event}:{}),...(result.relationship?{relationship:result.relationship}:{}),...(result.source?{source:result.source}:{}),...(result.channel?{channel:result.channel}:{}),...(result.libraryCategory?{libraryCategory:result.libraryCategory,libraryId:result.libraryId}:{}),...(result.canon?{canonStatus:result.canon.status||'',canonReason:result.canon.reason||result.canon.review||'',canonSourceIds:(result.canon.sourceIds||[]).join(',')}:{})};}
function writeJournal(rows){if(!quitting)journal?.append(rows).catch(()=>{});}
function recordQQJournal(row){if(quitting||clearingChat)return;writeJournal(row);if(row.role==='assistant'&&row.context?.source!=='qq-reply'){state.history.push({role:'assistant',content:row.text});state.history=state.history.slice(-12);ensureChatSession().push({...row,presentation:Presentation.segments(row.text),channel:'qq'});chatRevision++;persist();broadcast();}}
function notify(text){systemNotice=text;for(const w of [pet,panel,mini])if(w&&!w.isDestroyed())w.webContents.send('pet:notice',{text});}
function discardLineAppearance(line,session=desktopSession){
  const events=line?.appearanceEvents||line?.appearanceEvent?.events||(line?.appearanceEvent?[line.appearanceEvent]:[]);
  for(const event of events)if(session?.pending.get(event.id)?.replyId===line.id)session.pending.delete(event.id);
}
const reminderReceipts=new Map();
let restorePreview=null;
async function sendBotMedia(){
  const inbound=companion.qq.mediaContext();
  if(!inbound)throw Error('请先通过当前 QQ 官方单聊或群聊发送一条消息。');
  const picked=await dialog.showOpenDialog(panel||pet,{title:'选择要回复到 QQ 的媒体文件',properties:['openFile']});
  if(picked.canceled)return {canceled:true};
  const file=picked.filePaths[0],filename=path.basename(file),extension=path.extname(file).toLowerCase();
  const type=({'.jpg':1,'.jpeg':1,'.png':1,'.webp':1,'.gif':1,'.mp4':2,'.silk':3})[extension]||4;
  const fd=fs.openSync(file,'r');
  let bytes;
  try{
    const stat=fs.fstatSync(fd);
    if(!stat.isFile()||stat.size===0||stat.size>4*1024*1024)throw Error('请选择 4 MiB 以内的媒体文件。');
    const buffer=Buffer.alloc(stat.size);
    if(fs.readSync(fd,buffer,0,buffer.length,0)!==buffer.length||fs.fstatSync(fd).size!==buffer.length)throw Error('文件读取期间发生变化。');
    bytes=buffer;
  }finally{fs.closeSync(fd);}
  return companion.qq.sendMedia(inbound.id,{type,filename,bytes});
}
async function deliverReminder(item){
  if(item.signal?.aborted)return {status:'uncertain'};
  if(item.channel==='qq'){if(!companion.qq?.adapter.capabilities.proactive)return {status:'deferred'};companion.qq.enqueue({id:item.id+':qq',text:item.text,kind:'event',sourceId:item.id});return {status:'queued'};}
  if(replyInteraction.blocked(chatController)||suspended||roleInteraction.bathSession||(!sceneWindow&&!pet?.isVisible())||sceneWindow&&!sceneWindow.isVisible())return {status:'deferred'};
  return new Promise(resolve=>{
    const cancel=()=>finish('uncertain');
    const finish=status=>{clearTimeout(timer);item.signal?.removeEventListener('abort',cancel);reminderReceipts.delete(item.id);resolve({status});};
    const timer=setTimeout(()=>finish('uncertain'),8000);
    item.signal?.addEventListener('abort',cancel,{once:true});
    reminderReceipts.set(item.id,{finish,owner:sceneWindow||'desktop'});
    const receipt=speak({id:item.id,text:item.text,source:item.source||'important-event',channel:'desktop'},chatDelivery('desktop',sceneWindow));
    if(receipt?.status==='deferred')finish('deferred');
  });
}
async function deliverProactive(item){
  const receipt=await deliverReminder({...item,source:'proactive'});
  if(receipt?.status==='presented'&&!item.signal.aborted&&!quitting){state.history.push({role:'assistant',content:item.text});state.history=state.history.slice(-12);ensureChatSession().push({id:item.id,time:Date.now(),role:'assistant',text:item.text,channel:'desktop',kind:'event',context:{channel:'desktop',source:'proactive'},presentation:Presentation.segments(item.text)});chatRevision++;persist();broadcast();}
  return receipt;
}
function speak(result,delivery={surface:'desktop'}){
  if(worldRole?.busy()&&!String(result.source||'').startsWith('world-')&&!result.system)return {status:'deferred'};
  if(replyInteraction.exclusive()&&!result.system&&result.kind!=='system')return {status:'deferred'};
  if(result.system||result.kind==='system'){notify(result.text);return;}
  const originalText=result.text;
  const localStats=sceneStats();result=Canon.annotateLocal(result,{settings:localStats.settings,story:state.story,scene:result.scene||Dialogue.sceneFor(localStats)});
  if(result.text!==originalText){discardLineAppearance(result,activeAppearance());result={...result,appearanceEvent:null,appearanceEvents:[],spokenText:result.text,presentation:Presentation.segments(result.text),face:undefined,...(result.moodDiagnostic?{moodDiagnostic:{...result.moodDiagnostic,finalPlan:null,fallback:true,reason:'canonical-replacement'}}:{})};}
  if(result.source==='chat'){result.presentation||=Presentation.segments(result.text);if(!result.face&&result.presentation[0])result.face={reaction:result.presentation[0].emotion,settle:result.presentation[0].emotion};}
  const expressionPolicy=characterPack.read('appearanceRules')?.expressionPolicy;
  const expressionPriority=result.moodDiagnostic?.event==='user-harmed'?'harm':result.moodDiagnostic?.finalPlan?.intent==='decline'?'boundary':null;
  const line={expressionPolicy,expressionPriority,playbackVersion:1,...result,id:result.id||crypto.randomUUID(),time:result.time||Date.now(),kind:'dialogue',source:result.source|| (result.proactive?'proactive':'interaction')};
  const context=journalContext(result);
  if(result.moodDiagnostic){const d=result.moodDiagnostic;Object.assign(context,{moodRuleVersion:d.ruleVersion||'',moodAssociation:d.association||'',moodFallbackLevel:d.fallbackLevel||'',moodCorrections:JSON.stringify(d.corrections||[]),moodOriginal:JSON.stringify(d.originalPlan),moodFinal:JSON.stringify(d.finalPlan),moodFallback:String(d.fallback),moodReason:d.reason,moodEvent:d.event,moodPlayback:d.playback,moodExpressions:JSON.stringify([...new Set((result.presentation||[]).map(s=>s.emotion))]),moodResponse:JSON.stringify(d.response||null),moodError:d.error||''});}
  if(!line.source.startsWith('world-'))writeJournal({id:line.id,time:line.time,kind:line.source==='chat'?'chat':'interaction',role:'assistant',text:line.text,context});
  const surface=resolveDelivery(delivery,sceneWindow);
  if(surface==='none')return {status:'deferred'};
  cancelDesktopInteraction();
  replyInteraction.begin(surface==='scene'?delivery.window:'desktop',line);
  if(surface==='scene'){
    // Local interactions already arrive through sceneContext; do not queue twice.
    if(['chat','local-fallback','important-event','proactive','appearance-manual'].includes(line.source))delivery.window.webContents.send('pet:speech',line);
    return {status:'awaiting-receipt',id:line.id};
  }
  lastSpeech=line;
  desktopInteraction.prepare(line,!desktopUnavailable()&&!line.appearanceEvent&&!line.appearanceEvents?.length);
  if(replyInteraction.exclusive())showToolbar(false);
  visualEffects.speak({...result,face:undefined},Date.now(),{sleeping:S.sleeping(state),bathing:!!roleInteraction.bathSession});
  orientation.attend(Date.now(),Math.min(6500,Math.max(2600,String(result.text||'').length*120)));
  speechWanted=true;
  const current=snapshot();
  for(const w of windows())if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed()){sendState(w,current);if(w!==sceneWindow)w.webContents.send('pet:speech',lastSpeech);}
  ensureSpeechWindow().catch(()=>{if(lastSpeech?.id===line.id)cancelDesktopInteraction();if(replyInteraction.finish('desktop',line.id))broadcast();notify(nativeUi(($) => $['native-notice-message-card-failed']));});
  return {status:'awaiting-receipt',id:line.id};
}
function cancelLocalPlayback(owner){
  const current=replyInteraction.current;
  if(lastSpeech?.interactionOwner===owner){
    const line=lastSpeech;
    cancelDesktopInteraction();discardLineAppearance(line);lastSpeech=null;speechWanted=false;speechHovered=false;
    if(current?.id===line.id)replyInteraction.finish(current.owner,line.id);
    if(pet&&!pet.isDestroyed())pet.webContents.send('speech:page',{id:line.id,version:line.playbackVersion||1,seq:Number.MAX_SAFE_INTEGER,elapsed:0,offset:0,phase:'close',speaking:false});
    visualEffects.clear();
  }
  if(sceneContext?.interactionOwner===owner){
    if(current?.id===sceneContext.id)replyInteraction.finish(current.owner,sceneContext.id);
    sceneContext={...sceneContext,id:null,text:'',interactionOwner:null};
  }
}
function prefs(){return {...(roleSession?{session:roleSession}:{}),preload:path.join(ROOT,'dist/electron/pet-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required',additionalArguments:platformHosted?['--platform-managed-settings']:[]};}
function hydrateManagedConfig(next){
  state.settings=S.validateSettings(next.settings,state.settings);state.character={...next.character};state.story=Canon.companionStory(next.story);
  const chat=next.connections.chat;
  state.ai={...state.ai,...next.persona,provider:chat.provider||'chat',inlinePresentation:next.connections.presentation?.inlinePresentation===true,baseUrl:chat.enabled?chat.baseUrl:'',model:chat.model,prompt:chat.prompt,maxOutputTokens:chat.maxOutputTokens,vision:chat.vision,visionVerified:chat.visionVerified,visionTarget:chat.visionTarget};
  key=chat.key;keyPersisted=!!key&&!next.view.connections.find(c=>c.id===chat.connectionId)?.sessionOnly;
  if(companion){
    companion.store.change(d=>{
      for(const role of ['presentation','memory']){const row=next.connections[role];d.routes[role]={...d.routes[role],provider:row.provider,baseUrl:row.baseUrl,model:row.model,enabled:row.enabled,prompt:row.prompt,maxOutputTokens:row.maxOutputTokens,timeoutMs:row.timeoutMs};}
      d.proactiveConfig=next.proactive;const image=next.connections.image;d.image={baseUrl:image.enabled?image.baseUrl:'',model:image.model};d.automaticMemory=next.automaticMemory;
      const q=next.connections.qq,adapter=require('./bot-adapters.cjs').create(q.adapter);
      d.qq=adapter.config({...next.qq,enabled:!!q.enabled&&!!q.connectionId&&!!next.qq.binding,appId:q.appId??'',baseUrl:q.baseUrl||'http://127.0.0.1:3000',eventPort:q.eventPort},next.qq);
      const botSecrets={get:role=>role==='qq-events'?q.eventSecret:q.key};
      if(!adapter.bound(d.qq,botSecrets)){d.qq.binding='';d.qq.self='';d.qq.enabled=false;d.qq.proactive=false;}
    });
  }
  managedConfig=next;
}
async function applyManagedConfig(next,previous){
  if(quitting||lifecycle?.signal.aborted)throw Error('角色已停止接收设置');
  if(JSON.stringify(previous?.connections.chat)!==JSON.stringify(next.connections.chat)||JSON.stringify(previous?.connections.presentation)!==JSON.stringify(next.connections.presentation)||JSON.stringify(previous?.persona)!==JSON.stringify(next.persona)||JSON.stringify(previous?.character)!==JSON.stringify(next.character)||JSON.stringify(previous?.story)!==JSON.stringify(next.story)||JSON.stringify(previous?.settings)!==JSON.stringify(next.settings)||JSON.stringify(previous?.view.worldbook)!==JSON.stringify(next.view.worldbook))roleDialogue.invalidate();
  const oldQQ=companion?.store.data.qq,changedQQ=JSON.stringify(previous?.connections.qq)!==JSON.stringify(next.connections.qq)||JSON.stringify(previous?.qq)!==JSON.stringify(next.qq);
  if(JSON.stringify(previous?.proactive)!==JSON.stringify(next.proactive)||JSON.stringify(previous?.connections.chat)!==JSON.stringify(next.connections.chat)||JSON.stringify(previous?.connections.qq)!==JSON.stringify(next.connections.qq)||JSON.stringify(previous?.qq)!==JSON.stringify(next.qq))companion?.proactiveService()?.cancel(companion,'设置已改变，旧候选已取消');
  if(JSON.stringify(previous?.connections.memory)!==JSON.stringify(next.connections.memory)||previous?.automaticMemory!==next.automaticMemory)companion?.cancel('memory','mutation');
  if(changedQQ)await companion?.qq?.stop();
  S.advance(state);
  const patch=Object.fromEntries(Object.entries(next.settings).filter(([key,value])=>JSON.stringify(value)!==JSON.stringify(previous?.settings[key])));
  applyingManagedSettings=true;
  try{
    // Runtime pose changes are transient. Only changed preferences are applied.
    const current=state.settings;hydrateManagedConfig(next);state.settings=current;
    if(Object.keys(patch).length){if(replyInteraction.exclusive())throw Error('设置已保存；当前互动结束后重新打开角色应用外观偏好');setSettings(patch);}
    if(JSON.stringify(previous?.story)!==JSON.stringify(next.story)){state.history=[];chatEpoch++;chatController?.abort();}
    if(oldQQ&&changedQQ&&!smoke)await companion.qq.start();
    persist();if(saveError)throw Error(saveError);lastAppliedConfig=next;broadcast();
  }finally{applyingManagedSettings=false;}
}
function secureWindow(w){
  owned?.window(w);roleRoutes?.window(w);
  // Media events can arrive while BrowserWindow is being destroyed. Never
  // resolve its webContents again from a teardown callback.
  const contents=w.webContents,contentsId=contents.id;
  w.on('page-title-updated',event=>event.preventDefault());
  if(smoke)contents.on('console-message',(_e,details,msg)=>{if((details?.level??details)>=3)smokeConsoleErrors.push((details?.message??msg)+' ['+(contents.isDestroyed()?'closed':contents.getURL())+']');});
  contents.on('media-started-playing',()=>{if(!contents.isDestroyed())roleRoutes?.muteExcept(contentsId);});
  contents.on('media-paused',()=>roleRoutes?.audioEnded(contentsId));
  contents.on('render-process-gone',()=>{if(platformHosted&&!quitting)void platformHost?.stopInstance(lifecycle.context.instance.instanceId);});
  contents.setWindowOpenHandler(()=>({action:'deny'}));
  contents.on('will-navigate',e=>e.preventDefault());
  contents.session.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
  for(const event of ['show','hide','minimize','restore'])w.on(event,setRenderActivity);
  w.on('focus',()=>{if(w===pet||w===panel||w===sceneWindow)raiseFloats();});
}
function refreshDisplays(){displays=screen.getAllDisplays();windowMover?.refresh(displays);for(const mover of floatingMovers.values())mover.refresh(displays);}
function displayForPet(b){
  const shape=G.silhouette(hit,b);
  const body={x:b.x+shape.x,y:b.y+shape.y,width:shape.width,height:shape.height};
  return displays.find(d=>String(d.id)===state?.settings.displayId)||G.displayForBounds(displays,body)||screen.getDisplayMatching(b);
}
function areaFor(b){return displayForPet(b).workArea;}
function place(b){const area=areaFor(b),visible=G.silhouette(hit,b);return G.clampVisible({...b,...(state?.settings.activityArea==='bottom'&&!headSeatVisual?{y:area.y+area.height-visible.y-visible.height}:{})},area,visible);}
function motionView(result,b=pet.getBounds()){return {...result,pose:edgePeek?.pose||headSeatVisual?.pose||result.pose,peek:edgePeek?.view(b)||null,viewport:G.viewport(b,areaFor(b))};}
function movePetRaw(x,y,floats=true){if(!windowMover?.move(x,y)){const b=pet.getBounds(),size=G.sizeFor(state.settings.height,areaFor({...b,x,y}));pet.setBounds({...size,x:Math.round(x),y:Math.round(y)});}if(floats)positionFloats();}
function movePet(x,y){if(worldRole){worldRole.move({x,y},{source:drag?.active?'drag':'movement'});positionFloats();return;}movePetRaw(x,y);}
function publishMotion(result){result={...result,pose:compatiblePose(result.pose)};const signature=JSON.stringify({...result,speed:Math.round(result.speed)});if(signature!==lastMotion){lastMotion=signature;pet.webContents.send('pet:motion',result);if(portraitPose!==result.pose){portraitPose=result.pose;scheduleTouchLibrary();for(const w of [panel,sceneWindow])if(w&&!w.isDestroyed())w.webContents.send('pet:motion',result);}syncFloats();}}
function remember(){if(pet&&!pet.isDestroyed()){const {x,y}=nativePeekBounds|| (edgePeek?place(edgePeek.restored()):pet.getBounds());state.bounds={x,y};}}
function setAnchoredBounds(next){
  const before=pet.getBounds();
  pet.setBounds(next);const actual=pet.getBounds();
  // Windows can snap a requested size to physical pixels at fractional DPI.
  const fixed=place({...actual,x:next.x+(next.width-actual.width)/2,y:next.y+next.height-actual.height});
  if(actual.x!==fixed.x||actual.y!==fixed.y)movePet(fixed.x,fixed.y);
  if(worldRole&&!worldRole.reconcile()){pet.setBounds(before);resizeAnimation=null;notify(nativeUi(($) => $['native-notice-character-space']));}
}
function fitPet(animate=false){
  const b=pet.getBounds();const area=areaFor(b);const size=G.sizeFor(state.settings.height,area);
  const to=place(G.anchoredResize(b,size,area,G.silhouette(hit,{...b,...size}),authorLocal(b).feet));
  if(animate)resizeAnimation={from:b,to,start:Date.now()};else{resizeAnimation=null;setAnchoredBounds(to);mover.reset(pet.getBounds().x);}
  remember();
}
function raiseFloats(){for(const w of [speechWindow,mini,toolbarWindow])if(w&&!w.isDestroyed()&&w.isVisible()){w.moveTop();DesktopVisibility.setTopmost(w,state.settings.alwaysOnTop&&!state.settings.focusMode);}refreshSpeechLayers();}
function recoverPetVisibility(){if(quitting||suspended||sceneWindow&&!sceneWindow.isDestroyed())return false;const recovered=DesktopVisibility.recoverWindow(pet,state.settings.alwaysOnTop&&!state.settings.focusMode);if(recovered)refreshSpeechLayers();return recovered;}
function showPet(){recoverEdgePeek();if(quitting||!pet||pet.isDestroyed())return;if(worldRole&&!worldRole.reconcile())return;if(sceneWindow&&!sceneWindow.isDestroyed()){revealPanel(sceneWindow);return;}pet.showInactive();recoverPetVisibility();syncFloats();raiseFloats();setRenderActivity();}
function setRenderActivity(){if(state&&desktopUnavailable()&&cancelDesktopInteraction())broadcast();for(const w of windows())if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed()){const value={active:w.isVisible()&&!w.isMinimized()&&!suspended,quiet:state.settings.focusMode},key=JSON.stringify(value);if(w.__activityKey!==key){w.__activityKey=key;w.webContents.send('pet:activity',value);}}}
function hidePet(){recoverEdgePeek();worldRole?.interrupt('角色已隐藏');if(!pet||pet.isDestroyed())return;fileSearch.close();for(const session of [desktopSession,sceneSession])if(session?.pending.size)session.invalidate();if(sceneRestore)sceneRestore.wanted=false;broadcast();if(drag)endDrag(true);for(const w of windows())if(w&&!w.isDestroyed())w.hide();setRenderActivity();}
function togglePet(){if(sceneWindow&&!sceneWindow.isDestroyed()){if(sceneWindow.isVisible()&&!sceneWindow.isMinimized())hidePet();else showPet();return;}if(pet?.isVisible())hidePet();else showPet();}
function normalAppearance(){const normal=S.startSession(S.defaults()).settings;return setSettings({mode:'original',adultMode:false,adultAuto:false,outfit:normal.outfit,pose:normal.pose,outfitSubstates:normal.outfitSubstates,headwear:normal.headwear,waist:normal.waist,shoes:false,expression:'auto'});}
function touchSetup(){
  const stats={...sceneStats(),...appearanceSnapshot()};
  const config={...state.ai,...state.character,notes:[state.ai.notes,state.character.notes].filter(Boolean).join('\n'),characterProfile,scene:Dialogue.sceneFor(stats),styleSamples:characterProfile?.sampleLines?.slice(0,18)||[]};
  return {context:TouchCache.contextFor(stats,currentPose(),config,config.scene),config,key,stats:{...stats,settings:{...stats.settings}}};
}
function touchLibraryStatus(){
  if(!touchLibrary)return null;
  const {context}=touchSetup();
  const summary=touchLibrary.summary(context);
  return {...summary,pending:!!touchGenerator?.current,error:touchLibrary.error||summary.error||touchGenerator?.error||''};
}
function cancelTouchLibrary(){roleInteraction.cancelWait();touchGenerator?.cancel();}
function armTouchMidnight(){return roleInteraction.armTouchMidnight();}
function scheduleTouchLibrary(){return roleInteraction.scheduleTouchLibrary();}
function beginTouch(...args){return roleInteraction.beginTouch(...args);}
function touchPart(part){return beginTouch(part);}
function authorPoints(b=pet?.getBounds()){if(!b||!uiAnchors?.points)return {};const sx=b.width/uiAnchors.frame.width,sy=b.height/uiAnchors.frame.height;return Object.fromEntries(Object.entries(uiAnchors.points).map(([k,p])=>[k,{x:b.x+p.x*sx,y:b.y+p.y*sy}]));}
function authorLocal(b){return Object.fromEntries(Object.entries(authorPoints(b)).map(([k,p])=>[k,{x:p.x-b.x,y:p.y-b.y}]));}
function peerBodies(area){
  if(!worldRole)return [];
  const {bodyAt,overlaps}=require('./platform/world-geometry.cjs'),id=lifecycle.context.instance.instanceId;
  return worldCoordinator.rows().filter(row=>row.id!==id).map(row=>bodyAt(row)).filter(body=>overlaps(body,area));
}
function raiseObscuredSpeech(){
  if(!speechWanted||!speechWindow||speechWindow.isDestroyed()||!speechWindow.isVisible()||quitting||suspended)return;
  if(peerBodies(speechWindow.getBounds()).length)speechWindow.moveTop();
}function floatingAnchors(b){  if(!edgePeek||!uiAnchors?.points)return uiAnchors;  const transform=edgePeek.transform();  const points=Object.fromEntries(Object.entries(uiAnchors.points).map(([name,point])=>{    if(!point||!Number.isFinite(point.x)||!Number.isFinite(point.y))return [name,point];    const projected=PeekGeometry.forward(transform,point.x,point.y);    return [name,{x:projected.x-b.x,y:projected.y-b.y}];  }));  return {...uiAnchors,frame:{width:b.width,height:b.height},points};}
function floatBounds(){const b=pet.getBounds(),area=areaFor(b),peekVisible=edgePeek?.visible()||nativePeek?.visible,peekSide=edgePeek?.side||nativePeek?.side,enabled=!edgePeek?.hidden&&pet.isVisible()&&!state.settings.focusMode&&!state.settings.clickThrough&&!suspended,body=peekVisible?{...peekVisible,x:peekVisible.x-b.x,y:peekVisible.y-b.y}:G.silhouette(hit,b);
  const speechVisible=enabled&&speechWanted,speechObstacles=speechVisible?peerBodies(area):[];
  const anchors=floatingAnchors(b),result=floatingLayout(b,anchors,area,{speechHeight,composerHeight,body,toolbarVisible:false,composerVisible:enabled&&composerWanted,speechVisible,speechObstacles});result.toolbar=toolbarUI.compute({...body,x:b.x+body.x+result.petShift.x,y:b.y+body.y+result.petShift.y},area,[...(speechVisible?[result.speech]:[]),...(enabled&&composerWanted?[result.composer]:[])],peekSide,nativePeek?undefined:authorPoints(b).badge,nativePeek?undefined:authorPoints(b).toolbar);return result;}
function positionFloat(window,b){
  if(!window||window.isDestroyed())return;
  const petBounds=pet.getBounds(),edge=edgePeek?{side:edgePeek.side,progress:edgePeek.progress,current:edgePeek.current,visible:edgePeek.visible()}:nativePeek?{side:nativePeek.side,visible:nativePeek.visible}:null;  const key=JSON.stringify([b,petBounds,areaFor(petBounds),edge]);if(window.__placementKey===key)return;window.__placementKey=key;
  // The badge changes envelope when opening. Let Electron handle the DPI
  // transition as one bounds operation rather than moving this HWND via FFI.
  if(window===toolbarWindow){window.setBounds(b);window.__layoutSize={width:b.width,height:b.height};return;}
  const size=window.__layoutSize;if(!size||size.width!==b.width||size.height!==b.height){window.setBounds(b);window.__layoutSize={width:b.width,height:b.height};}
  const actual=window.getBounds(),area=areaFor(pet.getBounds());
  // Respect Windows' physical-pixel sizing at fractional DPI, anchoring the
  // composer's actual bottom rather than repeatedly resizing the native HWND.
  const target=G.clampBounds({...actual,x:b.x+(b.width-actual.width)/2,y:b.y+(window===mini?b.height-actual.height:0)},{x:area.x+8,y:area.y+8,width:area.width-16,height:area.height-16});
  if(actual.x!==target.x||actual.y!==target.y)if(!floatingMovers.get(window)?.move(target.x,target.y))window.setBounds(target);
}
function positionFloats(){
  if(!pet||pet.isDestroyed()||drag?.active||!composerWanted&&!speechWanted&&!toolbarWanted)return;let b=floatBounds();
  if(!edgePeek&&!worldRole?.view().seat&&(b.petShift.x||b.petShift.y)){const p=pet.getBounds(),x=Math.round(p.x+b.petShift.x),y=Math.round(p.y+b.petShift.y);if(worldRole)worldRole.move({x,y},{source:'layout',push:false});else if(!windowMover?.move(x,y))pet.setPosition(x,y);mover.reset(pet.getBounds().x);remember();b=floatBounds();}
  if(composerWanted)positionFloat(mini,b.composer);if(speechWanted)positionFloat(speechWindow,b.speech);if(toolbarWanted&&!composerWanted){positionFloat(toolbarWindow,b.toolbar);toolbarUI.publish();}
}
function syncFloats(){
  if(!pet||pet.isDestroyed())return;positionFloats();
  const enabled=!quitting&&!edgePeek?.hidden&&pet.isVisible()&&!state.settings.focusMode&&!state.settings.clickThrough&&!suspended&&!drag?.active;
  if(!enabled||composerWanted){toolbarHovered=false;toolbarUI.cancel(false);}
  for(const [w,wanted]of [[mini,composerWanted],[speechWindow,speechWanted],[toolbarWindow,toolbarWanted&&!composerWanted]])if(w&&!w.isDestroyed()){
    const top=state.settings.alwaysOnTop&&!state.settings.focusMode;if(w.__top!==top){w.__top=top;DesktopVisibility.setTopmost(w,top);}
    if(enabled&&wanted&&w.__ready){if(!w.isVisible()){w.showInactive();if(top)w.moveTop();if(w===speechWindow)raiseObscuredSpeech();}}else if(w.isVisible())w.hide();
  }
}
function floatWindow(bounds,title,useContentSize=false,nativeToolbar=false){const w=new BrowserWindow({...bounds,title,useContentSize,transparent:true,frame:false,thickFrame:false,resizable:false,skipTaskbar:true,hasShadow:false,show:false,backgroundColor:'#00000000',webPreferences:prefs(),...(nativeToolbar?{desketNativeToolbar:true}:{})});secureWindow(w);floatingMovers.set(w,NativeWindow.create(w,screen,displays));w.on('closed',()=>floatingMovers.delete(w));return w;}
async function ensureToolbarWindow(){
  if(quitting)return;if(toolbarWindow&&!toolbarWindow.isDestroyed())return toolbarWindow;
  const w=floatWindow(floatBounds().toolbar,roleTitle(($) => $['native-window-character-controls']),!!pet.nativeFrames,false);toolbarWindow=w;
  toolbarUI.attach(w);
  w.on('closed',()=>{if(toolbarWindow===w)toolbarWindow=null;});
  try{await w.loadFile(rendererPage('toolbar.html'));}catch(error){if(toolbarWindow===w)toolbarWindow=null;if(!w.isDestroyed())w.destroy();throw error;}
  if(!w.isDestroyed()){w.__ready=true;w.__placementKey='';sendState(w,snapshot());syncFloats();}return w;
}
function showToolbar(show,delayed=false){  if(!show&&toolbarUI.menuOpen)return;
  if(composerWanted||replyInteraction.exclusive()){toolbarWanted=false;toolbarHovered=false;syncFloats();return;}
  if(!show&&delayed){    if(toolbarWanted&&state.settings.toolbarAutoHide&&!toolbarUI.tracking&&!toolbarTimer){      toolbarTimer=setTimeout(()=>{toolbarTimer=null;if(!toolbarUI.tracking)showToolbar(false);},700);    }    return;  }  clearTimeout(toolbarTimer);toolbarTimer=null;
  if(!show){toolbarUI.clearPointer();toolbarUI.collapse();}
  toolbarWanted=!state.settings.focusMode&&!state.settings.clickThrough&&(show||!state.settings.toolbarAutoHide);
  if(toolbarWanted)ensureToolbarWindow().catch(()=>notify(nativeUi(($) => $['native-notice-toolbar-failed'])));syncFloats();
}function trackToolbar(cursor,onPet){  if(toolbarUI.trackPointer(cursor,onPet)){clearTimeout(toolbarTimer);toolbarTimer=null;if(onPet&&!toolbarWanted&&!composerWanted&&!replyInteraction.exclusive()&&!state.settings.focusMode&&!state.settings.clickThrough)showToolbar(true);}  else showToolbar(false,true);  if(onPet!==lastHover){lastHover=onPet;pet.webContents.send('pet:hover',onPet);}}
async function ensureSpeechWindow(){
  if(quitting)return;if(speechWindow&&!speechWindow.isDestroyed()){syncFloats();return speechWindow;}
  const w=floatWindow(floatBounds().speech,roleTitle(($) => $['native-window-character-speech']));speechWindow=w;
  w.on('closed',()=>{if(speechWindow===w){cancelDesktopInteraction();speechWindow=null;if(replyInteraction.clear('desktop')&&!quitting)broadcast();}});await w.loadFile(rendererPage('speech.html'));
  if(w.isDestroyed())return;w.__ready=true;sendState(w,snapshot());if(lastSpeech)w.webContents.send('pet:speech',lastSpeech);syncFloats();return w;
}
function closeMini(){composerWanted=false;if(mini&&!mini.isDestroyed())mini.hide();showToolbar(true);broadcast();}
function revealMini(){
  const window=mini;
  const allowed=()=>window===mini&&!quitting&&window&&!window.isDestroyed()&&window.__ready&&composerWanted&&pet?.isVisible()&&!state.settings.focusMode&&!state.settings.clickThrough&&!suspended&&!drag?.active;
  const focus=()=>{window.show();window.moveTop();window.focus();window.webContents.send('composer:focus');};
  window.__placementKey='';syncFloats();if(!allowed())return;focus();
  // SW_HIDE launchers need a retry, but a close/hide during loading must win.
  setImmediate(()=>{if(allowed()&&!window.isVisible())focus();});
}
function openMini(){recoverEdgePeek();if(pet&&!pet.isDestroyed()&&!pet.isVisible())showPet();
  worldRole?.interrupt('打开私人聊天');
  if(quitting||replyInteraction.exclusive())return;if(sceneWindow&&!sceneWindow.isDestroyed()){revealPanel(sceneWindow);sceneWindow.webContents.send('composer:focus');return;}clearTimeout(toolbarTimer);toolbarHovered=false;toolbarWanted=false;composerWanted=true;broadcast();
  if(mini&&!mini.isDestroyed()){revealMini();return;}
  const window=floatWindow(floatBounds().composer,roleTitle(($) => $['native-window-character-quick-chat']));mini=window;
  // The renderer acknowledges readiness after installing handlers and measuring.
  window.loadFile(rendererPage('mini.html')).then(()=>{if(mini===window&&!window.isDestroyed()&&!window.__ready){window.__ready=true;revealMini();}}).catch(()=>{if(mini===window&&!window.isDestroyed()){window.destroy();notify(nativeUi(($) => $['native-notice-quick-chat-failed']));}});
  window.on('closed',()=>{if(mini!==window)return;mini=null;const wanted=composerWanted;composerWanted=false;if(!quitting){if(wanted)showToolbar(true);broadcast();}});
}
function ensureSessionStore(){if(!sessionStore){const {SessionStore}=require('./session-store.cjs');sessionStore=new SessionStore(dataDir,state.history);}return sessionStore;}
function ensureChatSession(){if(chatSession===null){const store=ensureSessionStore();chatSession=store.readMessages();}return chatSession;}
function openLongChat(){
  ensureChatSession();if(longChat&&!longChat.isDestroyed()){revealPanel(longChat);return;}
  const appearance=platformHost?.appearance?.()||'light',dark=appearance==='dark';
  const colors={color:dark?'#18181c':'#f4f4f6',symbolColor:dark?'#f0f0f4':'#1c1c21'};
  const w=new BrowserWindow({title:roleTitle(($) => $['native-window-character-chat']),width:780,height:720,minWidth:620,minHeight:490,show:false,autoHideMenuBar:true,backgroundColor:colors.color,titleBarStyle:'hidden',titleBarOverlay:{...colors,height:46},icon:path.join(ROOT,'assets/icon.png'),webPreferences:prefs()});longChat=w;secureWindow(w);
  applyWindowAppearance(w,appearance);
  w.on('close',e=>{if(!quitting){e.preventDefault();w.hide();}});w.on('closed',()=>longChat=null);
  w.loadFile(rendererPage('long-chat.html')).then(()=>revealPanel(w));
}
function startBath(...args){return roleInteraction.startBath(...args);}
function advanceBath(...args){return roleInteraction.advanceBath(...args);}
function revealPanel(window){
  if(window.isDestroyed())return;
  if(window===sceneWindow&&sceneRestore)sceneRestore.wanted=true;
  if(window.isMinimized())window.restore();
  window.show();window.focus();
  // Windows can honor a launcher's SW_HIDE on the first ShowWindow call.
  setImmediate(()=>{if(!quitting&&!window.isDestroyed()&&!window.isVisible()&&(window!==sceneWindow||sceneRestore?.wanted)){window.show();window.focus();}});
}
function applyWindowAppearance(window,appearance){
  if(!window||window.isDestroyed())return;
  const dark=appearance==='dark';
  const colors={color:dark?'#18181c':'#f4f4f6',symbolColor:dark?'#f0f0f4':'#18181b'};
  window.setBackgroundColor(colors.color);
  if(process.platform==='win32'){
    if(window.setWindowButtonsTheme)window.setWindowButtonsTheme(appearance);
    else window.setTitleBarOverlay({...colors,height:46});
  }
  window.webContents.send('panel:appearance',appearance);
}
function applyPanelAppearance(appearance){
  applyWindowAppearance(panel,appearance);
  applyWindowAppearance(longChat,appearance);
  if(mini&&!mini.isDestroyed())mini.webContents.send('panel:appearance',appearance);
}
owned?.listen(app,'desket:appearance-changed',applyPanelAppearance);

function openPanel(tab='companion'){
  if(quitting)return;
  if(platformHosted&&tab==='settings'){platformHost.navigate({page:'settings'});return;}
  if(!['companion','interaction','library','chat','settings','bunji','logs','memory'].includes(tab))tab='companion';
  if(tab==='companion'){refreshHome();broadcast();}
  if(panel&&!panel.isDestroyed()){revealPanel(panel);panel.webContents.send('panel:tab',tab);return;}
  panel=new BrowserWindow({title:roleTitle(($) => $['native-window-character-journal']),width:980,height:780,minWidth:760,minHeight:610,show:false,backgroundColor:'#f4f4f6',titleBarStyle:'hidden',titleBarOverlay:{color:'#f4f4f6',symbolColor:'#1c1c21',height:46},autoHideMenuBar:true,icon:path.join(ROOT,'assets/icon.png'),webPreferences:prefs()});
  secureWindow(panel);
  const window=panel;
  applyPanelAppearance(platformHost?.appearance?.()||'light');
  window.loadFile(rendererPage('panel.html'),{hash:tab}).then(()=>revealPanel(window)).catch(e=>dialog.showErrorBox(nativeUi(($) => $['native-could-not-open-companion-journal']),e.message));
  panel.on('closed',()=>{panel=null;broadcast();});
}
let legacySceneFeature;
function openScene(part){recoverEdgePeek();worldRole?.interrupt('进入独立场景');
  if(!roleInteraction.enabled)return {error:'本地互动插件已停用，请在插件启用。'};
  if(quitting)return;
  if(replyInteraction.blocked(chatController)||roleInteraction.touchWaiter.pending)return {bodyInteractionBlocked:true};
  const feature=platformHosted?platformPlugins.get('scene.runtime','scene'):(legacySceneFeature||=require('./plugins/scene-runtime.cjs').createSceneRuntime({BrowserWindow,screen,root:ROOT,sourceDir:path.join(ROOT,'src')}));
  if(!feature)return {error:'场景与音乐插件已停用，请在插件启用。'};
  return feature.open({
    get CharacterSession(){return CharacterSession;},
    get Dialogue(){return Dialogue;},
    get S(){return S;},
    get appearanceSnapshot(){return appearanceSnapshot;},
    get beginTouch(){return beginTouch;},
    get broadcast(){return broadcast;},
    get cancelDesktopInteraction(){return cancelDesktopInteraction;},
    get characterPack(){return characterPack;},
    get roleTitle(){return roleTitle;},
    get chatController(){return chatController;},
    get composerWanted(){return composerWanted;} ,set composerWanted(value){composerWanted=value;},
    get currentPose(){return currentPose;},
    get desktopSession(){return desktopSession;},
    get drag(){return drag;},
    get endDrag(){return endDrag;},
    get lastSpeech(){return lastSpeech;} ,set lastSpeech(value){lastSpeech=value;},
    get persist(){return persist;},
    get pet(){return pet;},
    get prefs(){return prefs;},
    get quitting(){return quitting;},
    get replyInteraction(){return replyInteraction;},
    get revealPanel(){return revealPanel;},
    get sceneContext(){return sceneContext;} ,set sceneContext(value){sceneContext=value;},
    get sceneRestore(){return sceneRestore;} ,set sceneRestore(value){sceneRestore=value;},
    get sceneSession(){return sceneSession;} ,set sceneSession(value){sceneSession=value;},
    get sceneStats(){return sceneStats;},
    get sceneWindow(){return sceneWindow;} ,set sceneWindow(value){sceneWindow=value;},
    get secureWindow(){return secureWindow;},
    get setRenderActivity(){return setRenderActivity;},
    get showPet(){return showPet;},
    get speechHovered(){return speechHovered;} ,set speechHovered(value){speechHovered=value;},
    get speechWanted(){return speechWanted;} ,set speechWanted(value){speechWanted=value;},
    get state(){return state;},
    get syncFloats(){return syncFloats;},
    get toolbarHovered(){return toolbarHovered;} ,set toolbarHovered(value){toolbarHovered=value;},
    get toolbarTimer(){return toolbarTimer;},
    get toolbarWanted(){return toolbarWanted;} ,set toolbarWanted(value){toolbarWanted=value;},
    get touchWaiter(){return roleInteraction.touchWaiter;},
    get visualEffects(){return visualEffects;}
  },part);
}
function edgePeekMenu(text=nativeTextFor()){return [...(EdgeEmerge.supported(characterPack.manifest.characterId,pet&&!pet.isDestroyed()?authorLocal(pet.getBounds()):{})?[{label:text(($) => $['native-peek-from-edge']),enabled:!edgeEmergeUnavailable(),click:startEdgeEmerge}]:[]),{label:text(($) => $['native-side-peek-angle']),submenu:[['horizontal',($) => $['native-edge-angle-horizontal']],['upward',($) => $['native-edge-angle-tilted']]].map(([value,label])=>({label:text(label),type:'radio',checked:state.settings.edgePeekMode===value,click:()=>setSettings({edgePeekMode:value})}))},{label:text(($) => $['native-return-screen-release-support']),click:()=>{recoverEdgePeek();worldRole?.interrupt('用户恢复位置');const b=place(pet.getBounds());movePet(b.x,b.y);remember();persist();}}];}
function menuTemplate(){const text=nativeTextFor(),name=roleName();return [...edgePeekMenu(text),
  ...(platformHosted?[{label:text(($) => $['native-home']),click:()=>platformHost.navigate({page:'home'})},{label:text(($) => $['native-platform-settings']),click:()=>platformHost.navigate({page:'settings'})},{label:text(($) => $['native-current-character-settings']),click:()=>platformHost.navigate({page:'role',characterId:characterPack.manifest.characterId,version:settingsVersion,section:'character'})},{label:text(($) => $['native-character-library']),click:()=>platformHost.navigate({page:'library'})},{type:'separator'}]:[]),
  {label:text(($) => $['native-tray-character-version'],{name,version:app.getVersion()}),enabled:false},{type:'separator'},
  {label:text(($) => $['native-show-name'],{name}),click:showPet},{label:text(($) => $['native-companion-journal']),click:()=>openPanel('companion')},{label:text(($) => $['native-quick-chat-ctrl-alt-c']),click:openMini},
  {label:text(($) => $['native-feed']),enabled:roleInteraction.enabled,click:()=>doAction('feed')},{label:text(($) => $['native-festival']),enabled:roleInteraction.enabled,click:()=>doAction('festival')},{label:text(S.sleeping(state)?($) => $['native-wake-character']:($) => $['native-take-rest']),enabled:roleInteraction.enabled,click:()=>doAction('rest')},
  {label:text(($) => $['native-sit-chat']),enabled:roleInteraction.enabled,click:()=>{doAction('sitChat');openMini();}},
  {label:text(($) => $['native-change-outfit']),submenu:clothesMenu(text)},
  {label:text(($) => $['native-change-expression']),submenu:expressionMenu(state.settings,currentPose(),setSettings,expressionNames().data,text)},
  {label:text(roleInteraction.enabled?($) => $['native-scene-interaction']:($) => $['native-scene-interaction-local-interaction-disabled']),enabled:roleInteraction.enabled&&(!platformHosted||!!platformPlugins.get('scene.runtime','scene')),click:()=>openScene('crown')},{label:text(($) => $['native-work-outfit-helmet']),type:'checkbox',checked:state.settings.helmet,enabled:state.settings.outfit==='work',click:()=>setSettings({helmet:!state.settings.helmet})},
  {label:text(($) => $['native-desktop-walk']),type:'checkbox',checked:state.settings.walking,click:()=>setSettings({walking:!state.settings.walking})},
  {label:text(($) => $['native-focus-mode-ctrl-alt-f']),type:'checkbox',checked:state.settings.focusMode,click:()=>setSettings({focusMode:!state.settings.focusMode})},
  {label:text(($) => $['native-click-through-disable-from-tray']),type:'checkbox',checked:state.settings.clickThrough,click:()=>setSettings({clickThrough:!state.settings.clickThrough})},
  {label:text(($) => $['native-lock-position']),type:'checkbox',checked:state.settings.lockPosition,click:()=>setSettings({lockPosition:!state.settings.lockPosition})},
  {label:text(($) => $['native-lock-size']),type:'checkbox',checked:state.settings.lockSize,click:()=>setSettings({lockSize:!state.settings.lockSize})},
  {label:text(($) => $['native-restore-normal-appearance-ctrl-alt-r']),click:normalAppearance},
  {label:text(($) => $['native-always-top']),type:'checkbox',checked:state.settings.alwaysOnTop,click:()=>setSettings({alwaysOnTop:!state.settings.alwaysOnTop})},
  {label:text(($) => $['native-return-primary-display']),click:()=>{const a=screen.getPrimaryDisplay().workArea;const b=pet.getBounds();state.settings.displayId=String(screen.getPrimaryDisplay().id);pet.setBounds(G.clampBounds({...b,x:a.x+a.width-b.width-24,y:a.y+a.height-b.height},a));mover.reset(pet.getBounds().x);roamAnchor=pet.getBounds().x;remember();persist();broadcast();}},
  {label:text(($) => $['native-preferences']),click:()=>openPanel('settings')},{type:'separator'},
  {label:text(($) => $['native-hide-show-ctrl-alt-h']),click:togglePet},{label:text(($) => $['native-quit']),click:()=>app.quit()}
];}
function desktopMenu(){const text=nativeTextFor(),unavailable=hugUnavailable(),locale=interfaceLocale();return [
  {label:text(($) => $['native-open-chat-window']),click:openLongChat},
  ...(platformHosted?[{label:text(($) => $['native-group-chat-automatic-chat']),click:()=>{void platformHost.openMultiChat().catch(error=>notify(require('./platform/native-dialog-i18n.cjs').translateKnownMessage(error.message,text)));}}]:[]),
  {type:'separator'},
  {label:text(($) => $['native-companion-journal']),click:()=>openPanel('companion')},
  ...edgePeekMenu(text),
  ...(worldRole?worldActionMenu(text):[]),
  {label:unavailable?text(($) => $['native-hug-reason'],{reason:localizedReason(unavailable,text)}):text(($) => $['native-hug']),enabled:!unavailable,click:()=>doAction('hug')},
  {label:text(($) => $['native-voice-clip']),enabled:!unavailable&&state.settings.voiceSound&&state.settings.voiceVolume>0,click:()=>doAction('voice')},
  {label:text(($) => $['native-change-outfit']),submenu:clothesMenu(text,!pet?.nativeFrames)},
  {label:text(($) => $['native-change-expression']),submenu:expressionMenu(state.settings,currentPose(),setSettings,expressionNames().data,text)},
  {label:text(($) => $['native-pose']),submenu:[...Object.entries(dialogueComposition.poseNames).map(([pose,label])=>({label:characterPack.manifest.presentation.localized?.[locale]?.labels?.poses?.[pose]||label,type:'radio',checked:state.settings.pose===pose&&!S.sleeping(state),enabled:!!art.poses[pose].bodies[state.settings.outfit],click:()=>{if(S.sleeping(state))doAction('rest');setSettings({pose,behaviorMode:'fixed'});}})),{label:text(S.sleeping(state)?($) => $['native-wake']:($) => $['native-rest']),click:()=>doAction('rest')}]},
  {label:text(($) => $['native-touch-edge-dialogue']),click:()=>openPanel('library')},...(platformHosted?[{label:text(($) => $['native-platform-settings']),click:()=>platformHost.navigate({page:'settings'})},{label:text(($) => $['native-current-character-settings']),click:()=>platformHost.navigate({page:'role',characterId:characterPack.manifest.characterId,version:settingsVersion,section:'character'})},{label:text(($) => $['native-character-library']),click:()=>platformHost.navigate({page:'library'})}]:[{label:text(($) => $['native-preferences']),click:()=>openPanel('settings')}])
];}
function worldActionMenu(text=nativeTextFor()){
  const own=lifecycle.context.instance.instanceId,targets=[...worldCoordinator.roles.keys()].filter(id=>id!==own).map(id=>{const row=worldCoordinator.read(id);let label=row?.name||text(($) => $['native-other-character']);try{if(row?.characterId)label=characterLibrary.resolve(row.characterId,row.version).display?.(interfaceLocale())?.name||label;}catch{}return {id,label};});
  const ride=targets.map(({id,label})=>({label,enabled:worldRole.canRide(id),click:()=>{if(!worldRole?.ride(id))notify(text(($) => $['native-cannot-ride-character-now-check-their-state-available']));}}));
  return [{label:text(($) => $['native-interact-other-characters']),submenu:[
    {label:text(($) => $['native-actions']),enabled:ride.length>0,submenu:[{label:text(($) => $['native-ride']),enabled:ride.some(item=>item.enabled),submenu:ride}]},
    ...targets.map(({id,label})=>({label,click:()=>{try{worldCoordinator.start({instanceIds:[own,id],kind:'greet'});}catch(error){notify(error.message);}}}))
  ]},...(worldRole.view().seat?[{label:text(($) => $['native-stop-riding']),click:()=>worldRole?.interrupt('用户恢复位置')}]:[])];
}
function updateTray(){if(tray)tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));}
function doAction(...args){recoverEdgePeek();worldRole?.interrupt('角色执行其他动作');return roleInteraction.doAction(...args);}
function desktopUnavailable(){
  if(!pet||pet.isDestroyed()||!pet.isVisible()||pet.isMinimized()||suspended||quitting)return '请先显示桌宠';
  if(sceneWindow||roleInteraction.bathSession)return '请先回到桌面';
  if(S.sleeping(state))return characterPack.manifest.name+'正在休息';
  if(state.settings.focusMode)return '专注模式中';
  if(state.settings.clickThrough)return '点击穿透已开启';
  if(drag)return '正在拖动';
  if(resizeAnimation||appearanceTasks.size||desktopSession?.pending.size)return '正在切换外观';
  return '';
}
function hugUnavailable(){
  if(!roleInteraction.enabled)return '本地互动插件已停用';
  return desktopUnavailable()||(replyInteraction.blocked(chatController)?'等'+characterPack.manifest.name+'说完再抱':desktopInteraction.active||desktopInteraction.pending?'正在互动':'');
}
function publishDesktopInteraction(event){
  for(const w of [pet,speechWindow])if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed())w.webContents.send('desktop:interaction',event);
}
function cancelDesktopInteraction(){if(!desktopInteraction.cancel())return false;publishDesktopInteraction(null);return true;}
function edgeEmergeUnavailable(){
  if(!EdgeEmerge.supported(characterPack.manifest.characterId))return '当前角色没有此效果';
  return desktopUnavailable()||(!roleInteraction.enabled?'本地互动已停用':state.settings.mode!=='original'?'请先切回原作立绘':state.settings.lockPosition?'位置已锁定':edgePeek?'已经在边缘':headSeatVisual||worldRole?.busy()?'正在共同互动':chatController||composerWanted||speechWanted||replyInteraction.blocked(chatController)||roleInteraction.touchWaiter.pending||touchGenerator?.current||desktopInteraction.active||desktopInteraction.pending?'正在互动':!hit?.mask||hit.pose!==currentPose()||!['standing','sitting'].includes(currentPose())?'请先切到正面站姿或坐姿':'');
}
function startEdgeEmerge(){
  const unavailable=edgeEmergeUnavailable();if(unavailable){notify(localizedReason(unavailable));return false;}
  const bounds=pet.getBounds(),area=areaFor(bounds),self=lifecycle?.context.instance.instanceId;
  const peers=(worldCoordinator?.rows()||[]).filter(r=>r.id!==self&&r.visible).map(r=>require('./platform/world-geometry.cjs').bodyAt(r));
  const next=EdgeEmerge.choose({id:characterPack.manifest.characterId,pose:currentPose(),bounds,anchorPoints:authorLocal(bounds),shape:G.silhouette(hit,bounds),area,mode:state.settings.edgePeekMode,now:Date.now()},{allowed:side=>PeekGeometry.external(side,area,displays,state.settings.displayId!=='auto'),blocked:box=>peers.some(p=>require('./platform/world-geometry.cjs').overlaps(box,p))});
  if(!next){notify(nativeUi(($) => $['native-edge-insufficient-space']));return false;}
  worldRole?.interrupt('从边缘冒头');cancelDesktopInteraction();next.hideToken=crypto.randomUUID();edgePeek=next;
  // Keep the native window at its origin until the renderer acknowledges hiding.
  pet.setIgnoreMouseEvents(true,{forward:true});ignored=true;peekMotion();syncFloats();remember();updateTray();return true;
}
function desktopHitTransform(b,now){
  if(!desktopInteraction.active||!hit?.canvas)return null;
  const box=G.silhouette(hit,b),r=hit.canvas,a=areaFor(b);
  return {...DesktopInteraction.fit(DesktopInteraction.sample(desktopInteraction.active,now),box,{left:Math.max(r.x,a.x-b.x),right:Math.min(r.x+r.width,a.x+a.width-b.x),top:Math.max(r.y,a.y-b.y),bottom:Math.min(r.y+r.height,a.y+a.height-b.y)}),pivot:{x:box.x+box.width/2,y:box.y+box.height}};
}
function hug(){return roleInteraction.hug();}
function shortVoice(){return roleInteraction.shortVoice();}
function qqCheck(){if(!smoke&&!quitting)void (owned?owned.run(()=>companion?.qq?.tick()):companion?.qq?.tick()).catch(()=>{if(!quitting)notify(nativeUi(($) => $['native-notice-qq-queue-failed']));});}
function periodicCheck(){if(quitting)return;if(!smoke)void (owned?owned.run(()=>companion?.tick()):companion?.tick()).catch(()=>{if(!quitting)notify(nativeUi(($) => $['native-notice-companion-task-failed']));});if(drag)return;S.advance(state);proactiveTick();remember();persist();broadcast();}
function poseRepeatReaction(from,to,now=Date.now()){
  const enabled=roleInteraction.enabled&&!quitting&&!suspended&&!sceneWindow&&!roleInteraction.bathSession&&!chatController&&!composerWanted&&!touchGenerator?.current&&!S.sleeping(state)&&!state.settings.focusMode&&!state.settings.clickThrough&&state.settings.mode==='original'&&(!speechWanted||EdgeEvents.isEdge(lastSpeech?.event)||lastSpeech?.source==='pose-repeat-easter-egg');
  return poseRepeat.record(from,to,now,enabled);
}
async function playManualAppearance(session,patch){
  const before=session.view(),event=session.prepareManual(crypto.randomUUID(),patch,appearanceSnapshot().appearanceEdits);
  broadcast();
  if(!event)return {error:'目标或过渡没有兼容素材，已保持当前外观。'};
  const window=session.surface==='scene'?sceneWindow:pet;
  const line={appearanceEvents:[event]};
  let ok=await appearanceTask(window,'preload',{events:[event]});
  if(ok)ok=await appearanceTask(window,'advance',{line,offset:0});
  if(!ok){session.pending.delete(event.id);broadcast();return {error:'换装已取消或未完成，当前已保存的外观保持不变。'};}
  manualAppearanceReply(before,session.view(),patch);return {ok:true};
}
async function applyLiveSettings(patch){
  if(edgePeek?.emerging)recoverEdgePeek();
  const session=activeAppearance()||ensureDesktopAppearance();
  if(!applyingManagedSettings&&!quitting&&patch?.outfit&&patch.outfit!==session.settings.outfit&&characterPack.read('appearanceRules')?.transitions){
    const appearanceKeys=['outfit','wear','pose','outfitSubstates','headwear','helmet','waist','shoes','mode'];
    const other=Object.fromEntries(Object.entries(patch).filter(([key])=>!appearanceKeys.includes(key)));
    if(Object.keys(other).length)setSettings(other);
    const result=await playManualAppearance(session,Object.fromEntries(Object.entries(patch).filter(([key])=>appearanceKeys.includes(key))));return result.error?result:snapshot();
  }
  return setSettings(patch);
}
function setSettings(patch){
  if(edgePeek?.emerging||Object.keys(patch||{}).some(k=>k!=='edgePeekMode')){recoverEdgePeek();worldRole?.interrupt('角色设置已改变');}
  if(platformSettings&&!applyingManagedSettings&&Object.hasOwn(patch||{},'careMode'))return {error:'请从平台角色设置修改养成强度。'};
  if(!applyingManagedSettings&&Object.hasOwn(patch||{},'careMode'))S.advance(state);
  if(quitting||!pet||pet.isDestroyed()||replyInteraction.exclusive())return snapshot();
  const previousPose=currentPose(),beforeAppearance=activeAppearance()?.view()||{settings:structuredClone(state.settings)};
  const appearance=activeAppearance()||(['outfit','pose','wear','headwear','helmet','waist','shoes','outfitSubstates'].some(k=>Object.hasOwn(patch||{},k))?ensureDesktopAppearance():null);
  const old=state.settings;state.settings=S.validateSettings(patch,old);
  if(edgePeek&&old.edgePeekMode!==state.settings.edgePeekMode)edgePeek.setMode(state.settings.edgePeekMode,Date.now());
  if(worldRole&&state.settings.height!==old.height){const bounds=pet.getBounds(),size=G.sizeFor(state.settings.height,areaFor(bounds));if(!worldRole.canResize({...bounds,...size})){state.settings=old;notify(nativeUi(($) => $['native-notice-resize-space']));return {error:nativeUi(($) => $['native-notice-resize-unchanged'])};}}
  if(appearance&&['expression','expressionEyes','expressionMouth','expressionBlush'].some(k=>Object.hasOwn(patch||{},k)&&old[k]!==state.settings[k]))appearance.invalidate();
  if(!appearance&&patch?.pose!==undefined&&state.settings.outfit===old.outfit&&!patch.outfitSubstates&&patch.wear===undefined){
    const edits=appearanceSnapshot().appearanceEdits,shown=dialogueComposition.poseSettings(edits,old,previousPose)||old;
    const next=dialogueComposition.poseSettings(edits,shown,state.settings.pose);
    if(!next){state.settings=old;return snapshot();}
    state.settings={...state.settings,outfitSubstates:next.outfitSubstates};
  }
  if(Object.keys(patch||{}).some(k=>['height','displayId','activityArea','focusMode','clickThrough','pose','mode','outfit','wear','helmet','headwear','waist','shoes','outfitSubstates','expression','expressionEyes','expressionMouth','expressionBlush','adultMode'].includes(k)))cancelDesktopInteraction();
  if(appearance&&['outfit','wear','pose','helmet','headwear','waist','shoes','outfitSubstates'].some(k=>Object.hasOwn(patch||{},k))){
    if(appearance.manual(patch,appearanceSnapshot().appearanceEdits)===false){state.settings=old;broadcast();return {error:require('./appearance-outcome.cjs').notice(appearance.lastPreparation)||'目标搭配不可用，已保持当前外观。'};}
    state.settings=S.validateSettings(appearance.stableSettings(),state.settings);
    if(appearance.surface==='desktop')state.settings=S.validateSettings({outfitSubstates:{[appearance.settings.outfit]:{[appearance.settings.pose]:appearance.baseline()}}},state.settings);
  }
  if(old.sceneAutoBody!==state.settings.sceneAutoBody)appearance?.invalidate();
  if(old.adultMode!==state.settings.adultMode){appearance?.invalidate();cancelTouchLibrary();}scheduleTouchLibrary();
  if(sceneRestore&&(patch?.pose!==undefined||state.settings.behaviorMode!==old.behaviorMode))sceneRestore.pose=state.settings.pose;
  if(patch?.pose!==undefined||patch?.behaviorMode!==undefined){poseHold.clear();if(drag)endDrag(true);}
  if(state.settings.mode==='custom'&&!customPack)state.settings.mode='original';
  if(!state.settings.adultMode&&packRestricted())state.settings.mode='original';
  if((old.lockSize||state.settings.lockSize)&&patch?.height!==undefined)state.settings.height=old.height;
  if(state.settings.height!==old.height||state.settings.displayId!==old.displayId||state.settings.activityArea!==old.activityArea)fitPet(state.settings.height!==old.height&&state.settings.displayId===old.displayId&&state.settings.activityArea===old.activityArea);
  if((state.settings.lockPosition||state.settings.focusMode||state.settings.clickThrough)&&drag)endDrag(true);
  if(state.settings.behaviorMode!==old.behaviorMode){behavior.reset(Date.now());mover.reset(pet.getBounds().x);}
  if(typeof platformSettings!=='undefined'&&platformSettings&&!applyingManagedSettings)platformSettings.runtimePatch(characterPack.manifest.characterId,settingsVersion,patch);
  if(state.settings.pose!==old.pose){behavior.phase=dialogueComposition.seated(state.settings.pose)?'sit':'idle';behavior.until=Date.now()+60000;}
  if(state.settings.focusMode&&mini&&!mini.isDestroyed())mini.hide();
  DesktopVisibility.setTopmost(pet,state.settings.alwaysOnTop&&!state.settings.focusMode);setRenderActivity();persist();broadcast();raiseFloats();
  const reaction=patch?.pose!==undefined?poseRepeatReaction(previousPose,currentPose()):null;
  if(reaction)roleInteraction.speakLocal(reaction);else manualAppearanceReply(beforeAppearance,activeAppearance()?.view()||{settings:state.settings},patch);
  return snapshot();
}
function manualAppearanceReply(before,after,patch){
  const result=AppearanceDialogue.reply(before,after,patch,appearanceSnapshot().appearanceEdits);
  if(result){speak(result,chatDelivery('desktop',sceneWindow));if(sceneWindow)broadcast();}
}
function canEdgePose(pose){
  if(activeAppearance()?.locks.pose&&pose!==activeAppearance().settings.pose)return false;
  if(state.settings.mode==='custom')return !pose.startsWith('back-')&&!!customPack?.states?.[dialogueComposition.seated(pose)?'sit':'idle']?.length;
  const info=art.poses[pose],edits=appearanceSnapshot().appearanceEdits;
  const s=dialogueComposition.poseSettings(edits,desktopSession?.settings||state.settings,pose);if(!s||!info?.bodies[s.outfit])return false;
  const selected=dialogueComposition.resolve({composition:art},s,pose),body=selected.body;
  if(!s.adultMode&&(art.assets[body]?.restricted||workshop?.assetPrivacy?.[body]))return false;
  const project=dialogueComposition.resolveEdit(edits,s,s.outfit,pose);
  return !project||s.adultMode||!dialogueComposition.projectRestricted(edits,project);
}
function worldEdge(base={x:0,y:0}){const next={...base};for(const value of worldPressure.values())if(value.amount>0){if(value.axis==='x'&&value.amount>=(next.x||0)){next.x=value.amount;next.horizontal=value.side;}if(value.axis==='y'&&value.amount>=(next.y||0)){next.y=value.amount;next.vertical=value.side;}}return next;}
function peekMotion(){publishMotion(motionView({walking:false,direction,speed:0,pose:edgePeek?.pose||currentPose(),dragging:!!drag?.active,phase:'edge-peek',edge:null,edgePose:true,poseRevision:drag?.revision||0}));}
function seatPoseReady(pose){return hit?.pose===pose&&hit.outfit===state.settings.outfit&&(!uiAnchors?.selection||uiAnchors.settled&&uiAnchors.selection.pose===pose&&uiAnchors.selection.outfit===hit.outfit);}
function settleSeatPose(){
  if(!headSeatWaiter||!seatPoseReady('sitting'))return;
  const waiter=headSeatWaiter;headSeatWaiter=null;clearTimeout(waiter.timer);if(headSeatVisual)headSeatVisual.ready=true;waiter.resolve();
}
function recoverEdgePeek(){
  if(nativePeekBounds){pet?.command('restoreNativePeek');return;}
  if(!edgePeek)return;const restored=edgePeek.restored();edgePeek=null;
  if(pet&&!pet.isDestroyed()){const b=place(restored);movePetRaw(b.x,b.y,false);worldRole?.reconcile();mover.reset(pet.getBounds().x);lastMotion='';peekMotion();remember();updateTray();}
}
function peekBlocked(candidate){
  if(!worldCoordinator||!worldRole)return false;const id=lifecycle.context.instance.instanceId,body=candidate.visible();
  if(body.width<=0||body.height<=0)return false;
  return worldCoordinator.rows().some(row=>row.id!==id&&require('./platform/world-geometry.cjs').overlaps(body,require('./platform/world-geometry.cjs').bodyAt(row)));
}
function applyPeek(){if(!edgePeek)return;const b=edgePeek.window();movePetRaw(b.x,b.y,false);peekMotion();positionFloats();}
function advancePeek(now){
  if(!edgePeek)return;if(edgePeek.pending&&now-edgePeek.created>2500){recoverEdgePeek();notify(nativeUi(($) => $['native-notice-entrance-effect-failed']));return;}const before={...edgePeek.current},progress=edgePeek.progress,wasEmerging=edgePeek.emerging;edgePeek.tick(now);
  if(peekBlocked(edgePeek)){if(wasEmerging){edgePeek.emerging=true;recoverEdgePeek();notify(nativeUi(($) => $['native-notice-entrance-position-blocked']));return;}edgePeek.current=before;edgePeek.progress=progress;edgePeek.autonomous=false;notify(nativeUi(($) => $['native-notice-edge-blocked']));}
  applyPeek();
}
function maybePeek(d,measured,area,cursor,now){
  if(d.awaitingShape||S.sleeping(state)||state.settings.mode!=='original'||!roleInteraction.enabled)return false;
  const b=G.clampVisible(measured,area,d.visible),p={left:b.x-measured.x,right:measured.x-b.x,bottom:measured.y-b.y},side=['left','right','bottom'].find(side=>p[side]>=EdgeMotion.intentDistance(side==='bottom'?d.visible.height:d.visible.width));
  if(!side||side==='bottom'&&!d.pose.endsWith('sitting')||!PeekGeometry.external(side,area,displays,state.settings.displayId!=='auto'))return false;
  if(worldRole?.view().seat)return false;
  const next=new PeekGeometry.Peek({id:characterPack.manifest.characterId,pose:d.pose,bounds:pet.getBounds(),anchorPoints:authorLocal(pet.getBounds()),shape:G.silhouette(hit,pet.getBounds()),area,side,mode:state.settings.edgePeekMode,anchor:cursor.y,now});
  // Check the complete swept entrance before starting a rigid rotation.
  for(let i=0;i<=20;i++){next.tick(now+EdgeMotion.profile(characterPack.manifest.characterId.split('.').at(-1)).duration*i/20);if(peekBlocked(next))return false;}
  edgePeek=new PeekGeometry.Peek({id:characterPack.manifest.characterId,pose:d.pose,bounds:pet.getBounds(),anchorPoints:authorLocal(pet.getBounds()),shape:G.silhouette(hit,pet.getBounds()),area,side,mode:state.settings.edgePeekMode,anchor:cursor.y,now});
  d.peekHanded=true;d.peekPointer={...cursor};d.squash={x:0,y:0};cancelDesktopInteraction();applyPeek();return true;
}
function registerWorldRole(){
  if(!worldCoordinator||worldRole)return;
  const id=lifecycle.context.instance.instanceId;
  worldRole=worldCoordinator.register(id,{
    read(){
      if(quitting||!pet||pet.isDestroyed())return null;
      const bounds=pet.getBounds(),v=G.silhouette(hit,bounds),area=areaFor(bounds);
      const shown=edgePeek?.visible(),shape=shown?{x:shown.x-bounds.x,y:shown.y-bounds.y,width:Math.max(1,shown.width),height:Math.max(1,shown.height)}:{x:Math.floor(v.x),y:Math.floor(v.y),width:Math.ceil(v.x+v.width)-Math.floor(v.x),height:Math.ceil(v.y+v.height)-Math.floor(v.y)};
      return {name:characterPack.manifest.name,characterId:characterPack.manifest.characterId,version:settingsVersion,capabilities:{expressions:require('./platform/generic-interaction/capabilities.cjs').expressions(characterAppearance,currentPose())},bounds,shape,area,anchors:authorPoints(bounds),displayId:String(displayForPet(bounds).id),
        visible:!edgePeek?.hidden&&pet.isVisible()&&!pet.isMinimized()&&!sceneWindow,enabled:roleInteraction.enabled&&!suspended&&!state.settings.focusMode&&!state.settings.clickThrough,
        sleeping:S.sleeping(state),dragging:!!drag?.active,locked:!!state.settings.lockPosition||!!edgePeek||!!nativePeekBounds,bottomOnly:state.settings.activityArea==='bottom'&&!edgePeek&&!nativePeekBounds&&!headSeatVisual,peek:!!edgePeek||!!nativePeekBounds,canSit:canEdgePose('sitting'),pose:currentPose(),poseReady:seatPoseReady(currentPose()),seatReady:headSeatVisual?.ready===true,
        busy:!!(chatController||composerWanted||resizeAnimation||appearanceTasks.size||roleInteraction.bathSession||roleInteraction.touchWaiter.pending||replyInteraction.exclusive()||speechWanted&&!String(lastSpeech?.source||'').startsWith('world-'))};
    },
    apply(bounds,{source}={}){if(quitting||!pet||pet.isDestroyed())return;movePetRaw(Math.round(bounds.x),Math.round(bounds.y),false);mover.reset(pet.getBounds().x);roamAnchor=pet.getBounds().x;if(source==='push')remember();queueMicrotask(()=>{if(!quitting&&pet&&!pet.isDestroyed())positionFloats();});},
    areaAt(target){return areaFor({...pet.getBounds(),...target});},
    interrupted(reason){if(reason!=='用户拖动角色')recoverEdgePeek();},
    seatHold(token,pose){headSeatVisual={token,pose,ready:false};peekMotion();broadcast();},
    seatPrepare(token){
      if(!canEdgePose('sitting'))return Promise.reject(Error('没有可用坐姿'));
      return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{if(headSeatWaiter?.token===token){headSeatWaiter=null;reject(Error('坐姿加载超时'));}},2500);headSeatWaiter={token,resolve,reject,timer};headSeatVisual={token,pose:'sitting',ready:false};publishMotion(motionView({walking:false,direction,speed:0,pose:'sitting',dragging:false,edge:null,edgePose:true}));broadcast();settleSeatPose();});
    },
    seatClear(token,pose){if(headSeatVisual?.token!==token)return;headSeatVisual=null;if(headSeatWaiter?.token===token){clearTimeout(headSeatWaiter.timer);headSeatWaiter.reject(Error('承托已取消'));headSeatWaiter=null;}if(pose){settledAuthorFoot=null;if(state.settings.behaviorMode==='free')poseHold.set(pose,Date.now());}if(!quitting&&pet&&!pet.isDestroyed()){peekMotion();broadcast();}},
    control(value){if(quitting)return;const pose=!value.preservePose&&canEdgePose('standing')?'standing':currentPose();worldVisual={...worldVisual,...value,pose};broadcast();},
    restore(token){if(worldVisual?.token!==token)return;worldVisual=null;if(pet&&!pet.isDestroyed()){mover.reset(pet.getBounds().x);behavior.reset(Date.now());remember();}if(!quitting)broadcast();},
    pressure(value){if(!value.amount)worldPressure.delete(value.key);else worldPressure.set(value.key,value);},
    knows(ids){const own=platformSettings?.series?.snapshot().find(r=>r.characterId===characterPack.manifest.characterId);return ids.every(other=>own?.relations.some(r=>r.characterId===other&&!r.warning));},
    notice:notify,
    silent({emotion,holdMs,signal}){
      if(signal.aborted||worldSilentWaiter||state.settings.mode==='custom'||!require('./platform/generic-interaction/capabilities.cjs').expressions(characterAppearance,currentPose()).includes(emotion))return Promise.resolve({status:'unavailable'});
      return new Promise(resolve=>{
        const token=crypto.randomUUID();let done=false,timer;
        const abort=()=>finish('cancelled');
        function finish(status){if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);if(worldSilentWaiter?.token===token){worldSilentWaiter=null;worldSilent=null;if(!quitting)broadcast();}resolve({status});}
        worldSilent={token,emotion,holdMs:Math.max(1000,Math.min(5000,holdMs))};worldSilentWaiter={token,finish};signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>finish('timeout'),12000);if(signal.aborted)abort();else broadcast();
      });
    },
    say({id:lineId,text,source,sourceId,excerpt,signal,sessionId,presentation,face}){
      if(signal.aborted)return Promise.resolve({status:'cancelled'});
      return new Promise(resolve=>{
        let timer,done=false;
        const abort=()=>finish('cancelled');
        function finish(status){if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);worldSpeechReceipts.delete(lineId);
          if(lastSpeech?.id===lineId){speechWanted=false;speechHovered=false;replyInteraction.clear('desktop');discardLineAppearance(lastSpeech);lastSpeech=null;cancelDesktopInteraction();if(!quitting)broadcast();}
          resolve({status});
        }
        worldSpeechReceipts.set(lineId,{finish});signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>finish('timeout'),require('./platform/world-speech-timing.cjs').receiptTimeout(text));
        const receipt=speak({id:lineId,text,source,presentation,face,worldSourceId:sourceId||null,worldExcerpt:!!excerpt,worldSessionId:sessionId,worldSpeaker:characterPack.manifest.name,provenance:source==='world-ai-chat'?'AI共同聊天；非原作事实':sourceId?'原作对白：'+sourceId:'本地共同互动'});
        if(receipt?.status!=='awaiting-receipt')finish('deferred');
      });
    }
  });
  speechLayerRefreshers.add(raiseObscuredSpeech);
  owned.own(()=>{speechLayerRefreshers.delete(raiseObscuredSpeech);worldSilentWaiter?.finish('cancelled');for(const receipt of [...worldSpeechReceipts.values()])receipt.finish('cancelled');worldRole?.release();worldRole=null;worldPressure.clear();});
}
function dragMotion(d,b){return motionView({walking:false,direction,speed:0,pose:d.pose,dragging:true,phase:'drag',edge:worldEdge(d.squash),edgePose:d.edge.changed,seatPreview:worldRole?.view().seatPreview||null,poseRevision:d.revision},b);}
function edgeReply(d){
  if(!roleInteraction.enabled)return;
  const now=Date.now(),event=d?.edge.event;
  const reaction=d?.edge.changed?poseRepeatReaction(d.edge.initialPose,d.pose,now):null;
  if(!event||touchGenerator?.current||!reaction&&now-lastEdgeSpeech<(lastEdgeEvent===event?1500:300)||S.sleeping(state)||speechWanted&&!EdgeEvents.isEdge(lastSpeech?.event)&&lastSpeech?.source!=='pose-repeat-easter-egg'||chatController||composerWanted||roleInteraction.bathSession||suspended||quitting||state.settings.focusMode||state.settings.clickThrough)return;
  if(reaction){lastEdgeSpeech=now;lastEdgeEvent=event;roleInteraction.speakLocal({...reaction,pose:d.pose,event});return;}
  const {context}=touchSetup(),manual=touchLibrary?.pickLocal(context,event),line=manual?null:touchLibrary?.pick(context,event);
  const result={text:manual?.text||line?.text||EdgeEvents.local[event],pose:d.pose,event,source:manual?'edge-local-edited':line?'edge-library':'edge-local',kind:line?'generated':'local',provenance:manual?'手动编辑的本地台词':line?(line.librarySource==='candidate'?'当日模型候选':'长期本地语库'):'内置边缘回应',...(line?{libraryCategory:line.category,libraryId:line.id,canon:line.canon}:{})};
  lastEdgeSpeech=now;lastEdgeEvent=event;roleInteraction.speakLocal(result);
}
function dismissChatForDrag(){
  cancelDesktopInteraction();
  replyInteraction.clear('desktop');
  discardLineAppearance(lastSpeech);
  lastSpeech=null;speechWanted=false;speechHovered=false;composerWanted=false;
  visualEffects.clear();orientation.attend(Date.now(),0);broadcast();
}
function updateDrag(cursor,now=Date.now()){
  if(!drag||!pet||pet.isDestroyed())return;
  const d=drag,dx=cursor.x-d.cursor.x,dy=cursor.y-d.cursor.y;d.distance=Math.max(d.distance,Math.hypot(dx,dy));
  if(edgePeek){
    if(d.peekHanded){const q=d.peekPointer,mx=cursor.x-q.x,my=cursor.y-q.y,outward=edgePeek.side==='left'?-mx:edgePeek.side==='right'?mx:my,tangent=edgePeek.side==='bottom'?mx:my;
      if(outward>=-4&&Math.abs(tangent)<=4){if(outward>0)d.peekPointer=edgePeek.side==='bottom'?{x:q.x,y:cursor.y}:{x:cursor.x,y:q.y};advancePeek(now);return;}
      edgePeek.grab(q,now);d.peekHanded=false;
    }
    if(d.distance<6&&!d.active){applyPeek();return;}
    if(!d.active){worldRole?.interrupt?.('用户拖动角色');d.active=true;dismissChatForDrag();}
    const previous={...edgePeek.current},progress=edgePeek.progress,done=edgePeek.drag(cursor);
    if(peekBlocked(edgePeek)){edgePeek.current=previous;edgePeek.progress=progress;}
    else if(done){const restored=edgePeek.restored();edgePeek=null;const b=place(restored);movePet(b.x,b.y);d.bounds=pet.getBounds();d.cursor={...cursor};d.visible=G.silhouette(hit,d.bounds);d.lastCursor={...cursor};d.lastTarget=d.bounds;updateTray();}
    if(edgePeek)applyPeek();else publishMotion(dragMotion(d,pet.getBounds()));return;
  }
  if(d.lastCursor?.x!==cursor.x||d.lastCursor?.y!==cursor.y){d.time=now;d.lastCursor=cursor;}
  if(d.distance>=6&&!state.settings.lockPosition){
    // Dismiss once, before hiding floats; a click must keep the current reply.
    if(!d.active){worldRole?.interrupt?.('用户拖动角色');d.active=true;dismissChatForDrag();}
    // Windows may adjust the DIP size while crossing a display DPI boundary.
    const actual=pet.getBounds();d.visible=G.silhouette(hit,actual);
    const proposed={...actual,x:d.bounds.x+dx+(d.gripShift?.x||0),y:d.bounds.y+dy+(d.gripShift?.y||0)},area=areaFor(proposed);
    // Bottom-only movement still measures pressure from the real cursor, not the pinned Y.
    const measured={...proposed};if(state.settings.activityArea==='bottom')measured.y=area.y+area.height-d.visible.y-d.visible.height+dy;
    if(worldRole){
      const target={...proposed};if(state.settings.activityArea==='bottom')target.y=area.y+area.height-d.visible.y-d.visible.height;
      const collision=worldRole.move(target,{source:'drag'});
      // A blocked body has not reached the screen edge. Keep the original
      // single-role edge gesture only on axes that actually reach that edge.
      for(const axis of ['x','y'])if(collision?.contacts.some(c=>c.axis===axis))measured[axis]=collision.bounds[axis];
    }
    const previousEvent=d.edge.event,previousChanged=d.edge.changed;
    const edge=d.edge.step({bounds:measured,area,visible:d.visible,cursor,canPose:canEdgePose,sleeping:S.sleeping(state)});
    let next=edge.bounds;
    if(state.settings.activityArea==='bottom')next={...next,y:Math.round(area.y+area.height-d.visible.y-d.visible.height)};
    d.squash=edge.squash;
    if(edge.pose){
      d.previousPose=d.pose;d.previousEvent=previousEvent;d.previousChanged=previousChanged;d.pose=edge.pose;d.revision=++dragPoseRevision;d.awaitingShape=true;d.shapeDeadline=now+2500;d.foot=next.y+d.visible.y+d.visible.height;d.center=next.x+d.visible.x+d.visible.width/2;
      d.bounds={...next};d.cursor={...cursor};d.lastCursor={...cursor};
    }
    if(d.awaitingShape){d.foot=next.y+d.visible.y+d.visible.height;d.center=next.x+d.visible.x+d.visible.width/2;}
    // Keep client-area dragging: SC_MOVE | HTCAPTION enables Windows Aero Shake.
    // movePet uses SetWindowPos with NOSIZE; the drag loop samples every 8 ms.
    if(worldRole||!d.lastTarget||next.x!==d.lastTarget.x||next.y!==d.lastTarget.y)movePet(next.x,next.y);
    d.lastTarget=next;
    const seatPreview=worldRole?.seatPreview?.();
    publishMotion(dragMotion(d,next));
    if(!seatPreview)maybePeek(d,measured,area,cursor,now);
    return next;
  }
}
function endDrag(cancelSystem=false){
  const d=drag;
  // Mouse-up can arrive before WM_EXITSIZEMOVE. Cancelling at that point makes
  // Windows restore the starting rectangle. Wait for the native commit instead.
  if(d?.system&&windowMover.systemDragging&&!cancelSystem)return {distance:d.distance,moved:true,pending:true};
  if(d?.awaitingShape&&!cancelSystem){d.finishAfterShape=true;return {distance:d.distance,moved:true,pending:true};}
  if(d?.system){
    if(cancelSystem)windowMover.cancelSystemDrag();
    if(pet&&!pet.isDestroyed()){const b=pet.getBounds(),area=areaFor(b),visible=G.silhouette(hit,b),next=G.clampVisible({...b,...(state.settings.activityArea==='bottom'&&!headSeatVisual?{y:area.y+area.height-visible.y-visible.height}:{})},area,visible);if(b.x!==next.x||b.y!==next.y)movePet(next.x,next.y);}
  }else if(d&&!d.native&&!cancelSystem&&!quitting&&!suspended)updateDrag(screen.getCursorScreenPoint(),Date.now(),false);
  if(d?.awaitingShape&&!cancelSystem){d.finishAfterShape=true;return {distance:d.distance,moved:true,pending:true};}
  const seatReady=d?.active&&!cancelSystem&&!edgePeek&&!nativePeekBounds&&worldRole?.seatPreview()?.ready;
  drag=null;windowMover?.end();
  if(d&&!seatReady)worldRole?.seatCancel();
  if(edgePeek){
    if(edgePeek.release()&&!cancelSystem)recoverEdgePeek();
    else {peekMotion();remember();}
    persist();
    return {distance:d?.distance||0,moved:!!d?.active};
  }
  if(d?.edge.changed&&!cancelSystem){
    const edits=appearanceSnapshot().appearanceEdits;
    desktopSession?.followPose(d.pose,edits);
    if(state.settings.behaviorMode==='free'){poseHold.set(d.pose,Date.now());behavior.phase=dialogueComposition.seated(d.pose)?'sit':'idle';behavior.until=Date.now()+60000;}
    else state.settings=dialogueComposition.poseSettings(edits,state.settings,d.pose)||state.settings;
  }
  if(nativePeekBounds){
    peekMotion();remember();persist();
    if(d?.edge.changed)broadcast();
    return {distance:d?.distance||0,moved:!!d?.active};
  }
  if(d&&!seatReady&&pet&&!pet.isDestroyed()&&!quitting&&!suspended){const b=pet.getBounds(),next=place(b);if(b.x!==next.x||b.y!==next.y)movePet(next.x,next.y);}
  if(pet&&!pet.isDestroyed()){const b=pet.getBounds();mover.reset(b.x);roamAnchor=b.x;if(d)publishMotion(motionView({walking:false,direction,speed:0,pose:cancelSystem?currentPose():d.pose,dragging:false,edge:null,phase:dialogueComposition.seated(d.pose)?'sit':'idle'},b));}
  if(d){remember();persist();}
  if(d?.edge.changed)broadcast();
  if(d?.active&&!cancelSystem){
    if(seatReady)void worldRole.seatCommit();
    else edgeReply(d);
  }
  if(manualDragTest&&d?.active){fs.mkdirSync(QA,{recursive:true});fs.appendFileSync(path.join(QA,'manual-drag.jsonl'),JSON.stringify({time:Date.now(),system:!!d.system,sessions:windowMover.systemSessions,pose:d.pose,before:d.bounds,after:pet.getBounds(),physical:windowMover.physicalBounds(),timing:windowMover.timing})+'\n');}
  return {distance:d?.distance||0,moved:!!d?.active};
}
function readPack(){try{const v=JSON.parse(fs.readFileSync(path.join(dataDir,'pack.json'),'utf8'));if(/^[a-f0-9]+$/.test(v.id)&&v.states?.idle?.length)customPack=v;}catch{}}
async function importPack(){
  const selected=await dialog.showOpenDialog(panel||pet,{title:nativeUi(($) => $['native-choose-chibi-asset-folder-containing-manifest-json']),properties:['openDirectory']});
  if(selected.canceled)return {cancelled:true};
  try{
    const root=fs.realpathSync(selected.filePaths[0]);const mp=path.join(root,'manifest.json');
    if(fs.statSync(mp).size>50000)throw new Error('素材清单过大。');
    const raw=JSON.parse(fs.readFileSync(mp,'utf8'));if(!Array.isArray(raw.states?.idle)||!raw.states.idle.length)throw new Error('素材包需要 states.idle 图片列表。');
    const id=crypto.randomBytes(8).toString('hex');const dest=path.join(dataDir,'packs',id);const pack={id,name:String(raw.name||'Q 版'+characterPack.manifest.name).slice(0,60),fps:S.clamp(raw.fps||8,1,24),states:{}};
    const files=[];let bytes=0;
    for(const tag of ['idle','walk','sit','sleep','drag']){
      if(raw.states[tag]===undefined)continue;
      if(!Array.isArray(raw.states[tag])||!raw.states[tag].length)throw new Error('动作必须是非空图片列表。');
      pack.states[tag]=[];
      for(const name of raw.states[tag]){
        if(typeof name!=='string'||!/^[-\w\u4e00-\u9fff .]+\.png$/i.test(name)||name!==path.basename(name))throw new Error('图片必须是素材文件夹内的 PNG 文件名。');
        const src=fs.realpathSync(path.join(root,name));if(path.dirname(src).toLowerCase()!==root.toLowerCase())throw new Error('图片必须位于素材文件夹内。');
        bytes+=fs.statSync(src).size;if(bytes>32*1024*1024||files.length>=64)throw new Error('素材包最多 64 帧、32 MB。');
        const img=nativeImage.createFromPath(src);const size=img.getSize();if(img.isEmpty()||size.width>2048||size.height>2048)throw new Error('图片无效或大于 2048 × 2048。');
        const filename=`frame-${files.length}.png`;files.push({src,filename});pack.states[tag].push(`desket-asset://pack/${id}/${filename}`);
      }
    }
    fs.mkdirSync(dest,{recursive:true});for(const f of files)fs.copyFileSync(f.src,path.join(dest,f.filename));
    S.save(path.join(dataDir,'pack.json'),pack);customPack=pack;setSettings({mode:'custom'});return {ok:true,name:pack.name};
  }catch(e){return {error:e.message||'素材包导入失败。'};}
}
function tick(){
  const cursor=screen.getCursorScreenPoint();  toolbarUI.tick(cursor);
  const interactionEnded=desktopInteraction.tick(Date.now());
  if(desktopUnavailable()&&cancelDesktopInteraction())broadcast();
  if(interactionEnded)broadcast();
  const now=Date.now(),dt=Math.min(100,now-lastTick)/1000;lastTick=now;
  if(quitting||!pet||pet.isDestroyed()||!pet.isVisible()||suspended)return;
  if(resizeAnimation){const r=resizeAnimation,t=Math.min(1,(now-r.start)/180),ease=1-Math.pow(1-t,3),b={};for(const k of ['x','y','width','height'])b[k]=Math.round(r.from[k]+(r.to[k]-r.from[k])*ease);setAnchoredBounds(b);mover.reset(pet.getBounds().x);if(t>=1){resizeAnimation=null;remember();persist();}return;}
  if(drag){
    if(drag.native){
      if(now-drag.time>45000)endDrag(true);
      else if(drag.active&&!nativePeekBounds&&worldRole){
        worldRole.seatPreview();
        publishMotion(dragMotion(drag,pet.getBounds()));
      }
      return;
    }
    if(drag.awaitingShape&&now>drag.shapeDeadline){endDrag(true);return;}
    if(drag.finishAfterShape)return;
    if(!drag.system&&now-drag.time>45000){endDrag();return;}
    updateDrag(drag.system?null:screen.getCursorScreenPoint(),now);
    if(ignored){pet.setIgnoreMouseEvents(false);ignored=false;}return;
  }
  if(edgePeek){
    if(S.sleeping(state)||!roleInteraction.enabled){recoverEdgePeek();return;}
    advancePeek(now);if(!edgePeek)return;const b=pet.getBounds(),hover=!toolbarUI.hovered&&G.hitTest(cursor,b,hit,edgePeek.view(b));
    const pass=state.settings.clickThrough||state.settings.focusMode||!hover;if(ignored!==pass){pet.setIgnoreMouseEvents(pass,{forward:true});ignored=pass;}trackToolbar(cursor,hover);return;
  }
  if(nativePeekBounds){
    if(S.sleeping(state)||!roleInteraction.enabled){recoverEdgePeek();return;}
    const b=nativePeek?.visible||pet.getBounds(),hover=!toolbarUI.hovered&&cursor.x>=b.x&&cursor.x<b.x+b.width&&cursor.y>=b.y&&cursor.y<b.y+b.height;
    trackToolbar(cursor,hover);return;
  }
  let b=pet.getBounds();
  // Recover stale/off-screen coordinates, including a DPI resize after drop.
  const safe=place(b);if(safe.x!==b.x||safe.y!==b.y){movePet(safe.x,safe.y);b=pet.getBounds();mover.reset(b.x);}
  const overFloat=toolbarUI.hovered||[mini,speechWindow].some(w=>{if(!w||w.isDestroyed()||!w.isVisible())return false;const r=w.getBounds();return cursor.x>=r.x&&cursor.x<r.x+r.width&&cursor.y>=r.y&&cursor.y<r.y+r.height;});
  const hover=!overFloat&&G.hitTest(cursor,b,hit,desktopHitTransform(b,now));
  const pass=state.settings.clickThrough||state.settings.focusMode||!hover&&!manualDragTest;
  if(ignored!==pass){pet.setIgnoreMouseEvents(pass,{forward:true});ignored=pass;}
  trackToolbar(cursor,hover);
  const heldPose=poseHold.get(now);
  const paused=!!worldRole?.busy()||!!desktopInteraction.active||replyInteraction.exclusive()||!!heldPose||hover||overFloat||toolbarUI.tracking||speechHovered||toolbarUI.menuOpen||composerWanted||state.settings.focusMode||state.settings.clickThrough||state.settings.lockPosition||[panel,sceneWindow,mini,longChat,roleInteraction.bathWindow].some(w=>w&&!w.isDestroyed()&&w.isVisible())||S.sleeping(state);
  const free=state.settings.behaviorMode==='free';const phase=behavior.step(now,{free,paused,tired:roleCare.enabled&&state.energy<(state.settings.careMode==='light'?40:25)});
  if(Math.abs(mover.x-b.x)>2)mover.reset(b.x);
  const range=G.roamRange(b,areaFor(b),state.settings.activityArea,roamAnchor??b.x,G.silhouette(hit,b));
  const m=mover.step(dt,{moving:phase==='walk'&&!paused,min:range.min,max:range.max,now});direction=m.direction;
  const x=Math.round(m.x);if(x!==b.x)movePet(x,b.y);
  const pose=orientation.choose(now,{free:free&&!heldPose,phase:behavior.phase,phaseId:behavior.phaseId,pose:heldPose||state.settings.pose,outfit:state.settings.outfit,sleeping:S.sleeping(state),walking:m.walking,speaking:speechWanted||!!chatController,available:art.poses});
  const result=motionView({walking:m.walking,direction:worldVisual?.direction??direction,speed:m.speed,pose:worldVisual?.pose||pose,dragging:false,phase:m.turning?'turn':m.walking?'walk':dialogueComposition.seated(pose)?'sit':'idle',edge:worldEdge(),worldAction:worldVisual?.action||null});
  publishMotion(result);
}
function mainLoop(){if(quitting)return;const started=performance.now();tick();const interval=!pet||!pet.isVisible()||suspended?250:drag?.system||drag?.native?32:drag?8:16;loopTimer=setTimeout(mainLoop,Math.max(1,interval-(performance.now()-started)));loopTimer.unref();}
function proactiveTick(){
  const blocked=state.settings.focusMode||S.sleeping(state)||!pet?.isVisible()||suspended||chatController||composerWanted||speechWanted||[panel,sceneWindow,mini,longChat,roleInteraction.bathWindow].some(w=>w&&!w.isDestroyed()&&w.isVisible());
  const proactiveState=companion?.store.data.proactive;const result=companion?.proactiveService()&&(['generating','sending','queued'].includes(proactiveState?.task?.status)||Date.now()-(proactiveState?.lastDelivery||0)<1800000)?null:roleRoutine.proactive({now:Date.now(),lastInteraction,state:{...state,careEnabled:roleCare.enabled},blocked,dialogue:Dialogue});
  if(result){speak(result);persist();}
}
function wire(){
  handle('toolbar:command',(e,command)=>{if(e.sender!==toolbarWindow?.webContents)return {error:'请从徽章菜单操作'};if(typeof command!=='string'||!['toggle','collapse'].includes(command))return {error:'徽章菜单操作无效'};return toolbarUI.command(command);});
  handle('toolbar:file-search',async e=>{
    if(e.sender!==toolbarWindow?.webContents||e.senderFrame!==e.sender.mainFrame||!toolbarWindow.isVisible()||!toolbarUI.expanded||quitting||suspended||state.settings.focusMode||state.settings.clickThrough)return {error:'请从桌宠徽章菜单打开查找文件'};
    const anchor=toolbarWindow.getBounds();toolbarUI.collapse();
    await fileSearch.open(anchor);return {ok:true};
  });
  handle('worldbook:run',require('./worldbook-controller.cjs').create({store:worldbook,dialog,getPanel:()=>panel,documents:app.getPath('documents'),characterName:characterPack.manifest.name,text:nativeUi}));
  handle('data:run',async(e,command,input={})=>{
    if(e.sender!==panel?.webContents)return {error:'请在偏好设置中管理资料'};
    const Backup=require('./data-backup.cjs'),groups=Array.isArray(input.groups)?input.groups.filter(x=>['state','companion','library','art','journal','worldbook'].includes(x)):[];
    try{
      if(command==='inventory')return Backup.inventory(dataDir);
      if(chatController||touchGenerator?.current||companion?.jobs.size)throw Error('请等待当前聊天或后台生成完成后再备份、恢复');
      if(command==='export'){
        if(!groups.length)throw Error('请至少勾选一个资料分组');
        // Refuse a stale snapshot of selected data. Diagnostics are deliberately
        // outside character backups and must not block an unrelated export.
        await saveBoundary.backup(groups);
        const chosen=await dialog.showSaveDialog(panel,{title:nativeUi(($) => $['native-export-name-data'],{name:roleName()}),defaultPath:path.join(app.getPath('documents'),characterPack.manifest.name+'资料-'+new Date().toISOString().slice(0,10)+'.bunji-backup'),filters:[{name:nativeUi(($) => $['native-companion-data-backup']),extensions:['bunji-backup']}]});
        if(chosen.canceled)return {cancelled:true};if(path.resolve(chosen.filePath).startsWith(path.resolve(dataDir)+path.sep))throw Error('请选择桌宠资料目录以外的位置保存备份');
        fs.writeFileSync(chosen.filePath,Backup.create(dataDir,groups,{characterId:characterPack.manifest.characterId}));return {ok:true};
      }
      if(command==='preview'){
        restorePreview=null;const chosen=await dialog.showOpenDialog(panel,{title:nativeUi(($) => $['native-choose-backup-name'],{name:roleName()}),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-companion-data-backup']),extensions:['bunji-backup']}]});
        if(chosen.canceled)return {cancelled:true};if(fs.statSync(chosen.filePaths[0]).size>128*1024*1024)throw Error('备份文件过大');
        const archive=Backup.inspect(fs.readFileSync(chosen.filePaths[0]));Backup.assertCharacter(archive,characterPack.manifest.characterId);restorePreview={token:crypto.randomUUID(),archive};return {...Backup.preview(dataDir,archive),token:restorePreview.token};
      }
      if(command==='restore'){if(!restorePreview||input.token!==restorePreview.token)throw Error('请先选择备份并查看恢复预览');Backup.assertCharacter(restorePreview.archive,characterPack.manifest.characterId);const result=Backup.stage(dataDir,restorePreview.archive,groups);restorePreview=null;return result;}
      throw Error('未知资料操作');
    }catch(error){return {error:error.message};}
  });
  listen('reminder:shown',(e,id)=>{
    const receipt=reminderReceipts.get(id),owner=receipt?.owner==='desktop'?speechWindow:receipt?.owner;
    if(owner&&!owner.isDestroyed()&&owner.isVisible()&&e.sender===owner.webContents)receipt.finish('presented');
  });
  listen('reminder:deferred',(e,id)=>{const receipt=reminderReceipts.get(id);if(receipt?.owner&&receipt.owner!=='desktop'&&!receipt.owner.isDestroyed()&&e.sender===receipt.owner.webContents)receipt.finish('deferred');});
  let aboutInfo;
  handle('app:about',e=>{
    if(e.sender!==panel?.webContents)throw Error('仅可在手记面板查看关于信息。');
    try{return aboutInfo||=require('./about.cjs').info({version:app.getVersion()});}catch{return {error:'版本与组件声明暂时无法读取，请重试。'};}
  });
  handle('model-log:run',(e,command,input)=>{
    if(e.sender!==panel?.webContents)throw Error('仅可在手记面板查看模型日志。');
    try{
      if(command==='view')return modelLogs.view();
      if(command==='price')return modelLogs.setPrice(input);
      if(command==='level')return modelLogs.setLevel(input);
      if(command==='clear')return modelLogs.clear();
      if(command==='copy'){clipboard.writeText(modelLogs.export(input));return {ok:true};}
      return {error:'未知日志操作'};
    }catch(error){return {error:error.message};}
  });
  const archive=ArchiveBridge.createArchive({pack:characterPack,canon:Canon,shell,projection:platformContent?()=>require('./character-archive.cjs').createProjection({library:characterLibrary,content:platformContent,characterId:characterPack.manifest.characterId,version:settingsVersion}):undefined});
  handle('character:archive-read',ArchiveBridge.panelOnly(()=>panel,archive.read));
  handle('character:archive-open',ArchiveBridge.panelOnly(()=>panel,archive.open));
  handle('state:get',e=>{if(e.sender===toolbarWindow?.webContents){toolbarUI.key=undefined;toolbarUI.publish();}return snapshot();});handle('pet:action',(_e,action)=>doAction(action));
  listen('pet:silent-reaction-receipt',(e,token)=>{if(fromPet(e)&&worldSilentWaiter?.token===token)worldSilentWaiter.finish('presented');});
  listen('pet:rendered',(e,frame)=>{if(frame?.edgeEmerge){if(fromPet(e)&&edgePeek?.pending&&frame.edgeEmerge===edgePeek.hideToken){edgePeek.confirmHide(Date.now());applyPeek();}return;}if(platformHosted&&!lifecycle?.signal.aborted&&e.sender===pet?.webContents){if(worldRole&&!worldRole.reconcile()){readyReject(Error('屏幕空间不足，角色未能就位'));return;}clearTimeout(readyTimeout);readyResolve();}});
  handle('character:pack',()=>characterPack.summary());
  handle('panel:appearance',event=>[panel?.webContents,longChat?.webContents,mini?.webContents].includes(event.sender)?(platformHost?.appearance?.()||'light'):null);
  handle('character:panel-theme',event=>{
    if(![panel?.webContents,longChat?.webContents,mini?.webContents].includes(event.sender)||event.senderFrame!==event.sender.mainFrame)return null;
    const {resolvePanelTheme}=require('./platform/ui-theme.cjs');
    const {characterId,presentation}=characterPack.manifest;
    return resolvePanelTheme(characterPack,()=>{
      const groupId=platformContent?.groupFor(characterId,presentation)||presentation.collectionId;
      return groupId ? characterLibrary.collectionTheme?.(groupId) : null;
    },()=>{
      const pack=settingsVersion ? characterLibrary.resolve(characterId,settingsVersion) : characterPack;
      return require('./platform/ui-theme.cjs').load(pack).theme;
    });
  });
  handle('character:resource',(_e,name)=>{
    if(name==='appearanceCapabilities')return {pack:characterPack.summary(),data:characterState.capabilities?.view((activeAppearance()||ensureDesktopAppearance()).settings,appearanceSnapshot().appearanceEdits)||null};
    if(!['appearance','layerCatalog'].includes(name))throw Error('Unknown renderer character resource');
    const data=name==='appearance'?{...characterPack.read(name),authoredActions:characterPack.authoredActions(),bathPresentation:characterState.capabilities?.bath(),characterRules:{appearance:characterPack.read('appearanceRules'),interactions:characterPack.read('interactionRules')}}:characterPack.catalog();
    if(name==='appearance'&&platformContent){
      data.scenes=structuredClone(data.scenes);
      for(const [scene,reference] of Object.entries(managedConfig.view.meta.content?.scenes||{})){try{const asset=platformContent.choice(characterPack.manifest.characterId,reference);if(asset?.kind==='image'&&data.scenes[scene])data.scenes[scene]={...data.scenes[scene],file:asset.url};}catch{}}
      try{data.sceneMusic=platformContent.choice(characterPack.manifest.characterId,managedConfig.view.meta.content?.music||null)?.url||null;}catch{data.sceneMusic=null;}
    }
    return {pack:characterPack.summary(),data};
  });
  handle('character:library',async(e,command,input={})=>{
    if(e.sender!==panel?.webContents)return {error:'请从偏好设置管理角色资源。'};
    try{
      if(command==='view')return {...characterLibrary.view(),loadedId:characterPack.manifest.characterId,loadedVersion:characterPack.manifest.packageVersion};
      if(command==='preview'){
        if(persistentSmoke){const root=input.folder||process.argv.find(a=>a.startsWith('--character-import-root='))?.slice(24);if(root)return characterLibrary.preview(root);}
        const picked=await dialog.showOpenDialog(panel,{title:nativeUi(($) => $['native-choose-complete-character-asset-extension-folder']),properties:['openDirectory']});
        return picked.canceled?{cancelled:true}:characterLibrary.preview(picked.filePaths[0]);
      }
      if(command==='install')return characterLibrary.install(input.token);
      if(command==='select'||command==='restart'||command==='extension'){
        if(!true)return {cancelled:true};
        if(command==='select')characterLibrary.resolve(input.characterId,input.version);
        remember();persist();if(saveError)throw Error(saveError);await journal?.flush();if(journal?.error)throw Error(journal.error);
        if(command==='select')characterLibrary.select(input.characterId,input.version);
        if(command==='extension')characterLibrary.enable(input.packageId,input.enabled);
        if(smoke)return {ok:true,restartRequired:true};
        switchingCharacter=true;await require('./platform/update-client.cjs').relaunch(app);return {ok:true,restarting:true};
      }
      return {error:'未知角色资源操作。'};
    }catch(error){return {error:error.message};}
  });
  handle('ui:confirm',(e,message)=>{
    const owner=BrowserWindow.fromWebContents(e.sender);
    if(!owner||![panel,longChat].includes(owner)||typeof message!=='string'||!message.trim()||message.length>1000)return false;
    const locale=interfaceLocale(),tr=key=>require('./platform/language.cjs').nativeText(locale,key),name=characterPack.display?.(locale)?.name||characterPack.manifest.name;
    return confirmDialog(owner,{title:name+' · '+tr(($) => $['native-confirm-title']),message,buttons:[tr(($) => $['native-confirm-no']),tr(($) => $['native-confirm-yes'])]});
  });
  handle('pet:part',(_e,part)=>openScene(part));
  handle('pet:touch',(_e,part)=>touchPart(part));
  listen('mini:open',()=>openMini());listen('mini:close',()=>closeMini());
  listen('long-chat:open',e=>{
    if(e.sender===mini?.webContents){
      if(!composerWanted||!mini.isVisible()||quitting||suspended||state.settings.focusMode||state.settings.clickThrough)return;
      closeMini();
    }
    openLongChat();
  });
  listen('long-chat:close',()=>longChat?.hide());
  handle('long-chat:session',e=>{if(e.sender!==longChat?.webContents)throw new Error('无效窗口');return {rows:ensureChatSession(),revision:chatRevision,sessions:ensureSessionStore().list()};});
  handle('session:list',()=>ensureSessionStore().list());
  handle('session:create',(_e,input={})=>{chatEpoch++;chatController?.abort();const store=ensureSessionStore(),created=store.create(input);chatSession=[];state.history=[];chatRevision++;persist();broadcast();return {active:created,list:store.list()};});
  handle('session:switch',(_e,id)=>{chatEpoch++;chatController?.abort();const store=ensureSessionStore(),active=store.switchTo(id);chatSession=store.readMessages(active.id);state.history=store.historyForContext(active.id,12);chatRevision++;persist();broadcast();return {active,list:store.list(),rows:chatSession,revision:chatRevision};});
  handle('session:update',(_e,input={})=>{const store=ensureSessionStore(),updated=store.update(input.id,input.patch||input);broadcast();return {active:updated,list:store.list()};});
  handle('session:delete',(_e,id)=>{chatEpoch++;chatController?.abort();const store=ensureSessionStore(),list=store.remove(id);const active=store.active();chatSession=store.readMessages(active.id);state.history=store.historyForContext(active.id,12);chatRevision++;persist();broadcast();return {active,list,rows:chatSession,revision:chatRevision};});
  handle('home:refresh',()=>{refreshHome();broadcast();return homeCard;});
  handle('bath:next',(e,id)=>{if(e.sender!==roleInteraction.bathWindow?.webContents)throw new Error('无效窗口');return advanceBath(id);});
  listen('bath:close',e=>{if(e.sender===roleInteraction.bathWindow?.webContents)roleInteraction.bathWindow.close();});
  listen('composer:draft',(e,value)=>{if(e.sender!==mini?.webContents)return;if(typeof value==='string')composerDraft=value.slice(0,2000);else if(value&&typeof value.dialogue==='string'&&typeof value.action==='string'){composerDraft=value.dialogue.slice(0,2000);composerActionDraft=value.action.slice(0,2000);}});
  listen('composer:ready',e=>{if(e.sender===mini?.webContents){mini.__ready=true;revealMini();}});
  listen('composer:size',(e,size)=>{if(e.sender===mini?.webContents&&Number.isFinite(size?.height)){composerHeight=Math.max(48,Math.min(300,Math.ceil(size.height)));positionFloats();}});
  listen('speech:size',(e,size)=>{if(e.sender===speechWindow?.webContents&&Number.isFinite(size?.height)){const h=Math.max(57,Math.min(240,Math.ceil(size.height)));if(h!==speechHeight){speechHeight=h;positionFloats();}}});
  listen('speech:ready',e=>{if(e.sender===speechWindow?.webContents)readySpeech(speechWindow,{state:snapshot(),line:lastSpeech,wanted:speechWanted,sendState,setRenderActivity});});
  listen('speech:hover',(e,value)=>{if(e.sender===speechWindow?.webContents)speechHovered=speechWanted&&value===true;});
  listen('toolbar:show',(e,value)=>{const fromToolbar=e.sender===toolbarWindow?.webContents;if(fromToolbar)toolbarHovered=value===true;if(fromPet(e)||fromToolbar){if(!fromToolbar&&!value&&toolbarHovered)return;showToolbar(value===true,value!==true);}});
  listen('speech:close',(e,id)=>{if(replyInteraction.exclusive())return;if(speechWanted&&lastSpeech&&e.sender===speechWindow?.webContents&&id===lastSpeech.id){discardLineAppearance(lastSpeech);cancelDesktopInteraction();speechWindow.__progress={...speechWindow.__progress,id,ended:true};speechWanted=false;speechHovered=false;if(replyInteraction.finish('desktop',id))broadcast();if(pet&&!pet.isDestroyed())pet.webContents.send('speech:page',{id,version:lastSpeech.playbackVersion||1,seq:Number.MAX_SAFE_INTEGER,elapsed:speechWindow.__progress.elapsed||0,offset:speechWindow.__progress.offset||0,phase:'close',speaking:false});syncFloats();}});
  listen('desktop:frame',(e,frame)=>{
    const progress=speechWindow?.__progress;
    if(!fromPet(e)||desktopUnavailable()||!speechWindow?.isVisible()||!speechWanted||progress?.id!==lastSpeech?.id||!progress.offset||progress.ended||frame?.id!==lastSpeech?.id||frame.version!==(lastSpeech.playbackVersion||1)||!Object.hasOwn(Mood.rules,frame.emotion))return;
    const event=desktopInteraction.frame(frame,Date.now());
    if(event){mover.reset(pet.getBounds().x);publishDesktopInteraction(event);broadcast();}
  });
  listen('desktop:cancel',(e,frame)=>{const current=desktopInteraction.pending||desktopInteraction.active;if(fromPet(e)&&current&&frame?.id===current.id&&frame.version===current.version){cancelDesktopInteraction();broadcast();}});
  listen('speech:page',(e,page)=>{
    if(!speechWanted||!lastSpeech||e.sender!==speechWindow?.webContents||page?.id!==lastSpeech.id||page.version!==(lastSpeech.playbackVersion||1)||!Number.isInteger(page.seq)||!Number.isFinite(page.elapsed)||page.elapsed<0||page.elapsed>86400000||!Number.isInteger(page.offset)||page.offset<0||page.offset>(lastSpeech.spokenText||lastSpeech.text).length||!['prepare','play','pause','resume','complete','end','close'].includes(page.phase))return;
    if(replyInteraction.exclusive()&&['end','close'].includes(page.phase)&&page.offset!==(lastSpeech.spokenText??lastSpeech.text).length)return;
    const prior=speechWindow.__progress;
    if(prior?.id===page.id&&(prior.ended||page.seq<=prior.seq||page.offset<prior.offset||page.elapsed<prior.elapsed))return;
    const packet={id:page.id,version:page.version,seq:page.seq,elapsed:page.elapsed,offset:page.offset,phase:page.phase,speaking:page.speaking===true};
    speechWindow.__progress={...packet,ended:['end','close'].includes(page.phase)};
    const worldReceipt=worldSpeechReceipts.get(page.id);
    if(worldReceipt){if(page.phase==='end'&&page.offset===(lastSpeech.spokenText||lastSpeech.text).length)worldReceipt.finish('presented');else if(page.phase==='close')worldReceipt.finish('cancelled');}
    if(['end','close'].includes(page.phase))cancelDesktopInteraction();
    orientation.attend(Date.now(),packet.speaking?1000:0);
    if(pet&&!pet.isDestroyed())pet.webContents.send('speech:page',packet);
    if(replyInteraction.progress('desktop',packet))broadcast();
  });
  listen('pet:anchors',(e,a)=>{if(!fromPet(e)||!a?.head||!a?.toolbar||!a?.frame)return;const valid=r=>['x','y','width','height'].every(k=>Number.isFinite(r[k])&&Math.abs(r[k])<20000)&&r.width>=0&&r.height>=0;if(!valid(a.head)||!valid(a.toolbar)||!Number.isFinite(a.frame.width)||!Number.isFinite(a.frame.height)||a.frame.width<=0||a.frame.height<=0)return;if(a.points&&(!Object.keys(a.points).every(k=>Object.hasOwn(require('./anchors.js').names,k))||!Object.values(a.points).every(p=>Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<20000&&Math.abs(p.y)<20000)))return;const previous=settledAuthorFoot;uiAnchors=a;
    const key=a.selection&&JSON.stringify([a.selection.pose,a.selection.outfit,a.selection.substate]);
    if(a.settled&&key){
      const foot=authorPoints().feet;
      if(foot&&previous&&previous.key!==key&&!drag&&!edgePeek&&!worldVisual&&!headSeatVisual&&!resizeAnimation){const b=pet.getBounds(),next=place({...b,x:b.x+previous.point.x-foot.x,y:b.y+previous.point.y-foot.y});movePet(next.x,next.y);}
      settledAuthorFoot=foot?{key,point:authorPoints().feet}:null;
    }
    settleSeatPose();positionFloats();});
  listen('pet:notice',(e,text)=>{if(fromPet(e)&&typeof text==='string')notify(text.slice(0,1000));});
  handle('journal:list',async(_e,query)=>{try{return await journal.list(query&&typeof query==='object'?query:{});}catch{return {items:[],cursor:null,revision:journal.revision,error:'手记暂时无法读取，请稍后重试。'};}});
  const libraryHandle=(name,fn)=>handle(name,(e,input)=>{if(e.sender!==panel?.webContents)throw new Error('仅可在设置面板管理台词库。');try{touchGenerator.rollover();return fn(input);}catch(error){return {error:error.message||'台词库操作失败。'};}});
  libraryHandle('library:list',query=>touchLibrary.list(query&&typeof query==='object'?query:{}));
  libraryHandle('library:settings',input=>{touchLibrary.settings(input);if(!input.enabled)cancelTouchLibrary();scheduleTouchLibrary();broadcast();return {ok:true};});
  libraryHandle('library:review',input=>{touchLibrary.review(input?.ids,input?.action);broadcast();return {ok:true};});
  libraryHandle('library:local-get',input=>touchLibrary.localBank(input?.comboId,input?.part,state));
  libraryHandle('library:local-save',input=>{const combo=TouchCache.catalog.find(row=>row.id===input?.comboId);if(combo?.restricted&&!state.settings.adultMode)throw new Error('请先开启成人素材。');touchLibrary.saveLocal(input);broadcast();return {ok:true};});
  libraryHandle('library:edit',input=>{touchLibrary.edit(input);broadcast();return {ok:true};});
  libraryHandle('library:generate',()=>{if(suspended)return {error:'系统暂停时不能生成候选。'};if(!state.ai.baseUrl||!state.ai.model)return {error:'请先保存接口地址和模型。'};if(!touchLibrary.data.settings.enabled)return {error:'请先启用并保存每日生成设置。'};touchGenerator.run(touchSetup(),Date.now(),{retryFailed:true}).catch(()=>broadcast());broadcast();return {ok:true};});
  handle('clipboard:write',(_e,text)=>{if(typeof text!=='string'||text.length>40000)return {error:'内容过长。'};clipboard.writeText(text);return {ok:true};});
  listen('pet:hide',()=>hidePet());handle('appearance:normal',()=>normalAppearance());
  listen('scene:close',()=>{if(sceneWindow&&!sceneWindow.isDestroyed())sceneWindow.close();});
  listen('reply:playback-end',(e,id)=>{if(sceneWindow&&e.sender===sceneWindow.webContents&&typeof id==='string'&&replyInteraction.finish(sceneWindow,id))broadcast();});
  handle('appearance:read-through',async e=>{
    const window=sceneWindow||pet,session=activeAppearance();
    if(!sceneWindow&&lastSpeech?.source==='chat'&&speechWindow&&!speechWindow.isDestroyed())speechWindow.webContents.send('speech:read-through');
    if(!session||!session.pending.size&&e.sender!==sceneWindow?.webContents||!window?.isVisible()||window.isMinimized()||suspended)return {ok:true};
    if(![sceneWindow?.webContents,pet?.webContents,mini?.webContents,longChat?.webContents,panel?.webContents].includes(e.sender))return {error:'当前界面不可发送聊天。'};
    const token=crypto.randomUUID();
    return new Promise(resolve=>{
      const timer=setTimeout(()=>{appearanceFlushes.delete(token);resolve({error:'上一条外观尚未准备完成，请稍后重试。'});},4000);
      appearanceFlushes.set(token,{sender:window.webContents,finish:()=>{clearTimeout(timer);appearanceFlushes.delete(token);resolve({ok:true});}});
      window.webContents.send('appearance:flush',token);
    });
  });
  listen('appearance:flushed',(e,token)=>{const pending=appearanceFlushes.get(token);if(pending?.sender===e.sender)pending.finish();});
  listen('appearance:task-result',(e,result)=>{const pending=appearanceTasks.get(result?.token);if(pending?.sender===e.sender)pending.finish(result.ok);});
  handle('speech:gate',async(e,input)=>{
    if(e.sender!==speechWindow?.webContents||!speechWanted||!lastSpeech||input?.id!==lastSpeech.id)return false;
    const line=lastSpeech,events=line.appearanceEvents||line.appearanceEvent?.events||(line.appearanceEvent?[line.appearanceEvent]:[]);
    if(!Number.isInteger(input.offset)||input.offset<0||input.offset>(line.spokenText||line.text).length)return false;
    const due=events.filter(event=>event.offset<=input.offset&&!(line.appearanceDone||[]).includes(event.id));
    if(!due.length)return true;
    if(due.some(event=>!desktopSession?.pending.has(event.id)))return false;
    const ok=await appearanceTask(pet,'advance',{line,offset:input.offset});
    return ok&&lastSpeech===line&&speechWanted&&due.every(event=>line.appearanceDone?.includes(event.id));
  });
  handle('appearance:manual',async(e,input)=>{
    if(!input||typeof input!=='object')return {error:'参数无效。'};
    const session=e.sender===sceneWindow?.webContents||e.sender===panel?.webContents&&sceneWindow?sceneSession:!sceneWindow&&(e.sender===pet?.webContents||e.sender===panel?.webContents)?ensureDesktopAppearance():null;
    if(!session)return {error:'当前界面不可修改角色表现。'};
    const before=session.view();
    const patch={};
    for(const key of ['outfit','pose','outfitSubstates','location','headwear','helmet','waist','shoes'])if(Object.hasOwn(input,key))patch[key]=input[key];
    if(['full','shirtless'].includes(input.wear))patch.wear=input.wear;
    if(['all','body','outfit','pose','location'].includes(input.unlock))patch.unlock=input.unlock;
    if(['body','outfit','pose','location'].includes(input.lock))patch.lock=input.lock;
    if(typeof input.pause==='boolean')patch.pause=input.pause;
    if(input.resetBody===true)patch.resetBody=true;
    if(typeof input.sceneAutoBody==='boolean'){
      session.invalidate();
      state.settings=S.validateSettings({sceneAutoBody:input.sceneAutoBody},state.settings);persist();
    }
    if(patch.outfit&&patch.outfit!==session.settings.outfit&&characterPack.read('appearanceRules')?.transitions)return playManualAppearance(session,patch);
    if(session.manual(patch,appearanceSnapshot().appearanceEdits)===false){broadcast();return {error:require('./appearance-outcome.cjs').notice(session.lastPreparation)||'当前身体状态没有兼容的穿着搭配，已保持原貌。'};}
    if(session.surface==='desktop'&&['outfit','wear','pose','outfitSubstates','headwear','helmet','waist','shoes','resetBody','pause'].some(k=>Object.hasOwn(patch,k))){state.settings=S.validateSettings({...patch,...session.settings,outfitSubstates:{[session.settings.outfit]:{[session.settings.pose]:session.baseline()}}},state.settings);persist();}broadcast();manualAppearanceReply(before,session.view(),patch);return {ok:true};
  });
  handle('appearance:discard',(e,input)=>{
    const session=e.sender===sceneWindow?.webContents?sceneSession:e.sender===pet?.webContents?desktopSession:null;
    if(session&&input?.sessionId===session.id){session.pending.delete(input.id);logger.note('appearance-validation',{status:'asset-unavailable',id:input.id,surface:session.surface});}
    return {ok:true};
  });
  handle('appearance:status',(e,input)=>{
    const session=e.sender===sceneWindow?.webContents?sceneSession:e.sender===pet?.webContents?desktopSession:null;
    return session&&input?.sessionId===session.id?session.result(input.id,input.revision):{ok:false};
  });
  handle('appearance:commit',(e,input)=>{
    const session=sceneSession&&e.sender===sceneWindow?.webContents?sceneSession:!sceneWindow&&e.sender===pet?.webContents?desktopSession:null;
    const window=session?.surface==='scene'?sceneWindow:pet;
    if(!session||input?.sessionId!==session.id||!window?.isVisible()||window.isMinimized()||suspended||drag?.active)return {ok:false};
    const event=session.pending.get(input.id),edits=appearanceSnapshot().appearanceEdits;
    if(!companion.store.data.routes.presentation.enabled&&!event?.local){session.pending.clear();return {ok:false};}
    if(!event||!event.manual&&(S.sleeping(state)||roleInteraction.bathSession)||event.revision!==input.revision||!session.validateEvent(event,edits)||session.surface==='desktop'&&!event.manual&&(!speechWanted||lastSpeech?.id!==event.replyId))return {ok:false};
    cancelDesktopInteraction();
    const ok=session.commit(input.id,input.revision);
    if(ok){
      if(session.surface==='desktop'&&lastSpeech?.id===event.replyId)(lastSpeech.appearanceDone||=[]).push(event.id);
      logger.note('appearance-validation',{status:'applied',id:event.id,surface:session.surface,body:session.body,outfit:session.settings.outfit,pose:session.settings.pose,changed:event.changed,local:!!event.local,substate:event.substate?.name||null,opening:event.substate?.traits?.opening||null});
      if(session.surface==='desktop'){
        state.settings=S.validateSettings({...event.manualPatch,outfit:session.settings.outfit,mode:session.settings.mode,...(event.manual?{pose:session.settings.pose,headwear:session.settings.headwear,helmet:session.settings.helmet,waist:session.settings.waist,shoes:session.settings.shoes}:{}),outfitSubstates:{[session.settings.outfit]:{[session.settings.pose]:session.baseline()}}},state.settings);persist();
      }
      broadcast();
    }
    return {ok};
  });
  handle('settings:save',(_e,patch)=>setSettings(patch));  if(globalThis[Symbol.for('desket.electron')])listen('pet:native-resized',(e,height)=>{
    if(!fromPet(e)||!Number.isInteger(height)||height<220||height>600)return;
    state.settings=S.validateSettings({height},state.settings);
    mover.reset(pet.getBounds().x);remember();persist();broadcast();
  });
  handle('character:save',(_e,patch)=>{if(platformSettings&&Object.keys(patch||{}).some(k=>k!=='story'))return {error:'请从平台角色设置修改关系与相处偏好。'};roleDialogue.invalidate();if(!patch||typeof patch!=='object')return snapshot();cancelTouchLibrary();for(const k of Object.keys(state.character))if(typeof patch[k]==='string')state.character[k]=patch[k].trim().slice(0,600);if(patch.story&&typeof patch.story==='object'){const story=Canon.companionStory(patch.story);if(JSON.stringify(story)!==JSON.stringify(state.story)){state.story=story;chatEpoch++;chatController?.abort();state.history=[];sceneSession?.invalidate();desktopSession?.invalidate();sceneContext=sceneSession?{part:'crown',text:'',scene:sceneSession.location}:null;}}scheduleTouchLibrary();persist();broadcast();return snapshot();});
  listen('panel:open',(_e,tab)=>openPanel(tab));
  listen('pet:menu',event=>{    if(toolbarUI.menuOpen||replyInteraction.exclusive()||!pet||pet.isDestroyed())return;    const owner=event.sender===toolbarWindow?.webContents&&toolbarWindow.isVisible()?toolbarWindow:pet;    const menu=Menu.buildFromTemplate(desktopMenu());    const finish=()=>{toolbarUI.menuOpen=false;toolbarUI.collapse();};    toolbarUI.menuOpen=true;    try{menu.popup({window:owner,callback:finish});}    catch(error){finish();throw error;}  });
  listen('drag:start',function startDrag(e,input){
    if(!fromPet(e)||replyInteraction.exclusive()||state.settings.focusMode||state.settings.clickThrough||drag)return;
    if(!worldRole?.view().seat)worldRole?.interrupt?.('用户拖动角色');
    if(resizeAnimation){setAnchoredBounds(resizeAnimation.to);resizeAnimation=null;}
    const bounds=pet.getBounds(),p=input?.client;
    // Use the original pointer-down coordinates, not a later IPC-time sample.
    const cursor=p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&p.x>=0&&p.x<=bounds.width&&p.y>=0&&p.y<=bounds.height?{x:bounds.x+p.x,y:bounds.y+p.y}:screen.getCursorScreenPoint();
    cancelDesktopInteraction();
    drag={cursor,bounds,visible:G.silhouette(hit,bounds),pose:S.sleeping(state)?currentPose():Object.hasOwn(dialogueComposition.poseNames,input?.pose)?compatiblePose(input.pose):state.settings.pose,distance:0,active:false,native:input?.native===true,time:Date.now(),gripShift:authorPoints(bounds).grip?{x:cursor.x-authorPoints(bounds).grip.x,y:cursor.y-authorPoints(bounds).grip.y}:null};
    drag.edge=new EdgeInteraction(drag.pose,cursor);drag.revision=0;
    if(edgePeek)edgePeek.grab(cursor,Date.now());
    lastInteraction=Date.now();pet.setIgnoreMouseEvents(false);ignored=false;windowMover?.begin();clearTimeout(loopTimer);loopTimer=setTimeout(mainLoop,0);
  });
  listen('drag:native-active',e=>{
    if(!fromPet(e)||!drag?.native||drag.active)return;
    worldRole?.interrupt?.('用户拖动角色');
    drag.active=true;
    dismissChatForDrag();
    publishMotion(dragMotion(drag,pet.getBounds()));
  });
  listen('drag:native-move',e=>{
    if(fromPet(e)&&drag?.native)drag.time=Date.now();
  });
  listen('drag:native-handoff',e=>{
    if(!fromPet(e)||!drag?.native)return;
    drag.native=false;
    drag.time=Date.now();
    updateDrag(screen.getCursorScreenPoint(),drag.time);
  });
  handle('drag:end',(_e,input)=>{
    if(drag?.native&&Number.isFinite(input?.distance))drag.distance=Math.max(drag.distance,input.distance);
    if(drag?.native&&input?.edgeEvent)drag.edge.event=input.edgeEvent;    return endDrag(!!input?.cancel&&!drag?.system);
  });  listen('drag:native-pose',(e,pose)=>{    if(!fromPet(e)||!drag?.native||!canEdgePose(pose))return;    drag.pose=pose;drag.edge.changed=true;publishMotion(dragMotion(drag,pet.getBounds()));  });  listen('drag:native-peek',(e,bounds)=>{    if(!fromPet(e))return;    nativePeekBounds=bounds&&Number.isFinite((bounds.restore||bounds).X)?{x:(bounds.restore||bounds).X,y:(bounds.restore||bounds).Y,width:(bounds.restore||bounds).Width,height:(bounds.restore||bounds).Height}:null;nativePeek=nativePeekBounds?{restore:nativePeekBounds,visible:bounds?.visible&&Number.isFinite(bounds.visible.X)?{x:bounds.visible.X,y:bounds.visible.Y,width:bounds.visible.Width,height:bounds.visible.Height}:null,side:bounds?.side||''}:null;remember();persist();syncFloats();if(!nativePeekBounds&&composerWanted&&mini&&!mini.isDestroyed())revealMini();  });
  listen('pet:hit',(e,h)=>{
    if(!fromPet(e)||!h||!Number.isInteger(h.width)||!Number.isInteger(h.height)||h.width<1||h.height<1||h.width*h.height>200000||h.mask?.length!==h.width*h.height)return;
    const rect=r=>r&&['x','y','width','height'].every(k=>Number.isFinite(r[k]))&&r.width>=0&&r.height>=0;
    if(!rect(h.canvas)||!h.frame||!['width','height'].every(k=>Number.isFinite(h.frame[k])&&h.frame[k]>0&&h.frame[k]<10000)||!Array.isArray(h.regions)||h.regions.length>10||!h.regions.every(rect))return;
    if((drag?.awaitingShape||h.poseRevision>0)&&h.poseRevision!==drag?.revision)return;
    hit={...h,mask:Uint8Array.from(h.mask)};
    settleSeatPose();
    if(worldRole&&!edgePeek&&!headSeatVisual&&!drag?.awaitingShape&&!worldRole.reconcile()){notify(nativeUi(($) => $['native-notice-body-space']));pet.hide();}
    if(drag?.awaitingShape&&h.poseRevision===drag.revision){
      const d=drag;
      if(h.pose!==d.pose||h.outfit!==state.settings.outfit){d.pose=d.previousPose;d.edge.pose=d.pose;d.edge.event=d.previousEvent;d.edge.changed=d.previousChanged;d.awaitingShape=false;d.bounds=pet.getBounds();d.cursor=screen.getCursorScreenPoint();d.edge.liftY=d.cursor.y;publishMotion(dragMotion(d,d.bounds));if(d.finishAfterShape)endDrag();return;}
      d.visible=G.silhouette(hit,pet.getBounds());
      const b=pet.getBounds(),next=G.clampVisible({...b,x:d.center-d.visible.x-d.visible.width/2,y:d.foot-d.visible.y-d.visible.height},areaFor(b),d.visible);
      movePet(next.x,next.y);d.bounds=next;d.cursor=screen.getCursorScreenPoint();d.lastCursor=d.cursor;d.lastTarget=next;d.awaitingShape=false;publishMotion(dragMotion(d,next));if(d.finishAfterShape)endDrag();
    }
  });
  for(const [channel,run] of [['ai:models',AIProbe.listModels],['ai:test',AIProbe.testConnection],['ai:vision-test',AIProbe.testVision]])handle(channel,async(e,input)=>{
    if(e.sender!==panel?.webContents)return {error:'请在接口设置面板中操作。'};
    const controller=new AbortController(),sender=e.sender;
    aiProbes.get(sender.id)?.abort();aiProbes.set(sender.id,controller);
    const cancel=()=>controller.abort();sender.once('destroyed',cancel);
    try{
      const prepared=AIProbe.prepare(input,state.ai,key),result=await roleDialogue.probe(signal=>run({...prepared,logger,signal:AbortSignal.any([signal,controller.signal])}));
      if(controller.signal.aborted)throw Error('已取消接口检查。');
      const target=VisionConfig.identity({...prepared,baseUrl:result.baseUrl},prepared.key),visionTargetUnchanged=target===VisionConfig.identity(prepared,prepared.key);
      if(channel==='ai:vision-test'){visionProof={id:crypto.randomUUID(),target};return {ok:true,...result,visionTargetUnchanged,visionProof:visionProof.id};}
      return {ok:true,...result,visionTargetUnchanged};
    }
    catch(error){return {error:error.message||'接口检查失败，请稍后重试。'};}
    finally{sender.removeListener('destroyed',cancel);if(aiProbes.get(sender.id)===controller)aiProbes.delete(sender.id);}
  });
  listen('ai:cancel',e=>aiProbes.get(e.sender.id)?.abort());
  handle('companion:run',async(e,command,input)=>{
    if(clearingChat&&command!=='view')return {error:'正在清理聊天记录，请稍候。'};
    if(e.sender!==panel?.webContents&&!(e.sender===longChat?.webContents&&command==='memory:remember'))return {error:'请在偏好设置中操作。'};
    if(command==='memory:remember'&&e.sender===longChat?.webContents&&!chatSession?.some(r=>r.role==='user'&&r.id===input?.sourceId&&r.text===input?.text))return {error:'仅可记住所选用户消息。'};
    if(platformHosted&&['route:save','image:save'].includes(command))return {error:'请在“设置 → 链接”保存全局 API 配置，旧角色 API 入口已撤销。'};
    if(command==='bot:media')try{return await sendBotMedia();}catch(error){return {error:error.message};}
    if(platformHosted&&['qq:save','qq:disable','bot:save','bot:disable'].includes(command))return {error:'请在平台角色设置管理机器人连接。'};
    try{return await companion.command(command,input);}catch(error){return {error:error.message||'陪伴操作失败'};}
  });
  handle('prompt:rules',(e,role)=>{
    if(e.sender!==panel?.webContents)return {error:'请在接口设置面板中操作。'};
    try{return {rules:promptRules.describe(role,{config:companion.store.data.routes[role],labels:expressionNames().data,appearance:state.settings.sceneAutoBody!==false})};}catch(error){return {error:error.message};}
  });
  handle('platform:open-management',(e,target={})=>{
    if(!platformHosted||!windows().some(w=>w&&!w.isDestroyed()&&w.webContents===e.sender))return {error:'请从角色窗口打开管理页面'};
    const page=['home','library','settings','role','graph','archive'].includes(target.page)?target.page:'role';
    platformHost.navigate({page,characterId:characterPack.manifest.characterId,version:settingsVersion,section:target.section||'character'});return {ok:true};
  });
  handle('ai:save',(e,input)=>{
    if(platformHosted)return {error:'请在“设置 → 链接”保存全局聊天 API，旧角色 API 入口已撤销。'};
    if(e.sender!==panel?.webContents)return {error:'请在接口设置面板中操作。'};
    if(!roleDialogue.enabled)return {error:'角色对话插件已停用'};
    if(!input||typeof input!=='object')return {error:'设置无效。'};
    let next={...state.ai};
    if(input.prompt!==undefined)try{next.prompt=ModelPrompts.validate(input.prompt);}catch(error){return {error:error.message};}
    if(input.maxOutputTokens!==undefined)try{next.maxOutputTokens=AI.outputLimit(input.maxOutputTokens);}catch(error){return {error:error.message};}
    for(const k of ['baseUrl','model','persona','notes'])if(typeof input[k]==='string')next[k]=input[k].trim().slice(0,k==='persona'?3000:k==='notes'?1200:500);
    try{if(next.baseUrl){AI.endpoint(next.baseUrl);ModelRoutes.serviceURL(next.baseUrl);}if(key&&!input.apiKey?.trim()&&!input.clearKey&&next.baseUrl&&ModelRoutes.serviceURL(next.baseUrl).origin!==ModelRoutes.serviceURL(state.ai.baseUrl).origin)throw new Error('服务域名已更换，请重新输入密钥或清除旧密钥');}catch(e){return {error:e.message};}
    try{next=VisionConfig.save(next,state.ai,input,input.clearKey?'':input.apiKey?.trim().slice(0,4000)||key,visionProof);}catch(e){return {error:e.message};}
    if(typeof input.apiKey==='string'&&input.apiKey.trim()){
      const nextKey=input.apiKey.trim().slice(0,4000);
      if(/[\r\n]/.test(nextKey))return {error:'密钥格式无效。'};
      try{if(safeStorage.isEncryptionAvailable()){fs.mkdirSync(dataDir,{recursive:true});fs.writeFileSync(path.join(globalDir,'credential.bin'),safeStorage.encryptString(nextKey));keyPersisted=true;}else{keyPersisted=false;fs.rmSync(path.join(globalDir,'credential.bin'),{force:true});}key=nextKey;}catch{return {error:'密钥保存失败，原有配置未变更。'};}
    }
    if(input.clearKey===true){key='';keyPersisted=false;fs.rmSync(path.join(globalDir,'credential.bin'),{force:true});}
    if(activeChatChannel==='qq'&&(next.visionTarget!==state.ai.visionTarget||next.vision!==state.ai.vision))chatController?.abort();
    roleDialogue.invalidate();cancelTouchLibrary();state.ai=next;visionProof=null;scheduleTouchLibrary();persist();broadcast();return {ok:true,sessionOnly:!!key&&!keyPersisted};
  });
  handle('scene:backdrop',(event,selection)=>{
    if(event.sender!==sceneWindow?.webContents||!sceneRestore)throw Error('请在自由情景窗口选择背景');
    const catalog=require('./scenario-backdrops.cjs'),roles=[characterPack.manifest.characterId];
    if(selection===undefined)return catalog.list(roles);
    if(chatController)throw Error('请等待当前回复结束');
    if(selection===null){sceneRestore.backdrop=null;return null;}
    const backdrop=catalog.get(selection,roles),image=catalog.image(selection,roles);
    sceneRestore.backdrop=backdrop;
    return {...backdrop,image};
  });
  handle('chat:send',(e,text)=>sendChat(text,e.sender===sceneWindow?.webContents?{scene:{...sceneContext,backdrop:sceneRestore?.backdrop},sceneWindow}:{}));
  listen('chat:cancel',()=>{if(replyInteraction.exclusive())return;chatController?.abort();replyInteraction.clear();sceneSession?.invalidate();desktopSession?.invalidate();broadcast();});
  handle('chat:clear',()=>{chatEpoch++;chatController?.abort();replyInteraction.clear();sceneSession?.invalidate();desktopSession?.invalidate();chatClearRevision++;state.history=[];persist();broadcast();return {ok:true};});
  handle('chat:delete-history',async e=>{
    if(e.sender!==panel?.webContents)return {error:'仅可在对话记录面板清理聊天。'};
    if(clearingChat)return {error:'正在清理，请稍候。'};
    const approved=await confirmDialog(panel,{type:'warning',title:nativeUi(($) => $['native-clear-chat-history']),message:nativeUi(($) => $['native-clear-chat-confirm']),detail:nativeUi(($) => $['native-clear-chat-detail']),buttons:[nativeUi(($) => $['native-cancel']),nativeUi(($) => $['native-clear-chat-history'])]});
    if(!approved)return {cancelled:true};
    if(clearingChat)return {error:'正在清理，请稍候。'};
    clearingChat=true;const qqPaused=companion.qq?.paused;if(companion.qq)companion.qq.paused=true;
    chatEpoch++;chatController?.abort();sceneSession?.invalidate();desktopSession?.invalidate();companion.cancel('proactive');replyInteraction.clear();
    try{
      companion.clearPendingChat();modelLogs.clear();if(modelLogs.error)throw Error(modelLogs.error);state.history=[];chatSession=[];chatPending=null;chatRevision++;chatClearRevision++;
      if(lastSpeech?.source==='chat'){pet?.webContents.send('speech:page',{...lastSpeech,phase:'complete',page:0,offset:0});lastSpeech=null;speechWanted=false;speechHovered=false;}
      S.save(stateFile,state);saveError='';broadcast();
      const result=await journal.clearKind('chat');await scrubBackups(stateFile,companion.store.file);
      if(panel&&!panel.isDestroyed())panel.webContents.send('journal:update',{revision:journal.revision,reset:true});
      return {ok:true,...result};
    }catch(error){return {error:'清理未全部完成，请检查文件权限和磁盘空间后重试。'+String(error.message).slice(0,180)};}
    finally{clearingChat=false;if(companion.qq){companion.qq.paused=qqPaused;companion.qq.wake();}broadcast();}
  });
  handle('pack:import',()=>importPack());
}
async function touchApiSmoke(check){
  const saved={settings:{...state.settings},ai:{...state.ai},sleepOverride:state.sleepOverride,recentTouch:state.recentTouch};
  const savedLibrary=touchLibrary,savedGenerator=touchGenerator,history=JSON.stringify(state.history);
  const requests=[];let status=200,clock=Date.now();
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const server=require('node:http').createServer((req,res)=>{
    let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
      const payload=JSON.parse(body);requests.push(payload);
      const targets=JSON.parse(payload.messages.at(-1).content.match(/生成清单：([^\n]+)/)[1]);
      const capturedStatus=status;
      const partsData=targets.map(({part,count})=>({part,lines:Array.from({length:count},(_,i)=>({text:['每日候选 A ','每日候选 B ','每日特别 '][i%3]+part,category:i===2?'special':'normal',suitable:i!==0}))}));
      setTimeout(()=>{if(res.destroyed)return;res.statusCode=capturedStatus;res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({parts:partsData})}}]}));},120);
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try{
    state.recentTouch=null;state.interactions.feed=0;state.energy=84;state.hunger=76;state.sleepOverride={value:false,until:Date.now()+60000};
    setSettings({pose:'standing',behaviorMode:'fixed',outfit:'work',headwear:'helmet',autoSleep:false});
    state.ai={...state.ai,baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'library-smoke'};
    touchLibrary=new TouchCache.TouchLibrary(path.join(dataDir,'touch-library-probe-'+Date.now()+'.json'));
    touchGenerator=new TouchCache.LibraryGenerator(touchLibrary,AI.reply,broadcast,()=>clock);
    panel.webContents.send('panel:tab','library');
    const local=openScene('head');await wait(240);
    check('uncached touch is immediate and never requests the provider',!local.touchReplyPending&&local.source!=='touch-api'&&requests.length===0&&!snapshot().touchReplyPending);
    const setup=touchSetup();await journal.flush();let beforeGeneration=journal.revision;
    const configured=await panel.webContents.executeJavaScript(`window.desket.librarySettings({enabled:true,combos:[{id:'standing:work:helmet',counts:{crown:3,tail:3}}]})`);
    check('panel can save selected combination and per-part daily quantities',configured.ok);
    await panel.webContents.executeJavaScript("document.querySelector('#library-manager').open=true;document.querySelector('#library-manager').scrollIntoView()");await wait(100);
    await panel.webContents.executeJavaScript('window.desket.libraryGenerate()');
    const sceneBeforeGeneration=sceneContext.text,duringGeneration=touchPart('chin');await journal.flush();beforeGeneration=journal.revision;
    if(touchGenerator.current)await touchGenerator.current.promise;await wait(160);
    check('daily generation creates drafts only without desktop speech, journal or context changes',requests.length===1&&snapshot().touchLibrary.drafts===6&&snapshot().touchLibrary.normal===4&&journal.revision===beforeGeneration&&sceneContext.text===(duringGeneration.touchReplyPending?sceneBeforeGeneration:duringGeneration.text)&&!lastSpeech&&!speechWanted);
    check('library batches send cohabiting relationship context but no formal chat history',requests.every(body=>body.messages.length===2&&body.max_tokens===2048&&body.messages.at(-1).content.includes('同居中')));
    state.recentTouch=null;let unapproved;{const random=Math.random;try{Math.random=()=>.5;unapproved=touchPart('crown');}finally{Math.random=random;}}check('unretained candidates play immediately without network',unapproved.source==='touch-api'&&requests.length===1);
    fs.writeFileSync(path.join(QA,'touch-library-drafts.png'),(await panel.webContents.capturePage()).toPNG());
    const normalIds=touchLibrary.data.drafts.filter(row=>row.category==='normal').map(row=>row.id),specialIds=touchLibrary.data.drafts.filter(row=>row.category==='special').map(row=>row.id);
    check('retention allowed only from panel, not desktop IPC',await pet.webContents.executeJavaScript('window.desket.libraryList().then(()=>false,()=>true)'));
    await panel.webContents.executeJavaScript(`document.querySelectorAll('#library-rows input').forEach(input=>{if(${JSON.stringify(normalIds)}.includes(input.value))input.click()});document.querySelector('[data-library-action=normal]').click()`);await wait(140);
    await panel.webContents.executeJavaScript(`document.querySelectorAll('#library-rows input').forEach(input=>{if(${JSON.stringify(specialIds)}.includes(input.value))input.click()});document.querySelector('[data-library-action=special]').click()`);await wait(140);
    check('player can retain model-unsuitable candidates and choose one-shot classification',snapshot().touchLibrary.drafts===0&&snapshot().touchLibrary.normal===4&&snapshot().touchLibrary.special===2&&touchLibrary.data.retained.some(row=>row.suitable===false));
    state.recentTouch=null;const count=requests.length,result=touchPart('crown');await wait(100);
    check('cached touch updates only the scene immediately without fetching',result.source==='touch-api'&&!lastSpeech&&!speechWanted&&sceneContext.text===result.text&&requests.length===count);
    fs.writeFileSync(path.join(QA,'touch-library-response.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    const random=Math.random;let special,repeat;
    try{Math.random=()=>0;special=touchPart('tail');repeat=touchPart('tail');}finally{Math.random=random;}
    check('special line is spoken once while reusable lines remain available',special.libraryCategory==='special'&&repeat.libraryCategory==='normal'&&repeat.text!==special.text);
    const loaded=new TouchCache.TouchLibrary(touchLibrary.file),restarted=new TouchCache.LibraryGenerator(loaded,AI.reply,()=>{},()=>clock);
    await restarted.run(setup);
    check('restart reuses disk cache and remembers consumed special lines without regeneration',requests.length===count&&loaded.pick(setup.context,'tail',()=>0).category==='normal');
    await journal.flush();const entries=(await journal.list({kind:'interaction'})).items.filter(row=>row.context?.source==='touch-api');
    check('library selections journal category and ID but never create affection or alter chat history',entries.some(row=>row.context.libraryCategory==='special'&&row.context.libraryId===special.libraryId)&&entries.filter(row=>row.text===special.text).length===1&&!Object.hasOwn(state,'affection')&&JSON.stringify(state.history)===history);
    state.recentTouch={part:'crown',count:2,time:Date.now()};const reminder=touchPart('crown');
    state.sleepOverride={value:true,until:Date.now()+60000};const sleepy=touchPart('ears');
    check('repeat and sleep overrides take priority over generated cache',reminder.touchOverride==='repeat'&&sleepy.touchOverride==='sleep'&&reminder.source!=='touch-api'&&sleepy.source!=='touch-api'&&requests.length===count);
    state.sleepOverride={value:false,until:Date.now()+60000};state.recentTouch=null;
    const missed=touchPart('ears');
    check('uncached part uses local reply and touch still never fetches',missed.source!=='touch-api'&&requests.length===count);
    await touchGenerator.run(touchSetup());
    check('repeated touches never generate again within the daily plan',sceneContext.text===missed.text&&requests.length===count);
    await panel.webContents.executeJavaScript("document.querySelector('#library-view').value='retained';document.querySelector('#library-view').dispatchEvent(new Event('change'))");await wait(120);
    check('review list shows retained original text safely',await panel.webContents.executeJavaScript("document.querySelectorAll('.library-entry').length===6 && document.querySelector('#library-rows').textContent.includes('已触发')"));
    fs.writeFileSync(path.join(QA,'touch-library-retained.png'),(await panel.webContents.capturePage()).toPNG());
    const size=panel.getBounds();panel.setSize(760,610);await wait(100);
    check('library manager has no horizontal overflow at minimum window size',await panel.webContents.executeJavaScript('document.documentElement.scrollWidth<=innerWidth'));
    fs.writeFileSync(path.join(QA,'touch-library-small.png'),(await panel.webContents.capturePage()).toPNG());panel.setSize(size.width,size.height);
    await panel.webContents.executeJavaScript("document.querySelector('.library-config').open=true;const input=document.querySelector('.library-counts input[aria-label*=头顶]');input.value='4';input.dispatchEvent(new Event('change'));input.scrollIntoView({block:'center'})");broadcast();await wait(120);
    check('daily quantity edits survive unrelated state broadcasts',await panel.webContents.executeJavaScript("document.querySelector('.library-counts input[aria-label*=头顶]').value==='4' && document.querySelector('#library-estimate').textContent.includes('有未保存修改')"));
    fs.writeFileSync(path.join(QA,'touch-library-settings.png'),(await panel.webContents.capturePage()).toPNG());
    await panel.webContents.executeJavaScript("document.querySelector('#library-save').click()");await wait(120);
    check('changing quantities through UI never reruns completed daily batches',requests.length===count&&touchLibrary.data.settings.combos[0].counts.crown===4);
    clock+=86400000;status=401;await touchGenerator.run(touchSetup());const failedCount=requests.length;
    const fallback=touchPart('nose');await touchGenerator.run(touchSetup());
    check('next-day generation failure pauses, retains approved lines and never retries on touch',fallback.source!=='touch-api'&&!!touchGenerator.error&&requests.length===failedCount&&touchLibrary.data.retained.length===6&&!snapshot().touchReplyPending);
    check('library file never persists API keys or formal chat history',!fs.readFileSync(touchLibrary.file,'utf8').includes('PRIVATE_HISTORY_SENTINEL')&&!Object.hasOwn(JSON.parse(fs.readFileSync(touchLibrary.file,'utf8')),'history'));
    sceneWindow.close();await wait(80);
  }finally{
    cancelTouchLibrary();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
    Object.assign(state,saved);touchLibrary=savedLibrary;touchGenerator=savedGenerator;persist();broadcast();
  }
}
async function dragProfile(){
  const report={variants:[],errors:[]};
  try{
    await new Promise(r=>setTimeout(r,900));
    const area=screen.getPrimaryDisplay().workArea;setSettings({behaviorMode:'fixed',autoSleep:false});
    const size=G.sizeFor(state.settings.height,area),origin={x:area.x+Math.round((area.width-size.width)/2),y:area.y+180};suspended=true;
    report.nativeAvailable=windowMover.available;
    for(const mode of ['bounds','position','native']){
      pet.setBounds({...size,...origin});await new Promise(r=>setTimeout(r,120));
      await pet.webContents.executeJavaScript("window.__profileResize=0;window.__profileSizes=[];window.onresize=()=>{window.__profileResize++;window.__profileSizes.push([innerWidth,innerHeight])};true");
      const before=pet.getBounds(),physicalBefore=windowMover.physicalBounds();let resizes=0,moves=0;const onResize=()=>resizes++,onMove=()=>moves++;pet.on('resize',onResize);pet.on('move',onMove);if(mode==='native')windowMover.begin();
      const t0=performance.now();const times=[];
      for(let i=0;i<90;i++){
        const t=performance.now(),x=Math.round(origin.x+Math.sin(i/12)*110),y=Math.round(origin.y+Math.cos(i/12)*35);
        if(mode==='bounds')pet.setBounds({...size,x,y});else if(mode==='position')pet.setPosition(x,y,false);else movePet(x,y);
        times.push(performance.now()-t);await new Promise(r=>setTimeout(r,8));
      }
      pet.removeListener('resize',onResize);pet.removeListener('move',onMove);const after=pet.getBounds();times.sort((a,b)=>a-b);
      windowMover.end();const renderer=await pet.webContents.executeJavaScript('({resizes:window.__profileResize,sizes:[...new Set(window.__profileSizes.map(x=>x.join("x")))]})');report.variants.push({mode,moves,resizes,renderer,totalMs:performance.now()-t0,callP50Ms:times[45],callP95Ms:times[85],before,after,physicalBefore,physicalAfter:windowMover.physicalBounds()});
    }
    report.ok=true;
  }catch(e){report.errors.push(e.stack);report.ok=false;}
  fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'drag-profile.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
}
async function dragSmoke(check,report,pose){
  const originalCursor=screen.getCursorScreenPoint,originalUpdate=updateDrag,originalSend=pet.webContents.send,originalSystemDrag=windowMover.startSystemDrag;
  const intervals=[];let hits=0,messages=0,previous=0,started=0;
  const onHit=()=>hits++;
  try{
    // Synthetic renderer input has no OS mouse capture; exercise the fallback separately.
    windowMover.startSystemDrag=()=>false;
    const area=screen.getPrimaryDisplay().workArea;movePet(area.x+Math.round(area.width/3),area.y+160);mover.reset(pet.getBounds().x);
    if(pose==='sitting'){setSettings({pose:'standing',behaviorMode:'free'});behavior.phase='sit';behavior.until=Date.now()+60000;}else setSettings({pose:'standing',behaviorMode:'fixed'});
    await new Promise(r=>setTimeout(r,500));
    const grab=await pet.webContents.executeJavaScript("(()=>{const c=document.querySelector('#pet'),r=c.getBoundingClientRect(),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let y=c.height*.4|0;y<c.height*.7;y+=2)for(let x=c.width*.4|0;x<c.width*.6;x+=2)if(d[(y*c.width+x)*4+3]>200)return {x:Math.round(r.x+x/c.width*r.width),y:Math.round(r.y+y/c.height*r.height)}})()");
    const before=pet.getBounds(),physicalBefore=windowMover.physicalBounds(),cursor={x:before.x+grab.x,y:before.y+grab.y};
    screen.getCursorScreenPoint=()=>{const p=started?Math.min(1,(performance.now()-started)/750):0;return {x:cursor.x+Math.round(p*150),y:cursor.y+Math.round(p*24)};};
    updateDrag=(...args)=>{const t=performance.now();if(started){if(previous)intervals.push(t-previous);previous=t;}return originalUpdate(...args);};
    pet.webContents.send=function(channel,...args){if(channel==='pet:motion'&&started)messages++;return originalSend.call(this,channel,...args);};
    pet.webContents.sendInputEvent({type:'mouseDown',...grab,button:'left',clickCount:1});await new Promise(r=>setTimeout(r,60));check(pose+' drag captures pointer',!!drag);
    const floatState={speech:speechWanted,composer:composerWanted,draft:composerDraft,page:speechWindow?await speechWindow.webContents.executeJavaScript('window.__speechState()?.page'):null};
    started=performance.now();ipcMain.on('pet:hit',onHit);await new Promise(r=>setTimeout(r,810));
    check(pose+' drag hides attached message and input windows',!speechWindow?.isVisible()&&!mini?.isVisible());
    check(pose+' drag preserves visible pose and suppresses alpha IPC',drag?.active&&drag.pose===pose&&hits===0);const hitsDuringDrag=hits;
    pet.webContents.sendInputEvent({type:'mouseUp',...grab,button:'left',clickCount:1});await new Promise(r=>setTimeout(r,100));
    const after=pet.getBounds(),physicalAfter=windowMover.physicalBounds();
    check(pose+' drop catches final cursor and releases timing',!drag&&!windowMover.timing&&Math.abs(after.x-before.x-150)<=2&&Math.abs(after.y-before.y-24)<=2);
    check(pose+' drag keeps physical dimensions stable',physicalBefore.width===physicalAfter.width&&physicalBefore.height===physicalAfter.height);
    check(pose+' drop dismisses old reply and preserves the input draft',composerDraft===floatState.draft&&!composerWanted&&!speechWanted&&!lastSpeech&&!mini?.isVisible());
    check(pose+' drag sends only state changes',messages<=5&&intervals.length>=15);
    intervals.sort((a,b)=>a-b);(report.drag??=[]).push({pose,samples:intervals.length,p50Ms:intervals[Math.floor(intervals.length*.5)],p95Ms:intervals[Math.floor(intervals.length*.95)],motionMessages:messages,alphaMessagesWhileDragging:hitsDuringDrag,physicalBefore,physicalAfter});
  }finally{ipcMain.removeListener('pet:hit',onHit);screen.getCursorScreenPoint=originalCursor;updateDrag=originalUpdate;pet.webContents.send=originalSend;if(drag)endDrag();windowMover.startSystemDrag=originalSystemDrag;windowMover.end();setSettings({behaviorMode:'fixed',pose:'standing'});}
}
async function multimonitorSmokeTest(){
  const report={checks:[],errors:[],displays:displays.map(d=>({id:d.id,scale:d.scaleFactor,bounds:d.bounds})),drops:[]};
  const originalCursor=screen.getCursorScreenPoint,wait=ms=>new Promise(r=>setTimeout(r,ms));let cursor={x:0,y:0};
  const check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw Error(name);};
  const inside=(b,a)=>{const v=G.silhouette(hit,b);return b.x+v.x>=a.x-3&&b.y+v.y>=a.y-3&&b.x+v.x+v.width<=a.x+a.width+3&&b.y+v.y+v.height<=a.y+a.height+3;};
  try{
    await wait(800);screen.getCursorScreenPoint=()=>({...cursor});
    setSettings({displayId:'auto',behaviorMode:'fixed',pose:'standing',autoSleep:false,proactive:false});
    speechWanted=false;composerWanted=false;toolbarWanted=false;syncFloats();lastEdgeSpeech=Infinity;
    const event={sender:pet.webContents,senderFrame:pet.webContents.mainFrame};
    for(const height of [220,600]){
      setSettings({height});await wait(300);
      for(const d of [...displays,...displays.slice().reverse()]){
        const start=pet.getBounds(),grab={x:start.width/2,y:start.height/2};
        cursor={x:start.x+grab.x,y:start.y+grab.y};ipcMain.emit('drag:start',event,{pose:'standing',client:grab});
        const target={x:d.workArea.x+(d.workArea.width-start.width)/2,y:d.workArea.y+100};
        for(let step=1;step<=12;step++){
          cursor={x:start.x+grab.x+(target.x-start.x)*step/12,y:start.y+grab.y+(target.y-start.y)*step/12};
          updateDrag(cursor);await wait(20);
        }
        endDrag();await wait(200);
        const b=pet.getBounds();report.drops.push({height,display:d.id,bounds:b,physical:windowMover.physicalBounds()});
        check('drop reaches display '+d.id+' at height '+height,G.displayForBounds(displays,b)?.id===d.id);
        check('visible silhouette stays inside destination',inside(b,d.workArea));
        check('renderer remains drawn after crossing DPI',await pet.webContents.executeJavaScript("window.__petReady&&(()=>{const c=document.querySelector('#pet');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>20)})()"));
        check('drop releases drag and native timer',!drag&&!windowMover.timing);
      }
    }
    pet.setBounds({...pet.getBounds(),x:displays[0].bounds.x,y:Math.max(...displays.map(d=>d.bounds.y+d.bounds.height))+1000});
    await wait(250);const b=pet.getBounds();check('idle loop recovers off-screen coordinates',inside(b,areaFor(b)));
    check('renderer console clean',smokeConsoleErrors.length===0);
  }catch(error){report.errors.push(error.stack);}
  finally{if(drag)endDrag(true);screen.getCursorScreenPoint=originalCursor;}
  report.ok=!report.errors.length;fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'multimonitor-smoke-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
}
async function dragPerformanceSmokeTest(){
  const report={checks:[],errors:[]};
  const check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw new Error(name);};
  try{
    await new Promise(r=>setTimeout(r,900));
    await dragSmoke(check,report,'standing');await dragSmoke(check,report,'sitting');
    await fastDragSmoke(check);check('no renderer errors',smokeConsoleErrors.length===0);
  }catch(error){report.errors.push(error.stack);}
  report.ok=report.errors.length===0;
  fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'drag-smoothness-report.json'),JSON.stringify(report,null,2));
  quitting=true;app.exit(report.ok?0:1);
}
async function manualDragProbe(){
  pet.setTitle(Product.DISPLAY_NAME+' · 拖动验证');
  await pet.webContents.executeJavaScript("window.__pointerProbe=[];for(const type of ['pointerdown','pointerup','pointercancel'])document.addEventListener(type,e=>{window.__pointerProbe.push({type,x:e.clientX,y:e.clientY,target:e.target.id});window.__pointerProbe=window.__pointerProbe.slice(-12)},true);const b=document.createElement('button');b.id='qa-drag';b.textContent='拖动验证';b.style.cssText='position:fixed;left:150px;top:5px;z-index:9999;width:110px;height:45px;background:#ffb83f;color:#111';b.onpointerdown=()=>window.desket.dragStart({pose:'standing'});b.onpointerup=()=>window.desket.dragEnd();document.body.append(b)");
  setInterval(async()=>{if(!pet||pet.isDestroyed())return;fs.mkdirSync(QA,{recursive:true});const renderer=await pet.webContents.executeJavaScript('({ready:window.__petReady,events:window.__pointerProbe,dragging:document.body.classList.contains("dragging")})');fs.writeFileSync(path.join(QA,'manual-start.json'),JSON.stringify({visible:pet.isVisible(),bounds:pet.getBounds(),visibleBox:G.silhouette(hit,pet.getBounds()),canvas:hit?.canvas,drag:drag?{system:drag.system,active:drag.active,distance:drag.distance}:null,sessions:windowMover.systemSessions,renderer}));},1000).unref();
}
async function fastDragSmoke(check){
  const originalCursor=screen.getCursorScreenPoint,originalSystemDrag=windowMover.startSystemDrag;
  try{
    await new Promise(r=>setTimeout(r,450));
    const grab=await pet.webContents.executeJavaScript("(()=>{const c=document.querySelector('#pet'),r=c.getBoundingClientRect(),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let y=c.height*.4|0;y<c.height*.6;y+=2)for(let x=c.width*.45|0;x<c.width*.55;x+=2)if(d[(y*c.width+x)*4+3]>200)return {x:Math.round(r.x+x/c.width*r.width),y:Math.round(r.y+y/c.height*r.height)}})()");
    const before=pet.getBounds();windowMover.startSystemDrag=()=>false;
    // The mouse has already moved by the time pointer-down IPC is serviced.
    screen.getCursorScreenPoint=()=>({x:before.x+grab.x+120,y:before.y+grab.y+35});
    pet.webContents.sendInputEvent({type:'mouseDown',...grab,button:'left',clickCount:1});
    await new Promise(r=>setTimeout(r,60));
    pet.webContents.sendInputEvent({type:'mouseUp',...grab,button:'left',clickCount:1});await new Promise(r=>setTimeout(r,120));
    const after=pet.getBounds();check('fast drag retains pointer-down origin despite delayed IPC',Math.abs(after.x-before.x-120)<=2&&Math.abs(after.y-before.y-35)<=2);
    check('fast drag releases capture without opening scene',!drag&&!windowMover.timing&&!sceneWindow&&await pet.webContents.executeJavaScript("!document.body.classList.contains('dragging')"));
  }finally{screen.getCursorScreenPoint=originalCursor;windowMover.startSystemDrag=originalSystemDrag;if(drag)endDrag(true);}
}
async function canonSmokeTest(){
  const report={checks:[],errors:smokeConsoleErrors};let server;
  const check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw new Error(name);};
  const wait=async fn=>{for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,50));}throw new Error('Timed out waiting for canon UI');};
  try{
    openPanel('settings');await wait(()=>panel?.webContents.executeJavaScript('window.__panelReady===true'));
    state.history=[{role:'user',content:'旧上下文'},{role:'assistant',content:'旧回复'}];
    const archived=(await journal.list()).items.length;
    await panel.webContents.executeJavaScript("document.querySelector('[data-tab=bunji]').click();window.DesktopArchivePanel.show('settings');document.querySelector('#character-editor').open=true;document.querySelector('#story-groups').value='Message_18_5_10, not-a-group';document.querySelector('#story-drunk').checked=true;document.querySelector('#character-form').requestSubmit()");
    await wait(()=>state.story.unlockedGroups.includes('Message_18_5_10'));
    check('story form saves normalized original context',state.story.unlockedGroups.join(',')==='Message_18_5_10,Message_35_3_0'&&state.story.relationshipBranch==='vow'&&state.story.drunk);
    check('story change clears recent context without deleting journal',state.history.length===0&&(await journal.list()).items.length===archived);
    await panel.webContents.executeJavaScript("document.querySelector('#story-groups').scrollIntoView({block:'center'})");await new Promise(r=>setTimeout(r,120));
    fs.writeFileSync(path.join(QA,'canon-story-settings.png'),(await panel.webContents.capturePage()).toPNG());
    let calls=0,status=200,answer='我是示例角色B。';
    server=require('node:http').createServer((req,res)=>{let text='';req.on('data',chunk=>text+=chunk);req.on('end',()=>{calls++;const body=JSON.parse(text),prompt=body.messages[0].content;check('request carries bounded canon and confirmed story',prompt.length<12000&&prompt.includes('Message_18_5_10')&&prompt.includes('原作检索证据'));res.statusCode=status;res.end(JSON.stringify({choices:[{message:{content:answer}}]}));});});
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const saved=await panel.webContents.executeJavaScript(`window.desket.saveAI({baseUrl:'http://127.0.0.1:${server.address().port}/v1',model:'canon-smoke',apiKey:'canon-local-test-key'})`);check('loopback provider configured',saved.ok);
    const result=await panel.webContents.executeJavaScript("window.desket.chat('今天吃什么？')");
    check('wrong identity is corrected once and traceably displayed',result.ok&&result.canon.status==='fallback'&&result.canon.reason==='wrong-identity'&&lastSpeech.text===result.text&&result.text.includes('示例角色')&&!result.text.includes('我是示例角色B')&&calls===1);
    status=503;const historyLength=state.history.length;
    const failure=await panel.webContents.executeJavaScript("window.desket.chat('再说一次')");
    check('provider failure keeps actual error and local fallback without committing a successful turn',failure.fallback&&failure.error.includes('503')&&lastSpeech.source==='local-fallback'&&state.history.length===historyLength&&calls===2);
    startBath();await wait(()=>roleInteraction.bathWindow?.webContents.executeJavaScript('window.__bathReady===true'));
    check('bath displays the common checked dialogue',await roleInteraction.bathWindow.webContents.executeJavaScript(`document.querySelector('#line').textContent===${JSON.stringify(roleInteraction.bathSession.dialogue.text)}`)&&!!roleInteraction.bathSession.dialogue.canon);
    for(let step=1;step<4;step++)advanceBath(roleInteraction.bathSession.id);
    check('bath steps keep common provenance',roleInteraction.bathSession.completed&&roleInteraction.bathSession.dialogue.canon.sourceIds.length>0);
    await journal.flush();const records=await journal.list();
    check('journal keeps fallback reason and source IDs',records.items.some(row=>row.context?.canonReason==='provider-error')&&records.items.some(row=>row.context?.canonSourceIds));
    check('canon settings render without console errors',report.errors.length===0);report.ok=true;
  }catch(error){report.ok=false;report.errors.push(error.stack);}
  server?.closeAllConnections();server?.close();await journal?.flush();fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'canon-smoke-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
}
async function outfitSmokeTest(){
  const report={checks:[],errors:smokeConsoleErrors};
  const check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw Error(name);};
  try{
    check('startup uses work clothing',state.settings.outfit==='work');
    openPanel('settings');
    for(let i=0;i<100;i++){
      if(panel&&!panel.isDestroyed()&&await panel.webContents.executeJavaScript('window.__panelReady===true'))break;
      await new Promise(r=>setTimeout(r,50));
    }
    const api=code=>panel.webContents.executeJavaScript(code);
    for(const outfit of Object.keys(Appearance.outfitNames)){
      await api(`window.desket.settings(${JSON.stringify({adultMode:true,adultAuto:true,outfit,pose:'standing',autoSleep:false,behaviorMode:'fixed'})})`);
      if(S.sleeping(state))doAction('rest');
      check(outfit+' can be selected manually',state.settings.outfit===outfit&&!state.settings.adultAuto);
      doAction('rest');check(outfit+' survives rest',state.settings.outfit===outfit&&S.sleeping(state));
      periodicCheck();check(outfit+' survives sleeping timer',state.settings.outfit===outfit);
      doAction('rest');check(outfit+' survives wake',state.settings.outfit===outfit&&!S.sleeping(state));
      doAction('rest');doAction('sitChat');check(outfit+' survives seated conversation',state.settings.outfit===outfit&&!S.sleeping(state));
      periodicCheck();check(outfit+' survives awake timer',state.settings.outfit===outfit);
      check(outfit+' persists without startup reset',S.load(stateFile).settings.outfit===outfit);
      check(outfit+' resets on next session only',S.startSession(S.load(stateFile)).settings.outfit==='work'&&state.settings.outfit===outfit);
    }
    check('automatic undressing control remains disabled',await api('document.getElementById("adultAuto").disabled && !document.getElementById("adultAuto").checked'));
    for(const outfit of ['hanra','zenra']){
      setSettings({adultMode:true,outfit});setSettings({adultMode:false});
      check(outfit+' falls back safely when adult mode closes',state.settings.outfit==='work'&&!state.settings.adultAuto);
    }
    setSettings({outfit:'suit'});setSettings({adultMode:false});
    check('ordinary manual clothing survives adult mode off',state.settings.outfit==='suit');
    report.ok=true;
  }catch(error){report.ok=false;report.error=error.stack;}
  await journal?.flush();fs.mkdirSync(QA,{recursive:true});
  fs.writeFileSync(path.join(QA,'startup-outfit-report.json'),JSON.stringify(report,null,2));
  quitting=true;app.exit(report.ok?0:1);
}
function reliableTurnSmokeTest(){return require('../../tools/reliable-turn-smoke.cts')({state,companion,S,stateFile,fs,path,QA,art,dataDir,journal,smokeConsoleErrors,openPanel,setSettings,setRenderActivity,sendChat,openLongChat,openScene,dismissChatForDrag,hit:()=>hit,pet:()=>pet,panel:()=>panel,speech:()=>speechWindow,longChat:()=>longChat,sceneWindow:()=>sceneWindow,lastSpeech:()=>lastSpeech,setKey:value=>{key=value;},sceneOptions:()=>({scene:sceneContext,sceneWindow}),finish:code=>{quitting=true;app.exit(code);}});}

async function moodPlanSmokeTest(){
  const report={checks:[],requests:[],errors:[]},check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw Error(name);};
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async fn=>{for(let i=0;i<160;i++){if(await fn())return;await delay(25);}throw Error('Timed out waiting for atomic mood turn');};
  async function readDesktop(){
    const count=await speechWindow.webContents.executeJavaScript('window.__speechState().pages.length');
    for(let i=0;i<count*2+2&&speechWanted;i++){await speechWindow.webContents.executeJavaScript('document.querySelector("#line").click()');await delay(35);}
    await wait(()=>!replyInteraction.blocked());
  }
  let plan={expressions:['surprised','amused'],intent:'share',interest:'game',engagement:'high'};
  let text='这游戏我也喜欢。想聊哪一段？',structuredText=false;
  let releasePlan,releaseText,hold=true,failText=false,phase='',patches=0,server,plannerMode='json',expectPlan=true;
  const sent=[],originalSend=pet.webContents.send.bind(pet.webContents),originalPresentation=companion.onPresentation;
  try{
    await wait(()=>hit&&uiAnchors&&speechWindow?.__ready);setSettings({autoSleep:false,behaviorMode:'fixed',expression:'auto'});
    pet.webContents.send=(channel,...args)=>{if(channel==='pet:speech')sent.push(args[0]);return originalSend(channel,...args);};
    companion.onPresentation=update=>{patches++;originalPresentation(update);};
    server=require('node:http').createServer(async(req,res)=>{
      let bytes='';for await(const chunk of req)bytes+=chunk;const body=JSON.parse(bytes);report.requests.push({model:body.model,max_tokens:body.max_tokens});
      if(body.model==='mood-planner-mock'){
        phase='planning';if(hold)await new Promise(r=>releasePlan=r);
        const content=plannerMode==='invalid'?'本轮无法给出JSON':plannerMode==='wrapped'?'判断结果：\n```json\n'+JSON.stringify(plan)+'\n```':JSON.stringify(plan);
        if(!res.destroyed)res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content}}]}));
      }else{
        check(expectPlan?'first model receives the completed character mood plan':'failed unknown planning does not force neutral guidance on dialogue',body.messages.some(m=>typeof m.content==='string'&&m.content.includes('本轮心情与表达方向'))===expectPlan);
        phase='writing';if(hold)await new Promise(r=>releaseText=r);
        const content=structuredText?JSON.stringify({segments:require('./presentation.js').segments(text).map((s,i)=>({text:text.slice(s.start,s.end),emotion:plan.expressions[i]||'neutral'}))}):text;
        if(failText){res.writeHead(503);res.end('{}');}else if(!res.destroyed)res.end(JSON.stringify({choices:[{message:{content}}]}));
      }
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
    state.ai={...state.ai,baseUrl,model:'dialogue-mock'};key='local-fake';
    companion.change(d=>{d.routes.presentation={provider:'chat',enabled:true,baseUrl,model:'mood-planner-mock'};d.automaticMemory=false;});
    const oldId=lastSpeech?.id;
    const pending=sendChat('聊聊游戏？');
    await wait(()=>phase==='planning');
    check('planning publishes neither speech nor a proposed expression',sent.length===0&&lastSpeech?.id===oldId&&!companion.lastMood);
    releasePlan();await wait(()=>phase==='writing');
    check('a completed plan stays private while dialogue is incomplete',sent.length===0&&lastSpeech?.id===oldId&&!companion.lastMood);
    releaseText();const result=await pending;
    check('completed turn publishes exactly one bundled speech message',result.ok&&sent.length===1&&sent[0].text===text&&sent[0].presentation.length===2);
    check('validated plan is retained and text association explains unused expressions',sent[0].moodDiagnostic.plannedExpressions.join(',')===plan.expressions.join(',')&&sent[0].presentation.every(s=>plan.expressions.includes(s.emotion))&&sent[0].moodDiagnostic.discardedPlan.some(s=>s.emotion==='amused'&&s.reason==='evidence-priority-or-no-semantic-turn'));
    check('text and expression spans cover the same full reply',Presentation.validate(sent[0].text,sent[0].presentation).at(-1).end===text.length);
    check('committed mood follows the completed speech, not the pending plan',companion.lastMood?.plan.interest==='game');
    await delay(80);
    check('no third model call or late expression patch',report.requests.length===2&&patches===0);
    await readDesktop();
    check('complete dialogue is retained across sentence playback',lastSpeech.text===text);
    check('the completed dialogue is visible in the real speech window',true);

    phase='';releasePlan=null;releaseText=null;const count=sent.length,last=lastSpeech.id;
    const canceled=sendChat('再聊聊游戏？');await wait(()=>phase==='planning');chatController.abort();
    const canceledResult=await canceled;releasePlan();
    check('canceling planning never publishes a face-only or text-only turn',!!canceledResult.error&&sent.length===count&&lastSpeech.id===last);

    hold=false;phase='';failText=true;
    const failed=await sendChat('说说游戏？');
    check('dialogue failure discards planned expressions and uses only local fallback',failed.fallback&&sent.at(-1).source==='local-fallback'&&!sent.at(-1).presentation?.some(s=>s.emotion==='surprised'));
    failText=false;setSettings({expression:'lookingRight'});
    await pet.webContents.executeJavaScript(`(()=>{const proto=DesketComposition.Rig.prototype,draw=proto.draw;proto.draw=function(...args){draw.apply(this,args);const b=args[7]||this.bundle;if(b)window.__drawnMood={emotion:DesketExpression.selected(args[5],b.settings).emotion,ids:[...b.face],loaded:b.face.every(id=>!id||!!b.images[id])};};})()`);
    plan={...plan,expressions:['amused']};
    const fixed=await sendChat('聊聊游戏吧');
    check('manual idle expression no longer discards planned stages',fixed.ok&&sent.at(-1).presentation.every(s=>s.emotion==='amused'));
    await wait(()=>pet.webContents.executeJavaScript(`window.__drawnMood?.emotion==='amused'&&window.__drawnMood?.loaded&&window.__drawnMood.ids.includes(${JSON.stringify(characterAppearance.composition.poses.standing.runtimeEyes.happy)})`));
    check('desktop actually draws loaded happy eyes while idle is manually looking right',state.settings.expression==='lookingRight');
    check('no result ever applies through a late expression patch',patches===0);
    await readDesktop();
    check('complete dialogue is retained across sentence playback',lastSpeech.text===text);
    await delay(80);
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'mood-plan-window.png'),(await speechWindow.webContents.capturePage()).toPNG());
    await wait(()=>pet.webContents.executeJavaScript("window.__drawnMood?.emotion==='lookingRight'&&window.__drawnMood.loaded"));
    check('desktop returns to manual idle after playback closeout',true);

    const info=characterAppearance.composition.poses.standing;
    const customEyes=Object.entries(info.expressionEyes).find(([,id])=>id!==info.runtimeEyes.sad)[0];
    const customMouth=Object.entries(info.expressionMouths).find(([,id])=>id!==info.runtimeMouths.neutral[0])[0];
    for(const expression of ['lookingRight','custom']){
      setSettings({expression,expressionEyes:customEyes,expressionMouth:customMouth,pose:'standing'});
      text='先看看伤在哪里。你现在安全了吗？';
      const before=report.requests.length;
      const harm=await sendChat('我被别人揍了');
      check(expression+' desktop harm uses one plan and one dialogue request',harm.ok&&report.requests.length===before+2&&sent.at(-1).presentation.every(s=>s.emotion==='concern'));
      await wait(()=>pet.webContents.executeJavaScript(`window.__drawnMood?.emotion==='concern'&&window.__drawnMood.loaded&&window.__drawnMood.ids.includes(${JSON.stringify(info.runtimeEyes.sad)})`));
      check(expression+' desktop draws concerned original-art eyes instead of fixed eyes',true);
      await readDesktop();
      await wait(()=>pet.webContents.executeJavaScript(`!window.__faceState?.dialogueActive&&window.__drawnMood?.loaded&&window.__drawnMood.ids.includes(${JSON.stringify(expression==='custom'?info.expressionEyes[customEyes]:info.runtimeEyes['look-right'])})`));
      check(expression+' desktop restores original eye assets after playback',state.settings.expression===expression);

      openScene('crown');await wait(()=>sceneWindow?.webContents.executeJavaScript('window.__sceneReady===true'));
      await sceneWindow.webContents.executeJavaScript('for(let i=0;i<10;i++)document.querySelector("#bubble").click()');
      const sceneResult=await sendChat('我被别人揍了',{scene:sceneContext,sceneWindow});
      await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return p.face?.emotion==='concern'&&p.rig.bundle.face.includes(${JSON.stringify(info.runtimeEyes.sad)})&&p.rig.bundle.face.every(id=>!id||p.rig.bundle.images[id]);})()`));
      check(expression+' scene draws loaded concerned eye assets with the bundled reply',sceneResult.ok);
      await sceneWindow.webContents.executeJavaScript('window.__scenePortrait.player.pause(performance.now());window.__scenePortrait.player.until=-Infinity;document.querySelector("#bubble").dispatchEvent(new PointerEvent("pointerenter"))');
      await delay(160);
      check(expression+' scene retains dialogue ownership while bubble playback is paused',await sceneWindow.webContents.executeJavaScript('window.__scenePortrait.player.sample(performance.now()+20000).dialogueActive===true'));
      fs.writeFileSync(path.join(QA,'mood-harm-scene-'+expression+'.png'),(await sceneWindow.webContents.capturePage()).toPNG());
      await sceneWindow.webContents.executeJavaScript('for(let i=0;i<10;i++)document.querySelector("#bubble").click()');
      await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return !p.face?.dialogueActive&&p.rig.bundle.face.includes(${JSON.stringify(expression==='custom'?info.expressionEyes[customEyes]:info.runtimeEyes['look-right'])});})()`));
      check(expression+' scene releases ownership at the final sentence',state.settings.expression===expression);
      sceneWindow.close();await wait(()=>!sceneWindow);
    }
    await journal.flush();
    const records=await journal.list({kind:'chat'});
    check('chat journal retains the original and corrected plans without raw model reasoning',records.items.some(r=>r.context?.moodReason==='harm-context-corrected'&&JSON.parse(r.context.moodFinal).expressions[0]==='concern'));
    text='喂，手往哪儿放呢。今天倒挺有精神。';plan={...plan,expressions:['neutral']};
    const touch=await sendChat('（拍了一下示例角色的屁股）');
    check('text action receives an expressive path rather than a flat neutral plan',touch.ok&&sent.at(-1).presentation.some(s=>s.emotion==='surprised')&&sent.at(-1).moodDiagnostic.reason==='touch-context-corrected');
    await readDesktop();
    openScene('crown');await wait(()=>sceneWindow?.webContents.executeJavaScript('window.__sceneReady===true'));
    await sceneWindow.webContents.executeJavaScript('for(let i=0;i<10;i++)document.querySelector("#bubble").click()');
    structuredText=true;plan={...plan,expressions:['surprised','comicCry']};text='吓我一跳。又逗我，真委屈。';
    await sendChat('（拍了一下示例角色的屁股）',{scene:sceneContext,sceneWindow});
    await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return p.face?.emotion==='surprised'&&p.rig.bundle.face.includes(${JSON.stringify(info.runtimeEyes.surprised)});})()`));
    check('touch scene draws surprised eyes from the planned original-art layers',true);
    fs.writeFileSync(path.join(QA,'mood-touch-surprised.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    await sceneWindow.webContents.executeJavaScript('document.querySelector("#bubble").click()');
    await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return p.face?.emotion==='comicCry'&&p.rig.bundle.face.includes(${JSON.stringify(info.runtimeEyes.comicCry)});})()`));
    check('touch scene advances into comic crying eyes instead of resetting to manual custom eyes',true);
    fs.writeFileSync(path.join(QA,'mood-touch-comicCry.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    for(const mode of ['wrapped','invalid']){
      plannerMode=mode;plan={expressions:['surprised','displeased'],intent:'decline',interest:'user',engagement:'normal'};text='吓我一跳。手拿开。';
      await sceneWindow.webContents.executeJavaScript('for(let i=0;i<10;i++)document.querySelector("#bubble").click()');
      const before=report.requests.length;
      const actionResult=await sendChat('（偷袭示例角色裆部）',{scene:sceneContext,sceneWindow});
      check(mode+' planning sends a complete boundary reaction without extra requests',actionResult.ok&&report.requests.length===before+2);
      await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return p.face?.emotion==='surprised'&&p.rig.bundle.face.includes(${JSON.stringify(info.runtimeEyes.surprised)});})()`));
      await sceneWindow.webContents.executeJavaScript('document.querySelector("#bubble").click()');
      await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return p.face?.emotion==='displeased'&&p.rig.bundle.face.includes(${JSON.stringify(info.runtimeEyes.stern)});})()`));
      check(mode+' action reaction actually draws stern eyes after surprise',true);
      if(mode==='invalid')fs.writeFileSync(path.join(QA,'mood-resilience-boundary.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    }
    structuredText=false;expectPlan=false;text='喂，别闹。你伤着哪儿了？';
    await sceneWindow.webContents.executeJavaScript('for(let i=0;i<10;i++)document.querySelector("#bubble").click()');
    const beforeLocal=report.requests.length;
    const localResult=await sendChat('先回应我现在说的话',{scene:sceneContext,sceneWindow});
    check('failed unclassified planning still completes one dialogue request without retry',localResult.ok&&report.requests.length===beforeLocal+2);
    await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return p.face?.emotion==='displeased'&&p.rig.bundle.face.includes(${JSON.stringify(info.runtimeEyes.stern)});})()`));
    check('failed planning no longer masks the dialogue refusal with neutral',true);
    await sceneWindow.webContents.executeJavaScript('document.querySelector("#bubble").click()');
    await wait(()=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait;return p.face?.emotion==='concern'&&p.rig.bundle.face.includes(${JSON.stringify(info.runtimeEyes.sad)});})()`));
    check('local dialogue fallback changes into concerned eyes on the next sentence',true);
    fs.writeFileSync(path.join(QA,'mood-resilience-local-care.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    await journal.flush();const diagnosticRows=(await journal.list({kind:'chat'})).items;
    check('local fallback journal identifies playback source and safe JSON failure metadata',diagnosticRows.some(r=>r.id===localResult.id&&r.context.moodPlayback==='local-text'&&JSON.parse(r.context.moodResponse).error==='invalid-json'&&JSON.parse(r.context.moodExpressions).includes('displeased')));
    check('wrapped JSON is recovered without late patches or retries',diagnosticRows.some(r=>r.context?.moodResponse&&JSON.parse(r.context.moodResponse)?.format==='wrapped-json')&&patches===0);
    report.ok=true;
  }catch(error){report.ok=false;report.errors.push(error.stack);}
  finally{
    releasePlan?.();releaseText?.();server?.closeAllConnections();server?.close();pet.webContents.send=originalSend;companion.onPresentation=originalPresentation;
    companion.stop();await journal?.flush();report.consoleErrors=smokeConsoleErrors;if(smokeConsoleErrors.length)report.ok=false;
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'mood-plan-smoke-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
  }
}
async function chatLayoutSmokeTest(){
  const report={checks:[],errors:[]},check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw Error(name);};
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  async function wait(fn){for(let i=0;i<120;i++){if(await fn())return;await delay(50);}throw Error('Timed out waiting for UI');}
  const js=(w,code)=>w.webContents.executeJavaScript(code);
  const originalReply=AI.replyTurn,originalDialog=dialog.showMessageBox;let requests=0;
  try{
    await wait(()=>hit&&uiAnchors);setSettings({behaviorMode:'fixed',autoSleep:false});
    openPanel('chat');await wait(()=>panel&&!panel.webContents.isLoading());await wait(()=>js(panel,'window.__panelReady===true'));
    await wait(()=>speechWindow?.__ready);
    const text='这是一段很长的单句用于检查滚动显示和 English words 以及 emoji 🐾 '.repeat(25).trim();
    speak({id:'layout-long',source:'chat',text});await delay(180);await js(speechWindow,'document.querySelector("#line").click()');await delay(180);
    check('a long single sentence and emoji remain complete inside a scrollable card',await js(speechWindow,`document.querySelector('#text').textContent===${JSON.stringify(text)}&&!document.querySelector('#pages')&&document.querySelector('#line').scrollHeight>document.querySelector('#line').clientHeight`));
    check('speech card fits its native window and 240px height cap',await js(speechWindow,'document.querySelector("#card").getBoundingClientRect().bottom<=innerHeight&&innerHeight<=240'));
    await js(speechWindow,'(()=>{const e=document.querySelector("#line"),r=e.getBoundingClientRect();e.dispatchEvent(new MouseEvent("click",{bubbles:true,clientX:r.right-1,clientY:r.top+20}));})()');await delay(50);
    check('using scrollbar does not dismiss complete reply',speechWanted);
    const sizeBefore=state.settings.height;await js(speechWindow,'document.querySelector("#line").dispatchEvent(new WheelEvent("wheel",{deltaY:100,bubbles:true}));true');check('scrolling reply does not scale pet',state.settings.height===sizeBefore);
    fs.writeFileSync(path.join(QA,'chat-layout-long-reply.png'),(await speechWindow.webContents.capturePage()).toPNG());
    // A new reply resets scroll; browsing older text must stop following the reveal.
    await js(speechWindow,'window.__revealAdvance=DesketPlayback.Clock.prototype.advance;DesketPlayback.Clock.prototype.advance=function(ms){if(!this.__seeded){this.__seeded=true;for(let i=0;i<100;i++)window.__revealAdvance.call(this,100);}return window.__revealAdvance.call(this,ms);};true');
    speak({id:'layout-follow',source:'chat',text});await delay(250);
    await js(speechWindow,'window.__speechTest=window.__speechState();document.querySelector("#line").scrollTop=0;document.querySelector("#line").dispatchEvent(new Event("scroll"));true');await delay(400);
    check('reader can scroll up while reveal continues without being pulled back down',await js(speechWindow,'document.querySelector("#line").scrollTop===0&&window.__speechState().text.length>window.__speechTest.text.length'));
    await js(speechWindow,'DesketPlayback.Clock.prototype.advance=window.__revealAdvance;document.querySelector("#line").click();true');
    showToolbar(true);await ensureToolbarWindow();await wait(()=>js(toolbarWindow,'window.__toolbarReady===true'));
    await js(toolbarWindow,'document.querySelector("#chat").click()');await wait(()=>mini?.__ready);await wait(()=>js(mini,'window.__miniReady===true'));await delay(100);
    check('clicking chat replaces the toolbar instead of competing with it',composerWanted&&mini.isVisible()&&!toolbarWindow.isVisible());
    check('first chat click focuses the ready input',await js(mini,'document.activeElement===document.querySelector("#message")'));
    await js(mini,'document.querySelector("#message").value="切换后保留的草稿";document.querySelector("#message").dispatchEvent(new Event("input"))');
    for(let i=0;i<3;i++){
      await js(mini,'document.querySelector("#close").click()');await wait(()=>!composerWanted&&toolbarWindow.isVisible());
      check('closing input restores menu '+i,!mini.isVisible());
      const id=mini.id;await js(toolbarWindow,'document.querySelector("#chat").click();window.desket.toolbar(false)');await wait(()=>composerWanted&&mini.isVisible());await delay(80);
      check('reopening reuses a focused input and hides menu '+i,mini.id===id&&!toolbarWindow.isVisible()&&await js(mini,'document.activeElement===document.querySelector("#message")&&document.querySelector("#message").value==="切换后保留的草稿"'));
    }
    closeMini();mini.destroy();await delay(50);
    await js(toolbarWindow,'window.desket.openMini();window.desket.closeMini()');await wait(()=>mini?.__ready);await delay(100);
    check('closing while input loads prevents late popup',!composerWanted&&!mini.isVisible()&&toolbarWindow.isVisible());
    mini.destroy();await delay(50);
    await js(toolbarWindow,'document.querySelector("#chat").click();document.querySelector("#chat").click()');await wait(()=>mini?.__ready&&mini.isVisible());await delay(80);
    check('rapid chat clicks keep a single ready composer',composerWanted&&!toolbarWindow.isVisible()&&BrowserWindow.getAllWindows().filter(w=>w.getTitle()==='示例角色 · 说点什么').length===1);
    await delay(250);
    for(const pose of ['standing','sitting','back-sitting'])for(const height of [220,600]){
      setSettings({pose,height});await delay(350);
      for(const edge of ['tl','tr','bl','br']){
        const p=pet.getBounds(),a=areaFor(p),v=G.silhouette(hit,p);
        movePet(edge.includes('r')?a.x+a.width-v.x-v.width:a.x-v.x,edge.includes('b')?a.y+a.height-v.y-v.height:a.y-v.y);await delay(60);positionFloats();
        const now=pet.getBounds(),shape=G.silhouette(hit,now),figure={...shape,x:now.x+shape.x,y:now.y+shape.y};
        const rects=[toolbarWindow,mini,speechWindow].filter(w=>w.isVisible()).map(w=>w.getBounds());
        const overlap=require('./ui-layout.cjs').intersects;
        check('edge layout avoids pet and controls '+[pose,height,edge].join(':'),rects.every(r=>!overlap(r,figure,0)&&r.x>=a.x&&r.y>=a.y&&r.x+r.width<=a.x+a.width&&r.y+r.height<=a.y+a.height)&&rects.every((r,i)=>rects.slice(i+1).every(s=>!overlap(r,s,0))));
      }
    }
    closeMini();showToolbar(true);await delay(80);
    check('toolbar keeps five visible operable controls',await js(toolbarWindow,'[...document.querySelectorAll("button")].length===5&&[...document.querySelectorAll("button")].every(e=>{const r=e.getBoundingClientRect();return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})'));
    await js(toolbarWindow,'window.desket.toolbar(true)');await js(pet,'window.desket.toolbar(false)');await delay(80);
    check('moving pointer from pet to toolbar does not hide toolbar',toolbarWindow.isVisible());
    fs.writeFileSync(path.join(QA,'chat-layout-toolbar.png'),(await toolbarWindow.webContents.capturePage()).toPNG());
    setSettings({focusMode:true});check('focus hides every desktop float',[mini,speechWindow,toolbarWindow].every(w=>!w.isVisible()));setSettings({focusMode:false});
    openLongChat();await wait(()=>longChat&&!longChat.webContents.isLoading());await wait(()=>js(longChat,'window.__longChatReady===true'));
    check('non-panel renderer cannot delete history',!!(await js(longChat,'window.desket.deleteChatHistory()')).error);
    check('non-panel renderer cannot inspect model logs',await js(longChat,'window.desket.logs("view").then(()=>false,()=>true)'));
    check('panel can read model log controls',Array.isArray((await js(panel,'window.desket.logs("view")')).rows));
    modelLogs.setLevel('basic');modelLogs.start('dialogue',{model:'cleanup-fixture'}).end('success');
    setSettings({expression:'lookingRight'});
    await wait(()=>js(longChat,'window.__longChatHead.state.settings.expression==="lookingRight"'));
    state.ai.baseUrl='http://127.0.0.1:1';state.ai.model='isolated-mock';
    AI.replyTurn=async({signal})=>{requests++;await delay(120);if(signal.aborted)throw Error('aborted');return {text:'先看看伤在哪里。你现在安全了吗？',presentation:[{start:0,end:18,emotion:'concern',sweat:'none',tail:'calm'}]};};
    await sendChat('成功的测试聊天');await journal.flush();
    const headInfo=characterAppearance.composition.poses.standing;
    await wait(()=>js(longChat,`(()=>{const h=window.__longChatHead,b=h.rig.bundle;return h.playing&&h.face.dialogueActive&&h.face.emotion==='concern'&&b.face.includes(${JSON.stringify(headInfo.runtimeEyes.sad)})&&b.face.every(id=>!id||!!b.images[id]);})()`));
    check('current reply head draws loaded concerned eyes despite manual idle selection',true);
    check('current reply has one high-DPI cropped head, not a canvas per historical message',await js(longChat,'document.querySelectorAll("canvas").length===1&&document.querySelector("#chat-head").width>=104&&document.querySelector("#current-text").textContent.includes("先看看伤在哪里")'));
    await js(longChat,'(()=>{const h=window.__longChatHead,p=h.player;for(let i=1;i<2000&&!p.done;i++)p.sample(performance.now()+i*100);h.lastFrame=0;h.tick(performance.now()+200100);})()');
    await wait(()=>js(longChat,`(()=>{const h=window.__longChatHead;return !h.playing&&!h.face.dialogueActive&&h.face.emotion==='lookingRight'&&h.rig.bundle.face.includes(${JSON.stringify(headInfo.runtimeEyes['look-right'])});})()`));
    check('current reply head restores saved idle eyes without removing reply text',await js(longChat,'document.querySelector("#current-text").textContent.includes("先看看伤在哪里")'));
    fs.writeFileSync(path.join(QA,'mood-resilience-chat-head.png'),(await longChat.webContents.capturePage()).toPNG());
    await companion.command('memory:save',{text:'保留的长期记忆'});
    await companion.command('event:save',{title:'保留的重要事件',when:'2030-11-01T09:00',generate:false,enabled:true});
    companion.change(d=>d.pending.push({id:'pending-old',text:'待整理旧消息',time:Date.now()}));
    const kept=(await journal.list({kind:'interaction'})).items.length;
    const historyBefore=state.history.length;dialog.showMessageBox=async()=>({response:0});
    check('cancel deletion leaves history intact',(await js(panel,'window.desket.deleteChatHistory()')).cancelled&&state.history.length===historyBefore);
    dialog.showMessageBox=async()=>({response:1});const inFlight=sendChat('清理时未完成的聊天');await delay(20);
    const originalClear=journal.clearKind.bind(journal);journal.clearKind=async kind=>{await delay(150);return originalClear(kind);};
    const cleanup=js(panel,'window.desket.deleteChatHistory()');await wait(()=>clearingChat);
    check('new chat is blocked during cleanup',!!(await sendChat('清理中不能提交')).error);
    const result=await cleanup;journal.clearKind=originalClear;await inFlight;await delay(200);
    check('confirmed cleanup succeeds and late reply does not return',result.ok&&state.history.length===0&&ensureChatSession().length===0&&(await journal.list({kind:'chat'})).items.length===0);
    check('confirmed chat cleanup also clears model logs without late resurrection',modelLogs.rows.length===0&&JSON.parse(fs.readFileSync(modelLogs.file)).rows.length===0);
    check('cleanup keeps interactions, memory and events',(await journal.list({kind:'interaction'})).items.length===kept&&companion.store.data.memories.length===1&&companion.store.data.events.length===1&&companion.store.data.pending.length===0);
    check('long chat and old reply card clear immediately',await js(longChat,'document.querySelectorAll(".entry:not(.pending)").length===0')&&!speechWanted&&!lastSpeech);
    for(const file of [stateFile,stateFile+'.bak'])check('state backup scrubbed '+path.basename(file),JSON.parse(fs.readFileSync(file)).history.length===0);
    for(const file of [companion.store.file,companion.store.file+'.bak'])check('pending backup scrubbed '+path.basename(file),JSON.parse(fs.readFileSync(file)).pending.length===0);
    check('settings contain direct memory/event navigation',await js(panel,'!!document.querySelector("a[href=\\"#memory-section\\"]")&&!!document.querySelector("a[href=\\"#event-section\\"]")'));
    check('daily generation stays disabled without library requests',!touchLibrary.data.settings.enabled&&requests===2);
    check('no renderer errors',smokeConsoleErrors.length===0);
  }catch(error){report.errors.push(error.stack);}
  finally{
    AI.replyTurn=originalReply;dialog.showMessageBox=originalDialog;companion.stop();await journal.flush();report.ok=report.errors.length===0;report.consoleErrors=smokeConsoleErrors;
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,app.isPackaged?'chat-layout-packaged-report.json':'chat-layout-smoke-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
  }
}
async function edgeSmokeTest(){
  const report={checks:[],errors:[]},check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)report.errors.push(name);};
  const scale=process.argv.find(a=>a.startsWith('--force-device-scale-factor='))?.split('=')[1]||'native';
  const captureDir=path.join(QA,'edge-polish',scale,'integration');fs.mkdirSync(captureDir,{recursive:true});
  const wait=ms=>new Promise(r=>setTimeout(r,ms)),originalCursor=screen.getCursorScreenPoint,originalSystem=windowMover.startSystemDrag;
  let cursor={x:0,y:0};const event={sender:pet.webContents,senderFrame:pet.webContents.mainFrame};
  async function start(pose='standing',mode='fixed',activityArea='screen',chat=null,appearance={}){
    // Each edge case starts independently of the repeated-pose easter egg.
    poseRepeat.reset();replyInteraction.clear();
    if(drag)endDrag(true);speechWanted=false;composerWanted=false;lastEdgeSpeech=-Infinity;
    setSettings({pose,behaviorMode:mode,activityArea,autoSleep:false,outfit:'work',lockPosition:false,focusMode:false,clickThrough:false,...appearance});
    await wait(400);const b=pet.getBounds(),a=areaFor(b),v=G.silhouette(hit,b);
    movePet(a.x+a.width/2-b.width/2,a.y+a.height-v.y-v.height);await wait(300);
    if(chat){
      speak({text:'聊天后再次拖动的回归验证。'.repeat(20),source:'chat'});await ensureSpeechWindow();openMini();
      for(let i=0;i<60&&!mini?.__ready;i++)await wait(50);
      if(!mini?.__ready)throw new Error('Chat composer did not become ready');
      await wait(150);
      if(chat==='complete')await speechWindow.webContents.executeJavaScript('document.querySelector("#line").click()');
      await mini.webContents.executeJavaScript('document.querySelector("#message").value="拖动前未发送的草稿";document.querySelector("#message").dispatchEvent(new Event("input"))');
      check('seed '+chat+' chat before drag',!!lastSpeech&&speechWanted&&composerWanted);
    }
    const placed=pet.getBounds();cursor={x:placed.x+placed.width/2,y:placed.y+placed.height/2};
    ipcMain.emit('drag:start',event,{pose});check('drag starts '+pose,!!drag);
    return {bounds:placed,area:a,visible:v,physical:windowMover.physicalBounds()};
  }
  async function move(dx,dy){cursor={x:cursor.x+dx,y:cursor.y+dy};updateDrag(cursor,Date.now(),false);await wait(350);}
  async function captureLayout(label){
    const before=pet.getBounds();showToolbar(true);await ensureToolbarWindow();await ensureSpeechWindow();await wait(350);syncFloats();await wait(100);
    const b=pet.getBounds(),figure=G.silhouette(hit,b),shape={...figure,x:b.x+figure.x,y:b.y+figure.y},a=areaFor(b);
    const windows=[['pet',pet],['speech',speechWindow],['toolbar',toolbarWindow]],bounds=Object.fromEntries(windows.map(([name,w])=>[name,w.getBounds()]));
    const overlap=require('./ui-layout.cjs').intersects;
    check(label+' showing floats keeps the pet in place',before.x===b.x&&before.y===b.y);
    check(label+' actual visible floats fit the work area',[bounds.speech,bounds.toolbar].every(r=>r.x>=a.x&&r.y>=a.y&&r.x+r.width<=a.x+a.width&&r.y+r.height<=a.y+a.height));
    check(label+' actual floats avoid the silhouette and each other',!overlap(bounds.speech,shape)&&!overlap(bounds.toolbar,shape)&&!overlap(bounds.speech,bounds.toolbar));
    if(label.includes('top')){
      // Native DPI rounding can put the head anchor above the safe work area.
      const headY=b.y+uiAnchors.head.y*b.height/uiAnchors.frame.height;
      const targetY=Math.max(a.y+8,Math.min(headY,a.y+a.height-8-bounds.speech.height));
      check(label+' speech stays near the head',Math.abs(bounds.speech.y-targetY)<=12);
    }
    (report.layouts||=[]).push({label,area:a,bounds,shape,anchors:uiAnchors,physical:windowMover.physicalBounds()});
    for(const [name,w] of windows)fs.writeFileSync(path.join(captureDir,label+'-'+name+'.png'),(await w.webContents.capturePage()).toPNG());
    showToolbar(false);speechWanted=false;syncFloats();
    check(label+' hiding floats keeps the pet in place',pet.getBounds().x===b.x&&pet.getBounds().y===b.y);
  }
  try{
    await wait(700);windowMover.startSystemDrag=()=>false;screen.getCursorScreenPoint=()=>({...cursor});
    const first=await start('standing','fixed','screen','partial');await move(0,18);check('contact and threshold retain standing',drag.pose==='standing');
    check('first real drag dismisses old chat and composer while retaining draft',!lastSpeech&&!speechWanted&&!composerWanted&&!speechHovered&&composerDraft==='拖动前未发送的草稿');
    await move(0,8);check('continued bottom drag sits during capture',drag.pose==='sitting'&&!drag.awaitingShape);
    let b=pet.getBounds(),v=G.silhouette(hit,b);check('sit preserves visible ground',Math.abs(b.y+v.y+v.height-first.area.y-first.area.height)<=2);
    fs.writeFileSync(path.join(QA,'edge-bottom-sitting.png'),(await pet.webContents.capturePage()).toPNG());
    endDrag();await wait(180);check('fixed drop keeps awake sitting',!drag&&state.settings.pose==='sitting'&&!S.sleeping(state));
    check('drop uses local edge response without provider',lastSpeech.source==='edge-local'&&lastSpeech.event==='edge-sit');
    await start();await move(0,30);await move(0,45);check('continued pressure in the sitting gesture preserves sit response',drag.pose==='sitting'&&drag.edge.event==='edge-sit');
    const bottomFeedback=await pet.webContents.executeJavaScript('window.__edgeFeedback');check('seated bottom squeeze anchors feet',bottomFeedback.y>0&&bottomFeedback.vertical==='bottom');
    endDrag();await wait(200);check('continuous downward drop speaks sit response',lastSpeech.event==='edge-sit'&&lastSpeech.text===EdgeEvents.local['edge-sit']);
    await start('sitting','fixed','screen','complete');await move(0,45);endDrag();await wait(200);check('new seated drag speaks distinct bottom response',lastSpeech.event==='edge-bottom'&&lastSpeech.text===EdgeEvents.local['edge-bottom']);
    await start('sitting','fixed','screen','partial');await move(0,-29);check('upward lift stands during capture',drag.pose==='standing'&&!drag.awaitingShape);endDrag();await wait(100);check('lift persists standing',state.settings.pose==='standing');
    check('lifting after chat plays lift response',lastSpeech?.event==='edge-lift');
    const edits=appearanceSnapshot().appearanceEdits;
    const shirtless=Appearance.appearanceOptions(edits,'work','standing').find(s=>s.wear==='shirtless'&&s.bodyKind==='normal'&&s.shoes);
    await start('standing','fixed','screen',null,{adultMode:true,shoes:true,outfitSubstates:{work:{standing:shirtless.id,sitting:'original'}}});
    await move(0,30);endDrag();await wait(200);
    check('sitting carries shirtless clothing and shoes over stale saved full clothing',state.settings.pose==='sitting'&&state.settings.shoes&&Appearance.wearing(edits,state.settings)==='shirtless');
    await start('sitting');await move(0,-29);endDrag();await wait(200);
    check('standing restores the same shirtless clothing and shoes',state.settings.pose==='standing'&&state.settings.shoes&&Appearance.activeSubstate(edits,state.settings)===shirtless.id);
    setSettings({shoes:false,outfitSubstates:{work:{standing:'original',sitting:'original'}}});
    for(const side of ['top','left','right']){
      const origin=await start('standing','fixed','screen',side==='left'?'complete':'partial'),a=origin.area,b=origin.bounds,v=origin.visible;
      const delta=side==='top'?[0,a.y-v.y-b.y-65]:side==='left'?[a.x-v.x-b.x-65,0]:[a.x+a.width-v.x-v.width-b.x+65,0];
      await move(...delta);const feedback=await pet.webContents.executeJavaScript('window.__edgeFeedback');
      check(side+' squeeze animates during drag',side==='top'?feedback.y>0:feedback.x>0);
      check(side+' event is queued, not spoken during drag',drag.edge.event==='edge-'+side);
      check(side+' drag clears old chat in both renderers',!lastSpeech&&!composerWanted&&!speechWanted&&await speechWindow.webContents.executeJavaScript('!window.__speechState().id && window.__speechState().text===""'));
      fs.writeFileSync(path.join(QA,'edge-'+side+'.png'),(await pet.webContents.capturePage()).toPNG());
      const physical=windowMover.physicalBounds();check(side+' preserves native physical size',physical.width===origin.physical.width&&physical.height===origin.physical.height);
      endDrag();await wait(280);const released=await pet.webContents.executeJavaScript('window.__edgeFeedback');check(side+' rebounds after release',released.x===0&&released.y===0);
      const shown=await speechWindow.webContents.executeJavaScript('window.__speechState()');
      check(side+' drop after chat plays only its edge response',lastSpeech?.event==='edge-'+side&&lastSpeech.source==='edge-local'&&shown.id===lastSpeech.id&&shown.generation>0);
      await captureLayout(side);
    }
    openMini();await wait(200);
    check('reopening composer after dragging retains unsent draft',composerWanted&&await mini.webContents.executeJavaScript('document.querySelector("#message").value==="拖动前未发送的草稿"'));
    closeMini();
    for(const side of ['left','right']){
      const origin=await start(),a=origin.area,b=origin.bounds,v=origin.visible;
      await move(side==='left'?a.x-v.x-b.x-65:a.x+a.width-v.x-v.width-b.x+65,a.y-v.y-b.y-65);
      endDrag();await wait(280);await captureLayout('top-'+side);
    }
    await start('standing','free');await move(0,30);endDrag();await wait(100);check('free mode holds sitting',poseHold.get(Date.now())==='sitting'&&currentPose()==='sitting');
    poseHold.until=Date.now()-1;behavior.until=Date.now()-1;tick();check('free mode resumes after one minute expiry',poseHold.get(Date.now())===null);
    await start('standing','fixed','bottom');await move(0,30);check('bottom-only activity still detects downward pressure',drag.pose==='sitting');endDrag(true);check('cancel does not persist pose or speak',state.settings.pose==='standing');
    await start();await move(0,30);endDrag(true);await wait(100);check('cancel clears feedback and timer precision',!drag&&!windowMover.timing);
    await start();cursor={x:cursor.x,y:cursor.y+30};const pending=endDrag();await wait(400);check('final mouse-up pressure waits for the new silhouette before commit',pending.pending&&!drag&&state.settings.pose==='sitting');
    openPanel('interaction');await wait(700);await touchApiSmoke(check);openPanel('library');await wait(500);
    check('edge defaults remain zero in backend',touchLibrary.list().defaults['edge-top']===0);
    check('panel shows event choices and candidate-first rules',await panel.webContents.executeJavaScript('document.body.textContent.includes("候选直接用于互动") && document.body.textContent.includes("顶边受挤")'));
    check('library navigation exposes offline text editor and daily parameters',await panel.webContents.executeJavaScript('!document.querySelector("#library").hidden && !document.querySelector("#library-local-text").disabled && document.querySelector(".library-config").open'));
    const savedLibrary=touchLibrary,savedGenerator=touchGenerator;let mockCalls=0;
    try{
      setSettings({pose:'standing',behaviorMode:'fixed',activityArea:'screen'});
      touchLibrary=new TouchCache.TouchLibrary();touchLibrary.settings({enabled:true,combos:[{id:'standing:work:helmet',counts:{'edge-top':2}}]});
      touchGenerator=new TouchCache.LibraryGenerator(touchLibrary,async()=>{mockCalls++;return JSON.stringify({parts:[{part:'edge-top',lines:[{text:'到顶了，往下挪一点。',category:'special',suitable:true},{text:'留点地方。',category:'normal',suitable:true}]}]});});
      const options=touchSetup();options.config={...options.config,baseUrl:'http://127.0.0.1/mock',model:'in-process-stub'};await touchGenerator.run(options);
      broadcast();await wait(300);
      await panel.webContents.executeJavaScript(`document.querySelector('#library-view').value='drafts';document.querySelector('#library-view').dispatchEvent(new Event('change'));`);await wait(200);
      await panel.webContents.executeJavaScript(`document.querySelector('.library-entry:last-child > button').click();const form=document.querySelector('.library-edit');form.querySelector('textarea').value='往下挪一点，别顶着。';form.requestSubmit();`);await wait(250);
      check('candidate text can be edited in the library without generation',touchLibrary.data.drafts.some(row=>row.text==='往下挪一点，别顶着。')&&mockCalls===1);
      await panel.webContents.executeJavaScript(`document.querySelector('#library-local-scope').value='edge';document.querySelector('#library-local-scope').dispatchEvent(new Event('change'));document.querySelector('#library-local-part').value='edge-bottom';document.querySelector('#library-local-part').dispatchEvent(new Event('change'));`);await wait(200);
      check('edge editor hides clothing and exposes all six independent events',await panel.webContents.executeJavaScript(`document.querySelector('#library-local-combo-wrap').hidden && document.querySelector('#library-local-part').options.length===6 && document.querySelectorAll('.library-counts input[aria-label*=顶边受挤]').length===1`));
      await panel.webContents.executeJavaScript(`document.querySelector('#library-local-text').value='坐到底了，别压了。';document.querySelector('#library-local-text').dispatchEvent(new Event('input'));document.querySelector('#library-local-save').click();`);await wait(250);
      check('offline editor saves seated pressure line without a model request',touchLibrary.data.localOverrides?.['screen-edges']?.['edge-bottom']?.[0]==='坐到底了，别压了。'&&mockCalls===1);
      await panel.webContents.executeJavaScript("window.scrollTo(0,0);document.querySelector('main').scrollTop=0");await wait(100);
      fs.writeFileSync(path.join(QA,'dialogue-library-desktop.png'),(await panel.webContents.capturePage()).toPNG());
      const panelBounds=panel.getBounds();panel.setSize(760,700);await wait(250);check('library fits compact panel width',await panel.webContents.executeJavaScript('document.documentElement.scrollWidth<=innerWidth'));fs.writeFileSync(path.join(QA,'dialogue-library-compact.png'),(await panel.webContents.capturePage()).toPNG());panel.setBounds(panelBounds);
      await panel.webContents.executeJavaScript(`document.querySelector('#library-local-part').value='edge-sit';document.querySelector('#library-local-part').dispatchEvent(new Event('change'));`);await wait(200);
      await panel.webContents.executeJavaScript(`document.querySelector('#library-local-text').value='还是坐着舒服（坐下隔离测试）。';document.querySelector('#library-local-text').dispatchEvent(new Event('input'));document.querySelector('#library-local-save').click();`);await wait(250);
      for(const activityArea of ['screen','bottom']){
        await start('standing','fixed',activityArea);await move(0,30);await move(0,65);endDrag();await wait(180);
        check(activityArea+' continuous downward drag plays edited sit line',lastSpeech.event==='edge-sit'&&lastSpeech.source==='edge-local-edited'&&lastSpeech.text==='还是坐着舒服（坐下隔离测试）。'&&mockCalls===1);
      }
      await start('sitting');await move(0,45);endDrag();await wait(180);check('seated pressure plays saved offline line',lastSpeech.source==='edge-local-edited'&&lastSpeech.text==='坐到底了，别压了。'&&mockCalls===1);
      setSettings({outfit:'casual'});speechWanted=false;lastEdgeSpeech=-Infinity;edgeReply({pose:'sitting',edge:{event:'edge-bottom'}});check('changing outfit keeps the same shared edge response without generation',lastSpeech.source==='edge-local-edited'&&lastSpeech.text==='坐到底了，别压了。'&&mockCalls===1);
      const origin=await start();await move(0,origin.area.y-origin.visible.y-origin.bounds.y-65);const d=drag,random=Math.random;
      try{Math.random=()=>0;endDrag();}finally{Math.random=random;}
      check('edge drop uses unretained model candidate without a new request',lastSpeech.source==='edge-library'&&mockCalls===1&&touchLibrary.data.retained.length===0);
      const once=JSON.stringify(touchLibrary.data.usedSpecial);speechWanted=false;edgeReply(d);check('edge cooldown does not consume another line',JSON.stringify(touchLibrary.data.usedSpecial)===once&&mockCalls===1);
      lastEdgeSpeech=-Infinity;speechWanted=true;lastSpeech={text:'正在普通聊天。'};edgeReply(d);check('busy speech does not consume a special',JSON.stringify(touchLibrary.data.usedSpecial)===once);
    }finally{touchLibrary=savedLibrary;touchGenerator=savedGenerator;}
    const savedSettings=state.settings,savedPack=customPack;
    try{
      state.settings={...savedSettings,mode:'custom'};customPack={states:{idle:['test-only']}};
      check('custom pack without sit cannot claim a seated pose',!canEdgePose('sitting')&&canEdgePose('standing'));
      customPack.states.sit=['test-only'];check('custom pack supports only supplied front poses',canEdgePose('sitting')&&!canEdgePose('back-sitting'));
      state.settings={...savedSettings,mode:'original',outfit:'suit',adultMode:false};check('missing back artwork does not silently change orientation',!canEdgePose('back-sitting'));
      state.settings={...savedSettings,mode:'original',outfit:'work',adultMode:false};const store=workshopStore(),body=Appearance.resolve({composition:art},state.settings,'sitting').body,oldPrivacy=store.assetPrivacy[body];
      try{store.assetPrivacy[body]=true;check('private target body is not used without adult permission',!canEdgePose('sitting'));}finally{if(oldPrivacy===undefined)delete store.assetPrivacy[body];else store.assetPrivacy[body]=oldPrivacy;}
    }finally{state.settings=savedSettings;customPack=savedPack;}
    check('no renderer errors',smokeConsoleErrors.length===0);report.consoleErrors=smokeConsoleErrors;
  }catch(error){report.errors.push(error.stack);}
  finally{if(drag)endDrag(true);screen.getCursorScreenPoint=originalCursor;windowMover.startSystemDrag=originalSystem;}
  report.ok=report.errors.length===0;fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,app.isPackaged?'edge-packaged-report.json':'edge-smoke-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
}
async function smokeTest(){
  const report={checks:[],errors:smokeConsoleErrors};
  const recordConsole=(_e,details,msg)=>{if((details?.level??details)>=3)report.errors.push(details?.message??msg);};
  pet.webContents.on('console-message',recordConsole);
  const check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw new Error(name);};
  try{
    await new Promise(r=>setTimeout(r,1100));
    check('pet canvas rendered',await pet.webContents.executeJavaScript('window.__petReady === true'));
    check('alpha hit map received',hit?.mask?.some(v=>v>20));
    check('Windows native mover is available',process.platform!=='win32'||windowMover.available);
    const smokeArea=areaFor(pet.getBounds()),smokeCursor=screen.getCursorScreenPoint(),smokeBounds=pet.getBounds();movePet(smokeCursor.x<smokeArea.x+smokeArea.width/2?smokeArea.x+smokeArea.width-smokeBounds.width:smokeArea.x,smokeBounds.y);mover.reset(pet.getBounds().x);await new Promise(r=>setTimeout(r,100));pet.webContents.send('pet:hover',false);await new Promise(r=>setTimeout(r,760));
    report.initialHover={cursor:screen.getCursorScreenPoint(),bounds:pet.getBounds(),hover:lastHover,toolbar:await pet.webContents.executeJavaScript("({visible:document.querySelector('#toolbar').classList.contains('visible'),inert:document.querySelector('#toolbar').inert})")};
    check('toolbar is hidden and inert without hover',!report.initialHover.toolbar.visible&&report.initialHover.toolbar.inert);
    const point=await pet.webContents.executeJavaScript("(()=>{const c=document.querySelector('#pet'),r=c.getBoundingClientRect(),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let y=c.height*.35|0;y<c.height*.5;y+=2)for(let x=c.width*.45|0;x<c.width*.55;x+=2)if(d[(Math.floor(y)*c.width+Math.floor(x))*4+3]>200)return {x:Math.round(r.x+x/c.width*r.width),y:Math.round(r.y+y/c.height*r.height)}})()");
    const pointerClick=async()=>{const original=screen.getCursorScreenPoint;screen.getCursorScreenPoint=()=>({x:pet.getBounds().x+point.x,y:pet.getBounds().y+point.y});try{pet.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});pet.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});await new Promise(r=>setTimeout(r,70));}finally{screen.getCursorScreenPoint=original;}};
    await pointerClick();await new Promise(r=>setTimeout(r,340));
    check('single pointer click speaks locally without opening or focusing a scene',!sceneWindow&&!!lastSpeech?.part);
    await pointerClick();await pointerClick();await new Promise(r=>setTimeout(r,340));
    check('double pointer click opens full scene',!!sceneWindow);sceneWindow.close();await new Promise(r=>setTimeout(r,120));
    pet.webContents.send('pet:hover',true);await new Promise(r=>setTimeout(r,80));
    await ensureToolbarWindow();check('hover reveals independent compact toolbar',toolbarWanted&&toolbarWindow.isVisible()&&await toolbarWindow.webContents.executeJavaScript('window.__toolbarReady===true'));
    await dragSmoke(check,report,'standing');await dragSmoke(check,report,'sitting');
    await fastDragSmoke(check);
    setSettings({lockSize:true});const lockedHeight=state.settings.height;setSettings({height:lockedHeight+20});check('size lock blocks scaling',state.settings.height===lockedHeight);setSettings({lockSize:false});
    movePet(pet.getBounds().x,smokeArea.y+100);mover.reset(pet.getBounds().x);const resizeBefore=pet.getBounds();setSettings({height:lockedHeight-15});await new Promise(r=>setTimeout(r,240));const resizeAfter=pet.getBounds();report.resize={before:resizeBefore,after:resizeAfter};
    check('animated scaling preserves foot baseline and center',Math.abs(resizeBefore.y+resizeBefore.height-resizeAfter.y-resizeAfter.height)<=1&&Math.abs(resizeBefore.x+resizeBefore.width/2-resizeAfter.x-resizeAfter.width/2)<=1);
    setSettings({focusMode:true});await new Promise(r=>setTimeout(r,80));check('focus hides bubble and toolbar and releases mouse',ignored&&!speechWindow?.isVisible()&&await pet.webContents.executeJavaScript("document.querySelector('#toolbar').inert"));
    setSettings({focusMode:false,clickThrough:true});await new Promise(r=>setTimeout(r,80));check('explicit pass-through can be recovered through settings',ignored);setSettings({clickThrough:false});
    hidePet();check('quick hide preserves running pet',!pet.isVisible());showPet();check('quick show restores pet',pet.isVisible());
    // Let the sitting-to-standing transition and resized alpha map settle first.
    await new Promise(r=>setTimeout(r,500));
    const edgeArea=areaFor(pet.getBounds());let edgeBounds=pet.getBounds();let edgeVisible=G.silhouette(hit,edgeBounds);let edge=place({...edgeBounds,x:edgeArea.x-1000});movePet(edge.x,edge.y);mover.reset(pet.getBounds().x);await new Promise(r=>setTimeout(r,300));
    edgeBounds=pet.getBounds();edgeVisible=G.silhouette(hit,edgeBounds);report.leftEdge={bounds:edgeBounds,visible:edgeVisible,target:edge,area:edgeArea,displays:displays.map(d=>({bounds:d.bounds,scale:d.scaleFactor})),physical:windowMover.physicalBounds()};check('visible character reaches left edge through transparent padding',Math.abs(edgeBounds.x+edgeVisible.x-edgeArea.x)<6);
    edge=place({...edgeBounds,x:edgeArea.x+edgeArea.width-edgeVisible.x-edgeVisible.width+5});movePet(edge.x,edge.y);mover.reset(pet.getBounds().x);await new Promise(r=>setTimeout(r,300));
    edgeBounds=pet.getBounds();edgeVisible=G.silhouette(hit,edgeBounds);report.edge={bounds:edgeBounds,visible:edgeVisible,target:edge,area:edgeArea,displays:displays.map(d=>({bounds:d.bounds,scale:d.scaleFactor})),physical:windowMover.physicalBounds()};check('visible character reaches right edge through transparent padding',Math.abs(edgeBounds.x+edgeVisible.x+edgeVisible.width-edgeArea.x-edgeArea.width)<6);
    speak({text:'坐下来也能说话。',animation:'talk'});await new Promise(r=>setTimeout(r,100));const standingBubble=speechWindow.getBounds().y;
    await speechWindow.webContents.executeJavaScript("document.querySelector('#line').click()");await captureMessageLayout('desktop-standing');
    doAction('sitChat');await new Promise(r=>setTimeout(r,600));
    check('sitting conversation remains awake and lowers bubble to head height',!S.sleeping(state)&&speechWindow.getBounds().y>standingBubble+30&&await pet.webContents.executeJavaScript("window.__faceState.mouth!=='mouth-sleep'"));
    fs.writeFileSync(path.join(QA,'pet-edge-sitting-chat.png'),(await pet.webContents.capturePage()).toPNG());fs.writeFileSync(path.join(QA,'speech-sitting.png'),(await speechWindow.webContents.capturePage()).toPNG());
    await speechWindow.webContents.executeJavaScript("document.querySelector('#line').click()");await captureMessageLayout('desktop-sitting');
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'pet.png'),(await pet.webContents.capturePage()).toPNG());
    const before=state.interactions.pet;await pet.webContents.executeJavaScript("window.desket.action('pet')");check('interaction saves state without affection',state.interactions.pet> (before||0)&&!Object.hasOwn(state,'affection'));
    setSettings({pose:'sitting',outfit:'casual'});await new Promise(r=>setTimeout(r,400));
    fs.writeFileSync(path.join(QA,'pet-sitting.png'),(await pet.webContents.capturePage()).toPNG());
    openPanel('companion');await new Promise(r=>panel.webContents.once('did-finish-load',r));await new Promise(r=>setTimeout(r,500));
    check('panel initialized',await panel.webContents.executeJavaScript('window.__panelReady === true'));
    check('resource selection and import controls stay hidden and inert',await panel.webContents.executeJavaScript("['character-package-options','pack-options'].every(id=>{const e=document.getElementById(id);return e.hidden&&e.inert&&e.getClientRects().length===0})"));
    check('home exposes three care rows and all eleven daily actions',await panel.webContents.executeJavaScript("(()=>{const rows=[...document.querySelectorAll('.stat-grid article')].map(e=>e.getBoundingClientRect()),actions=[...document.querySelectorAll('#companion [data-action]')].map(e=>e.dataset.action);return rows.length===3&&rows.every(r=>r.width>0&&r.height>0)&&['pet','feed','play','hug','voice','wine','drink','groom','massage','bath','rest'].every(id=>actions.includes(id))&&!document.querySelector('#mood-label')&&!document.querySelector('#companion [data-action=festival]')})()"));
    const desktopLabels=desktopMenu().map(item=>item.label);
    check('desktop menu retains its other actions and omits the scene interaction entry',['打开对话窗口','陪伴手记','短语音','切换衣服','切换表情','姿态','剧情播放','点击与边缘台词','偏好设置'].every(label=>desktopLabels.includes(label))&&!desktopLabels.some(label=>label.includes('场景互动')||label.includes('情景互动')));
    const stableHome=homeCard.id;broadcast();broadcast();check('ordinary broadcasts never randomize the home dialogue',homeCard.id===stableHome);
    panel.hide();await new Promise(r=>setTimeout(r,80));check('hidden panel suspends portrait rendering',await panel.webContents.executeJavaScript('window.__panelPortraits.every(p=>p.active===false)'));revealPanel(panel);await new Promise(r=>setTimeout(r,80));check('visible panel resumes portrait rendering',await panel.webContents.executeJavaScript('window.__panelPortraits.every(p=>p.active===true)'));
    check('desktop preferences and available displays are rendered',await panel.webContents.executeJavaScript("document.querySelector('#careMode').value==='light' && document.querySelector('#displayId').options.length>=2 && !!document.querySelector('#lockPosition')"));
    check('panel visible after hidden launcher',panel.isVisible());
    panel.webContents.on('console-message',recordConsole);
    fs.writeFileSync(path.join(QA,'panel.png'),(await panel.webContents.capturePage()).toPNG());
    const bathBefore={pose:state.settings.pose,outfit:state.settings.outfit,cleanliness:state.cleanliness};
    startBath();const waitBath=async view=>{for(let i=0;i<50;i++){await new Promise(r=>setTimeout(r,60));if(await roleInteraction.bathWindow.webContents.executeJavaScript(`window.__bathReady===true && window.__bathView===${JSON.stringify(view)}`))return true;}return false;};
    check('bath preparation uses a clothed head without changing desktop outfit',await waitBath('head')&&state.settings.outfit===bathBefore.outfit);
    roleInteraction.bathWindow.close();await new Promise(r=>setTimeout(r,60));check('cancelled bath never awards cleanliness',Math.abs(state.cleanliness-bathBefore.cleanliness)<.1);
    state.cleanliness=30;startBath();check('new bath session initializes',await waitBath('head'));
    await roleInteraction.bathWindow.webContents.executeJavaScript('(async()=>window.desket.bathNext((await window.desket.get()).bathSession.id))()');
    check('ordinary washing only renders the protected soap composite',await waitBath('foam')&&await roleInteraction.bathWindow.webContents.executeJavaScript("window.__bathPortrait.state.settings.outfit==='bath-safe'"));
    fs.writeFileSync(path.join(QA,'bath-foam.png'),(await roleInteraction.bathWindow.webContents.capturePage()).toPNG());
    const bathId=roleInteraction.bathSession.id;setSettings({adultMode:true});setSettings({adultMode:false});await new Promise(r=>setTimeout(r,100));
    check('adult mode changes never expose an unprotected bath body',await roleInteraction.bathWindow.webContents.executeJavaScript("window.__bathView==='foam' && window.__bathPortrait.state.settings.outfit==='bath-safe'"));
    await roleInteraction.bathWindow.webContents.executeJavaScript('(async()=>window.desket.bathNext((await window.desket.get()).bathSession.id))()');check('rinsing switches to head-only view',await waitBath('head'));
    await roleInteraction.bathWindow.webContents.executeJavaScript('(async()=>window.desket.bathNext((await window.desket.get()).bathSession.id))()');
    check('bath completion awards once and preserves desktop pose',Math.abs(state.cleanliness-65)<.1&&state.settings.pose===bathBefore.pose&&advanceBath(bathId).error);
    await new Promise(r=>setTimeout(r,160));fs.writeFileSync(path.join(QA,'bath-finish.png'),(await roleInteraction.bathWindow.webContents.capturePage()).toPNG());roleInteraction.bathWindow.close();
    check('isolated renderer',await panel.webContents.executeJavaScript("typeof require === 'undefined' && typeof bunji.get === 'function'"));
    const failure=await panel.webContents.executeJavaScript("window.desket.chat('测试消息')");check('unconfigured AI gives recoverable error',!!failure.error&&!chatController);
    await panel.webContents.executeJavaScript("window.desket.settings({walking:true})");check('preferences IPC',state.settings.walking);
    setSettings({outfit:'work',pose:'standing',helmet:true});
    await speechWindow.webContents.executeJavaScript('for(let i=0;i<20;i++)document.querySelector("#line").click()');
    for(let i=0;i<100&&replyInteraction.blocked();i++)await new Promise(r=>setTimeout(r,25));
    await pet.webContents.executeJavaScript("window.desket.part('crown')");
    sceneWindow.webContents.on('console-message',recordConsole);
    const waitScene=async(scene,helmet)=>{for(let i=0;i<60;i++){await new Promise(r=>setTimeout(r,80));if(await sceneWindow.webContents.executeJavaScript(`window.__sceneReady === true && window.__sceneKey.split(':').at(-1)===${JSON.stringify(scene)} && document.querySelector('#helmet').checked === ${helmet}`))return true;}return false;};
    check('home location and safety helmet render independently',await waitScene('home',true));
    await new Promise(r=>setTimeout(r,250));
    check('scene canvas contains visible original art',await sceneWindow.webContents.executeJavaScript("(()=>{const p=window.__scenePortrait;return p.ready&&p.box&&p.ctx.getImageData(0,0,p.canvas.width,p.canvas.height).data.some((v,i)=>i%4===3&&v>20)})()"));
    check('scene has a composer and floating bubble without part buttons',await sceneWindow.webContents.executeJavaScript("document.querySelectorAll('[data-part]').length === 0 && !!document.querySelector('#message') && !!document.querySelector('#stage #bubble')"));
    const verifyParts=async(points)=>sceneWindow.webContents.executeJavaScript(`(()=>{const p=window.__scenePortrait,b=p.box,top=p.info.contentTop||0;return Object.entries(${JSON.stringify(points)}).every(([part,[u,v]])=>p.partAt(b.x+u*b.width,b.y+(top+(1-top)*v)*b.height)===part)})()`);
    check('standing visible body clicks identify all 13 regions',await verifyParts({ears:[.38,.04],crown:[.46,.06],nose:[.44,.12],chin:[.44,.19],torso:[.20,.29],hand:[.15,.59],chest:[.45,.38],nipples:[.28,.34],abdomen:[.45,.48],groin:[.46,.60],legs:[.33,.80],feet:[.67,.975],tail:[.835,.84]}));
    fs.writeFileSync(path.join(QA,'scene-work.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    const first=sceneContext.text;await sceneWindow.webContents.executeJavaScript("window.desket.part('crown')");await new Promise(r=>setTimeout(r,100));check('scene interaction rotates character dialogue',sceneContext.text!==first);
    for(const part of ['chest','abdomen','groin','feet','tail']){await sceneWindow.webContents.executeJavaScript(`window.desket.part(${JSON.stringify(part)})`);check('new '+part+' response preserves clothing and source',sceneContext.part===part&&sceneContext.outfit==='work'&&sceneContext.sourceIds.length&&!!sceneContext.face);}
    await new Promise(r=>setTimeout(r,250));
    check('scene interactions never start a desktop reply',!pet.isVisible()&&!lastSpeech&&!speechWanted&&!speechWindow?.isVisible());
    // Rapid local interactions queue in the scene rather than interrupting its current sentence.
    check('rapid local dialogue is playing or queued in the scene',await sceneWindow.webContents.executeJavaScript(`(()=>{const s=window.__sceneSpeechState();return s.current===${JSON.stringify(sceneContext.text)}||s.queued.includes(${JSON.stringify(sceneContext.text)})})()`));
    await new Promise(r=>setTimeout(r,650));
    check('reaction settles to the currently playing dialogue expression',await sceneWindow.webContents.executeJavaScript("(()=>{const s=window.__sceneSpeechState();return s.face && window.__scenePortrait.face.emotion===s.face.settle})()"));
    fs.writeFileSync(path.join(QA,'scene-tail-reaction.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    await sceneWindow.webContents.executeJavaScript("window.desket.settings({helmet:false})");check('helmet removal preserves actual home location',await waitScene('home',false));
    fs.writeFileSync(path.join(QA,'scene-break.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    setSettings({outfit:'casual',pose:'sitting'});check('home scene and seated rendering',await waitScene('home',false));
    await new Promise(r=>setTimeout(r,120));
    check('seated visible body clicks identify all 13 regions',await verifyParts({ears:[.38,.05],crown:[.46,.06],nose:[.44,.18],chin:[.44,.27],torso:[.20,.36],hand:[.12,.77],chest:[.45,.49],nipples:[.28,.47],abdomen:[.45,.66],groin:[.47,.82],legs:[.65,.89],feet:[.33,.97],tail:[.90,.90]}));
    fs.writeFileSync(path.join(QA,'scene-home-sitting.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    for(const pose of ['standing','sitting']){
      await panel.webContents.executeJavaScript(`window.desket.settings({outfit:'suit',pose:'${pose}',helmet:true})`);
      check('suit '+pose+' scene renders in normal mode',await waitScene('home',true)&&sceneContext.helmet===false);
      await new Promise(r=>setTimeout(r,200));
      check('suit '+pose+' desktop and controls render',state.settings.outfit==='suit'&&!state.settings.adultMode&&await pet.webContents.executeJavaScript('window.__petReady')&&await panel.webContents.executeJavaScript("document.querySelector('#outfit').value==='suit' && document.querySelector('#appearance-status').textContent.includes('西装') && document.querySelector('#helmet').disabled"));
      fs.writeFileSync(path.join(QA,`scene-suit-${pose}.png`),(await sceneWindow.webContents.capturePage()).toPNG());
    }
    setSettings({helmet:false});
    await sceneWindow.webContents.executeJavaScript("window.desket.action('festival')");check('festival clothing works in normal mode without changing location',await waitScene('home',false));
    fs.writeFileSync(path.join(QA,'scene-festival.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    await panel.webContents.executeJavaScript("window.desket.settings({adultMode:false,outfit:'zenra'})");check('adult outfit is blocked by default',state.settings.outfit==='work'&&!state.settings.adultMode);
    await panel.webContents.executeJavaScript("window.desket.settings({adultMode:true,adultAuto:true})");await panel.webContents.executeJavaScript("window.desket.action('rest')");check('rest preserves clothing and automatic undressing stays disabled',state.settings.outfit==='work'&&!state.settings.adultAuto);
    setSettings({outfit:'hanra'});
    check('adult rest scene follows setting',await waitScene('home',false));
    setSettings({outfit:'zenra'});check('manual adult clothing preserves actual location',await waitScene('home',false));
    await panel.webContents.executeJavaScript("window.desket.settings({adultMode:false})");check('adult mode off restores work outfit',state.settings.outfit==='work');
    check('adult mode off restores a clothed scene at the same location',await waitScene('home',false));
    await sceneWindow.webContents.executeJavaScript('window.desket.closeScene()');await new Promise(r=>setTimeout(r,120));check('closing scene preserves pet',!sceneWindow&&pet&&!pet.isDestroyed());
    if(S.sleeping(state))doAction('rest');
    setSettings({adultMode:true,outfit:'zenra'});normalAppearance();check('ordinary appearance shortcut disables adult modes immediately',state.settings.outfit==='work'&&!state.settings.adultMode&&!state.settings.adultAuto);
    setSettings({pose:'standing',helmet:true});panel.webContents.send('panel:tab','interaction');await new Promise(r=>setTimeout(r,220));
    check('redesigned interaction panel and controls initialize',await panel.webContents.executeJavaScript("!document.querySelector('#interaction').hidden && document.querySelectorAll('#panel-parts button:not([hidden])').length === 13 && document.querySelector('#appearance-status').textContent.includes('工作服')"));
    fs.writeFileSync(path.join(QA,'interaction-panel.png'),(await panel.webContents.capturePage()).toPNG());
    const panelSize=panel.getBounds();panel.setSize(760,610);await new Promise(r=>setTimeout(r,140));
    check('control panel has no horizontal overflow at minimum size',await panel.webContents.executeJavaScript('document.documentElement.scrollWidth <= innerWidth'));
    fs.writeFileSync(path.join(QA,'interaction-panel-small.png'),(await panel.webContents.capturePage()).toPNG());panel.setSize(panelSize.width,panelSize.height);
    await panel.webContents.executeJavaScript("window.desket.settings({pose:'sitting'})");
    await panel.webContents.executeJavaScript("window.desket.settings({walking:true})");await new Promise(r=>setTimeout(r,500));check('walking preserves layered rendering',await pet.webContents.executeJavaScript('window.__petReady === true'));
    remember();persist();check('state round trip',S.load(stateFile).settings.pose==='sitting');
    check('no plaintext credentials in state',!fs.readFileSync(stateFile,'utf8').includes('apiKey'));
    await touchApiSmoke(check);
    const http=require('node:http');
    let mockDelay=0,mockStatus=200;const receivedBodies=[];
    const mock=http.createServer((req,res)=>{let body='';req.setEncoding('utf8');req.on('data',chunk=>body+=chunk);req.on('end',()=>{receivedBodies.push(body);const responseStatus=mockStatus;setTimeout(()=>{if(res.destroyed)return;res.statusCode=responseStatus;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'辛苦了，先喝口水。'}}]}));},mockDelay);});});
    await new Promise(r=>mock.listen(0,'127.0.0.1',r));
    try{
      const result=await panel.webContents.executeJavaScript(`window.desket.saveAI({baseUrl:'http://127.0.0.1:${mock.address().port}/v1',model:'mock-local',apiKey:'smoke-only-key'})`);
      check('AI configuration through isolated IPC',result.ok);
      doAction('rest');
      const chat=await panel.webContents.executeJavaScript("window.desket.chat('今天工作有点累。')");check('AI response round trip',chat.ok&&state.history.at(-1).content==='辛苦了，先喝口水。');
      check('chat wakes rest state into awake seated conversation',!S.sleeping(state)&&state.settings.pose==='sitting');
      check('secret is absent from renderer snapshot',await panel.webContents.executeJavaScript("window.desket.get().then(s=>!JSON.stringify(s).includes('smoke-only-key'))"));
      openMini();await new Promise(r=>mini.webContents.once('did-finish-load',r));await new Promise(r=>setTimeout(r,200));mini.webContents.on('console-message',recordConsole);
      report.composer={resizable:mini.isResizable(),dom:await mini.webContents.executeJavaScript("({ready:window.__miniReady,log:!!document.querySelector('#log'),header:!!document.querySelector('header')})"),bounds:mini.getBounds(),target:floatBounds().composer};
      check('desktop composer has no history list and is compact near the toolbar',!report.composer.resizable&&report.composer.dom.ready&&!report.composer.dom.log&&!report.composer.dom.header&&Math.abs(report.composer.bounds.y+report.composer.bounds.height-report.composer.target.y-report.composer.target.height)<=2);
      await mini.webContents.executeJavaScript("document.querySelector('#message').value='轻聊天测试';document.querySelector('#form').requestSubmit()");
      for(let i=0;i<30;i++){await new Promise(r=>setTimeout(r,50));if(!chatController&&state.history.at(-2)?.content==='轻聊天测试')break;}
      check('light chat sends once and clears pending message',state.history.at(-2)?.content==='轻聊天测试'&&await mini.webContents.executeJavaScript("document.querySelector('#message').value==='' && !document.querySelector('#send').disabled"));
      fs.writeFileSync(path.join(QA,'mini-chat.png'),(await mini.webContents.capturePage()).toPNG());
      speak({text:'这是桌面本地长台词'.repeat(20),emotion:'neutral'});await new Promise(r=>setTimeout(r,100));
      check('long local reply stays losslessly in one scrollable card',await speechWindow.webContents.executeJavaScript("window.__speechState().pages.length===1 && window.__speechState().pages.join('')==='这是桌面本地长台词'.repeat(20)"));
      await speechWindow.webContents.executeJavaScript("document.querySelector('#line').click()");check('first advance reveals the page without skipping it',await speechWindow.webContents.executeJavaScript("window.__speechState().complete && window.__speechState().page===0"));
      check('pagination footer removed and long body scrolls',await speechWindow.webContents.executeJavaScript("!document.querySelector('#pages')&&document.querySelector('#line').scrollHeight>document.querySelector('#line').clientHeight"));await new Promise(r=>setTimeout(r,80));
      fs.writeFileSync(path.join(QA,'speech-long.png'),(await speechWindow.webContents.capturePage()).toPNG());
      check('message card removes speaker heading and close button',await speechWindow.webContents.executeJavaScript("!document.querySelector('header')&&!document.querySelector('#close')"));
      const speechBefore=await speechWindow.webContents.executeJavaScript('window.__speechState()'),boundsBefore=speechWindow.getBounds();
      for(let i=0;i<40;i++){setRenderActivity();positionFloats();}await new Promise(r=>setTimeout(r,100));
      check('repeated layout and activity notifications do not restart or move a read page',await speechWindow.webContents.executeJavaScript(`window.__speechState().starts===${speechBefore.starts} && window.__speechState().page===${speechBefore.page}`)&&JSON.stringify(speechWindow.getBounds())===JSON.stringify(boundsBefore));
      await speechWindow.webContents.executeJavaScript("(()=>{for(let i=0;i<20;i++){const s=window.__speechState();if(!s.complete)document.querySelector('#line').click();if(s.page<s.pages.length-1)document.querySelector('#next').click();else{document.querySelector('#line').click();break;}}})()");await new Promise(r=>setTimeout(r,80));
      check('reading the final page then clicking closes the message',!speechWanted&&!speechWindow.isVisible());
      mockDelay=700;await mini.webContents.executeJavaScript("document.querySelector('#message').value='取消测试';document.querySelector('#form').requestSubmit()");await new Promise(r=>setTimeout(r,100));
      check('light chat shows waiting and cancellation controls',!!chatController&&await mini.webContents.executeJavaScript("!document.querySelector('#cancel').hidden && document.querySelector('#send').disabled"));
      await mini.webContents.executeJavaScript("document.querySelector('#cancel').click()");for(let i=0;i<25&&chatController;i++)await new Promise(r=>setTimeout(r,30));await new Promise(r=>setTimeout(r,80));
      check('cancelled chat restores retry text without committing history',state.history.length===4&&!chatController&&await mini.webContents.executeJavaScript("document.querySelector('#message').value==='取消测试' && !document.querySelector('#send').disabled"));
      mockDelay=0;mockStatus=503;await mini.webContents.executeJavaScript("document.querySelector('#message').value='故障测试';document.querySelector('#form').requestSubmit()");await new Promise(r=>setTimeout(r,250));
      check('provider failure emits labeled local fallback without a successful AI turn',lastSpeech?.source==='local-fallback'&&lastSpeech.canon?.reason==='provider-error'&&lastSpeech.text===Canon.fallbackText);
      check('provider failure stays in status UI and local interaction still works',await mini.webContents.executeJavaScript("document.querySelector('#status').textContent.includes('503') && !document.querySelector('#send').disabled")&&!!doAction('hello').text&&state.history.length===4);mockStatus=200;
      const archived=await journal.list({kind:'chat'});check('failed and cancelled requests never become archived successful turns',archived.items.length===4&&!archived.items.some(r=>/取消测试|故障测试/.test(r.text)));
      await mini.webContents.executeJavaScript("(()=>{const m=document.querySelector('#message');m.value='输入法确认测试';m.dispatchEvent(new CompositionEvent('compositionstart'));m.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,isComposing:true}));m.dispatchEvent(new CompositionEvent('compositionend'));m.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));})()");await new Promise(r=>setTimeout(r,60));
      check('IME candidate confirmation does not submit a chat',state.history.length===4&&!chatController);

      await mini.webContents.executeJavaScript("(()=>{const m=document.querySelector('#message');m.value='第一行\\n第二行\\n第三行';m.dispatchEvent(new Event('input'));})()");await new Promise(r=>setTimeout(r,200));
      const multi=mini.getBounds(),mp=pet.getBounds(),mv=G.silhouette(hit,mp),ma=areaFor(mp);
      check('multiline composer grows without covering pet or leaving work area',multi.height>70&&!require('./ui-layout.cjs').intersects(multi,{...mv,x:mp.x+mv.x,y:mp.y+mv.y},0)&&multi.x>=ma.x&&multi.y>=ma.y&&multi.x+multi.width<=ma.x+ma.width&&multi.y+multi.height<=ma.y+ma.height);
      closeMini();await new Promise(r=>setTimeout(r,80));openMini();await new Promise(r=>setTimeout(r,80));
      check('closing and reopening composer preserves its draft',await mini.webContents.executeJavaScript("document.querySelector('#message').value==='第一行\\n第二行\\n第三行'"));
      await dragSmoke(check,report,'sitting');
      openMini();await new Promise(r=>setTimeout(r,120));
      await journal.append({id:'context-isolation-sentinel',time:Date.now(),kind:'event',role:'event',text:'PRIVATE_JOURNAL_SENTINEL_9384'});
      mockDelay=350;await mini.webContents.executeJavaScript("document.querySelector('#message').value='收起后继续等待';document.querySelector('#form').requestSubmit()");await new Promise(r=>setTimeout(r,70));closeMini();
      for(let i=0;i<25&&chatController;i++)await new Promise(r=>setTimeout(r,40));
      check('hiding composer leaves submitted request running and reply visible',state.history.at(-2)?.content==='收起后继续等待'&&speechWanted&&!composerWanted&&speechWindow.isVisible());mockDelay=0;
      check('chat requests contain only bounded context and never full journal',receivedBodies.every(body=>body.length<20000&&JSON.parse(body).messages.length<=14&&!body.includes('continuationCount')&&!body.includes('PRIVATE_JOURNAL_SENTINEL')));
      openMini();await new Promise(r=>setTimeout(r,80));
      speak({text:'新的短句。'});await new Promise(r=>setTimeout(r,50));speak({text:'替换后的话。'});await new Promise(r=>setTimeout(r,80));
      check('rapid replacement discards old text and reveal progress',await speechWindow.webContents.executeJavaScript("window.__speechState().pages.join('')==='替换后的话。' && window.__speechState().page===0"));
      mini.close();await new Promise(r=>setTimeout(r,80));
      panel.webContents.send('panel:tab','chat');await new Promise(r=>setTimeout(r,300));
      check('journal page renders full records without a chat composer',await panel.webContents.executeJavaScript("window.__journalReady && document.querySelectorAll('.journal-entry').length>0 && !document.querySelector('#chat-form')"));
      await panel.webContents.executeJavaScript("document.querySelector('[data-kind=chat]').click()");await new Promise(r=>setTimeout(r,150));
      check('journal type filter shows only successful chat records',await panel.webContents.executeJavaScript("[...document.querySelectorAll('.entry-kind')].every(e=>e.textContent==='聊天') && document.querySelectorAll('.journal-entry').length===6"));
      fs.writeFileSync(path.join(QA,'chat.png'),(await panel.webContents.capturePage()).toPNG());
      openMini();openLongChat();for(let i=0;i<40;i++){await new Promise(r=>setTimeout(r,50));if(await longChat.webContents.executeJavaScript('window.__longChatReady===true')&&await mini.webContents.executeJavaScript('window.__miniReady===true'))break;}
      check('full chat seeds recent context and has an independent composer',await longChat.webContents.executeJavaScript("window.__longChatReady===true && document.querySelectorAll('.entry:not(.pending)').length===6 && !!document.querySelector('#message')"));
      mockDelay=350;await longChat.webContents.executeJavaScript("document.querySelector('#message').value='长对话窗口测试';document.querySelector('#form').requestSubmit()");await new Promise(r=>setTimeout(r,60));
      const duplicate=await mini.webContents.executeJavaScript("window.desket.chat('不应重复发送')");check('desktop and full chat share a single pending request',!!duplicate.error&&!!chatController);
      await longChat.webContents.executeJavaScript("document.querySelector('#message').value='收起后保留的长对话草稿'");longChat.close();await new Promise(r=>setTimeout(r,80));check('full chat close hides without cancelling or destroying',!longChat.isVisible()&&!longChat.isDestroyed()&&!!chatController);
      for(let i=0;i<30&&chatController;i++)await new Promise(r=>setTimeout(r,30));openLongChat();await new Promise(r=>setTimeout(r,150));
      check('full chat retains draft and displays shared successful turns',await longChat.webContents.executeJavaScript("document.querySelector('#message').value==='收起后保留的长对话草稿' && document.querySelectorAll('.entry:not(.pending)').length===8"));
      const sessionIds=chatSession.slice(-2).map(r=>r.id),loggedChat=await journal.list({kind:'chat'});check('full chat and journal reuse identical message IDs without duplicates',sessionIds.every(id=>loggedChat.items.filter(r=>r.id===id).length===1));
      fs.writeFileSync(path.join(QA,'long-chat.png'),(await longChat.webContents.capturePage()).toPNG());
      mockDelay=650;const sessionLength=chatSession.length;await longChat.webContents.executeJavaScript("document.querySelector('#message').value='完整聊天取消测试';document.querySelector('#form').requestSubmit()");await new Promise(r=>setTimeout(r,70));await longChat.webContents.executeJavaScript("document.querySelector('#cancel').click()");for(let i=0;i<25&&chatController;i++)await new Promise(r=>setTimeout(r,30));await new Promise(r=>setTimeout(r,80));
      check('full chat cancellation keeps retry text and creates no successful turn',chatSession.length===sessionLength&&await longChat.webContents.executeJavaScript("document.querySelector('#message').value==='完整聊天取消测试' && !document.querySelector('#send').disabled"));longChat.hide();mockDelay=0;
      await journal.append(Array.from({length:70},(_,i)=>({id:'ui-page-'+i,time:Date.now()+i,kind:'interaction',role:'assistant',text:'本地分页测试 '+(i+1)+'：先歇一歇。'})));
      await panel.webContents.executeJavaScript("document.querySelector('[data-kind=all]').click()");await new Promise(r=>setTimeout(r,200));
      check('journal initially loads fifty records and offers older pages',await panel.webContents.executeJavaScript("document.querySelectorAll('.journal-entry').length===50 && !document.querySelector('#load-older').hidden"));
      await panel.webContents.executeJavaScript("document.querySelector('#load-older').click()");await new Promise(r=>setTimeout(r,200));
      check('journal loads older records without duplicating IDs',await panel.webContents.executeJavaScript("(()=>{const ids=[...document.querySelectorAll('.journal-entry')].map(e=>e.dataset.id);return ids.length>50&&new Set(ids).size===ids.length})()"));
      await panel.webContents.executeJavaScript("document.querySelector('#messages').scrollTop=0");
      await journal.append({id:'ui-scroll-new',time:Date.now()+100,kind:'event',role:'event',text:'新的相处记事。'});await new Promise(r=>setTimeout(r,100));
      check('new journal entries do not steal the reader scroll position',await panel.webContents.executeJavaScript("document.querySelector('#messages').scrollTop===0 && !document.querySelector('#new-records').hidden"));
      const writeClipboard=clipboard.writeText;let copied='';try{clipboard.writeText=t=>copied=t;await panel.webContents.executeJavaScript("document.querySelector('.copy-entry').click()");await new Promise(r=>setTimeout(r,50));check('copy full entry uses validated IPC',copied.length>0);}finally{clipboard.writeText=writeClipboard;}
      await panel.webContents.executeJavaScript("const date=document.querySelector('#journal-date');date.value='1999-01-01';date.dispatchEvent(new Event('change'))");await new Promise(r=>setTimeout(r,150));
      check('journal date filter can show an empty date',await panel.webContents.executeJavaScript("document.querySelectorAll('.journal-entry').length===0 && !!document.querySelector('.journal-empty')"));
      panel.webContents.send('panel:tab','settings');await new Promise(r=>setTimeout(r,300));
      fs.writeFileSync(path.join(QA,'settings.png'),(await panel.webContents.capturePage()).toPNG());
      check('resource management is absent from visible preferences',await panel.webContents.executeJavaScript("['character-package-import','character-package-select','import-pack','mode'].every(id=>document.getElementById(id).getClientRects().length===0)"));
      const archivedBefore=(await journal.list({kind:'chat'})).items.length;
      await panel.webContents.executeJavaScript("document.querySelector('[data-tab=bunji]').click();window.DesktopArchivePanel.show('settings');document.querySelector('#character-editor').open=true;document.querySelector('#story-groups').value='Message_18_5_10, not-a-group';document.querySelector('#story-drunk').checked=true;document.querySelector('#character-form').requestSubmit()");
      for(let i=0;i<25&&!state.story.unlockedGroups.includes('Message_18_5_10');i++)await new Promise(r=>setTimeout(r,40));
      check('story form persists confirmed context and removes invalid groups',state.story.unlockedGroups.join(',')==='Message_18_5_10,Message_35_3_0'&&state.story.relationshipBranch==='vow'&&state.story.drunk);
      check('story changes clear model memory but preserve archived dialogue',state.history.length===0&&(await journal.list({kind:'chat'})).items.length===archivedBefore);
      await panel.webContents.executeJavaScript("document.querySelector('#story-groups').scrollIntoView({block:'center'})");await new Promise(r=>setTimeout(r,100));
      fs.writeFileSync(path.join(QA,'canon-story-settings.png'),(await panel.webContents.capturePage()).toPNG());
      await panel.webContents.executeJavaScript("window.desket.character({story:{unlockedGroups:[],relationshipBranch:'none',drunk:false}})");
      await panel.webContents.executeJavaScript("window.desket.clearHistory()");check('chat memory resets without deleting archived dialogue',state.history.length===0&&(await journal.list({kind:'chat'})).items.length===archivedBefore);
    }finally{mock.closeAllConnections();await new Promise(r=>mock.close(r));}
    const fixture=path.join(QA,'fixture-pack');fs.mkdirSync(fixture,{recursive:true});fs.copyFileSync(path.join(ROOT,'assets/icon.png'),path.join(fixture,'idle.png'));
    fs.writeFileSync(path.join(fixture,'manifest.json'),JSON.stringify({name:'Import test fixture',fps:8,states:{idle:['idle.png']}}));
    const originalDialog=dialog.showOpenDialog;
    try{
      dialog.showOpenDialog=async()=>({canceled:false,filePaths:[fixture]});
      const imported=await panel.webContents.executeJavaScript('window.desket.importPack()');check('custom frame pack import',imported.ok&&state.settings.mode==='custom');
      await new Promise(r=>setTimeout(r,350));check('custom protocol frame renders',await pet.webContents.executeJavaScript('window.__petReady === true && document.querySelector("#pet").dataset.renderMode==="custom"'));
      setSettings({mode:'original'});for(let i=0;i<80;i++){if(await pet.webContents.executeJavaScript('window.__petReady&&document.querySelector("#pet").dataset.renderMode==="layered"'))break;await new Promise(r=>setTimeout(r,25));}customPack.states.idle=[`desket-asset://pack/${customPack.id}/frame-999.png`];setSettings({mode:'custom'});await new Promise(r=>setTimeout(r,350));
      check('missing animation frames fall back to original art with separate system notice',await pet.webContents.executeJavaScript("window.__petReady===true && !document.querySelector('#system-status').hidden && document.querySelector('#system-status').textContent.includes('回退')"));
      fs.writeFileSync(path.join(fixture,'manifest.json'),JSON.stringify({states:{idle:['../outside.png']}}));
      const bad=await panel.webContents.executeJavaScript('window.desket.importPack()');check('custom pack path traversal rejected',!!bad.error);
    }finally{dialog.showOpenDialog=originalDialog;setSettings({mode:'original'});}
    openMini();await new Promise(r=>setTimeout(r,180));
    for(const d of displays){
      setSettings({displayId:String(d.id),pose:'standing'});await new Promise(r=>setTimeout(r,160));const a=d.workArea;
      for(const [x,y]of [[a.x,a.y],[a.x+a.width,a.y],[a.x,a.y+a.height],[a.x+a.width,a.y+a.height]]){
        const target=place({...pet.getBounds(),x,y});movePet(target.x,target.y);mover.reset(pet.getBounds().x);speak({text:'我在这里。',source:'chat'});await new Promise(r=>setTimeout(r,130));
        const inside=w=>{const b=w.getBounds();return b.x>=a.x-2&&b.y>=a.y-2&&b.x+b.width<=a.x+a.width+2&&b.y+b.height<=a.y+a.height+2;};
        check(`floating windows stay readable at ${d.scaleFactor*100}% DPI corner ${x},${y}`,inside(mini)&&inside(speechWindow));
      }
    }
    check('renderer console clean',report.errors.length===0);
    const lateEvent={sender:pet.webContents,senderFrame:pet.webContents.mainFrame};
    quitting=true;pet.destroy();
    ipcMain.emit('pet:hit',lateEvent,{});
    ipcMain.emit('drag:start',lateEvent);
    check('late IPC after window destruction is ignored',!trusted(lateEvent)&&!fromPet(lateEvent));
    report.ok=true;
  }catch(e){report.ok=false;report.errors.push(e.stack);}
  await journal?.flush();fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'smoke-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
}
async function channelSceneSmokeTest(){
  const http=require('node:http'),report={ok:false,checks:[],errors:[]};let server,mode='ok',release;
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const check=(name,value)=>{report.checks.push({name,ok:!!value});if(!value)throw new Error(name);};
  const wait=async fn=>{for(let i=0;i<200;i++){if(await fn())return;await delay(40);}throw new Error('Channel/scene check timed out');};
  const originalSend=pet.webContents.send,originalLoad=BrowserWindow.prototype.loadFile;
  let desktopSpeeches=0;
  pet.webContents.send=function(channel,...args){if(channel==='pet:speech')desktopSpeeches++;return originalSend.call(this,channel,...args);};
  const sceneState=()=>sceneWindow.webContents.executeJavaScript('(()=>{const {current,face,queued}=window.__sceneSpeechState();return {current,face,queued};})()');
  const contains=(s,text)=>s.current===text||s.queued.includes(text);
  const readyScene=()=>wait(async()=>sceneWindow&&!sceneWindow.isDestroyed()&&sceneWindow.isVisible()&&await sceneWindow.webContents.executeJavaScript('window.__sceneReady===true'));
  try{
    server=http.createServer(async(req,res)=>{
      for await(const chunk of req){}const selected=mode;
      if(selected==='slow')await new Promise(r=>release=r);
      if(res.destroyed)return;
      res.setHeader('Content-Type','application/json');
      if(selected==='error'){res.writeHead(503).end('{}');return;}
      res.end(JSON.stringify({choices:[{message:{content:selected==='slow'?'这句晚些才到。':'先坐。喝口水。'}}]}));
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    state.ai={...state.ai,baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'channel-scene-mock'};key='mock-key';
    setSettings({autoSleep:false,behaviorMode:'fixed',walking:false,outfit:'work',pose:'standing',expression:'auto'});
    state.sleepOverride={value:false,until:Date.now()+3600000};
    check('isolated profile is used',dataDir!==path.join(app.getPath('appData'),'ExampleCharacterPet'));
    dismissChatForDrag();
    await wait(()=>!replyInteraction.blocked(chatController)&&!roleInteraction.touchWaiter.pending);
    openMini();
    report.composerStartup={created:!!mini,exclusive:replyInteraction.exclusive(),quitting,scene:!!sceneWindow};
    try{await wait(async()=>mini?.__ready&&await mini.webContents.executeJavaScript('window.__miniReady===true'));}
    catch(error){report.composerStartup={...report.composerStartup,rendererErrors:[...smokeConsoleErrors],ready:mini?.__ready===true,dom:mini&&!mini.isDestroyed()?await mini.webContents.executeJavaScript('({ready:window.__miniReady===true,api:!!window.desket,input:!!document.querySelector("#message"),url:location.href})'):null};throw error;}
    await mini.webContents.executeJavaScript("document.querySelector('#message').value='保留桌面草稿';document.querySelector('#message').dispatchEvent(new Event('input'))");
    await wait(()=>composerDraft==='保留桌面草稿');
    const count=desktopSpeeches,position=pet.getBounds();report.sceneOpen=openScene('crown');
    try{await readyScene();}catch(error){report.sceneStartup={created:!!sceneWindow,visible:!!sceneWindow?.isVisible(),rendererErrors:[...smokeConsoleErrors],dom:sceneWindow&&!sceneWindow.isDestroyed()?await sceneWindow.webContents.executeJavaScript('({ready:window.__sceneReady===true,status:document.querySelector("#status")?.textContent,url:location.href})'):null};throw error;}
    check('scene entry hides pet and all desktop floats without an opening reply card',!pet.isVisible()&&[mini,speechWindow,toolbarWindow].every(w=>!w||!w.isVisible())&&!speechWanted&&!lastSpeech&&desktopSpeeches===count);
    check('desktop draft survives scene entry',composerDraft==='保留桌面草稿');
    sceneWindow.minimize();await delay(120);check('minimizing the scene never reveals the pet',!pet.isVisible());
    showPet();await delay(120);check('show pet restores the scene instead',sceneWindow.isVisible()&&!sceneWindow.isMinimized()&&!pet.isVisible());
    await delay(50);togglePet();await delay(100);check('hide shortcut hides the scene without leaving scene mode',!sceneWindow.isVisible()&&!pet.isVisible());
    togglePet();await delay(100);check('show shortcut restores only the scene',sceneWindow.isVisible()&&!pet.isVisible());
    openMini();await delay(100);check('light chat shortcut focuses the scene input',!mini.isVisible()&&await sceneWindow.webContents.executeJavaScript("document.activeElement===document.querySelector('#message')"));
    setSettings({behaviorMode:'free',pose:'sitting'});
    await wait(()=>sceneWindow.webContents.executeJavaScript("window.__sceneReady===true&&window.__scenePortrait.pose==='sitting'"));
    check('scene pose changes work with the desktop movement loop suspended',currentPose()==='sitting'&&!pet.isVisible());
    setSettings({behaviorMode:'fixed',pose:'standing'});await readyScene();
    await sceneWindow.webContents.executeJavaScript('for(let i=0;i<30;i++)document.querySelector("#bubble").click()');
    await wait(()=>!replyInteraction.blocked(chatController));
    const beforeTouch=await sceneState(),touchResult=touchPart('tail');await delay(100);const afterTouch=await sceneState();
    report.localTouch={before:beforeTouch,after:afterTouch,blocked:!!touchResult?.bodyInteractionBlocked};
    check('local touch is delivered exactly once in the scene',!touchResult?.bodyInteractionBlocked&&[afterTouch.current,...afterTouch.queued].filter(text=>text===sceneContext.text).length===1&&desktopSpeeches===count);
    const normal=await sceneWindow.webContents.executeJavaScript("window.desket.chat('今天忙完了。')");
    check('scene chat reaches only the scene',normal.ok&&contains(await sceneState(),normal.text)&&!lastSpeech&&!speechWanted&&desktopSpeeches===count);
    check('busy scene defers reminders without overwriting its reply',(await deliverReminder({id:'scene-event-busy',text:'该休息一会儿了。',channel:'desktop'})).status==='deferred'&&!speechWanted&&desktopSpeeches===count);
    await sceneWindow.webContents.executeJavaScript('for(let i=0;i<20;i++)document.querySelector("#bubble").click()');
    await wait(async()=>!(await sceneState()).current&&!replyInteraction.blocked());
    const reminder=await deliverReminder({id:'scene-event-check',text:'该休息一会儿了。',channel:'desktop'});
    check('idle scene acknowledges its actually displayed reminder',reminder.status==='presented'&&contains(await sceneState(),'该休息一会儿了。')&&!speechWanted&&desktopSpeeches===count);
    mode='error';const failed=await sceneWindow.webContents.executeJavaScript("window.desket.chat('连接失败测试')");
    check('provider failure fallback stays in the originating scene',failed.fallback&&contains(await sceneState(),Canon.fallbackText)&&!lastSpeech&&desktopSpeeches===count);
    mode='ok';const beforeQQ=JSON.stringify(await sceneState()),qq=await sendChat('来自 QQ 的消息',{channel:'qq'});
    check('QQ chat preserves history without changing scene playback or desktop speech',qq.ok&&state.history.at(-2).content==='来自 QQ 的消息'&&JSON.stringify(await sceneState())===beforeQQ&&!lastSpeech&&desktopSpeeches===count);
    mode='error';const badQQ=await sendChat('QQ 连接失败',{channel:'qq'});
    check('QQ provider failure never starts a local fallback bubble',badQQ.fallback&&JSON.stringify(await sceneState())===beforeQQ&&desktopSpeeches===count);
    mode='slow';release=null;const originalScene=sceneWindow;
    const pending=sendChat('关闭后才到的消息',{scene:{...sceneContext},sceneWindow:originalScene});await wait(()=>!!release);
    originalScene.close();await wait(()=>!sceneWindow);await delay(100);
    check('closing restores pet and composer without stale reply cards',pet.isVisible()&&mini.isVisible()&&!speechWanted&&!lastSpeech&&composerDraft==='保留桌面草稿');
    check('scene round trip preserves desktop position and outfit',pet.getBounds().x===position.x&&pet.getBounds().y===position.y&&state.settings.outfit==='work');
    closeMini();const blockedReplacement=openScene('chin');
    check('a pending reply blocks opening a replacement interaction scene',blockedReplacement.bodyInteractionBlocked&&!sceneWindow);
    release();const late=await pending;
    check('late reply after scene closure is saved without desktop playback',late.ok&&state.history.at(-2).content==='关闭后才到的消息'&&!speechWanted&&!lastSpeech&&desktopSpeeches===count);
    openScene('chin');await readyScene();
    mode='slow';release=null;const cancelled=sendChat('取消的消息',{scene:{...sceneContext},sceneWindow});await wait(()=>!!release);const history=state.history.length;
    chatController.abort();release();const cancellation=await cancelled;
    check('cancelled scene requests neither save a successful turn nor speak',!!cancellation.error&&state.history.length===history&&desktopSpeeches===count);
    sceneWindow.close();await wait(()=>!sceneWindow);mode='ok';
    const desktop=await sendChat('回到桌面聊天');await wait(()=>!!speechWindow?.isVisible());
    check('desktop chat still opens its reply card',desktop.ok&&lastSpeech?.id===desktop.id&&speechWanted&&desktopSpeeches===count+1);
    const previousSpeech=lastSpeech.id,previousCount=desktopSpeeches;
    await sendChat('桌面存在时的 QQ',{channel:'qq'});
    check('QQ does not replace an existing desktop reply or animation',lastSpeech.id===previousSpeech&&desktopSpeeches===previousCount);
    await speechWindow.webContents.executeJavaScript('for(let i=0;i<20;i++)document.querySelector("#line").click()');await wait(()=>!replyInteraction.blocked());
    hidePet();openScene('crown');await readyScene();sceneWindow.close();await wait(()=>!sceneWindow);
    check('scene entered from a hidden pet restores the hidden state',!pet.isVisible()&&!speechWanted);
    showPet();BrowserWindow.prototype.loadFile=function(file,...args){return String(file).endsWith('scene.html')?Promise.reject(Error('isolated load failure')):originalLoad.call(this,file,...args);};
    openScene('crown');await wait(()=>!sceneWindow);BrowserWindow.prototype.loadFile=originalLoad;
    check('scene load failure restores the pet without replaying speech',pet.isVisible()&&!speechWanted&&!lastSpeech);
    openScene('crown');hidePet();await wait(()=>!!sceneWindow&&!sceneWindow.webContents.isLoading());await delay(150);
    check('explicit hiding during scene loading wins over deferred reveal',!pet.isVisible()&&!sceneWindow.isVisible());
    showPet();await readyScene();
    await delay(250);
    check('scene portrait contains visible character pixels',await sceneWindow.webContents.executeJavaScript("(()=>{const p=window.__scenePortrait;return p.ready&&p.box&&p.ctx.getImageData(0,0,p.canvas.width,p.canvas.height).data.some((v,i)=>i%4===3&&v>20)})()"));
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'channel-scene.png'),(await sceneWindow.webContents.capturePage()).toPNG());
    await journal.flush();const logs=await journal.list({kind:'chat',limit:100});
    check('shared journal retains QQ and late scene replies',logs.items.some(r=>r.context?.channel==='qq')&&logs.items.some(r=>r.text==='关闭后才到的消息'));
    quitting=true;sceneWindow.close();check('application shutdown never restores the desktop pet',!pet.isVisible());
    check('no renderer errors',smokeConsoleErrors.length===0);report.ok=true;
  }catch(error){report.errors.push(error.stack);}
  finally{
    BrowserWindow.prototype.loadFile=originalLoad;release?.();companion?.stop();server?.closeAllConnections();server?.close();await journal?.flush();
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'channel-scene-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);
  }
}
async function qqSmokeTest(){
  const http=require('node:http'),report={ok:false,checks:[],errors:[]},bodies=[],sent=[],eventSecret='qa-local-signing-value';let server,rejectVisual=false;
  const check=(name,value)=>{report.checks.push({name,ok:!!value});if(!value)throw new Error(name);};
  try{
    server=http.createServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;const body=JSON.parse(text||'{}');res.setHeader('Content-Type','application/json');
      if(req.url==='/v1/chat/completions'){
        bodies.push(body);let answer='辛苦了，先喝口水。';
        if(rejectVisual&&body.messages.some(m=>m.role==='user'&&Array.isArray(m.content))){res.writeHead(400).end('PRIVATE_PROVIDER_ERROR');return;}
        const probe=Array.isArray(body.messages?.[0]?.content)&&body.messages[0].content.find(x=>x.type==='image_url'&&x.image_url.url.startsWith('data:image/png;'));
        if(probe){const png=Buffer.from(probe.image_url.url.split(',')[1],'base64'),raw=require('node:zlib').inflateSync(png.subarray(41,41+png.readUInt32BE(33))),names={'255,0,0':'红色','0,0,255':'蓝色','255,255,0':'黄色','0,180,0':'绿色'};answer=names[[...raw.subarray(1,4)].join(',')]+'，'+names[[...raw.subarray(97,100)].join(',')];}
        await new Promise(r=>setTimeout(r,60));res.end(JSON.stringify({choices:[{message:{content:answer}}]}));
      }
      else if(req.url==='/get_login_info')res.end(JSON.stringify({status:'ok',retcode:0,data:{user_id:654321,nickname:'isolated-mock'}}));
      else if(req.url==='/send_private_msg'){sent.push(body);res.end(JSON.stringify({status:'ok',retcode:0,data:{message_id:sent.length}}));}
      else res.writeHead(404).end('{}');
    });await new Promise(r=>server.listen(0,'127.0.0.1',r));const baseUrl='http://127.0.0.1:'+server.address().port;
    const reserved=http.createServer();await new Promise(r=>reserved.listen(0,'127.0.0.1',r));const eventPort=reserved.address().port;await new Promise(r=>reserved.close(r));
    openPanel('settings');for(let i=0;i<100;i++){if(panel&&!panel.isDestroyed()&&await panel.webContents.executeJavaScript('window.__panelReady===true'))break;await new Promise(r=>setTimeout(r,50));}
    const invoke=(command,input)=>panel.webContents.executeJavaScript(`window.desket.companion(${JSON.stringify(command)},${JSON.stringify(input||{})})`);
    check('QQ smoke uses isolated userData',dataDir!==path.join(app.getPath('appData'),'ExampleCharacterPet'));
    check('chat budget selector loads the migrated default',await panel.webContents.executeJavaScript("document.getElementById('maxOutputTokens').value==='20000'"));
    const budgetSave=await panel.webContents.executeJavaScript("window.desket.saveAI({maxOutputTokens:1024})");
    check('trusted settings persist the chat budget',budgetSave.ok&&S.load(stateFile).ai.maxOutputTokens===1024);
    const flexibleBudget=await panel.webContents.executeJavaScript("window.desket.saveAI({maxOutputTokens:1536})");
    check('custom chat budget persists beyond fixed presets',flexibleBudget.ok&&state.ai.maxOutputTokens===1536);
    const invalidBudget=await panel.webContents.executeJavaScript("window.desket.saveAI({maxOutputTokens:0})");
    check('out-of-range chat budget is rejected without changing saved ceiling',!!invalidBudget.error&&state.ai.maxOutputTokens===1536);
    const ai=await panel.webContents.executeJavaScript(`window.desket.saveAI(${JSON.stringify({baseUrl:baseUrl+'/v1',model:'isolated-qq-model',apiKey:'mock-qq-key'})})`);check('mock dialogue config saves through trusted IPC',ai.ok);
    const saved=await invoke('qq:save',{baseUrl,player:'123456',eventPort,eventSecret,token:'mock-token'});check('saving QQ leaves bridge and proactive disabled',!saved.error&&!saved.qq.enabled&&!saved.qq.proactive);
    const proof=await invoke('qq:test');check('connection probe returns only the mock bridge identity',proof.self==='654321'&&sent.length===0&&bodies.length===0);
    const bound=await invoke('qq:bind',{confirmed:true,self:proof.self});check('explicit binding starts signed loopback listener',!bound.error&&bound.qqStatus.bound&&bound.qqStatus.listening);
    check('renderer views never contain QQ secrets',!JSON.stringify(bound).includes(eventSecret)&&!JSON.stringify(bound).includes('mock-token'));
    const event={time:Math.floor(Date.now()/1000),post_type:'message',message_type:'private',self_id:654321,user_id:123456,message_id:1,message:[{type:'text',data:{text:'我喜欢喝温水。'}}]};
    const post=async(value,signed=true)=>{const body=JSON.stringify(value);return fetch('http://127.0.0.1:'+eventPort+'/onebot/events',{method:'POST',headers:{'X-Signature':signed?'sha1='+crypto.createHmac('sha1',eventSecret).update(body).digest('hex'):'bad'},body});};
    const desktopSpeechBeforeQQ=lastSpeech?.id;
    check('bound private event is acknowledged',(await post(event)).status===204);await post(event);
    for(let i=0;i<150;i++){if(!chatController&&companion.store.data.outbox[0]?.status==='sent')break;await new Promise(r=>setTimeout(r,40));}
    check('duplicate reports generate and send exactly once',bodies.length===1&&sent.length===1);
    check('QQ does not replace or start desktop speech',lastSpeech?.id===desktopSpeechBeforeQQ);
    check('only bound player is targeted and text is an explicit segment',sent[0]?.user_id===123456&&sent[0]?.message[0]?.type==='text');
    check('QQ uses the real shared chat pipeline and six-round history',state.history.at(-2)?.content==='我喜欢喝温水。'&&state.history.at(-1)?.content==='辛苦了，先喝口水。');
    check('source IDs and channel survive in shared chat session',chatSession.at(-2)?.id==='qq:654321:1'&&chatSession.at(-1)?.channel==='qq');
    await journal.flush();const logs=await journal.list({kind:'chat'});check('both QQ roles are marked in the local journal',logs.items.filter(r=>r.context?.channel==='qq').length===2);
    openScene('crown');
    for(let i=0;i<150;i++){if(await sceneWindow.webContents.executeJavaScript('window.__sceneReady===true'))break;await new Promise(r=>setTimeout(r,40));}
    const sceneSnapshot=()=>sceneWindow.webContents.executeJavaScript('(()=>{const {current,face,queued}=window.__sceneSpeechState();return JSON.stringify({current,face,queued});})()');
    const sceneBeforeQQ=await sceneSnapshot();
    await post({...event,message_id:2});
    for(let i=0;i<150;i++){if(!chatController&&sent.length===2)break;await new Promise(r=>setTimeout(r,40));}
    check('signed QQ messages still send once while the desktop pet is hidden',sent.length===2&&!pet.isVisible()&&!speechWanted&&!lastSpeech);
    check('signed QQ replies never enter scene playback',await sceneSnapshot()===sceneBeforeQQ);
    sceneWindow.close();
    const desktop=await panel.webContents.executeJavaScript("window.desket.chat('今天忙完了。')");check('desktop continues with QQ dialogue in context',desktop.ok&&bodies.at(-1).messages.some(m=>m.role==='user'&&m.content==='我喜欢喝温水。'));
    const waitSent=async id=>{const row=()=>companion.store.data.outbox.find(item=>item.sourceId==='qq:654321:'+id);for(let i=0;i<500;i++){if(!chatController&&row()?.status==='sent')break;await new Promise(r=>setTimeout(r,40));}check('media reply '+id+' completes all sentence and notice parts',row()?.status==='sent'&&row().partIndex===row().parts.length);};
    const picture={type:'image',data:{url:'https://gchat.qpic.cn/mock.png?rkey=PRIVATE_MEDIA_SENTINEL',file:'mock.png',summary:'[图片]'}};
    let before=bodies.length,usageBefore=companion.store.data.usage.dialogue.attempts,historyBefore=JSON.stringify(state.history);
    await post({...event,message_id:3,message:[picture]});await post({...event,message_id:3,message:[picture]});await waitSent(3);
    check('unknown visual capability gives one local notice without model usage or history pollution',bodies.length===before&&companion.store.data.usage.dialogue.attempts===usageBefore&&JSON.stringify(state.history)===historyBefore&&sent.at(-1).message[0].data.text.includes('图片理解'));
    await post({...event,message_id:4,message:[{type:'text',data:{text:'这次先聊文字'}},picture]});await waitSent(4);
    check('mixed messages retain text and make unrecognized images explicit',bodies.length===before+1&&typeof bodies.at(-1).messages.at(-1).content==='string'&&sent.at(-1).message[0].data.text.includes('图片处理提示'));
    await post({...event,message_id:5,message:[{type:'face',data:{id:'14'}}]});await waitSent(5);
    check('QQ face IDs become text names without visual capability',bodies.at(-1).messages.filter(m=>m.role==='user').at(-1).content.includes('QQ表情：微笑'));
    const visionTest=await panel.webContents.executeJavaScript("window.desket.testVision({})");check('independent visual test passes through trusted IPC without saving',visionTest.ok&&visionTest.visionProof&&state.ai.vision==='unknown');
    const visualSave=await panel.webContents.executeJavaScript(`window.desket.saveAI(${JSON.stringify({vision:'supported',visionProof:visionTest.visionProof})})`);check('saved visual proof binds the exact model and credential',visualSave.ok&&state.ai.visionVerified);
    await panel.webContents.executeJavaScript("window.desket.saveAI({model:'changed-model'})");check('changing model invalidates visual capability and proof',state.ai.vision==='unknown'&&!state.ai.visionVerified);
    await panel.webContents.executeJavaScript("window.desket.saveAI({model:'isolated-qq-model',vision:'supported'})");
    const gifPrepare=QQMedia.prepareMessage,gifFixture=Buffer.from('R0lGODlhAgABAIEAAP////8AAAAA/wD/ACH5BAQKAAAALAAAAAACAAEAAAICDFMAIfkEBAoAAAAsAAAAAAIAAQAAAgIUVwA7','base64');
    try{
      QQMedia.prepareMessage=(row,config,options)=>gifPrepare(row,config,{...options,load:async()=>gifFixture});
      before=bodies.length;await post({...event,message_id:6,message:[{...picture,data:{...picture.data,file:'mock.gif'}}]});await waitSent(6);
      const gifContent=bodies.at(-1).messages.filter(m=>m.role==='user').at(-1).content;
      check('existing GIF sampling uses a local fixture and sends one bounded JPEG sheet',bodies.length===before+1&&Array.isArray(gifContent)&&gifContent.some(p=>p.type==='text'&&p.text.includes('GIF'))&&gifContent.some(p=>p.type==='image_url'&&p.image_url.url.startsWith('data:image/jpeg;base64,')));
    }finally{QQMedia.prepareMessage=gifPrepare;}
    before=bodies.length;
    const originalPrepare=QQMedia.prepareMessage,sample=nativeImage.createFromBitmap(Buffer.from([0,0,128,128]),{width:1,height:1}).toPNG();
    try{
      QQMedia.prepareMessage=(row,config,options)=>originalPrepare(row,config,{...options,load:async()=>sample});
      await post({...event,message_id:7,message:[picture]});await waitSent(7);
      const imageContent=bodies.at(-1).messages.filter(m=>m.role==='user').at(-1).content;
      check('static QQ image decodes, resizes and reaches multimodal chat as in-memory JPEG',bodies.length===before+1&&Array.isArray(imageContent)&&imageContent.some(x=>x.type==='image_url'&&x.image_url.url.startsWith('data:image/jpeg;base64,')));
      const uploaded=imageContent.find(x=>x.type==='image_url'),pixel=nativeImage.createFromDataURL(uploaded.image_url.url).toBitmap();
      check('transparent stickers composite on white without darkening premultiplied colors',pixel[2]>240&&pixel[0]>110&&pixel[0]<145&&pixel[1]>110&&pixel[1]<145);
      rejectVisual=true;before=bodies.length;historyBefore=JSON.stringify(state.history);
      await post({...event,message_id:8,message:[picture]});await waitSent(8);
      check('visual request failure sends a local notice without retry, history pollution or capability downgrade',bodies.length===before+1&&state.ai.vision==='supported'&&JSON.stringify(state.history)===historyBefore&&sent.at(-1).message[0].data.text.includes('本次图片识别请求未完成')&&!sent.at(-1).message[0].data.text.includes('PRIVATE_PROVIDER_ERROR'));
      rejectVisual=false;
    }finally{QQMedia.prepareMessage=originalPrepare;}
    check('private download URLs and image bytes never enter renderer views or shared text history',!JSON.stringify(companion.view()).includes('PRIVATE_MEDIA_SENTINEL')&&!JSON.stringify(state.history).includes('base64,'));
    await panel.webContents.executeJavaScript("document.getElementById('chat-options').open=true;document.getElementById('vision').scrollIntoView({block:'center'})");
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'qq-vision-settings.png'),(await panel.webContents.capturePage()).toPNG());
    await invoke('qq:disable');check('one-click disable closes event listener and proactive mode',!companion.qq.receiver&&!companion.store.data.qq.enabled&&!companion.store.data.qq.proactive);
    check('tests never target an unbound contact',sent.every(body=>body.user_id===123456));report.ok=true;
  }catch(error){report.errors.push(error.stack);}
  finally{companion?.stop();server?.closeAllConnections();server?.close();await journal?.flush();fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'qq-smoke-report.json'),JSON.stringify(report,null,2));quitting=true;app.exit(report.ok?0:1);}
}
async function captureMessageLayout(name){
  const windows=[];for(const [key,w]of [['pet',pet],['speech',speechWindow],['input',mini]])if(w&&!w.isDestroyed()&&w.isVisible()){
    const file=name+'-'+key+'.png';fs.writeFileSync(path.join(QA,file),(await w.webContents.capturePage()).toPNG());windows.push({file,bounds:w.getBounds()});
  }fs.writeFileSync(path.join(QA,name+'.json'),JSON.stringify(windows,null,2));
}
async function messageUiProbe(){
  setSettings({pose:'standing',outfit:'work',helmet:true,walking:false,autoSleep:false});
  const display=process.argv.includes('--ui-secondary')?displays.find(d=>d.scaleFactor===1)||screen.getPrimaryDisplay():screen.getPrimaryDisplay();setSettings({displayId:String(display.id)});const a=display.workArea;movePet(a.x+Math.round(a.width/2)-220,a.y+240);
  await new Promise(r=>setTimeout(r,500));
  speak({text:'辛苦了。先坐一会儿，喝口水。\n手边的事，一件件来。'+ '今天忙到现在，也该歇一歇了。'.repeat(16),source:'chat'});
  openMini();openPanel('companion');
  const timer=setInterval(async()=>{try{const value={time:Date.now(),speech:await speechWindow.webContents.executeJavaScript('window.__speechState()'),cursor:screen.getCursorScreenPoint(),draft:composerDraft,composerWanted,bounds:pet.getBounds(),speechBounds:speechWindow.getBounds(),physical:floatingMovers.get(speechWindow)?.physicalBounds(),content:speechWindow.getContentBounds(),wantedHeight:speechHeight,dom:await speechWindow.webContents.executeJavaScript("({width:innerWidth,height:innerHeight,card:document.querySelector('#card').getBoundingClientRect().toJSON(),display:getComputedStyle(document.querySelector('#card')).display,visible:document.visibilityState})"),composerBounds:mini?.getBounds(),pose:state.settings.pose};fs.writeFileSync(path.join(QA,'message-ui-state.json'),JSON.stringify(value,null,2));fs.appendFileSync(path.join(QA,'hover-trace.jsonl'),JSON.stringify(value)+'\n');}catch{}},700);timer.unref();
}
let readyResolve,readyReject;
const runtimeReady=platformHosted?new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject;}):null;
runtimeReady?.catch(()=>{});
function failStartup(error){
  if(!platformHosted){dialog.showErrorBox(Product.DISPLAY_NAME+'未能启动',error.message);app.quit();return;}
  clearTimeout(readyTimeout);
  readyReject(error);
}
const readyTimeout=platformHosted?setTimeout(()=>failStartup(Object.assign(Error('角色画面未能就绪'),{code:'timeout'})),15000):null;
owned?.own(()=>clearTimeout(readyTimeout));
function assertStarting(){if(lifecycle?.signal.aborted)throw Error('角色启动已取消');}
const startup=()=>app.whenReady().then(async()=>{
  assertStarting();
  refreshDisplays();
  let restored='';if(!smoke||restartProbe)try{restored=require('./data-backup.cjs').applyPending(dataDir);}catch(error){throw Object.assign(Error('资料恢复未完成，待恢复任务和已有原件备份保留；请检查磁盘或权限，完全退出后重试。'),{code:'restore-failed',cause:error});}
  // Resolve again after applying profile preferences. The constructor's earlier
  // snapshot still describes the pre-restore installation settings.
  if(restored&&platformSettings)managedConfig=platformSettings.resolve(characterPack.manifest.characterId,settingsVersion);
  state=S.startSession(smoke&&!persistentSmoke?S.defaults():S.normalize(sharedSettings?sharedSettings.state(S.load(stateFile)):S.load(stateFile)));if(restored)state.recoveryNotice=restored;if(smoke)state.settings.autoSleep=false;try{characterProfile=characterPack.read('profile');}catch{characterProfile=null;}touchLibrary=new TouchCache.TouchLibrary(path.join(dataDir,smoke&&!persistentSmoke?'touch-library-test-'+Date.now()+'.json':'touch-library.json'),{defaultCombo:`${state.settings.pose}:${state.settings.outfit}:${state.settings.outfit==='work'&&state.settings.helmet?'helmet':'bare'}`});touchGenerator=new TouchCache.LibraryGenerator(touchLibrary,AI.reply,broadcast);readPack();if(!customPack)state.settings.mode='original';
  if(!state.settings.adultMode&&packRestricted())state.settings.mode='original';
  refreshHome();journal=new Journal(path.join(dataDir,smoke&&!persistentSmoke?'journal-test-'+Date.now():'journal'),{onChange:revision=>{if(panel&&!panel.isDestroyed())panel.webContents.send('journal:update',{revision});},onError:()=>{if(pet&&!pet.isDestroyed())broadcast();}});
  try{await journal.migrate(state);}catch{journal.error='旧记录导入暂未完成，原存档仍保留。';}
  assertStarting();
  if(!platformSettings)try{if(safeStorage.isEncryptionAvailable()){key=safeStorage.decryptString(fs.readFileSync(path.join(globalDir,'credential.bin')));keyPersisted=!!key;}}catch{}
  try{if(state.ai.visionTarget!==VisionConfig.identity(state.ai,key)){state.ai.vision='unknown';state.ai.visionVerified=false;}}catch{state.ai.vision='unknown';state.ai.visionVerified=false;}
  companion=new Companion({memoryEngine:platformSettings?.memoryEngine(),roleId:characterPack.manifest.characterId,getDialogue:()=>roleDialogue,getProactive:platformPlugins?()=>platformPlugins.get('character.proactive','proactive'):undefined,proactiveModelReady:()=>roleDialogue.enabled&&!!state.ai.baseUrl&&!!state.ai.model,proactiveBlocked:channel=>channel==='qq'&&!companion?.qq?.adapter.capabilities.proactive?'当前机器人仅处理消息回复':quitting||suspended||state.settings.focusMode||S.sleeping(state)||roleInteraction.bathSession||replyInteraction.exclusive()?'角色正在休息或互动':chatController||speechWanted||composerWanted?'正在聊天或播放':channel==='desktop'&&(!pet?.isVisible()||[panel,sceneWindow,mini,longChat].some(w=>w&&!w.isDestroyed()&&w.isVisible()))?'桌面窗口隐藏或正在操作界面':'',proactiveGenerate:(signal,config)=>backgroundReply('这是一次用户已开启的主动关心机会。参考最近六轮和已提供的相关记忆，没有合适话题时只返回 [SKIP]；否则只说一句自然、不催促、不责怪用户未回复的角色对白，不虚构用户经历。',signal,{proactive:true,maxOutputTokens:config.maxOutputTokens}),deliverProactive,getMemory:platformPlugins?()=>platformPlugins.get('character.memory','memory'):undefined,getReminders:platformPlugins?()=>platformPlugins.get('character.reminders','reminders'):undefined,mood:Mood,characterState,logger,substates:touchSubstates,expressionLabels:()=>expressionNames().data,root:smoke&&!persistentSmoke?path.join(dataDir,'companion-test-'+Date.now()):dataDir,secretRoot:globalDir,safe:safeStorage,reply:backgroundReply,onChange:()=>{if(quitting)return;if(sharedSettings&&(!smoke||persistentSmoke)&&companion&&state)try{sharedSettings.capture(state,companion.store.data);}catch{saveError='公共设置保存失败。';}if(pet)broadcast();},onPresentation:publishPresentation,available:()=>!smoke&&!quitting&&!suspended&&!state.settings.focusMode&&!S.sleeping(state)&&!chatController,deliver:deliverReminder});
  if(sharedSettings&&(!smoke||persistentSmoke))companion.store.change(data=>sharedSettings.companion(data));
  if(platformSettings){
    hydrateManagedConfig(managedConfig);
    companion.secrets.get=role=>managedConfig.connections[['qq-events','qq-official-secret'].includes(role)?'qq':role]?.[role==='qq-events'?'eventSecret':'key']||'';
    const live={characterId:characterPack.manifest.characterId,version:settingsVersion,
      care:()=>roleCare.status(state,Daily.cooldowns),
      pluginsChanged:id=>{roleCare.refresh();if(id==='business.care')roleDialogue.invalidate();roleDialogue.refresh();refreshHome();if(id==='business.care')scheduleTouchLibrary();broadcast();},
      config:()=>lastAppliedConfig,run:fn=>owned.run(fn),apply:applyManagedConfig,open:openPanel,validate:()=>{if(replyInteraction.exclusive())throw Error('当前互动或剧情进行中，请结束后再保存运行设置');},
      proactive:input=>companion.command('proactive:preview',{...input,proactiveOwner:companion.summary().proactiveOwner}),
      qq:async(command,input)=>{if(command==='bot:media')return sendBotMedia();const result=await companion.qq.command(command,input);if(command==='qq:bind'){platformSettings.runtimeQQ(characterPack.manifest.characterId,settingsVersion,companion.store.data.qq);managedConfig=platformSettings.resolve(characterPack.manifest.characterId,settingsVersion);}return result;}};
    live.sharedChat={read:()=>({busy:!!(chatController||composerWanted||roleInteraction.bathSession||replyInteraction.exclusive()||appearanceTasks.size),snapshot:{settings:{spoilers:!!state.settings.spoilers},story:structuredClone(state.story)}}),memory:fn=>owned.run(()=>{if(quitting)throw Error('角色正在停止');return companion.change(fn);}),memoryView:()=>companion.store.data,windows:()=>({pet,speechWindow}),presentation:update=>publishPresentation(update)};live.instanceId=lifecycle.context.instance.instanceId;live.invalidate=()=>roleDialogue.invalidate();const unregister=platformSettings.registerLive(live.instanceId,live);owned?.own(unregister);
  }
  companion.qq=new BotRuntime(companion,{chat:sendChat,claimConnection:q=>roleRoutes?.connection(q.adapter==='qq-official'?'qq-official:'+q.appId:'qq:'+q.baseUrl+'|'+q.self+'|'+q.eventPort)||(()=>{}),canSend:()=>!quitting&&!suspended&&!state.settings.focusMode&&!S.sleeping(state),available:()=>!quitting&&!suspended&&!state.settings.focusMode&&!S.sleeping(state)&&!chatController,onStop:()=>{if(activeChatChannel==='qq')chatController?.abort();},onJournal:recordQQJournal,canGenerate:()=>!!state.ai.baseUrl&&!!state.ai.model,generate:signal=>backgroundReply('这是一次获准的 QQ 主动关心候选。参考最近六轮，若没有合适内容、刚关心过或不应打扰，只返回 [SKIP]。否则仅输出一句自然、不催促用户的当前角色对白。不要假装知道用户尚未表达的经历。',signal,{proactive:true})});if(!smoke)await companion.qq.start();
  assertStarting();
  roleProtocol.handle('desket-asset',request=>{
    if(request.url.startsWith('desket-asset://content/')&&platformContent){try{const file=platformContent.file(characterPack.manifest.characterId,request.url),ext=path.extname(file).toLowerCase(),type={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg'}[ext];return new Response(fs.readFileSync(file),{headers:{'Content-Type':type||'application/octet-stream','Access-Control-Allow-Origin':'*'}});}catch{return new Response('',{status:404});}}
    if(request.url.startsWith('desket-asset://character/'))return CharacterPacks.mediaResponse(request.url,characterPack);
    const image=/^desket-asset:\/\/workshop\/(user-[a-f0-9]{32})\.png$/.exec(request.url);
    if(image){try{return new Response(fs.readFileSync(workshopStore().file(image[1])),{headers:{'Content-Type':'image/png','Access-Control-Allow-Origin':'*'}});}catch{return new Response('',{status:404});}}
    const match=/^desket-asset:\/\/pack\/([a-f0-9]+)\/(frame-\d+\.png)$/.exec(request.url);
    if(!match||match[1]!==customPack?.id)return new Response('',{status:404});
    try{return new Response(fs.readFileSync(path.join(dataDir,'packs',match[1],match[2])),{headers:{'Content-Type':'image/png','Access-Control-Allow-Origin':'*'}});}catch{return new Response('',{status:404});}
  });
  owned?.own(async()=>{roleProtocol.unhandle('desket-asset');if(roleSession){await roleSession.closeAllConnections();await roleSession.clearCache();await roleSession.clearStorageData();}});
  const a=screen.getPrimaryDisplay().workArea;const size=G.sizeFor(state.settings.height,a);
  const b=place({...size,x:manualDragTest?a.x+a.width-size.width-140:state.bounds?.x??(platformHosted?a.x+a.width*((selection?.slot||0)+.5)/(selection?.capacity||4)-size.width/2:a.x+a.width-size.width-24),y:manualDragTest?a.y:state.bounds?.y??a.y+a.height-size.height});
  mover.reset(b.x);roamAnchor=b.x;behavior.reset(Date.now());
  const nativeFrames=nativeDesktop&&require('./native-pet-frames.cjs').createNativePetFrames({    pack:characterPack,appearance:characterAppearance,composition:dialogueComposition,    workshopFile:(id,packId,frame)=>id?workshopStore().file(id):path.join(dataDir,'packs',packId,frame),    preloadImages:files=>pet.preloadNativeImages(files),    invoke:(channel,data)=>ipcMain.invokeNative(pet.webContents,channel,data),    receipt:(channel,data)=>ipcMain.sendNative(pet.webContents,channel,data),  });  pet=new BrowserWindow({...b,title:roleTitle(($) => $['native-window-character-companion']),transparent:true,frame:false,thickFrame:false,resizable:false,skipTaskbar:true,hasShadow:false,show:false,alwaysOnTop:state.settings.alwaysOnTop,webPreferences:prefs(),...(nativeFrames?{desketNativePack:characterPack.root,desketInteractionRules:characterPack.read('interactionRules'),desketNativeFrames:nativeFrames}:{})});  secureWindow(pet);
  windowMover=NativeWindow.create(pet,screen,displays);
  registerWorldRole();
  wire();
  if(owned)owned.listen(app,'desket:language-changed',refreshRoleLanguage);else app.on('desket:language-changed',refreshRoleLanguage);
  pet.webContents.once('did-finish-load',()=>{if(lifecycle?.signal.aborted||quitting)return;showPet();speak({text:snapshot().greeting,expression:'neutral'});if(platformHosted){if(!smoke){state.onboarded=true;persist();scheduleTouchLibrary();}return;}if(persistentSmoke)require('../../tools/character-library-smoke.cts')({state,companion,S,characterPack,characterLibrary,globalDir,dataDir,QA,openPanel,panel:()=>panel,pet:()=>pet,lastSpeech:()=>lastSpeech,errors:smokeConsoleErrors,persist,saveError:()=>saveError,journal,finish:code=>{quitting=true;companion.stop();app.exit(code);}});else if(smoke&&process.argv.includes('--performance-smoke-test'))require('../../tools/performance-smoke.cts')({state,setSettings,snapshot,speak,dismiss:dismissChatForDrag,openPanel,openScene,hidePet,scene:()=>sceneWindow,qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--project-reliability-smoke-test'))require('../../tools/project-reliability-smoke.cts')({state,setSettings,speak,deliverReminder,dismiss:dismissChatForDrag,clearGuard:()=>replyInteraction.clear(),hidePet,showPet,openPanel,openScene,panel:()=>panel,sceneWindow:()=>sceneWindow,qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--humor-smoke-test'))require('../../tools/humor-smoke.cts')({state,companion,setSettings,sendChat,openScene,dismiss:dismissChatForDrag,lastSpeech:()=>lastSpeech,pet:()=>pet,sceneWindow:()=>sceneWindow,qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--desktop-interaction-smoke-test'))require('../../tools/desktop-interaction-smoke.cts')({state,screen,desktopInteraction,doAction,speak,setSettings,dismissChatForDrag,showPet,hidePet,openScene,startBath,snapshot,movePet,areaFor,pet:()=>pet,speech:()=>speechWindow,scene:()=>sceneWindow,bath:()=>roleInteraction.bathWindow,setPack:pack=>{customPack=pack;},qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--pose-repeat-smoke-test'))require('../../tools/pose-repeat-smoke.cts')({poseRepeat,setSettings,dismissChatForDrag,snapshot,screen,ipcMain,updateDrag,endDrag,areaFor,movePet,hit:()=>hit,drag:()=>drag,ignored:()=>ignored,pet:()=>pet,qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--model-prompts-smoke-test'))require('../../tools/model-prompts-smoke.cts')({state,companion,setSettings,sendChat,openPanel,panel:()=>panel,lastSpeech:()=>lastSpeech,stateFile,qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--sentence-output-smoke-test'))require('../../tools/sentence-output-smoke.cts')({state,companion,setSettings,sendChat,openScene,pet:()=>pet,speech:()=>speechWindow,scene:()=>sceneWindow,qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--appearance-smoke-test'))require('../../tools/appearance-smoke.cts')({state,companion,setSettings,sendChat,openScene,openPanel,panel:()=>panel,pet:()=>pet,speech:()=>speechWindow,desktop:()=>desktopSession,scene:()=>sceneSession,sceneWindow:()=>sceneWindow,qa:QA,errors:smokeConsoleErrors,finish:code=>{quitting=true;app.exit(code);}});else if(smoke&&process.argv.includes('--reliable-turn-smoke-test'))reliableTurnSmokeTest();else if(smoke&&process.argv.includes('--multimonitor-smoke-test'))multimonitorSmokeTest();else if(smoke&&process.argv.includes('--mood-plan-smoke-test'))moodPlanSmokeTest();else if(smoke&&process.argv.includes('--channel-scene-smoke-test'))channelSceneSmokeTest();else if(smoke&&process.argv.includes('--chat-layout-smoke-test'))chatLayoutSmokeTest();else if(smoke&&process.argv.includes('--edge-smoke-test'))edgeSmokeTest();else if(smoke&&process.argv.includes('--outfit-smoke-test'))outfitSmokeTest();else if(smoke&&process.argv.includes('--qq-smoke-test'))qqSmokeTest();else if(smoke&&process.argv.includes('--canon-smoke-test'))canonSmokeTest();else if(smoke&&process.argv.includes('--message-ui-test'))messageUiProbe();else if(smoke&&process.argv.includes('--drag-smoke-test'))dragPerformanceSmokeTest();else if(manualDragTest)manualDragProbe();else if(smoke){if(process.argv.includes('--drag-profile'))dragProfile();else smokeTest();}else{if(!state.onboarded||state.settings.startPanel)openPanel('companion');state.onboarded=true;persist();scheduleTouchLibrary();}});
  (nativeFrames?pet.readyNativeSurface():pet.loadFile(rendererPage('pet.html'))).catch(failStartup);  if(nativeFrames)sendState(pet,snapshot());
  if(lifecycle)pet.on('close',event=>{if(!quitting){event.preventDefault();void platformHost?.stopInstance(lifecycle.context.instance.instanceId);}});
  pet.on('blur',()=>{if(drag&&!drag.system)endDrag(true);});
  pet.on('closed',()=>{pet=null;if(!quitting){if(platformHosted)void platformHost?.stopInstance(lifecycle.context.instance.instanceId);else app.quit();}});
  if(!platformHosted){tray=new Tray(nativeImage.createFromPath(path.join(ROOT,'assets/icon.png')));owned?.own(()=>{if(tray&&!tray.isDestroyed())tray.destroy();});tray.setToolTip(`${characterPack.manifest.name} · 桌面陪伴 v${app.getVersion()}`);tray.on('double-click',()=>{showPet();if(platformHosted)platformHost.show();else openPanel();});updateTray();}
  mainLoop();

  const interval=(fn,ms)=>owned?owned.interval(fn,ms):setInterval(fn,ms).unref();
  const subscribe=(emitter,event,fn)=>roleRoutes?roleRoutes.subscribe(emitter,event,fn):owned?owned.listen(emitter,event,fn):emitter.on(event,fn);
  const visibilityRecovery=DesktopVisibility.createRecovery({
    readFullscreen:()=>NativeWindow.foregroundFullscreen(screen,displays),
    shouldRecover:()=>!quitting&&!suspended&&!state.settings.focusMode&&!!pet&&!pet.isDestroyed()&&pet.isVisible()&&!pet.isMinimized()&&(!sceneWindow||sceneWindow.isDestroyed()),
    recover:()=>{recoverPetVisibility();syncFloats();raiseFloats();}
  });
  owned?.own(()=>visibilityRecovery.dispose());
  interval(()=>visibilityRecovery.poll(),1000);
  roleInteraction.start();
  interval(periodicCheck,30000);
  if(!smoke){qqCheck();interval(qqCheck,1000);}
  for(const event of ['display-added','display-removed','display-metrics-changed'])subscribe(screen,event,()=>{recoverEdgePeek();worldRole?.interrupt('显示器已改变');if(drag)endDrag(true);refreshDisplays();fitPet();recoverPetVisibility();broadcast();});
  const suspend=()=>{recoverEdgePeek();worldRole?.interrupt('系统暂停');cancelTouchLibrary();companion?.cancel('events');companion?.proactiveService()?.cancel(companion,'系统暂停');companion?.cancel('proactive');if(companion?.qq)companion.qq.paused=true;if(activeChatChannel==='qq')chatController?.abort();suspended=true;if(drag)endDrag(true);broadcast();setRenderActivity();};
  const resume=()=>{suspended=false;if(companion?.qq){companion.qq.paused=false;companion.qq.nextCheck=0;companion.qq.wake();}scheduleTouchLibrary();armTouchMidnight();lastTick=Date.now();S.advance(state,Date.now(),true);mover.reset(pet.getBounds().x);fitPet();recoverPetVisibility();syncFloats();setRenderActivity();persist();broadcast();};
  subscribe(powerMonitor,'suspend',suspend);subscribe(powerMonitor,'lock-screen',suspend);subscribe(powerMonitor,'resume',resume);subscribe(powerMonitor,'unlock-screen',resume);
  const shortcutActions={'Control+Alt+H':togglePet,'Control+Alt+C':openMini,'Control+Alt+F':()=>setSettings({focusMode:!state.settings.focusMode}),'Control+Alt+R':normalAppearance};
  if(!smoke){if(roleRoutes)roleRoutes.actions({...shortcutActions,visible:()=>!!(sceneWindow?.isVisible()||pet?.isVisible()),show:showPet,hide:hidePet});else for(const [shortcut,fn]of Object.entries(shortcutActions))if(!globalShortcut.register(shortcut,fn))shortcutErrors.push(shortcut.replace('Control','Ctrl')+' 已被其他程序占用，可通过托盘操作。');}
});
if(!lifecycle&&locked)startup().catch(failStartup);
if(!platformHosted)app.on('second-instance',()=>showPet());
if(!lifecycle)app.on('window-all-closed',()=>{});
if(!lifecycle)app.on('before-quit',quitHandler({
  app,confirm:async()=>{const approved=switchingCharacter||true;if(!approved&&platformHosted)platformHost.cancelQuit();return approved;},
  prepare:()=>{
    quitting=true;fileSearch.close();void roleInteraction.quiesce();companion?.stop();clearTimeout(toolbarTimer);cancelTouchLibrary();clearTimeout(loopTimer);
    windowMover?.cancelSystemDrag();windowMover?.end();if(!platformHosted)globalShortcut.unregisterAll();chatController?.abort();
    modelLogs.flush();
    if(state){S.advance(state);remember();persist();}
  },
  flush:()=>journal?.flush(),
  finish:()=>{tray?.destroy();}
}));
if(lifecycle){
  // The platform owns the quit barrier until the writer is released. A role
  // resource must not remove that barrier during a partially failed disposal.
  owned.own(()=>{quitting=true;clearTimeout(loopTimer);clearTimeout(toolbarTimer);if(!platformHosted)globalShortcut.unregisterAll();companion?.stop();chatController?.abort();});
  let stopTouchTask;
  const stopStages=require('./platform/stop-stages.cjs').createStopStages([
    ()=>{
      worldRole?.interrupt('角色正在停止');quitting=true;roleRoutes?.pause();requestBudget.cancel(lifecycle.context.instance.instanceId);owned.pause();readyReject(Error('角色已停止'));clearTimeout(readyTimeout);clearTimeout(loopTimer);clearTimeout(toolbarTimer);
      windowMover?.cancelSystemDrag();windowMover?.end();if(!platformHosted)globalShortcut.unregisterAll();chatEpoch++;chatController?.abort();
      for(const controller of aiProbes.values())controller.abort();
      for(const task of appearanceTasks.values())task.finish(false);
      for(const task of appearanceFlushes.values())task.finish();
      stopTouchTask=stoppingTouchTask||touchGenerator?.current?.promise;
    },
    ()=>roleInteraction.quiesce(),
    ()=>cancelTouchLibrary(),
    ()=>companion?.stop(),

    ()=>{sceneSession?.invalidate();desktopSession?.invalidate();
      if(tray&&!tray.isDestroyed())tray.setContextMenu(Menu.buildFromTemplate([{label:nativeUi(($) => $['native-return-platform-finish-quitting']),click:()=>platformHost.show()}]));
      for(const window of windows())if(window&&!window.isDestroyed()){window.hide();window.webContents.setAudioMuted(true);}
    },
    ()=>Promise.resolve(stopTouchTask).catch(()=>{}),
    ()=>companion?.drain(),

  ]);
  return {
    start:async()=>{await owned.run(startup);await runtimeReady;},show:showPet,hide:hidePet,chat:openMini,confirmClose:async()=>true,
    quiesce:stopStages,retryQuiesce:stopStages,
    save:saveBoundary.close
  };
}
}
}
})().catch(error=>{console.error(error.message||'平台启动未完成');app.exit(1);});}
module.exports={startApplication};
if(!globalThis[Symbol.for('desket.electron')]&&(!module.parent||module.parent.filename!==path.join(ROOT,'dist/electron/main.cjs')))require('../electron/main.cjs');

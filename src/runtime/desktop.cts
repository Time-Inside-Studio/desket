// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {rendererPage}=require('./renderer-page.cjs');
const {app,BrowserWindow,ipcMain,Tray,Menu,screen,nativeImage,safeStorage,dialog,protocol,globalShortcut,powerMonitor,clipboard,shell}=require('desket-host');
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');const {pathToFileURL}=require('node:url');
const Product=require('./product.cjs');
const ROOT=path.join(__dirname,'../..'),smoke=false;
function startApplication(){return (async()=>{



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
const globalDir=app.getPath('userData');const systemLog=Reflect.get(globalThis,Symbol.for('desket.diagnostics'));
// Route ordinary duplicate entries before trying to acquire the profile writer.
// A launcher activation probe must never start an unsupervised replacement host.
if(!smoke&&!app.requestSingleInstanceLock()){app.quit();return;}
if(process.argv.includes('--activate-existing')){app.exit(1);return;}
// This process retains the profile writer through shutdown and late callbacks;
// the OS releases it on process death. It precedes all persistent repositories.
require('./platform/profile-writer.cjs').ordinary(app);

protocol.registerSchemesAsPrivileged([{scheme:'desket-asset',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}},{scheme:'petstory',privileges:{standard:true,secure:true,supportFetchAPI:true,corsEnabled:true}}]);
if(!app.isPackaged&&process.argv.includes('--frontend-dev')){
  if(smoke)app.disableHardwareAcceleration();
  try{await require(path.join(ROOT,'tools/dev-frontend.cts')).startFrontendDev(app,ROOT);}
  catch(error){console.error(error);app.exit(1);return;}
}

const platformHosted=true;
const CharacterPacks=require('./character-pack.cjs');
let platformPlugins=null;
const libraryHandles=platformHosted?require('./platform/library-service.cjs').createLibraryHandles(()=>platformPlugins?.get('library.service','library')):null;
const characterLibrary=platformHosted?libraryHandles.library:new (require('./character-library.cjs').CharacterLibrary)(globalDir,smoke&&process.argv.includes('--platform-empty')?{builtinRoot:null}:undefined);
const profiles=platformHosted?new (require('./platform/profile-repository.cjs').ProfileRepository)(globalDir):null;
const platformWorldId=platformHosted?crypto.randomUUID():null;
const profileLeases=platformHosted?new (require('./platform/ownership.cjs').ProfileLeases)():null;
const requestBudget=require('./platform/request-budget.cjs').createRequestBudget({onChange:()=>platformHost?.changed()});
const runtimeServices=require('./platform/runtime-services.cjs').createRuntimeServices({app,ipcMain,globalShortcut,onFocus:id=>{const live=platformSettings?.liveRoles.get(id);if(live)platformSettings.live=live;platformHost?.focus(id);},onChange:()=>platformHost?.changed(),onVisibilityFailure:result=>platformHost?.visibilityFailure(result),diagnostics:systemLog});
let platformHost;
const worldCoordinator=platformHosted?require('./platform/world-coordinator.cjs').createWorldCoordinator({onChange:()=>platformHost?.changed(),audio:id=>runtimeServices.reserveAudio(id),quiet:()=>runtimeServices.quiet()}):null;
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
const packageService=platformHosted?new (require('./platform/package-service.cjs').PackageService)({root:globalDir,hostVersion:app.getVersion(),settings:platformSettings,worldId:platformWorldId,empty:!smoke||process.argv.includes('--platform-empty'),diagnostics:systemLog}):null;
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
const multiChatReady=platformHosted?new Promise((resolve,reject)=>setImmediate(()=>{  try{    const multiChat=platformHost?.controller?require('./shared-chat/host.cjs').attach({app,host:platformHost,library:characterLibrary,content:platformContent,settings:platformSettings,plugins:platformPlugins,world:worldCoordinator,profiles,leases:profileLeases,worldId:platformWorldId,budget:requestBudget,root:globalDir,ROOT,runtimeServices}):null;    if(smoke&&multiChat&&process.argv.includes('--multi-chat-probe'))void require('./shared-chat/probe.cjs').run({app,host:platformHost,multiChat,library:characterLibrary,settings:platformSettings,plugins:platformPlugins,world:worldCoordinator,genericProbeHost,profiles,root:globalDir,ROOT,QA});    resolve();  }catch(error){reject(error);}})):Promise.resolve();if(platformHosted)platformHost=require('./platform-shell.cjs')({app,characterLibrary,settings:platformSettings,plugins:platformPlugins,content:platformContent,packageService,launch:selection=>platformPlugins.launch(selection),singleInstanceOwned:true,smoke,restartProbe,startupProbe,connectionsProbe,resourcesProbe,QA,ROOT,runtimeServices,requestBudget,worldCoordinator,diagnostics:systemLog,startupTasks:[multiChatReady]});


if(smoke&&platformHost&&process.argv.includes('--appearance-adaptation-probe'))void require('./appearance-adaptation-probe.cjs').run({app,host:platformHost,library:characterLibrary,settings:platformSettings,plugins:platformPlugins,root:globalDir,ROOT,QA});
if(smoke&&platformHost&&process.argv.includes('--archive-probe'))void require('./character-archive-probe.cjs').run({app,host:platformHost,library:characterLibrary,settings:platformSettings,plugins:platformPlugins,root:globalDir,ROOT,QA});
// Keep legacy singleton modules dormant until an explicit selection. Their
// removal is still required before enabling another runtime in this process.
function startCharacter(selection){

const requestedCharacter=smoke&&process.argv.find(a=>a.startsWith('--character-id='))?.slice(15);
const initialPack=selection?characterLibrary.resolve(selection.characterId,selection.version):smoke&&!persistentSmoke?(requestedCharacter?characterLibrary.resolve(requestedCharacter,characterLibrary.registry.packages[requestedCharacter]?.current):characterLibrary.builtin||characterLibrary.selected()):characterLibrary.selected();
const profileBinding=profiles&&initialPack?profiles.bindPrimary({schemaVersion:1,characterId:initialPack.manifest.characterId,packageVersion:initialPack.manifest.packageVersion},{worldId:platformWorldId,...(selection?.instanceId?{instanceId:selection.instanceId}:{})}):null;

const {createLegacyHost,createRuntimeResources}=require('./platform/legacy-host.cjs');
return createLegacyHost({binding:profileBinding.binding,leases:profileLeases,multi:true,onChange:()=>platformHost?.changed(),diagnostics:systemLog?.child({instanceId:selection?.instanceId,characterId:selection?.characterId,packageVersion:selection?.version}),
  create:scope=>{const owned=createRuntimeResources(scope),run=owned.run;owned.run=fn=>run(()=>requestBudget.scope(scope.context.instance.instanceId,scope.signal,fn));return createLegacyCharacter(initialPack,profileBinding,scope,owned,selection);},
  restart:()=>{if(!smoke||restartProbe||startupProbe)return (app.relaunch(),app.quit());}
});
}
function createLegacyCharacter(initialPack,profileBinding,lifecycle,owned,selection){
const characterPack=platformHosted?initialPack:initialPack?CharacterPacks.activate(initialPack):null;const roleLog=systemLog?.child({instanceId:lifecycle?.context.instance.instanceId,profileId:lifecycle?.context.profile.profileId,characterId:selection?.characterId,packageVersion:selection?.version});let firstFrameLogged=false;
const roleSession=platformHosted?require('desket-host').session.fromPartition('role-'+lifecycle.context.instance.instanceId):null;
const roleProtocol=roleSession?.protocol||protocol;
const roleRoutes=platformHosted?runtimeServices.register(lifecycle.context.instance.instanceId,{run:fn=>owned.run(fn),scope:{characterId:selection?.characterId,packageVersion:selection?.version,profileId:lifecycle.context.profile.profileId}}):null;
const roleIPC=roleRoutes?.ipc||ipcMain;
owned?.own(()=>require('./platform/runtime-services.cjs').releaseRoleResources(roleRoutes,requestBudget,lifecycle.context.instance.instanceId));

if(!characterPack)throw Error('角色资源不可用');
{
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
const modelLogs=new ModelLog.Store(path.join(dataDir,'model-logs.json'),{version:app.getVersion(),diagnostics:systemLog,diagnosticScope:{instanceId:lifecycle?.context.instance.instanceId,profileId:lifecycle?.context.profile.profileId,characterId:selection?.characterId,packageVersion:selection?.version},onChange:revision=>{if(panel&&!panel.isDestroyed())panel.webContents.send('model-log:update',revision);}});
const logger=ModelLog.createLogger({store:modelLogs});
owned?.own(()=>modelLogs.dispose());
const ModelPrompts=require('./model-prompts.js');
const PromptRules=require('./prompt-rules.cjs');
const ChatInput=require('./chat-input.js');
const QQMedia=require('./qq-media.cjs'),VisionConfig=require('./vision-config.cjs');
const Canon=require('./canon-factory.cjs').createCanon({pack:characterPack});
const ArchiveBridge=require('./character-archive-bridge.cjs');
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
    get collectionWorldbook(){return platformSettings?new (require('./collection-worldbook.cjs').Store)(platformSettings.root,{database:platformSettings.database,collectionId:platformContent.groupFor(characterPack.manifest.characterId)}).snapshot(platformContent.groupFor(characterPack.manifest.characterId)):null;},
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

const locked=platformHosted||smoke||app.requestSingleInstanceLock();if(!locked)app.quit();
let pet,panel,tray,state,hit=null,drag=null,ignored=false,key='',keyPersisted=false,chatController=null,chatEpoch=0,saveError='',quitting=false,characterProfile=null;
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
let displays=[],loopTimer=null;
let speechWindow=null,journal=null,composerWanted=false,composerDraft='',composerActionDraft='',speechWanted=false,speechHovered=false,uiAnchors=null,settledAuthorFoot=null,composerHeight=78,speechHeight=142,systemNotice='';
let longChat=null,homeCard=null,chatSession=null,sessionStore=null;
let chatRevision=0,chatPending=null,chatClearRevision=0;
let clearingChat=false,toolbarWindow=null,toolbarWanted=false,toolbarTimer=null,toolbarHovered=false,lastRoleStatus='',petShowRequested=false,restoreWindowsPrompt=null,wardrobeController=null,wardrobeRequest=null,wardrobeSavePatch=null;const roleWindowVisibility=require('./role-window-visibility.cjs').createRoleWindowVisibility({restoreAllowed:window=>window===speechWindow?!!speechWanted:window===mini?!!composerWanted:window===toolbarWindow?!!toolbarWanted:true});
const ToolbarLayout=require('./toolbar-layout.cjs');
const toolbarUI=new ToolbarLayout.Runtime({screen,refresh:()=>syncFloats(),labels:()=>{
  const text=nativeTextFor();
  return {
    badge:text(($) => $['native-toolbar-badge']),
    expand:text(($) => $['native-toolbar-expand']),
    collapse:text(($) => $['native-toolbar-collapse']),
    feed:text(($) => $['native-toolbar-feed']),
    rest:text(($) => $['native-toolbar-rest']),
    wake:text(($) => $['native-toolbar-wake']),
    chat:text(($) => $['native-toolbar-quick']),
    hide:text(($) => $['native-toolbar-hide']),
  };
}});
let touchLibrary=null,touchGenerator=null,stoppingTouchTask=null;
const fallbackInteraction=platformPlugins?null:require('./plugins/interaction-runtime.cjs').createInteractionRuntime({BrowserWindow,sourceDir:path.join(ROOT,'src')});
const roleInteraction=require('./platform/interaction-service.cjs').createInteractionHandle(()=>platformPlugins?platformPlugins.get('character.interaction','interaction'):fallbackInteraction,{  diagnostics:systemLog,diagnosticScope:{instanceId:lifecycle?.context.instance.instanceId,profileId:lifecycle?.context.profile.profileId,characterId:selection?.characterId,packageVersion:selection?.version},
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


const stateFile=path.join(dataDir,'state.json');
fs.mkdirSync(dataDir,{recursive:true});
const worldbook=new (require('./worldbook.cjs').WorldbookStore)(dataDir,characterPack.manifest.characterId,{database:smoke&&!persistentSmoke?null:packageService?.database,profileId:profileBinding?.binding.profile.profileId});

const {ExpressionLabelStore,EDITOR_ENABLED}=require('./expression-label-store.cjs');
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
function appearanceTask(window,mode,payload,signal,detail=false){
  if(!window||window.isDestroyed()||signal?.aborted)return Promise.resolve(detail?{ok:false,failure:'unavailable'}:false);
  const token=crypto.randomUUID();return new Promise(resolve=>{
    const finish=(ok,failure='')=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);appearanceTasks.delete(token);resolve(detail?{ok:ok===true,failure}:ok===true);};
    const abort=()=>{if(!window.isDestroyed())window.webContents.send('appearance:cancel');finish(false,'cancelled');};
    const stages=(payload.line?.appearanceEvents||[]).reduce((n,e)=>n+(e.transition?.stages?.length||0),0);
    const timer=setTimeout(()=>{if(!window.isDestroyed())window.webContents.send('appearance:cancel');finish(false,'timeout');},mode==='advance'?24000+stages*1200:8000);
    appearanceTasks.set(token,{sender:window.webContents,finish});signal?.addEventListener('abort',abort,{once:true});
    window.webContents.send('appearance:task',{token,mode,...payload});
  });
}
let activeChatChannel=null;
async function sendChat(text,options={}){
  try{return await roleDialogue.sendChat(text,options);}catch(error){return {error:error.message||'角色对话不可用'};}
}

const packageAppearance = { revision: 0, ...rolePresentation.presets };
function appearanceSnapshot(){return {appearanceEdits:packageAppearance};}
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
  try{updateTray();wardrobeController?.window()?.setTitle(wardrobeLabels().title);if(state&&!quitting)broadcast();}catch{/* Other roles must still receive the language update. */}
}
function clothesMenu(text=nativeTextFor(),validateChoices=true){  const locale=interfaceLocale();  const apply=validateChoices?applyLiveSettings:async patch=>{    try{const result=await applyLiveSettings(patch);if(result?.error)notify(result.error);}    catch(error){notify(error.message);}  };  return clothingMenu(sceneStats().settings,appearanceSnapshot().appearanceEdits,apply,()=>{if(S.sleeping(state))doAction('rest');},currentPose(),characterPack.manifest.presentation.localized?.[locale]?.labels||{},text,{validateChoices});}
const webPages=['panel.html','scene.html','mini.html','speech.html','long-chat.html','bath.html'];
const allowed=new Set(webPages.map(f=>pathToFileURL(rendererPage(f)).href));
function sceneCatalog(){
    const groupId=platformContent?.groupFor(characterPack.manifest.characterId,characterPack.manifest.presentation)||characterPack.manifest.presentation.collectionId;
    const collection=characterLibrary.collectionSceneCatalog?.(groupId);
    return require('./scenario-backdrops.cjs').createCatalog(collection?.scenes||[],characterPack,collection?.defaults);
}
function activeCollectionTheme(){
  const {characterId,presentation}=characterPack.manifest;
  const groupId=platformContent?.groupFor(characterId,presentation)||presentation.collectionId;
  return groupId ? characterLibrary.collectionTheme?.(groupId) : null;
}
function characterWindowTheme(){
  const {resolvePanelTheme,load}=require('./platform/ui-theme.cjs');
  const {characterId}=characterPack.manifest;
  return resolvePanelTheme(characterPack,activeCollectionTheme,()=>{
    const pack=settingsVersion ? (characterLibrary.collectionRole?.(characterId,settingsVersion)??characterLibrary.resolve(characterId,settingsVersion)) : characterPack;
    return load(pack).theme;
  });
}
function toolbarArtwork(){
  let theme;
  try{theme=activeCollectionTheme();}catch{}
  const collectionImage=id=>id ? theme.resources?.[id]?.split(',',2)[1] : undefined;
  const {badge,toolbarActions}=characterPack.manifest.presentation;
  const roleImage=relative=>{
    if(relative)try{return characterPack.file(relative);}catch{}
  };
  const images=(entries,resolve)=>Object.fromEntries(Object.entries(entries||{}).map(([action,ref])=>[action,resolve(ref)]));
  return {
    collectionBadge:collectionImage(theme?.desktop?.badge),roleBadge:roleImage(badge),
    collectionActions:images(theme?.desktop?.actions,collectionImage),roleActions:images(toolbarActions,roleImage),
  };
}
function trusted(event){
  if(quitting)return false;
  try{
    if(event.sender.isDestroyed()||event.senderFrame!==event.sender.mainFrame)return false;    if(event.sender===wardrobeController?.window()?.webContents&&wardrobeController.window().nativeWardrobe)return true;    if((event.sender===pet?.webContents&&pet.nativeFrames||event.sender===toolbarWindow?.webContents&&toolbarWindow.nativeToolbar))return true;
    return allowed.has(event.senderFrame?.url?.split('#')[0]);
  }catch{return false;}
}
function fromPet(event){return !!pet&&!pet.isDestroyed()&&event.sender===pet.webContents;}
function handle(name,fn){
  const handler=(e,...args)=>{if(!trusted(e)||e.sender===wardrobeController?.window()?.webContents&&name!=='wardrobe:command')throw new Error('无效窗口');if(['chat:send','appearance:manual','appearance:normal','pet:action','pet:part','pet:touch','story:run'].includes(name))worldRole?.interrupt('用户操作');return owned?owned.run(()=>require('./platform/request-budget.cjs').foreground(()=>fn(e,...args))):fn(e,...args);};
  if(owned)owned.handle(roleIPC,name,handler);else ipcMain.handle(name,handler);
}
function listen(name,fn){
  const handler=(e,...args)=>{if(trusted(e)&&e.sender!==wardrobeController?.window()?.webContents){if(owned)owned.run(()=>fn(e,...args)).catch(()=>{});else fn(e,...args);}};
  if(owned)owned.listen(roleIPC,name,handler);else ipcMain.on(name,handler);
}
function persist(){if(lifecycle?.signal.aborted)return;saveState();}
function saveState(){try{S.save(stateFile,{...state,history:undefined});if((!smoke||persistentSmoke)&&sharedSettings)sharedSettings.capture(state,companion?.store.data);saveError='';}catch{saveError='存档或公共设置写入失败，请检查磁盘空间和用户目录权限。';}}
const saveBoundary=require('./platform/save-boundary.cjs').createSaveBoundary({
  state:({closing})=>{if(closing){S.advance(state);remember();saveState();}else persist();if(saveError)throw Error(saveError);},
  logs:()=>{modelLogs.flush();if(modelLogs.error)throw Error(modelLogs.error);},
  journal:async()=>{await journal?.flush();if(journal?.error)throw Error(journal.error);}
});
function windows(){return [pet,panel,sceneWindow,mini,speechWindow,longChat,roleInteraction.bathWindow,toolbarWindow,wardrobeController?.window()];}function roleStatus(){  const settings=state?.settings||{},scene=!!sceneWindow&&!sceneWindow.isDestroyed();  return {visible:scene?!!sceneRestore?.visible:!!pet&&!pet.isDestroyed()&&pet.isVisible(),minimized:!!pet&&!pet.isDestroyed()&&pet.isMinimized(),surface:scene?'scene':'desktop',sceneVisible:scene&&sceneWindow.isVisible(),focusMode:!!settings.focusMode,clickThrough:!!settings.clickThrough,sleeping:!!state&&S.sleeping(state),alwaysOnTop:!!settings.alwaysOnTop,lockPosition:!!settings.lockPosition,lockSize:!!settings.lockSize,pendingOutfit:!!wardrobeController?.view().pending};}function updateRoleStatus(){if(!platformHosted||quitting||!state)return;const next=JSON.stringify(roleStatus());if(next!==lastRoleStatus){lastRoleStatus=next;platformHost?.changed();}}
function compatiblePose(pose){
  const session=desktopSession&&!sceneSession?desktopSession:sceneSession,settings=session?.settings||state.settings;
  if(session?.locks.pose)return settings.pose;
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
function snapshot(){return {...state,worldSilent,worldInteraction:worldRole?.view()||null,careEnabled:roleCare.enabled,careOwner:roleCare.owner,characterPack:characterPack.summary(),settings:desktopSession&&!sceneSession?desktopSession.effective(state).settings:state.settings,desktopAppearance:desktopSession?.view()||null,appearanceDiagnostic:activeAppearance()?.lastPreparation||null,appearanceNotice:require('./appearance-outcome.cjs').notice(activeAppearance()?.lastPreparation),aiVisionStatus:QQMedia.capabilityText(state.ai),expressionLabels:expressionNames().data,expressionLabelError:expressionNames().error,expressionEditorEnabled:EDITOR_ENABLED,...appearanceSnapshot(),visualEffects:visualEffects.snapshot(Date.now(),{sleeping:S.sleeping(state),bathing:!!roleInteraction.bathSession}),renderPose:currentPose(),homeCard,bathSession:roleInteraction.bathSession,chatRevision,chatClearRevision,chatPending,sceneContext,sceneState:sceneSession?.view()||null,lastSpeech,composerOpen:composerWanted,composerDraft,composerActionDraft,journalRevision:journal?.revision||0,journalError:journal?.error||'',version:app.getVersion(),build:require('../../assets/release.json').build,systemNotice,recoveryNotice:state.recoveryNotice||'',shortcutErrors,displays:screen.getAllDisplays().map(d=>({id:String(d.id),label:d.label||`${d.size.width} × ${d.size.height}`,primary:d.id===screen.getPrimaryDisplay().id})),greeting:homeCard?.text||'哦，来了。',sleeping:S.sleeping(state),dialogueEnabled:roleDialogue.enabled,dialogueOwner:roleDialogue.owner,busy:!!chatController,desktopInteraction:desktopInteraction.active,hugUnavailable:localizedReason(hugUnavailable()),interactionOwner:roleInteraction.owner,interactionEnabled:roleInteraction.enabled,bodyInteractionBlocked:!roleInteraction.enabled||replyInteraction.blocked(chatController)||!!roleInteraction.touchWaiter.pending,interactionLocked:replyInteraction.exclusive(),touchReplyPending:!!roleInteraction.touchWaiter.pending,touchReplyError:'',touchLibrary:touchLibraryStatus(),companion:companion?.summary(),hasKey:!!key,keyPersisted,saveError};}
function refreshHome(){homeCard=Daily.chooseHome({...sceneStats(),careEnabled:roleCare.enabled},homeCard?.id);}
const stateTransport=new (require('./state-transport.cjs').StateTransport)();
function sendState(w,full){
  if(w===toolbarWindow&&w.nativeToolbar){
    if(w.__ready)w.webContents.send('state:update',{sleeping:full.sleeping,interactionEnabled:full.interactionEnabled});
    return;
  }  if(w===pet&&w.nativeFrames)full={...full,nativeDrag:!edgePeek&&!headSeatVisual&&!worldRole?.view().seat,    nativeWorldHeld:!!worldRole?.busy(),nativeAllowPeek:state.settings.mode==='original'&&roleInteraction.enabled,    nativePoses:Object.keys(dialogueComposition.poseNames).filter(canEdgePose)};  w.webContents.send('state:update',stateTransport.packet(w.webContents,full));}
function broadcast(){if(quitting)return;desktopSession?.sync(state.settings,appearanceSnapshot().appearanceEdits);if(sceneSession){sceneSession.sync(state.settings,appearanceSnapshot().appearanceEdits);if(sceneContext)sceneContext={...sceneContext,outfit:sceneSession.settings.outfit,helmet:sceneSession.settings.outfit==='work'&&sceneSession.settings.helmet,pose:currentPose(),scene:sceneSession.location};}else if(sceneContext&&(sceneContext.outfit!==state.settings.outfit||sceneContext.helmet!==(state.settings.outfit==='work'&&state.settings.helmet)))sceneContext=Dialogue.part(state,sceneContext.part,currentPose());wardrobeController?.invalidateAccess();const full=snapshot();for(const w of windows())if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed())sendState(w,full);syncFloats();wardrobeController?.refresh();updateTray();updateRoleStatus();}
function journalContext(result={}){return {outfit:result.outfit||sceneStats().settings.outfit,pose:result.pose||currentPose(),scene:result.scene||sceneStats().sceneLocation,...(result.part?{part:result.part}:{}),...(result.event?{event:result.event}:{}),...(result.relationship?{relationship:result.relationship}:{}),...(result.source?{source:result.source}:{}),...(result.channel?{channel:result.channel}:{}),...(result.libraryCategory?{libraryCategory:result.libraryCategory,libraryId:result.libraryId}:{}),...(result.canon?{canonStatus:result.canon.status||'',canonReason:result.canon.reason||result.canon.review||'',canonSourceIds:(result.canon.sourceIds||[]).join(',')}:{})};}
function writeJournal(rows){if(!quitting)journal?.append(rows).catch(()=>{});}
function recordQQJournal(row){if(quitting||clearingChat)return;writeJournal(row);if(row.role==='assistant'&&row.context?.source!=='qq-reply'){recordChatRow({...row,presentation:Presentation.segments(row.text),channel:'qq'});}}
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
  if(runtimeServices.quiet()||replyInteraction.blocked(chatController)||suspended||roleInteraction.bathSession||(!sceneWindow&&!pet?.isVisible())||sceneWindow&&!sceneWindow.isVisible())return {status:'deferred'};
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
  if(receipt?.status==='presented'&&!item.signal.aborted&&!quitting){recordChatRow({id:item.id,time:Date.now(),role:'assistant',text:item.text,channel:'desktop',kind:'event',context:{channel:'desktop',source:'proactive'},presentation:Presentation.segments(item.text)});}
  return receipt;
}
function speak(result,delivery={surface:'desktop'}){
  if(worldRole?.busy()&&!String(result.source||'').startsWith('world-')&&!result.system)return {status:'deferred'};
  if(replyInteraction.exclusive()&&!result.system&&result.kind!=='system')return {status:'deferred'};
  if(result.system||result.kind==='system'){notify(result.text);return;}
  const originalText=result.text;
  const localStats=sceneStats();result=Canon.annotateLocal(result,{settings:localStats.settings,story:state.story,scene:result.scene||Dialogue.sceneFor(localStats)});
  if(result.text!==originalText){discardLineAppearance(result,activeAppearance());result={...result,appearanceEvent:null,appearanceEvents:[],sceneMark:undefined,spokenText:result.text,presentation:Presentation.segments(result.text),face:undefined,...(result.moodDiagnostic?{moodDiagnostic:{...result.moodDiagnostic,finalPlan:null,fallback:true,reason:'canonical-replacement'}}:{})};}
  if(result.source==='chat'){result.presentation||=Presentation.segments(result.text);if(!result.face&&result.presentation[0])result.face={reaction:result.presentation[0].emotion,settle:result.presentation[0].emotion};}
  const expressionPolicy=characterPack.read('appearanceRules')?.expressionPolicy;
  const expressionPriority=result.moodDiagnostic?.event==='user-harmed'?'harm':result.moodDiagnostic?.finalPlan?.intent==='decline'?'boundary':null;
  const line={expressionPolicy,expressionPriority,playbackVersion:1,...result,id:result.id||crypto.randomUUID(),time:result.time||Date.now(),kind:'dialogue',source:result.source|| (result.proactive?'proactive':'interaction')};
  const context=journalContext(result);
  if(result.moodDiagnostic){const d=result.moodDiagnostic;Object.assign(context,{moodRuleVersion:d.ruleVersion||'',moodAssociation:d.association||'',moodFallbackLevel:d.fallbackLevel||'',moodCorrections:JSON.stringify(d.corrections||[]),moodOriginal:JSON.stringify(d.originalPlan),moodFinal:JSON.stringify(d.finalPlan),moodFallback:String(d.fallback),moodReason:d.reason,moodEvent:d.event,moodPlayback:d.playback,moodExpressions:JSON.stringify([...new Set((result.presentation||[]).map(s=>s.emotion))]),moodResponse:JSON.stringify(d.response||null),moodError:d.error||''});}
  if(!line.source.startsWith('world-'))writeJournal({id:line.id,time:line.time,kind:line.source==='chat'?'chat':'interaction',role:'assistant',text:line.text,context});
  const surface=resolveDelivery(delivery,sceneWindow);
  if(surface==='none')return {status:'deferred'};  if(surface==='desktop'&&(!pet||pet.isDestroyed()||!pet.isVisible()||state.settings.focusMode||state.settings.clickThrough||runtimeServices.windowsHidden())){discardLineAppearance(line);return {status:'deferred'};}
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
function prefs(){return {...(roleSession?{session:roleSession}:{}),preload:path.join(ROOT,'dist/host/pet-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required',additionalArguments:platformHosted?['--platform-managed-settings']:[]};}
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
async function applyManagedConfig(next,previous,options={}){
  if(quitting||lifecycle?.signal.aborted)throw Error('角色已停止接收设置');
  if(options.performanceOnly){state.settings=S.validateSettings({performanceMode:next.settings.performanceMode},state.settings);managedConfig=next;lastAppliedConfig=next;persist();if(saveError)throw Error(saveError);broadcast();return;}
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
    if(JSON.stringify(previous?.story)!==JSON.stringify(next.story)){resetChatContext();chatEpoch++;chatController?.abort();}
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

  contents.on('media-started-playing',()=>{if(!contents.isDestroyed())roleRoutes?.muteExcept(contentsId);});
  contents.on('media-paused',()=>roleRoutes?.audioEnded(contentsId));
  contents.on('render-process-gone',()=>{if(platformHosted&&!quitting)void platformHost?.stopInstance(lifecycle.context.instance.instanceId);});
  contents.setWindowOpenHandler(()=>({action:'deny'}));
  contents.on('will-navigate',e=>e.preventDefault());
  contents.session.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false));
  for(const event of ['show','hide','minimize','restore'])w.on(event,setRenderActivity);
  w.on('focus',()=>{if(w===pet||w===panel||w===sceneWindow)raiseFloats();});
}
function refreshDisplays(){displays=screen.getAllDisplays();}
function displayForPet(b){
  const shape=G.silhouette(hit,b);
  const body={x:b.x+shape.x,y:b.y+shape.y,width:shape.width,height:shape.height};
  return displays.find(d=>String(d.id)===state?.settings.displayId)||G.displayForBounds(displays,body)||screen.getDisplayMatching(b);
}
function areaFor(b){return displayForPet(b).workArea;}
function place(b){const area=areaFor(b),visible=G.silhouette(hit,b);return G.clampVisible({...b,...(state?.settings.activityArea==='bottom'&&!headSeatVisual?{y:area.y+area.height-visible.y-visible.height}:{})},area,visible);}
function motionView(result,b=pet.getBounds()){return {...result,pose:edgePeek?.pose||headSeatVisual?.pose||result.pose,peek:edgePeek?.view(b)||null,viewport:G.viewport(b,areaFor(b))};}
function movePetRaw(x,y,floats=true){const b=pet.getBounds(),size=G.sizeFor(state.settings.height,areaFor({...b,x,y}));pet.setBounds({...size,x:Math.round(x),y:Math.round(y)});if(floats)positionFloats();}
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
function showPet(){recoverEdgePeek();if(quitting||!pet||pet.isDestroyed())return;if(runtimeServices.windowsHidden()){if(!petShowRequested){roleWindowVisibility.hide(windows());roleWindowVisibility.deferShow(pet);petShowRequested=true;}return;}petShowRequested=true;if(worldRole&&!worldRole.reconcile())return;if(sceneWindow&&!sceneWindow.isDestroyed()){if(sceneRestore)sceneRestore.visible=true;revealPanel(sceneWindow);return;}pet.showInactive();wardrobeController?.show();recoverPetVisibility();syncFloats();raiseFloats();setRenderActivity();}function requestVisibleRole(action){  if(!runtimeServices.windowsHidden())return action();  if(!restoreWindowsPrompt)restoreWindowsPrompt=dialog.showMessageBox({type:'question',message:nativeUi(($)=>$['native-restore-windows-prompt']),buttons:[nativeUi(($)=>$['native-tray-restore-all']),nativeUi(($)=>$['native-confirm-cancel'])],defaultId:0,cancelId:1}).then(async result=>{if(result.response!==0)return false;await runtimeServices.setWindowsHidden(false);return true;}).finally(()=>{restoreWindowsPrompt=null;});  void restoreWindowsPrompt.then(approved=>{if(approved&&!quitting)action();}).catch(()=>{});}
function setRenderActivity(){if(state&&desktopUnavailable()&&cancelDesktopInteraction())broadcast();for(const w of windows())if(w&&!w.isDestroyed()&&!w.webContents.isDestroyed()){const value={active:w.isVisible()&&!w.isMinimized()&&!suspended,quiet:state.settings.focusMode},key=JSON.stringify(value);if(w.__activityKey!==key){w.__activityKey=key;w.webContents.send('pet:activity',value);}}updateRoleStatus();}
function hidePet(){recoverEdgePeek();worldRole?.interrupt('角色已隐藏');if(!pet||pet.isDestroyed())return;if(desktopSession?.pending.size)desktopSession.invalidate();if(sceneRestore)sceneRestore.visible=false;if(lastSpeech)cancelLocalPlayback(lastSpeech.interactionOwner);if(drag)endDrag(true);wardrobeController?.hide();for(const window of [pet,mini,speechWindow,toolbarWindow])if(window&&!window.isDestroyed())window.hide();syncFloats();setRenderActivity();broadcast();}function hideRoleWindows(){if(drag)endDrag(true);if(lastSpeech)cancelLocalPlayback(lastSpeech.interactionOwner);const failures=roleWindowVisibility.hide(windows());wardrobeController?.didHide();setRenderActivity();return failures;}function restoreRoleWindows(){const failures=roleWindowVisibility.restore();syncFloats();setRenderActivity();return failures;}function togglePet(){if(sceneWindow&&!sceneWindow.isDestroyed()){if(sceneWindow.isVisible()&&!sceneWindow.isMinimized())hidePet();else showPet();return;}if(pet?.isVisible())hidePet();else showPet();}
function normalAppearance(){wardrobeController?.cancelPending();const normal=S.startSession(S.defaults()).settings;return setSettings({mode:'original',adultMode:false,adultAuto:false,outfit:normal.outfit,pose:normal.pose,outfitSubstates:normal.outfitSubstates,headwear:normal.headwear,waist:normal.waist,shoes:false,expression:'auto'});}function wardrobeLabels(){return {  title:roleTitle(($)=>$['native-wardrobe-title']),close:nativeUi(($)=>$['native-wardrobe-close']),outfit:nativeUi(($)=>$['native-wardrobe-outfit']),headwear:nativeUi(($)=>$['native-wardrobe-headwear']),pose:nativeUi(($)=>$['native-wardrobe-pose']),expression:nativeUi(($)=>$['native-wardrobe-expression']),  loading:nativeUi(($)=>$['native-wardrobe-loading']),retryPreview:nativeUi(($)=>$['native-wardrobe-retry-preview']),unavailable:nativeUi(($)=>$['native-wardrobe-option-unavailable']),applied:nativeUi(($)=>$['native-wardrobe-applied']),previewing:nativeUi(($)=>$['native-wardrobe-previewing']),tryOn:nativeUi(($)=>$['native-wardrobe-try-on']),cancel:nativeUi(($)=>$['native-wardrobe-cancel']),apply:nativeUi(($)=>$['native-wardrobe-apply']),later:nativeUi(($)=>$['native-wardrobe-later']),replace:nativeUi(($)=>$['native-wardrobe-replace']),  fixPose:nativeUi(($)=>$['native-wardrobe-fix-pose']),pending:nativeUi(($)=>$['native-wardrobe-pending']),cancelPending:nativeUi(($)=>$['native-wardrobe-cancel-pending']),auto:nativeUi(($)=>$['native-wardrobe-auto']),front:nativeUi(($)=>$['native-wardrobe-front']),eyes:nativeUi(($)=>$['native-wardrobe-eyes']),mouth:nativeUi(($)=>$['native-wardrobe-mouth']),blush:nativeUi(($)=>$['native-wardrobe-blush']),waist:nativeUi(($)=>$['native-wardrobe-waist']),shoesOn:nativeUi(($)=>$['native-wardrobe-shoes-on']),shoesOff:nativeUi(($)=>$['native-wardrobe-shoes-off']),manage:nativeUi(($)=>$['native-wardrobe-manage']),  keepBehavior:nativeUi(($)=>$['native-wardrobe-keep-behavior']),fixedPose:nativeUi(($)=>$['native-wardrobe-fixed-pose']),busy:nativeUi(($)=>$['native-wardrobe-busy']),poseNeeded:nativeUi(($)=>$['native-wardrobe-pose-needed']),syncPending:nativeUi(($)=>$['native-wardrobe-sync']),retry:nativeUi(($)=>$['native-wardrobe-retry']),retrySave:nativeUi(($)=>$['native-wardrobe-retry-save']),refresh:nativeUi(($)=>$['native-wardrobe-refresh']),expressionNames:expressionNames().data,  confirmDiscard:async()=>{const result=await dialog.showMessageBox(wardrobeController?.window(),{type:'question',message:nativeUi(($)=>$['native-wardrobe-unsaved']),buttons:[nativeUi(($)=>$['native-wardrobe-continue']),nativeUi(($)=>$['native-wardrobe-discard'])],defaultId:0,cancelId:0});return result.response===1;}};}function wardrobeBlocked(){const progress=speechWindow?.__progress,playing=!!(speechWanted&&lastSpeech&&(progress?.id!==lastSpeech.id||!progress.ended));return !!(quitting||suspended||runtimeServices.windowsHidden()||!pet||pet.isDestroyed()||!pet.isVisible()||pet.isMinimized()||sceneWindow||roleInteraction.bathSession||S.sleeping(state)||drag||edgePeek||nativePeekBounds||worldRole?.busy()||chatController||replyInteraction.blocked()||playing||desktopInteraction.active||desktopInteraction.pending||resizeAnimation||appearanceTasks.size||desktopSession?.pending.size);}function saveWardrobeChanges(patch){wardrobeSavePatch={...(wardrobeSavePatch||{}),...(patch||{})};persist();if(saveError)throw Error(saveError);platformSettings?.runtimeAppearance(characterPack.manifest.characterId,settingsVersion,state.settings,wardrobeSavePatch);wardrobeSavePatch=null;}async function applyWardrobe(patch){const pose=patch.pose||currentPose(),outfit=patch.outfit||state.settings.outfit,states=patch.outfitSubstates?.[outfit];if(!art.poses[pose]?.bodies?.[outfit]||states&&!Object.hasOwn(states,pose))return {error:nativeUi(($)=>$['native-wardrobe-pose-needed'])};const result=await playManualAppearance(ensureDesktopAppearance(),patch,{wardrobe:true});if(!result.ok||result.superseded)return result;try{saveWardrobeChanges(patch);}catch{return {...result,saveError:nativeUi(($)=>$['native-wardrobe-save-failed'])};}return {...result,saveError:''};}function retryWardrobeSave(){try{saveWardrobeChanges();return {ok:true};}catch{return {ok:true,saveError:nativeUi(($)=>$['native-wardrobe-save-failed'])};}}async function wardrobeFallback(tab){const result=await dialog.showMessageBox(pet,{type:'warning',message:nativeUi(($)=>$['native-wardrobe-unavailable']),buttons:[nativeUi(($)=>$['native-wardrobe-retry']),nativeUi(($)=>$['native-wardrobe-classic']),nativeUi(($)=>$['native-confirm-cancel'])],defaultId:0,cancelId:2});if(result.response===0)return wardrobeController?.open(tab);if(result.response!==1||!pet||pet.isDestroyed())return;const text=nativeTextFor(),items=tab==='expression'?expressionMenu(state.settings,currentPose(),setSettings,expressionNames().data,text):tab==='pose'?poseMenu(text):clothesMenu(text,!pet.nativeFrames);await Menu.buildFromTemplate(items).popup({window:pet});}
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
  // The badge changes envelope when opening. Let 桌面宿主 handle the DPI
  // transition as one bounds operation rather than moving this HWND via FFI.
  if(window===toolbarWindow){window.setBounds(b);window.__layoutSize={width:b.width,height:b.height};return;}
  const size=window.__layoutSize;if(!size||size.width!==b.width||size.height!==b.height){window.setBounds(b);window.__layoutSize={width:b.width,height:b.height};}
  const actual=window.getBounds(),area=areaFor(pet.getBounds());
  // Respect Windows' physical-pixel sizing at fractional DPI, anchoring the
  // composer's actual bottom rather than repeatedly resizing the native HWND.
  const target=G.clampBounds({...actual,x:b.x+(b.width-actual.width)/2,y:b.y+(window===mini?b.height-actual.height:0)},{x:area.x+8,y:area.y+8,width:area.width-16,height:area.height-16});
  if(actual.x!==target.x||actual.y!==target.y)window.setBounds(target);
}
function positionFloats(){
  if(!pet||pet.isDestroyed()||drag?.active||!composerWanted&&!speechWanted&&!toolbarWanted)return;let b=floatBounds();
  if(!edgePeek&&!nativePeekBounds&&!worldRole?.view().seat&&(b.petShift.x||b.petShift.y)){const p=pet.getBounds(),x=Math.round(p.x+b.petShift.x),y=Math.round(p.y+b.petShift.y);if(worldRole)worldRole.move({x,y},{source:'layout',push:false});else pet.setPosition(x,y);mover.reset(pet.getBounds().x);remember();b=floatBounds();}
  if(composerWanted)positionFloat(mini,b.composer);if(speechWanted)positionFloat(speechWindow,b.speech);if(toolbarWanted&&!composerWanted){if(toolbarWindow?.__ready)positionFloat(toolbarWindow,b.toolbar);toolbarUI.publish();}
}
function syncFloats(){
  if(!pet||pet.isDestroyed())return;positionFloats();
  const enabled=!quitting&&!runtimeServices.windowsHidden()&&!edgePeek?.hidden&&pet.isVisible()&&!state.settings.focusMode&&!state.settings.clickThrough&&!suspended&&!drag?.active;
  if(!enabled||composerWanted){toolbarHovered=false;toolbarUI.cancel(false);}
  for(const [w,wanted]of [[mini,composerWanted],[speechWindow,speechWanted],[toolbarWindow,toolbarWanted&&!composerWanted]])if(w&&!w.isDestroyed()&&(w!==toolbarWindow||w.__ready)){
    const top=state.settings.alwaysOnTop&&!state.settings.focusMode;if(w.__top!==top){w.__top=top;DesktopVisibility.setTopmost(w,top);}
    if(enabled&&wanted&&w.__ready){if(!w.isVisible()){w.showInactive();if(top)w.moveTop();if(w===speechWindow)raiseObscuredSpeech();}}else if(w.isVisible())w.hide();
  }
}
function floatWindow(bounds,title,useContentSize=false,nativeToolbar){
  const w=new BrowserWindow({...bounds,title,useContentSize,transparent:true,frame:false,thickFrame:false,resizable:false,skipTaskbar:true,hasShadow:false,show:false,backgroundColor:'#00000000',webPreferences:prefs(),...(nativeToolbar?{desketNativeToolbar:true,desketToolbarArtwork:nativeToolbar}:{})});
  secureWindow(w);
  return w;
}
async function ensureToolbarWindow(){
  if(quitting)return;if(toolbarWindow&&!toolbarWindow.isDestroyed())return toolbarWindow;
  const w=floatWindow(floatBounds().toolbar,roleTitle(($) => $['native-window-character-controls']),!!pet.nativeFrames,toolbarArtwork());toolbarWindow=w;
  toolbarUI.attach(w);
  w.on('closed',()=>{if(toolbarWindow===w)toolbarWindow=null;});
  try{await w.readyNativeSurface();}catch(error){if(toolbarWindow===w)toolbarWindow=null;if(!w.isDestroyed())w.destroy();throw error;}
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
  const allowed=()=>window===mini&&!quitting&&!runtimeServices.windowsHidden()&&window&&!window.isDestroyed()&&window.__ready&&composerWanted&&pet?.isVisible()&&!state.settings.focusMode&&!state.settings.clickThrough&&!suspended&&!drag?.active;
  const focus=()=>{window.show();window.moveTop();window.focus();window.webContents.send('composer:focus');};
  window.__placementKey='';syncFloats();if(!allowed())return;focus();
  // SW_HIDE launchers need a retry, but a close/hide during loading must win.
  setImmediate(()=>{if(allowed()&&!window.isVisible())focus();});
}
function openMini(){if(runtimeServices.windowsHidden())return requestVisibleRole(openMini);if(state.settings.focusMode||state.settings.clickThrough)return openLongChat();recoverEdgePeek();if(pet&&!pet.isDestroyed()&&!pet.isVisible())showPet();
  worldRole?.interrupt('打开私人聊天');
  if(quitting||replyInteraction.exclusive())return;if(sceneWindow&&!sceneWindow.isDestroyed()){revealPanel(sceneWindow);sceneWindow.webContents.send('composer:focus');return;}clearTimeout(toolbarTimer);toolbarHovered=false;toolbarWanted=false;composerWanted=true;broadcast();
  if(mini&&!mini.isDestroyed()){revealMini();return;}
  const window=floatWindow(floatBounds().composer,roleTitle(($) => $['native-window-character-quick-chat']));mini=window;
  // The renderer acknowledges readiness after installing handlers and measuring.
  window.loadFile(rendererPage('mini.html')).then(()=>{if(mini===window&&!window.isDestroyed()&&!window.__ready){window.__ready=true;revealMini();}}).catch(()=>{if(mini===window&&!window.isDestroyed()){window.destroy();notify(nativeUi(($) => $['native-notice-quick-chat-failed']));}});
  window.on('closed',()=>{if(mini!==window)return;mini=null;const wanted=composerWanted;composerWanted=false;if(!quitting){if(wanted)showToolbar(true);broadcast();}});
}
function ensureSessionStore(){
  if(!sessionStore){
    const {SessionStore}=require('./session-store.cjs');
    sessionStore=new SessionStore(packageService.database,{...profileBinding.binding.profile,name:characterPack.manifest.name});
  }
  return sessionStore;
}
function ensureChatSession(){if(chatSession===null){const store=ensureSessionStore();chatSession=store.readMessages();}return chatSession;}
function recordChatRow(row){
  const store=ensureSessionStore();
  const visible=ensureChatSession();
  try{store.append(store.active().id,[row]);}
  catch{notify('聊天记录写入失败，请检查磁盘空间和资料目录权限。');return;}
  visible.push(row);state.history=store.historyForContext();chatRevision++;broadcast();
}
function resetChatContext(){ensureSessionStore().resetContext();state.history=[];}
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
  if(window.isDestroyed())return;  if(runtimeServices.windowsHidden()){roleWindowVisibility.hide(windows());roleWindowVisibility.deferShow(window);return;}
  if(window===sceneWindow&&sceneRestore)sceneRestore.wanted=true;
  if(window.isMinimized())window.restore();
  window.show();window.focus();
  // Windows can honor a launcher's SW_HIDE on the first ShowWindow call.
  setImmediate(()=>{if(!quitting&&!runtimeServices.windowsHidden()&&!window.isDestroyed()&&!window.isVisible()&&(window!==sceneWindow||sceneRestore?.wanted)){window.show();window.focus();}});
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
  applyWindowAppearance(sceneWindow,appearance);  if(mini&&!mini.isDestroyed())mini.webContents.send('panel:appearance',appearance);
  for(const window of [speechWindow]){    if(window&&!window.isDestroyed())window.webContents.send('panel:appearance',appearance);
  }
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
    get panelAppearance(){return ()=>platformHost?.appearance?.()||'light';},
    get sceneCanvas(){return location=>sceneCatalog().forLocation(location||'home')?.presentation?.canvas;},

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
function poseMenu(text=nativeTextFor(),locale=interfaceLocale()){return [...Object.entries(dialogueComposition.poseNames).map(([pose,label])=>({label:characterPack.manifest.presentation.localized?.[locale]?.labels?.poses?.[pose]||label,type:'radio',checked:state.settings.pose===pose&&!S.sleeping(state),enabled:!!art.poses[pose]?.bodies[state.settings.outfit],click:()=>{if(S.sleeping(state))doAction('rest');setSettings({pose,behaviorMode:'fixed'});}})),{label:text(S.sleeping(state)?($) => $['native-wake']:($) => $['native-rest']),click:()=>doAction('rest')}];}function requestWardrobe(tab){if(toolbarUI.menuOpen){wardrobeRequest=tab;return;}void wardrobeController?.open(tab);}function appearanceEntry(label,tab,submenu){const wardrobe=!!pet?.nativeFrames?.candidate&&(typeof platformSettings==='undefined'||!platformSettings||platformSettings.appearanceMode()!=='classic');return wardrobe?{label,click:()=>requestWardrobe(tab)}:{label,submenu};}function desktopMenu(){const text=nativeTextFor(),unavailable=hugUnavailable(),locale=interfaceLocale();return [
  {label:text(($) => $['native-tray-quick-chat']),click:openMini},  {label:text(($) => $['native-tray-chat-window']),click:openLongChat},
  ...(platformHosted&&worldCoordinator?.roles.size>1?[{label:text(($) => $['native-tray-multi-chat']),click:()=>{void platformHost.openMultiChat().catch(error=>notify(require('./platform/native-dialog-i18n.cjs').translateKnownMessage(error.message,text)));}}]:[]),
  {type:'separator'},
  {label:text(($) => $['native-feed']),enabled:roleInteraction.enabled,click:()=>doAction('feed')},


  {label:unavailable?text(($) => $['native-hug-reason'],{reason:localizedReason(unavailable,text)}):text(($) => $['native-hug']),enabled:!unavailable,click:()=>doAction('hug')},
  {label:text(($) => $['native-voice-clip']),enabled:!unavailable&&state.settings.voiceSound&&state.settings.voiceVolume>0,click:()=>doAction('voice')},  {label:text(S.sleeping(state)?($) => $['native-wake-character']:($) => $['native-take-rest']),enabled:roleInteraction.enabled,click:()=>doAction('rest')},  {label:text(roleInteraction.enabled?($) => $['native-scene-interaction']:($) => $['native-scene-interaction-local-interaction-disabled']),enabled:roleInteraction.enabled&&(!platformHosted||!!platformPlugins.get('scene.runtime','scene')),click:()=>openScene('crown')},  {label:text(($) => $['native-touch-edge-dialogue']),click:()=>openPanel('library')},  ...(worldRole?worldActionMenu(text):[]),  {type:'separator'},
  appearanceEntry(text(($) => $['native-change-outfit']),'outfit',clothesMenu(text,!pet?.nativeFrames)),
  appearanceEntry(text(($) => $['native-change-expression']),'expression',expressionMenu(state.settings,currentPose(),setSettings,expressionNames().data,text)),
  appearanceEntry(text(($) => $['native-pose']),'pose',poseMenu(text,locale)),  ...((typeof wardrobeController!=='undefined'&&wardrobeController?.view().pending)?[{label:text(($)=>$['native-wardrobe-pending']),click:()=>requestWardrobe('outfit')},{label:text(($)=>$['native-wardrobe-cancel-pending']),click:()=>wardrobeController.cancelPending()}]:[]),
  {type:'separator'},  {label:text(($) => $['native-desktop-walk']),type:'checkbox',checked:state.settings.walking,click:()=>setSettings({walking:!state.settings.walking})},  ...edgePeekMenu(text),  {label:text(($) => $['native-return-primary-display']),click:()=>{const a=screen.getPrimaryDisplay().workArea,b=pet.getBounds();state.settings.displayId=String(screen.getPrimaryDisplay().id);pet.setBounds(G.clampBounds({...b,x:a.x+a.width-b.width-24,y:a.y+a.height-b.height},a));mover.reset(pet.getBounds().x);roamAnchor=pet.getBounds().x;remember();persist();broadcast();}},  {type:'separator'},  ...[['alwaysOnTop',($)=>$['native-always-top']],['lockPosition',($)=>$['native-lock-position']],['lockSize',($)=>$['native-lock-size']],['clickThrough',($)=>$['native-click-through-disable-from-tray']],['focusMode',($)=>$['native-focus-mode-ctrl-alt-f']]].map(([key,label])=>({label:text(label),type:'checkbox',checked:!!state.settings[key],click:()=>setSettings({[key]:!state.settings[key]})})),  {type:'separator'},  {label:text(($) => $['native-companion-journal']),click:()=>openPanel('companion')},  ...(platformHosted?[{label:text(($) => $['native-current-character-settings']),click:()=>platformHost.navigate({page:'role',characterId:characterPack.manifest.characterId,version:settingsVersion,section:'character'})}]:[{label:text(($) => $['native-preferences']),click:()=>openPanel('settings')}]),  {type:'separator'},{label:text(($) => $['native-tray-hide-pet']),click:hidePet}
];}
function worldActionMenu(text=nativeTextFor()){
  const own=lifecycle.context.instance.instanceId,targets=[...worldCoordinator.roles.keys()].filter(id=>id!==own).map(id=>{const row=worldCoordinator.read(id);let label=row?.name||text(($) => $['native-other-character']);try{if(row?.characterId)label=characterLibrary.resolve(row.characterId,row.version).display?.(interfaceLocale())?.name||label;}catch{}return {id,label};});
  if(!targets.length&&!worldRole.view().seat)return [];  const greet=targets.map(({id,label})=>({label,click:()=>{try{worldCoordinator.start({instanceIds:[own,id],kind:'greet'});}catch(error){notify(error.message);}}}));  const ride=targets.map(({id,label})=>({label,enabled:worldRole.canRide(id),click:()=>{if(!worldRole?.ride(id))notify(text(($) => $['native-cannot-ride-character-now-check-their-state-available']));}}));
  return [{label:text(($) => $['native-interact-other-characters']),submenu:[
    ...(worldRole.view().seat?[{label:text(($) => $['native-stop-riding']),click:()=>worldRole?.interrupt('用户恢复位置')}]:[]),    {label:text(($) => $['native-greet']),enabled:greet.length>0,submenu:greet},
    {label:text(($) => $['native-ride']),enabled:ride.some(item=>item.enabled),submenu:ride}
  ]}];
}
function updateTray(){if(tray)tray.setContextMenu(Menu.buildFromTemplate(menuTemplate()));}
function doAction(...args){worldRole?.interrupt('角色执行其他动作');return roleInteraction.doAction(...args);}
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
async function playManualAppearance(session,patch,{wardrobe=false,compensating=false}={}){
  const before=session.view(),prior=structuredClone(state.settings),assetRevision=appearanceSnapshot().appearanceEdits?.revision,event=session.prepareManual(crypto.randomUUID(),patch,appearanceSnapshot().appearanceEdits);
  broadcast();
  if(!event)return {error:wardrobe?nativeUi(($)=>$['native-wardrobe-prepare-failed']):'目标或过渡没有兼容素材，已保持当前外观。'};
  const window=session.surface==='scene'?sceneWindow:pet;
  const line={appearanceEvents:[event]};
  let result={ok:await appearanceTask(window,'preload',{events:[event]})};
  if(result.ok)result=await appearanceTask(window,'advance',{line,offset:0},undefined,true);
  const latest=()=>activeAppearance()===session&&session.epoch===event.epoch&&session.revision===event.revision+1&&state.settings.adultMode===prior.adultMode&&appearanceSnapshot().appearanceEdits?.revision===assetRevision;  if(!result.ok){    session.pending.delete(event.id);broadcast();    if(session.result(event.id,event.revision).ok){      if(wardrobe&&!latest())return {ok:true,superseded:true};      if(wardrobe&&!compensating&&result.failure==='render-failed'){        const previous={...before.settings,behaviorMode:prior.behaviorMode},keys=['outfit','pose','headwear','helmet','waist','shoes','outfitSubstates','expression','expressionEyes','expressionMouth','expressionBlush','behaviorMode'],rollback=Object.fromEntries(keys.filter(key=>Object.hasOwn(previous,key)).map(key=>[key,previous[key]]));        const restored=await playManualAppearance(session,rollback,{wardrobe:true,compensating:true});        return {error:nativeUi(restored.ok&&!restored.syncPending&&!restored.superseded?($)=>$['native-wardrobe-render-restored']:($)=>$['native-wardrobe-render-unverified'])};      }      if(wardrobe&&latest()&&!compensating)manualAppearanceReply(before,session.view(),patch);      return {ok:true,syncPending:true,...(saveError?{saveError}:{})};    }    return {error:wardrobe?nativeUi(($)=>$['native-wardrobe-prepare-failed']):'换装已取消或未完成，当前已保存的外观保持不变。'};  }  if(wardrobe&&!latest())return {ok:true,superseded:true};
  if(!compensating)manualAppearanceReply(before,session.view(),patch);return {ok:true,...(saveError?{saveError}:{})};
}
async function applyLiveSettings(patch){  if(!applyingManagedSettings&&['outfit','wear','pose','headwear','helmet','waist','shoes','outfitSubstates','expression','expressionEyes','expressionMouth','expressionBlush'].some(key=>Object.hasOwn(patch||{},key)))wardrobeController?.cancelPending();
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
function setSettings(patch,{forceInput=false}={}){
  if(Object.keys(patch||{}).length===1&&Object.hasOwn(patch,'performanceMode')&&!quitting&&pet&&!pet.isDestroyed()){state.settings=S.validateSettings(patch,state.settings);if(platformSettings&&!applyingManagedSettings)platformSettings.runtimePatch(characterPack.manifest.characterId,settingsVersion,patch);persist();broadcast();return snapshot();}
  if(edgePeek?.emerging||Object.keys(patch||{}).some(k=>k!=='edgePeekMode')){recoverEdgePeek();worldRole?.interrupt('角色设置已改变');}
  if(platformSettings&&!applyingManagedSettings&&Object.hasOwn(patch||{},'careMode'))return {error:'请从平台角色设置修改养成强度。'};
  if(!applyingManagedSettings&&Object.hasOwn(patch||{},'careMode'))S.advance(state);
  if(quitting||!pet||pet.isDestroyed()||replyInteraction.exclusive()&&!forceInput)return snapshot();  if(!applyingManagedSettings&&['outfit','wear','pose','headwear','helmet','waist','shoes','outfitSubstates','expression','expressionEyes','expressionMouth','expressionBlush'].some(key=>Object.hasOwn(patch||{},key)))wardrobeController?.cancelPending();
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
  const info=art.poses[pose],edits=appearanceSnapshot().appearanceEdits;
  const s=dialogueComposition.poseSettings(edits,desktopSession?.settings||state.settings,pose);if(!s||!info?.bodies[s.outfit])return false;
  const selected=dialogueComposition.resolve({composition:art},s,pose),body=selected.body;
  if(!s.adultMode&&(art.assets[body]?.restricted||edits.assetPrivacy?.[body]))return false;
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
      const shown=edgePeek?.visible()||nativePeek?.visible,shape=shown?{x:shown.x-bounds.x,y:shown.y-bounds.y,width:Math.max(1,shown.width),height:Math.max(1,shown.height)}:{x:Math.floor(v.x),y:Math.floor(v.y),width:Math.ceil(v.x+v.width)-Math.floor(v.x),height:Math.ceil(v.y+v.height)-Math.floor(v.y)};
      return {name:characterPack.manifest.name,characterId:characterPack.manifest.characterId,version:settingsVersion,capabilities:{expressions:require('./platform/generic-interaction/capabilities.cjs').expressions(characterAppearance,currentPose())},bounds,shape,area,anchors:authorPoints(bounds),displayId:String(displayForPet(bounds).id),
        visible:!edgePeek?.hidden&&pet.isVisible()&&!pet.isMinimized()&&!sceneWindow,enabled:roleInteraction.enabled&&!suspended&&!state.settings.focusMode&&!state.settings.clickThrough,
        sleeping:S.sleeping(state),dragging:!!drag?.active,locked:!!state.settings.lockPosition||!!edgePeek||!!nativePeekBounds,bottomOnly:state.settings.activityArea==='bottom'&&!edgePeek&&!nativePeekBounds&&!headSeatVisual,peek:!!edgePeek||!!nativePeekBounds,canSit:canEdgePose('sitting'),pose:currentPose(),poseReady:seatPoseReady(currentPose()),seatReady:headSeatVisual?.ready===true,
        busy:!!(chatController||composerWanted||resizeAnimation||appearanceTasks.size||roleInteraction.bathSession||roleInteraction.touchWaiter.pending||replyInteraction.exclusive()||speechWanted&&!String(lastSpeech?.source||'').startsWith('world-'))};
    },
    apply(bounds,{source}={}){if(quitting||!pet||pet.isDestroyed())return;movePetRaw(Math.round(bounds.x),Math.round(bounds.y),false);mover.reset(pet.getBounds().x);roamAnchor=pet.getBounds().x;if(source==='push')remember();queueMicrotask(()=>{if(!quitting&&pet&&!pet.isDestroyed())positionFloats();});},
    areaAt(target){return areaFor({...pet.getBounds(),...target});},
    interrupted(reason){if(!['用户拖动角色','用户操作','角色执行其他动作'].includes(reason))recoverEdgePeek();},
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
      if(signal.aborted||worldSilentWaiter||!require('./platform/generic-interaction/capabilities.cjs').expressions(characterAppearance,currentPose()).includes(emotion))return Promise.resolve({status:'unavailable'});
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



  if(d?.awaitingShape&&!cancelSystem){d.finishAfterShape=true;return {distance:d.distance,moved:true,pending:true};}



  if(d&&!d.native&&!cancelSystem&&!quitting&&!suspended)updateDrag(screen.getCursorScreenPoint(),Date.now(),false);
  if(d?.awaitingShape&&!cancelSystem){d.finishAfterShape=true;return {distance:d.distance,moved:true,pending:true};}
  const seatReady=d?.active&&!cancelSystem&&!edgePeek&&!nativePeekBounds&&worldRole?.seatPreview()?.ready;
  drag=null;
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

  return {distance:d?.distance||0,moved:!!d?.active};
}
function tick(){
  const cursor=screen.getCursorScreenPoint();  toolbarUI.tick(cursor);
  toolbarHovered=toolbarUI.hovered;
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
    if(now-drag.time>45000){endDrag();return;}
    updateDrag(screen.getCursorScreenPoint(),now);
    if(ignored){pet.setIgnoreMouseEvents(false);ignored=false;}return;
  }
  if(edgePeek){
    if(!roleInteraction.enabled){recoverEdgePeek();return;}
    advancePeek(now);if(!edgePeek)return;const b=pet.getBounds(),hover=!toolbarUI.hovered&&G.hitTest(cursor,b,hit,edgePeek.view(b));
    const pass=state.settings.clickThrough||state.settings.focusMode||!hover;if(ignored!==pass){pet.setIgnoreMouseEvents(pass,{forward:true});ignored=pass;}trackToolbar(cursor,hover);return;
  }
  if(nativePeekBounds){
    if(!roleInteraction.enabled){recoverEdgePeek();return;}    const b=nativePeek?.visible||pet.getBounds(),hover=!toolbarUI.hovered&&cursor.x>=b.x&&cursor.x<b.x+b.width&&cursor.y>=b.y&&cursor.y<b.y+b.height;
    trackToolbar(cursor,hover);return;
  }
  let b=pet.getBounds();
  // Recover stale/off-screen coordinates, including a DPI resize after drop.
  const safe=place(b);if(safe.x!==b.x||safe.y!==b.y){movePet(safe.x,safe.y);b=pet.getBounds();mover.reset(b.x);}
  const overFloat=toolbarUI.hovered||[mini,speechWindow].some(w=>{if(!w||w.isDestroyed()||!w.isVisible())return false;const r=w.getBounds();return cursor.x>=r.x&&cursor.x<r.x+r.width&&cursor.y>=r.y&&cursor.y<r.y+r.height;});
  const hover=!overFloat&&G.hitTest(cursor,b,hit,desktopHitTransform(b,now));
  const pass=state.settings.clickThrough||state.settings.focusMode||!hover;
  if(ignored!==pass){pet.setIgnoreMouseEvents(pass,{forward:true});ignored=pass;}
  trackToolbar(cursor,hover);
  const heldPose=poseHold.get(now);
  const paused=runtimeServices.quiet()||!!worldRole?.busy()||!!desktopInteraction.active||replyInteraction.exclusive()||!!heldPose||hover||overFloat||toolbarUI.tracking||speechHovered||toolbarUI.menuOpen||composerWanted||state.settings.focusMode||state.settings.clickThrough||state.settings.lockPosition||[panel,sceneWindow,mini,longChat,roleInteraction.bathWindow].some(w=>w&&!w.isDestroyed()&&w.isVisible())||S.sleeping(state);
  const free=state.settings.behaviorMode==='free';const phase=behavior.step(now,{free,paused,tired:roleCare.enabled&&state.energy<(state.settings.careMode==='light'?40:25)});
  if(Math.abs(mover.x-b.x)>2)mover.reset(b.x);
  const range=G.roamRange(b,areaFor(b),state.settings.activityArea,roamAnchor??b.x,G.silhouette(hit,b));
  const m=mover.step(dt,{moving:phase==='walk'&&!paused,min:range.min,max:range.max,now});direction=m.direction;
  const x=Math.round(m.x);if(x!==b.x)movePet(x,b.y);
  const pose=orientation.choose(now,{free:free&&!heldPose,phase:behavior.phase,phaseId:behavior.phaseId,pose:heldPose||state.settings.pose,outfit:state.settings.outfit,sleeping:S.sleeping(state),walking:m.walking,speaking:speechWanted||!!chatController,available:art.poses});
  const result=motionView({walking:m.walking,direction:worldVisual?.direction??direction,speed:m.speed,pose:worldVisual?.pose||pose,dragging:false,phase:m.turning?'turn':m.walking?'walk':dialogueComposition.seated(pose)?'sit':'idle',edge:worldEdge(),worldAction:worldVisual?.action||null});
  publishMotion(result);
}
function mainLoop(){if(quitting)return;const started=performance.now();tick();void wardrobeController?.check()?.catch(()=>{});const interval=!pet||!pet.isVisible()||suspended?250:drag?.native?32:drag?8:16;loopTimer=setTimeout(mainLoop,Math.max(1,interval-(performance.now()-started)));loopTimer.unref();}
function proactiveTick(){
  const blocked=runtimeServices.quiet()||state.settings.focusMode||S.sleeping(state)||!pet?.isVisible()||suspended||chatController||composerWanted||speechWanted||[panel,sceneWindow,mini,longChat,roleInteraction.bathWindow].some(w=>w&&!w.isDestroyed()&&w.isVisible());
  const proactiveState=companion?.store.data.proactive;const result=companion?.proactiveService()&&(['generating','sending','queued'].includes(proactiveState?.task?.status)||Date.now()-(proactiveState?.lastDelivery||0)<1800000)?null:roleRoutine.proactive({now:Date.now(),lastInteraction,state:{...state,careEnabled:roleCare.enabled},blocked,dialogue:Dialogue});
  if(result){speak(result);persist();}
}
async function openPetMenu(event){
  if(toolbarUI.menuOpen||replyInteraction.exclusive()||!pet||pet.isDestroyed()||!pet.isVisible())return;
  if(event.sender!==pet.webContents&&event.sender!==toolbarWindow?.webContents)return;
  const owner=event.sender===toolbarWindow?.webContents&&toolbarWindow.isVisible()?toolbarWindow:pet;
  toolbarUI.menuOpen=true;
  try{
    await Menu.buildFromTemplate(desktopMenu()).popup({window:owner});
  }finally{
    toolbarUI.menuOpen=false;
    toolbarUI.collapse();
    if(wardrobeRequest){const tab=wardrobeRequest;wardrobeRequest=null;setImmediate(()=>{if(!quitting)void wardrobeController?.open(tab);});}  }
}
const sceneMedia=require('./scenario-stage/assets.cjs').createSceneMedia();
function wire(){  handle('wardrobe:command',(event,input)=>wardrobeController?.command(event.sender,input));
  handle('toolbar:command',(event,command)=>{
    if(event.sender!==toolbarWindow?.webContents||!toolbarWindow.isVisible()||quitting||suspended||state.settings.focusMode||state.settings.clickThrough)return;
    if(command==='menu')return openPetMenu(event);
    if(command==='toggle'||command==='collapse')return toolbarUI.command(command);
    if(!toolbarUI.expanded||replyInteraction.exclusive())return;
    switch(command){
      case 'feed':
      case 'rest':
        if(!roleInteraction.enabled)return;
        toolbarUI.collapse();
        return doAction(command);
      case 'chat':
        openMini();
        return toolbarUI.collapse();
      case 'hide':
        toolbarUI.collapse();
        return hidePet();
    }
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
      if(command==='preview'){        restorePreview=null;const chosen=await dialog.showOpenDialog(panel,{title:nativeUi(($) => $['native-choose-backup-name'],{name:roleName()}),properties:['openFile'],filters:[{name:nativeUi(($) => $['native-companion-data-backup']),extensions:['bunji-backup']}]});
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
  handle('state:get',()=>snapshot());handle('pet:action',(_e,action)=>doAction(action));  listen('diagnostics:renderer-error',(e,detail)=>{if(!['script','resource','unhandled-rejection'].includes(detail?.kind))return;systemLog?.event('renderer.error',{module:'renderer',process:'renderer',category:'error',level:'error',status:'failed',scope:{instanceId:lifecycle?.context.instance.instanceId,profileId:lifecycle?.context.profile.profileId,characterId:selection?.characterId,packageVersion:selection?.version},details:{reason:detail.kind,count:detail.count,windowId:e.sender.id,resourceType:detail.resourceType,resourceScheme:detail.resourceScheme,resource:detail.resource}});});
  listen('pet:silent-reaction-receipt',(e,token)=>{if(fromPet(e)&&worldSilentWaiter?.token===token)worldSilentWaiter.finish('presented');});
  listen('pet:rendered',(e,frame)=>{if(frame?.edgeEmerge){if(fromPet(e)&&edgePeek?.pending&&frame.edgeEmerge===edgePeek.hideToken){edgePeek.confirmHide(Date.now());applyPeek();}return;}if(!fromPet(e)||lifecycle?.signal.aborted)return;if(!firstFrameLogged){firstFrameLogged=true;roleLog?.event('instance.first-frame.rendered',{module:'render',category:'state',details:{windowId:pet.id}});if(worldRole&&!worldRole.reconcile()){readyReject(Error('屏幕空间不足，角色未能就位'));return;}showPet();}if(platformHosted){clearTimeout(readyTimeout);readyResolve();}});
  handle('character:pack',()=>characterPack.summary());
  const themedWindows=()=>[panel,longChat,mini,speechWindow,sceneWindow];
  handle('panel:appearance',event=>themedWindows().some(window=>window?.webContents===event.sender)?(platformHost?.appearance?.()||'light'):null);
  handle('character:panel-theme',event=>themedWindows().some(window=>window?.webContents===event.sender)?characterWindowTheme():null);
  handle('character:resource',(_e,name)=>{
    if(name==='appearanceCapabilities')return {pack:characterPack.summary(),data:characterState.capabilities?.view((activeAppearance()||ensureDesktopAppearance()).settings,appearanceSnapshot().appearanceEdits)||null};
    if(!['appearance','layerCatalog'].includes(name))throw Error('Unknown renderer character resource');
    const data=name==='appearance'?{...characterPack.read(name),bathPresentation:characterState.capabilities?.bath(),characterRules:{appearance:characterPack.read('appearanceRules'),interactions:characterPack.read('interactionRules')}}:characterPack.catalog();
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
      if(command==='select'||command==='restart'||command==='extension'){
        if(!true)return {cancelled:true};
        if(command==='select')characterLibrary.resolve(input.characterId,input.version);
        remember();persist();if(saveError)throw Error(saveError);await journal?.flush();if(journal?.error)throw Error(journal.error);
        if(command==='select')characterLibrary.select(input.characterId,input.version);
        if(command==='extension')characterLibrary.enable(input.packageId,input.enabled);
        if(smoke)return {ok:true,restartRequired:true};
        switchingCharacter=true;await (app.relaunch(),app.quit());return {ok:true,restarting:true};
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
  handle('session:create',(_e,input={})=>{chatEpoch++;chatController?.abort();const store=ensureSessionStore(),created=store.create(input);chatSession=[];state.history=[];chatRevision++;broadcast();return {active:created,list:store.list()};});
  handle('session:switch',(_e,id)=>{chatEpoch++;chatController?.abort();const store=ensureSessionStore(),active=store.switchTo(id);chatSession=store.readMessages(active.id);state.history=store.historyForContext(active.id,12);chatRevision++;broadcast();return {active,list:store.list(),rows:chatSession,revision:chatRevision};});
  handle('session:update',(_e,input={})=>{const store=ensureSessionStore(),updated=store.update(input.id,input.patch||input);broadcast();return {active:updated,list:store.list()};});
  handle('session:delete',(_e,id)=>{chatEpoch++;chatController?.abort();const store=ensureSessionStore(),list=store.remove(id);const active=store.active();chatSession=store.readMessages(active.id);state.history=store.historyForContext(active.id,12);chatRevision++;broadcast();return {active,list,rows:chatSession,revision:chatRevision};});
  handle('home:refresh',()=>{refreshHome();broadcast();return homeCard;});
  handle('bath:next',(e,id)=>{if(e.sender!==roleInteraction.bathWindow?.webContents)throw new Error('无效窗口');return advanceBath(id);});
  listen('bath:close',e=>{if(e.sender===roleInteraction.bathWindow?.webContents)roleInteraction.bathWindow.close();});
  listen('composer:draft',(e,value)=>{if(e.sender!==mini?.webContents)return;if(typeof value==='string')composerDraft=value.slice(0,2000);else if(value&&typeof value.dialogue==='string'&&typeof value.action==='string'){composerDraft=value.dialogue.slice(0,2000);composerActionDraft=value.action.slice(0,2000);}});
  listen('composer:ready',e=>{if(e.sender===mini?.webContents){mini.__ready=true;revealMini();}});
  listen('composer:size',(e,size)=>{if(e.sender===mini?.webContents&&Number.isFinite(size?.height)){composerHeight=Math.max(48,Math.min(300,Math.ceil(size.height)));positionFloats();}});
  listen('speech:size',(e,size)=>{if(e.sender===speechWindow?.webContents&&Number.isFinite(size?.height)){const h=Math.max(57,Math.min(240,Math.ceil(size.height)));if(h!==speechHeight){speechHeight=h;positionFloats();}}});
  listen('speech:ready',e=>{if(e.sender===speechWindow?.webContents)readySpeech(speechWindow,{state:snapshot(),line:lastSpeech,wanted:speechWanted,sendState,setRenderActivity});});
  listen('speech:hover',(e,value)=>{if(e.sender===speechWindow?.webContents)speechHovered=speechWanted&&value===true;});
  listen('toolbar:show',(e,value)=>{if(fromPet(e)&&(value||!toolbarHovered))showToolbar(value===true,value!==true);});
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
      if(foot&&previous&&previous.key!==key&&!drag&&!edgePeek&&!nativePeekBounds&&!worldVisual&&!headSeatVisual&&!resizeAnimation){const b=pet.getBounds(),next=place({...b,x:b.x+previous.point.x-foot.x,y:b.y+previous.point.y-foot.y});movePet(next.x,next.y);}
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
  listen('appearance:task-result',(e,result)=>{const pending=appearanceTasks.get(result?.token);if(pending?.sender===e.sender)pending.finish(result.ok,['render-failed','timeout'].includes(result.failure)?result.failure:'');});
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
  handle('settings:save',(_e,patch)=>setSettings(patch));  if(globalThis[Symbol.for('desket.host')])listen('pet:native-resized',(e,height)=>{
    if(!fromPet(e)||!Number.isInteger(height)||height<220||height>600)return;
    state.settings=S.validateSettings({height},state.settings);
    mover.reset(pet.getBounds().x);remember();persist();broadcast();
  });
  handle('character:save',(_e,patch)=>{if(platformSettings&&Object.keys(patch||{}).some(k=>k!=='story'))return {error:'请从平台角色设置修改关系与相处偏好。'};roleDialogue.invalidate();if(!patch||typeof patch!=='object')return snapshot();cancelTouchLibrary();for(const k of Object.keys(state.character))if(typeof patch[k]==='string')state.character[k]=patch[k].trim().slice(0,600);if(patch.story&&typeof patch.story==='object'){const story=Canon.companionStory(patch.story);if(JSON.stringify(story)!==JSON.stringify(state.story)){state.story=story;chatEpoch++;chatController?.abort();resetChatContext();sceneSession?.invalidate();desktopSession?.invalidate();sceneContext=sceneSession?{part:'crown',text:'',scene:sceneSession.location}:null;}}scheduleTouchLibrary();persist();broadcast();return snapshot();});
  listen('panel:open',(_e,tab)=>openPanel(tab));
  listen('pet:menu',openPetMenu);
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
    lastInteraction=Date.now();pet.setIgnoreMouseEvents(false);ignored=false;clearTimeout(loopTimer);loopTimer=setTimeout(mainLoop,0);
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
    if(drag?.native&&input?.edgeEvent)drag.edge.event=input.edgeEvent;    return endDrag(!!input?.cancel);
  });  listen('drag:native-pose',(e,pose)=>{    if(!fromPet(e)||!drag?.native||!canEdgePose(pose))return;    drag.pose=pose;drag.edge.changed=true;publishMotion(dragMotion(drag,pet.getBounds()));  });  listen('drag:native-peek',(e,bounds)=>{    if(!fromPet(e))return;    nativePeekBounds=bounds&&Number.isFinite((bounds.restore||bounds).X)?{x:(bounds.restore||bounds).X,y:(bounds.restore||bounds).Y,width:(bounds.restore||bounds).Width,height:(bounds.restore||bounds).Height}:null;nativePeek=nativePeekBounds?{restore:nativePeekBounds,visible:bounds?.visible&&Number.isFinite(bounds.visible.X)?{x:bounds.visible.X,y:bounds.visible.Y,width:bounds.visible.Width,height:bounds.visible.Height}:null,side:bounds?.side||''}:null;remember();persist();syncFloats();if(!nativePeekBounds&&composerWanted&&mini&&!mini.isDestroyed())revealMini();  });
  listen('pet:hit',(e,h)=>{
    if(!fromPet(e)||!h||!Number.isInteger(h.width)||!Number.isInteger(h.height)||h.width<1||h.height<1||h.width*h.height>200000||h.mask?.length!==h.width*h.height)return;
    const rect=r=>r&&['x','y','width','height'].every(k=>Number.isFinite(r[k]))&&r.width>=0&&r.height>=0;
    if(!rect(h.canvas)||!h.frame||!['width','height'].every(k=>Number.isFinite(h.frame[k])&&h.frame[k]>0&&h.frame[k]<10000)||!Array.isArray(h.regions)||h.regions.length>10||!h.regions.every(rect))return;
    if((drag?.awaitingShape||h.poseRevision>0)&&h.poseRevision!==drag?.revision)return;
    hit={...h,mask:Uint8Array.from(h.mask)};
    settleSeatPose();
    if(worldRole&&!edgePeek&&!nativePeekBounds&&!headSeatVisual&&!drag?.awaitingShape&&!worldRole.reconcile()){notify(nativeUi(($) => $['native-notice-body-space']));pet.hide();}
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
    const page=['home','library','settings','role','graph','archive','diagnostics'].includes(target.page)?target.page:'role';
    platformHost.navigate({page,characterId:characterPack.manifest.characterId,version:settingsVersion,section:target.section||'character',...(page==='diagnostics'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(target.traceId||'')?{traceId:target.traceId}:{})});return {ok:true};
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
  handle('scene:layout',(event,key,layout)=>{
    if(event.sender!==sceneWindow?.webContents||typeof key!=='string'||!/^[a-z0-9.:-]{1,320}$/u.test(key))throw Error('无效场景布局');
    const {sceneLayout,sceneryLayerIds}=require('./scene-positions.cjs');
    return sceneLayout(dataDir,key,[characterPack.manifest.characterId,...sceneryLayerIds],layout);
  });
  handle('scene:backdrop',(event,selection)=>{
    if(event.sender!==sceneWindow?.webContents||!sceneRestore)throw Error('请在自由情景窗口选择背景');
    const catalog=sceneCatalog();
    if(selection===undefined)return catalog.list();
    const automatic=typeof selection?.location==='string';
    if(!automatic&&chatController)throw Error('请等待当前回复结束');
    const backdrop=automatic?catalog.forLocation(selection.location):selection===null?null:catalog.get(selection);
    if(!automatic)sceneRestore.backdrop=backdrop;
    if(!backdrop)return null;
    sceneRestore.exposeScenery??=sceneMedia.attach(sceneWindow);
    return {id:backdrop.id,name:backdrop.name,scenery:sceneRestore.exposeScenery(backdrop.scenery),presentation:backdrop.presentation};
  });
  handle('chat:send',(event,text)=>{
    if(event.sender!==sceneWindow?.webContents)return sendChat(text);
    const backdrop=sceneRestore?.backdrop||sceneCatalog().forLocation(sceneContext?.scene);
    const key=backdrop?.id||'location:'+sceneContext?.scene;
    const actor=characterPack.manifest.characterId;
    const {sceneLayout,availableSceneMarks,sceneryLayerIds}=require('./scene-positions.cjs');
    const marks=availableSceneMarks(sceneLayout(dataDir,key,[actor,...sceneryLayerIds]),actor);
    return sendChat(text,{scene:{...sceneContext,backdrop,key,marks},sceneWindow});
  });
  listen('chat:cancel',()=>{if(replyInteraction.exclusive())return;chatController?.abort();replyInteraction.clear();sceneSession?.invalidate();desktopSession?.invalidate();broadcast();});
  handle('chat:clear',()=>{chatEpoch++;chatController?.abort();replyInteraction.clear();sceneSession?.invalidate();desktopSession?.invalidate();resetChatContext();chatClearRevision++;broadcast();return {ok:true};});
  handle('chat:delete-history',async e=>{
    if(e.sender!==panel?.webContents)return {error:'仅可在对话记录面板清理聊天。'};
    if(clearingChat)return {error:'正在清理，请稍候。'};
    const approved=await confirmDialog(panel,{type:'warning',title:nativeUi(($) => $['native-clear-chat-history']),message:nativeUi(($) => $['native-clear-chat-confirm']),detail:nativeUi(($) => $['native-clear-chat-detail']),buttons:[nativeUi(($) => $['native-cancel']),nativeUi(($) => $['native-clear-chat-history'])]});
    if(!approved)return {cancelled:true};
    if(clearingChat)return {error:'正在清理，请稍候。'};
    clearingChat=true;const qqPaused=companion.qq?.paused;if(companion.qq)companion.qq.paused=true;
    chatEpoch++;chatController?.abort();sceneSession?.invalidate();desktopSession?.invalidate();companion.cancel('proactive');replyInteraction.clear();
    try{
      companion.clearPendingChat();modelLogs.clear();if(modelLogs.error)throw Error(modelLogs.error);ensureSessionStore().clearAllMessages();state.history=[];chatSession=[];chatPending=null;chatRevision++;chatClearRevision++;
      if(lastSpeech?.source==='chat'){pet?.webContents.send('speech:page',{...lastSpeech,phase:'complete',page:0,offset:0});lastSpeech=null;speechWanted=false;speechHovered=false;}
      S.save(stateFile,{...state,history:undefined});saveError='';broadcast();
      const result=await journal.clearKind('chat');await scrubBackups(stateFile,companion.store.file);
      if(panel&&!panel.isDestroyed())panel.webContents.send('journal:update',{revision:journal.revision,reset:true});
      return {ok:true,...result};
    }catch(error){return {error:'清理未全部完成，请检查文件权限和磁盘空间后重试。'+String(error.message).slice(0,180)};}
    finally{clearingChat=false;if(companion.qq){companion.qq.paused=qqPaused;companion.qq.wake();}broadcast();}
  });
}
let readyResolve,readyReject;
const runtimeReady=platformHosted?new Promise((resolve,reject)=>{readyResolve=resolve;readyReject=reject;}):null;
runtimeReady?.catch(()=>{});
function failStartup(error){  roleLog?.event('instance.surface.failed',{module:'render',category:'error',level:'error',status:'failed',error});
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
  state=S.startSession(smoke&&!persistentSmoke?S.defaults():S.normalize(sharedSettings?sharedSettings.state(S.load(stateFile)):S.load(stateFile)));if(restored)state.recoveryNotice=restored;if(smoke)state.settings.autoSleep=false;try{characterProfile=characterPack.read('profile');}catch{characterProfile=null;}touchLibrary=new TouchCache.TouchLibrary(path.join(dataDir,smoke&&!persistentSmoke?'touch-library-test-'+Date.now()+'.json':'touch-library.json'),{defaultCombo:`${state.settings.pose}:${state.settings.outfit}:${state.settings.outfit==='work'&&state.settings.helmet?'helmet':'bare'}`});touchGenerator=new TouchCache.LibraryGenerator(touchLibrary,AI.reply,broadcast);

  state.history=ensureSessionStore().historyForContext();
  refreshHome();journal=new Journal(path.join(dataDir,smoke&&!persistentSmoke?'journal-test-'+Date.now():'journal'),{onChange:revision=>{if(panel&&!panel.isDestroyed())panel.webContents.send('journal:update',{revision});},onError:()=>{if(pet&&!pet.isDestroyed())broadcast();}});
  try{await journal.migrate({events:state.events,history:[]});}catch{journal.error='旧记录导入暂未完成，原存档仍保留。';}
  assertStarting();
  if(!platformSettings)try{if(safeStorage.isEncryptionAvailable()){key=safeStorage.decryptString(fs.readFileSync(path.join(globalDir,'credential.bin')));keyPersisted=!!key;}}catch{}
  try{if(state.ai.visionTarget!==VisionConfig.identity(state.ai,key)){state.ai.vision='unknown';state.ai.visionVerified=false;}}catch{state.ai.vision='unknown';state.ai.visionVerified=false;}
  companion=new Companion({memoryEngine:platformSettings?.memoryEngine(),roleId:characterPack.manifest.characterId,getDialogue:()=>roleDialogue,getProactive:platformPlugins?()=>platformPlugins.get('character.proactive','proactive'):undefined,proactiveModelReady:()=>roleDialogue.enabled&&!!state.ai.baseUrl&&!!state.ai.model,proactiveBlocked:channel=>channel==='qq'&&!companion?.qq?.adapter.capabilities.proactive?'当前机器人仅处理消息回复':quitting||suspended||state.settings.focusMode||S.sleeping(state)||roleInteraction.bathSession||replyInteraction.exclusive()?'角色正在休息或互动':chatController||speechWanted||composerWanted?'正在聊天或播放':channel==='desktop'&&(!pet?.isVisible()||[panel,sceneWindow,mini,longChat].some(w=>w&&!w.isDestroyed()&&w.isVisible()))?'桌面窗口隐藏或正在操作界面':'',proactiveGenerate:(signal,config)=>backgroundReply('这是一次用户已开启的主动关心机会。参考最近六轮和已提供的相关记忆，没有合适话题时只返回 [SKIP]；否则只说一句自然、不催促、不责怪用户未回复的角色对白，不虚构用户经历。',signal,{proactive:true,maxOutputTokens:config.maxOutputTokens}),deliverProactive,getMemory:platformPlugins?()=>platformPlugins.get('character.memory','memory'):undefined,getReminders:platformPlugins?()=>platformPlugins.get('character.reminders','reminders'):undefined,mood:Mood,characterState,logger,substates:touchSubstates,expressionLabels:()=>expressionNames().data,root:smoke&&!persistentSmoke?path.join(dataDir,'companion-test-'+Date.now()):dataDir,secretRoot:globalDir,safe:safeStorage,reply:backgroundReply,onChange:()=>{if(quitting)return;if(sharedSettings&&(!smoke||persistentSmoke)&&companion&&state)try{sharedSettings.capture(state,companion.store.data);}catch{saveError='公共设置保存失败。';}if(pet)broadcast();},onPresentation:publishPresentation,available:()=>!smoke&&!quitting&&!suspended&&!state.settings.focusMode&&!S.sleeping(state)&&!chatController,deliver:deliverReminder,database:smoke&&!persistentSmoke?null:packageService?.database,profile:profileBinding?.binding.profile});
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
  companion.qq=new BotRuntime(companion,{diagnostics:systemLog,diagnosticScope:{instanceId:lifecycle?.context.instance.instanceId,profileId:lifecycle?.context.profile.profileId,characterId:selection?.characterId,packageVersion:selection?.version},chat:sendChat,claimConnection:q=>roleRoutes?.connection(q.adapter==='qq-official'?'qq-official:'+q.appId:'qq:'+q.baseUrl+'|'+q.self+'|'+q.eventPort)||(()=>{}),canSend:()=>!quitting&&!suspended&&!state.settings.focusMode&&!S.sleeping(state),available:()=>!quitting&&!suspended&&!state.settings.focusMode&&!S.sleeping(state)&&!chatController,onStop:()=>{if(activeChatChannel==='qq')chatController?.abort();},onJournal:recordQQJournal,canGenerate:()=>!!state.ai.baseUrl&&!!state.ai.model,generate:signal=>backgroundReply('这是一次获准的 QQ 主动关心候选。参考最近六轮，若没有合适内容、刚关心过或不应打扰，只返回 [SKIP]。否则仅输出一句自然、不催促用户的当前角色对白。不要假装知道用户尚未表达的经历。',signal,{proactive:true})});if(!smoke)await companion.qq.start();
  assertStarting();
  roleProtocol.handle('desket-asset',request=>{
    if(request.url.startsWith('desket-asset://stage/'))return sceneMedia.respond(request);
    if(request.url.startsWith('desket-asset://content/')&&platformContent){try{const file=platformContent.file(characterPack.manifest.characterId,request.url),ext=path.extname(file).toLowerCase(),type={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.gif':'image/gif','.ogg':'audio/ogg','.wav':'audio/wav','.mp3':'audio/mpeg'}[ext];return new Response(fs.readFileSync(file),{headers:{'Content-Type':type||'application/octet-stream','Access-Control-Allow-Origin':'*'}});}catch{return new Response('',{status:404});}}
    if(request.url.startsWith('desket-asset://character/'))return CharacterPacks.mediaResponse(request.url,characterPack);
    return new Response('',{status:404});
  });
  owned?.own(async()=>{roleProtocol.unhandle('desket-asset');if(roleSession){await roleSession.closeAllConnections();await roleSession.clearCache();await roleSession.clearStorageData();}});
  const a=screen.getPrimaryDisplay().workArea;const size=G.sizeFor(state.settings.height,a);
  const b=place({...size,x:state.bounds?.x??(platformHosted?a.x+a.width*((selection?.slot||0)+.5)/(selection?.capacity||4)-size.width/2:a.x+a.width-size.width-24),y:state.bounds?.y??a.y+a.height-size.height});
  mover.reset(b.x);roamAnchor=b.x;behavior.reset(Date.now());
  const nativeFrames=require('./native-pet-frames.cjs').createNativePetFrames({    pack:characterPack,appearance:characterAppearance,composition:dialogueComposition,    preloadImages:files=>pet.preloadNativeImages(files),    invoke:(channel,data)=>ipcMain.invokeNative(pet.webContents,channel,data),    receipt:(channel,data)=>ipcMain.sendNative(pet.webContents,channel,data),  });  pet=new BrowserWindow({...b,title:roleTitle(($) => $['native-window-character-companion']),transparent:true,frame:false,thickFrame:false,resizable:false,skipTaskbar:true,hasShadow:false,show:false,alwaysOnTop:state.settings.alwaysOnTop,webPreferences:prefs(),...(nativeFrames?{desketNativePack:characterPack.root,desketTraceId:roleLog?.context().traceId,desketInstanceId:lifecycle?.context.instance.instanceId||'standalone',desketInteractionRules:characterPack.read('interactionRules'),desketNativeFrames:nativeFrames}:{})});  secureWindow(pet);

  wardrobeController=require('./wardrobe-controller.cjs').createWardrobeController({BrowserWindow,screen,pet:()=>pet,pack:characterPack,instanceId:lifecycle?.context.instance.instanceId||'standalone',appearance:characterAppearance,composition:dialogueComposition,rules:characterPack.read('appearanceRules'),expression:require('./expression.js'),edits:()=>appearanceSnapshot().appearanceEdits,current:()=>({...state.settings,pose:currentPose()}),validate:(patch,base)=>S.validateSettings(patch,base),blocked:wardrobeBlocked,apply:applyWardrobe,retrySave:retryWardrobeSave,refreshFrame:()=>{pet?.nativeFrames?.resync?.();broadcast();},manage:()=>openPanel('interaction'),secure:secureWindow,labels:wardrobeLabels,locale:interfaceLocale,hidden:()=>runtimeServices.windowsHidden()||!pet?.isVisible()&&!sceneWindow,deferWindow:window=>{if(runtimeServices.windowsHidden()){roleWindowVisibility.hide(windows());roleWindowVisibility.deferShow(window);}},onChange:()=>{if(!quitting){updateRoleStatus();updateTray();}},fallback:wardrobeFallback,diagnostics:roleLog});  owned?.own(()=>wardrobeController?.dispose());if(!owned)app.once('will-quit',()=>wardrobeController?.dispose());  registerWorldRole();
  wire();
  if(owned)owned.listen(app,'desket:language-changed',refreshRoleLanguage);else app.on('desket:language-changed',refreshRoleLanguage);

  pet.readyNativeSurface().then(()=>roleLog?.event('instance.surface.ready',{module:'render',category:'state',details:{windowId:pet.id}})).catch(failStartup);  if(nativeFrames)sendState(pet,snapshot());
  if(lifecycle)pet.on('close',event=>{if(!quitting){event.preventDefault();void platformHost?.stopInstance(lifecycle.context.instance.instanceId);}});
  pet.on('blur',()=>{if(drag)endDrag(true);});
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
  const shortcutRejected=shortcut=>{const message=shortcut.replace('Control','Ctrl')+' 已被其他程序占用，可通过托盘操作。';if(!shortcutErrors.includes(message)){shortcutErrors.push(message);broadcast();}};  if(!smoke){const route=roleRoutes||runtimeServices.register('standalone');route.actions({...shortcutActions,visible:()=>!!(sceneWindow?.isVisible()||pet?.isVisible()),show:showPet,hide:hidePet,hideAll:hideRoleWindows,showAll:restoreRoleWindows,shortcutRejected,quietChanged:value=>{if(value){companion?.proactiveService()?.cancel(companion,'桌面免打扰');companion?.cancel('proactive');if(lastSpeech&&['proactive','important-event'].includes(lastSpeech.source))cancelLocalPlayback(lastSpeech.interactionOwner);}broadcast();}});if(!roleRoutes){route.focus();app.once('will-quit',()=>route.release());}if(!runtimeServices.windowsHidden()&&roleWindowVisibility.active())restoreRoleWindows();}
});
if(!lifecycle&&locked)startup().catch(failStartup);
if(!platformHosted)app.on('second-instance',()=>showPet());
if(!lifecycle)app.on('window-all-closed',()=>{});
if(!lifecycle)app.on('before-quit',quitHandler({
  app,confirm:async()=>{const approved=switchingCharacter||(await wardrobeController?.prepareClose()??true);if(!approved&&platformHosted)platformHost.cancelQuit();return approved;},
  prepare:()=>{
    quitting=true;void roleInteraction.quiesce();companion?.stop();clearTimeout(toolbarTimer);cancelTouchLibrary();clearTimeout(loopTimer);
    if(!platformHosted)globalShortcut.unregisterAll();chatController?.abort();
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
      worldRole?.interrupt('角色正在停止');quitting=true;wardrobeController?.dispose();roleRoutes?.pause();requestBudget.cancel(lifecycle.context.instance.instanceId);owned.pause();readyReject(Error('角色已停止'));clearTimeout(readyTimeout);clearTimeout(loopTimer);clearTimeout(toolbarTimer);      if(!platformHosted)globalShortcut.unregisterAll();chatEpoch++;chatController?.abort();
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
    start:async()=>{await owned.run(startup);await runtimeReady;},view:roleStatus,show:()=>requestVisibleRole(showPet),hide:hidePet,chat:openMini,command:(name,value)=>owned.run(()=>{      if(name==='restoreInteraction'){const result=setSettings({focusMode:false,clickThrough:false},{forceInput:true});if(value?.show)showPet();return result;}      if(name==='chatWindow')return openLongChat();      if(name==='wardrobe')return wardrobeController?.open(value||'outfit');      if(name==='cancelPending')return {ok:!!wardrobeController?.cancelPending()};      if(name==='locate'){recoverEdgePeek();if(pet&&!pet.isDestroyed()){const bounds=place(pet.getBounds());movePet(bounds.x,bounds.y);showPet();remember();persist();broadcast();}return {ok:true};}      if(name==='settings')return setSettings(value);      throw Error('角色操作不可用');    }),confirmClose:async()=>await wardrobeController?.prepareClose()??true,
    quiesce:stopStages,retryQuiesce:stopStages,
    save:saveBoundary.close
  };
}
}
}
})().catch(error=>{console.error(error.message||'平台启动未完成');app.exit(1);});}
module.exports={startApplication};

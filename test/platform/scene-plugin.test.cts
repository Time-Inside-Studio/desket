// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createSceneRuntime}=require('../../dist/runtime/plugins/scene-runtime.cjs');
function fixture(){
  const created=[],calls=[];
  class Window extends EventEmitter{
    constructor(options){super();this.options=options;created.push(this);this.destroyed=false;}
    isDestroyed(){return this.destroyed;}
    loadFile(file){this.file=file;return Promise.resolve();}
    close(){let prevented=false;this.emit('close',{preventDefault:()=>{prevented=true;}});if(!prevented){this.destroyed=true;this.emit('closed');}}
  }
  class Session{constructor(settings,location){this.settings=settings;this.location=location;this.locks={outfit:false};this.baselines={};}exit(){return {...this.settings,pose:'stand'};}}
  const feature=createSceneRuntime({BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{width:1920,height:1080}})},root:process.cwd(),sourceDir:process.cwd()});
  const c={quitting:false,replyInteraction:{blocked:()=>false,clear:()=>calls.push('reply-clear')},chatController:null,touchWaiter:{pending:false},sceneWindow:null,
    beginTouch:()=>({text:'local'}),revealPanel:()=>calls.push('reveal'),cancelDesktopInteraction:()=>calls.push('cancel'),pet:{getBounds:()=>({}),isVisible:()=>true,hide:()=>calls.push('hide'),webContents:{send(){}}},characterPack:{manifest:{name:'test'}},prefs:()=>({}),composerWanted:true,currentPose:()=> 'stand',desktopSession:null,sceneStats:()=>({settings:{outfit:'work',pose:'stand'},sceneLocation:'home'}),CharacterSession:Session,secureWindow(){},drag:null,toolbarTimer:null,visualEffects:{clear(){}},syncFloats(){},setRenderActivity(){},state:{settings:{}},S:{validateSettings:patch=>patch},persist:()=>calls.push('persist'),broadcast(){},showPet:()=>calls.push('show')};
  return {feature,c,created,calls};
}
test('scene feature owns its actual window and closing it restores character state',async()=>{
  const {feature,c,created,calls}=fixture();assert.equal(feature.open(c,'crown').text,'local');assert.equal(created.length,1);assert.ok(created[0].options.width>=520&&created[0].options.width<=1920);assert.ok(c.sceneSession);assert.equal(c.composerWanted,false);
  await feature.close();assert.equal(created[0].isDestroyed(),true);assert.equal(c.sceneWindow,null);assert.equal(c.sceneSession,null);assert.equal(c.state.settings.pose,'stand');assert.equal(c.composerWanted,true);assert.ok(calls.includes('persist'));assert.ok(calls.includes('show'));assert.ok(feature.open(c,'crown').error);
});
test('scene close keeps the wardrobe draft on continue and restores the desktop once on discard',async()=>{
  const {feature,c,calls}=fixture();
  let prompts=0;
  c.confirmSceneClose=async()=>++prompts===2;
  feature.open(c,'crown');
  const scene=c.sceneWindow;
  scene.close();scene.close();
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(prompts,1);assert.equal(c.sceneWindow,scene);assert.ok(!scene.isDestroyed());
  scene.close();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(c.sceneWindow,null);assert.equal(calls.filter(call=>call==='show').length,1);
  await feature.close();
});
test('scene disposal during character shutdown cannot persist or restore a stopped runtime',async()=>{
  const {feature,c,calls}=fixture();feature.open(c,'crown');c.quitting=true;await feature.close();assert.equal(c.sceneWindow,null);assert.equal(c.sceneSession,null);assert.equal(calls.includes('persist'),false);assert.equal(calls.includes('show'),false);
});
test('blocked interactions never acquire a scene window',()=>{
  const {feature,c,created}=fixture();c.replyInteraction.blocked=()=>true;assert.equal(feature.open(c,'crown').bodyInteractionBlocked,true);c.replyInteraction.blocked=()=>false;c.touchWaiter.pending=true;assert.equal(feature.open(c,'crown').bodyInteractionBlocked,true);assert.equal(created.length,0);
});

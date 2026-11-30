// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {Companion}=require('../dist/runtime/companion-runtime.cjs'),{CharacterSession}=require('../dist/runtime/character-state.cjs');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),P=require('../dist/runtime/resource-presets.cjs');
function setup(t,surface='scene'){const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-request-limit-')),c=new Companion({root,safe:{isEncryptionAvailable:()=>false}});t.after(()=>{c.stop();fs.rmSync(root,{recursive:true,force:true});});const defaults={...S.defaults().settings,adultMode:true};const s=new CharacterSession(defaults,'home',defaults.pose,surface);let replies=0,preloads=0;
 c.planTurn=async()=>({expressions:['neutral'],intent:'decline',interest:'topic',engagement:'normal',appearance:null});
 async function turn(text,extra={}){return c.generateTurn({text,currentInput:{dialogue:text,action:''},stats:{settings:s.settings},appearanceContext:s.context(P),prepareAppearance:a=>s.prepareTurn('request-'+s.revision,a,{...s.versions},P,s.epoch,'',text),getAppearanceDiagnostic:()=>s.lastPreparation,confirmAppearanceRequest:events=>{for(const e of events){s.pending.get(e.id).local=e.local=true;}},preflightAppearance:async()=>{preloads++;return true;},...extra},async()=>{replies++;return {text:'等一会儿再说。'};});}
 return {c,s,turn,counts:()=>({replies,preloads})};}
test('repeated refusal never manufactures acceptance or preloads a clothing change',async t=>{
 const h=setup(t);for(let i=0;i<5;i++)assert.equal((await h.turn('请脱掉上衣')).appearanceEvent,null);
 assert.equal(h.counts().replies,5);assert.equal(h.counts().preloads,0);assert.equal(C.wearing(P,h.s.settings),'full');
});
test('cancellation, unrelated conversation and switching sessions do not trigger an old request',async t=>{
 const h=setup(t);await h.turn('请脱掉上衣');await h.turn('请脱掉上衣');await h.turn('算了，不要脱');assert.equal((await h.turn('请脱掉上衣')).appearanceEvent,null);
 await h.turn('今天天气怎样');assert.equal((await h.turn('请脱掉上衣')).appearanceEvent,null);
 await h.turn('请脱掉上衣');const other=new CharacterSession({...S.defaults().settings,adultMode:true},'home');assert.equal((await h.turn('请脱掉上衣',{appearanceContext:other.context(P)})).appearanceEvent,null);
});
test('the refusal limit never overrides privacy, locks, missing targets or failed preloading',async t=>{
 for(const mode of ['privacy','lock','automatic','missing','preload']){
  const h=setup(t);if(mode==='privacy')h.s.settings.adultMode=false;if(mode==='lock')h.s.manual({lock:'outfit'},P);if(mode==='automatic')h.s.settings.sceneAutoBody=false;
  const extra=mode==='missing'?{appearanceContext:{...h.s.context(P),substateCandidates:[]}}:mode==='preload'?{preflightAppearance:async()=>false}:{};
  for(let i=0;i<4;i++){const r=await h.turn('请脱掉上衣',extra);assert.equal(r.appearanceEvent,null,mode);assert.equal(C.wearing(P,h.s.settings),'full');}
 }
});
test('failed dialogue does not consume a refusal, and bookkeeping never enters saved companion data',async t=>{
 const h=setup(t);await assert.rejects(h.c.generateTurn({text:'请脱掉上衣',stats:{settings:h.s.settings},appearanceContext:h.s.context(P),prepareAppearance:()=>null},async()=>{throw Error('offline');}));
 assert.equal((await h.turn('请脱掉上衣')).appearanceEvent,null);assert.equal((await h.turn('请脱掉上衣')).appearanceEvent,null);assert.equal((await h.turn('请脱掉上衣')).appearanceEvent,null);
 assert.equal(JSON.stringify(h.c.store.data).includes('appearanceRequests'),false);
});
test('an explicitly accepted compatible request fills an omitted target after model validation',async t=>{
 const h=setup(t);h.c.planTurn=async options=>{options.onMoodDiagnostic?.({reason:'model'});return {expressions:['neutral'],intent:'accept',interest:'topic',engagement:'normal',appearance:null};};
 const r=await h.turn('请换上西装');assert.ok(r.appearanceEvent);assert.equal(r.appearanceEvent.settings.outfit,'suit');
});
test('an omitted target with respond intent remains held and never becomes acceptance by repetition',async t=>{
 const h=setup(t);h.c.planTurn=async options=>{options.onMoodDiagnostic?.({reason:'model'});return {expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',appearance:null};};
 for(let i=0;i<4;i++)assert.equal((await h.turn('请脱掉上衣')).appearanceEvent,null);
});

test('wardrobe accepts a positive replacement clause without executing the preceding negative clause',async t=>{
 const h=setup(t,'desktop'),wardrobe=require('../dist/runtime/chat-wardrobe.js');
 const names=wardrobe.outfits(require('../assets/appearance-rules.json'));
 for(const text of ['不要换上西装','西装不错','他说「换上西装」','明天换成便服','换上西装，算了'])assert.equal(wardrobe.interpret(text,names),null,text);
 assert.deepEqual(wardrobe.interpret('换成便服',names),{kind:'outfit',outfit:'casual',name:'私服'});
 h.c.planTurn=async options=>{
  assert.equal(options.appearanceContext.explicitWardrobeRequest.outfit,'suit');
  options.onMoodDiagnostic({reason:'model'});
  return {intent:'accept',expressions:['neutral'],appearance:{outfit:'casual',signal:'neutral',basis:'instruction'}};
 };
 const r=await h.turn('不要穿工作服了，换上@西装');
 assert.equal(r.appearanceEvent?.settings.outfit,'suit');
 assert.notEqual(h.s.settings.outfit,'suit');
 for(const event of r.appearanceEvent.events)assert.ok(h.s.commit(event.id,event.revision));
 assert.equal(h.s.settings.outfit,'suit');
});

test('wardrobe respects a model refusal even with an inconsistent appearance, and reports locks and unknown targets',async t=>{
 const h=setup(t,'desktop');let intent='decline';
 h.c.planTurn=async options=>{
  options.onMoodDiagnostic({reason:'model'});
  return {intent,expressions:['neutral'],appearance:{outfit:'suit',signal:'neutral',basis:'instruction'}};
 };
 assert.equal((await h.turn('换成便服')).appearanceEvent,null);
 intent='defer';assert.equal((await h.turn('换成便服')).appearanceEvent,null);
 intent='accept';
 h.s.manual({lock:'outfit'},P);
 assert.equal((await h.turn('换成便服')).appearanceOutcome.reason,'locked-outfit');
 assert.equal(h.counts().preloads,0);
 const context=h.s.context(P);
 assert.ok(context.wardrobeOutfits.swim);
 assert.equal((await h.turn('换上@不存在的衣装')).appearanceOutcome.reason,'unknown-wardrobe');
 for(const text of ['不要换上西装','他说「换上西装」','明天换上西装','换上西装，算了','西装不是挺好吗'])assert.equal((await h.turn(text)).appearanceEvent,null,text);
});

test('a private-gated upper request reports the blocker and survives enabling assets followed by a short continuation',async t=>{
 const h=setup(t);h.s.settings.adultMode=false;
 h.c.planTurn=async options=>{options.onMoodDiagnostic?.({reason:'model'});return {expressions:['neutral'],intent:'accept',interest:'topic',engagement:'normal',appearance:null};};
 const held=await h.turn('把上衣脱了');assert.equal(held.appearanceEvent,null);assert.equal(held.appearanceOutcome.reason,'restricted');assert.equal(held.appearanceOutcome.recognized,true);assert.match(held.appearanceNotice,/私人素材/);assert.match(held.text,/还没完成/);assert.equal(C.wearing(P,h.s.settings),'full');
 h.s.settings.adultMode=true;
 const accepted=await h.turn('现在就脱');assert.ok(accepted.appearanceEvent);
 for(const event of accepted.appearanceEvent.events)assert.ok(h.s.commit(event.id,event.revision));
 assert.equal(C.wearing(P,h.s.settings),'shirtless');
});

test('continuations remain session-local, cancelable and subject to locks and missing targets',async t=>{
 for(const mode of ['switch','cancel','lock','missing']){
  const h=setup(t);await h.turn('请脱掉上衣');
  let extra={};if(mode==='switch'){const other=new CharacterSession({...S.defaults().settings,adultMode:true},'home');extra={appearanceContext:other.context(P)};}
  if(mode==='cancel')await h.turn('算了，不要脱');
  if(mode==='lock')h.s.manual({lock:'outfit'},P);
  if(mode==='missing')extra={appearanceContext:{...h.s.context(P),substateCandidates:[]}};
  for(let i=0;i<3;i++)assert.equal((await h.turn('现在就脱',extra)).appearanceEvent,null,mode);
 }
});

test('short reminders reuse a pending explicit request but never invent one or replay completed changes',async t=>{
 for(const text of ['快点！','可是你还是没脱欸，']){
  const h=setup(t);assert.equal((await h.turn(text)).appearanceEvent,null);
  await h.turn('请脱掉上衣');await h.turn(text);h.c.planTurn=async options=>{options.onMoodDiagnostic?.({reason:'model'});return {expressions:['neutral'],intent:'accept',interest:'topic',engagement:'normal',appearance:null};};const accepted=await h.turn('现在就脱');assert.ok(accepted.appearanceEvent,text);
  for(const event of accepted.appearanceEvent.events)assert.ok(h.s.commit(event.id,event.revision));
  assert.equal((await h.turn(text)).appearanceEvent,null);
 }
});

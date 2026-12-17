const fs = require('node:fs');
const path = require('node:path');
const Composition = require('./composition.js');
const Expression = require('./expression.js');
const Limits = require('./generation-limits.cjs');
const Prompts = require('./model-prompts.js');
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));
const HOUR = 3600000;
const PersonaDefaults=require('./persona-defaults.cjs');

// Omitted services retain compatibility; explicit services never load legacy
// role modules. Borrowed service lifetimes remain the caller's responsibility.
function createStateContext({characterId,adapter,appearance,persona,appearanceRules,services=undefined,sleepPolicy=undefined,care=undefined}) {
  if(typeof characterId!=='string'||!characterId||!appearance?.composition?.poses||typeof persona?.defaultPersona!=='string'||!appearanceRules?.defaults)throw new TypeError('状态上下文缺少角色资料');
  if(sleepPolicy!==undefined&&typeof sleepPolicy!=='function')throw new TypeError('自动作息策略无效');
  if(services!==undefined){
    for(const [key,names] of Object.entries({canon:['companionStory','annotateLocal'],dialogue:['action','context','part'],daily:['reaction']})){
      if(!services?.[key]||names.some(name=>typeof services[key][name]!=='function'))throw new TypeError('状态服务无效：'+key);
    }
    if(!services.daily.cooldowns||typeof services.daily.cooldowns!=='object'||Array.isArray(services.daily.cooldowns))throw new TypeError('状态服务无效：daily.cooldowns');
  }
  const carePolicy=care||{enabled:true,...require('./plugins/care-policy.cjs'),advance:(...args)=>require('./plugins/care-policy.cjs').advance(...args)};
  let borrowed=services&&{canon:services.canon,dialogue:services.dialogue,daily:services.daily};
  const service=key=>{if(!borrowed)borrowed={canon:require('./canon.cjs'),dialogue:require('./dialogue.cjs'),daily:require('./daily.cjs')};return borrowed[key];};
  const art=structuredClone(appearance.composition),PERSONA=structuredClone(persona);
  const DEFAULT_PERSONA=PERSONA.defaultPersona,reset=appearanceRules.resetOutfitOnStart;
  const Appearance=Composition.createComposition({rules:appearanceRules,expression:Expression});
  let disposed=false;
  const assertOpen=()=>{if(disposed)throw new Error('状态上下文已释放');};
function defaultSettings(){return { height: 390, cursorScale:100, outfit: Appearance.defaults.outfit, pose: Appearance.defaults.pose, mode: 'original', outfitSubstates:{},expression:'auto',expressionEyes:'',expressionMouth:'',expressionBlush:false,
      helmet: Appearance.defaults.headwear==='helmet', headwear:Appearance.defaults.headwear||'none', waist:Appearance.defaults.waist||'none', shoes:false, adultMode: false, adultAuto: false, alwaysOnTop: true, walking: false, autoSleep: true, sleepStart: 0, sleepEnd: 7,
      lockPosition:false,lockSize:false,focusMode:false,clickThrough:false,toolbarAutoHide:true,startPanel:false,sceneSound:false,voiceSound:true,voiceVolume:45,
      behaviorMode:'fixed',careMode:'light',displayId:'auto',activityArea:'screen',edgePeekMode:'upward',performanceMode:'balanced',proactive:true,sceneAutoBody:true };}
function defaults(now = Date.now()) {
  return {
    version: 4, onboarded:false, lastUpdated: now, hunger: 76, energy: 84, cleanliness:85,
    interactions: {}, dialogueCursor: {}, sleepOverride: null, bounds: null,
    settings: defaultSettings(),
    dialogueRecent:[],recentTouch:null,events:[],
    character: { address: '', relationship: '', catchphrase: '', notes: '' },
    story: service('canon').companionStory(),
    ai: { baseUrl: '', model: '', prompt: '', notes: '', persona: DEFAULT_PERSONA, maxOutputTokens:Limits.DEFAULT_CHAT_TOKENS, vision:'unknown',visionVerified:false,visionTarget:'' },
    personaSource:{characterId,value:DEFAULT_PERSONA},
    history: []
  };
}
function normalize(value, now = Date.now()) {
  const d = defaults(now); const v = value && typeof value === 'object' ? value : {};
  d.onboarded=typeof v.onboarded==='boolean'?v.onboarded:!!v.version;
  for (const k of ['hunger', 'energy','cleanliness']) d[k] = Number.isFinite(v[k]) ? clamp(v[k], 0, 100) : d[k];
  if (Number.isFinite(v.lastUpdated)) d.lastUpdated = Math.min(now, v.lastUpdated);
  if (v.interactions && typeof v.interactions === 'object') {
    for (const k of ['feed', 'pet', 'play',...Object.keys(service('daily').cooldowns)]) if (Number.isFinite(v.interactions[k])) d.interactions[k] = Math.min(now,v.interactions[k]);
  }
  if (v.sleepOverride && typeof v.sleepOverride.value === 'boolean' && v.sleepOverride.until > now) d.sleepOverride = {value: v.sleepOverride.value, until: v.sleepOverride.until};
  d.settings = validateSettings(v.settings, d.settings);
  if(Array.isArray(v.dialogueRecent))d.dialogueRecent=v.dialogueRecent.filter(x=>typeof x==='string').slice(-6);
  if(v.recentTouch&&typeof v.recentTouch.part==='string'&&Number.isFinite(v.recentTouch.time))d.recentTouch={part:v.recentTouch.part,time:v.recentTouch.time,count:clamp(v.recentTouch.count,0,20)};
  if(Array.isArray(v.events))d.events=v.events.filter(x=>x&&typeof x.id==='string'&&typeof x.text==='string'&&Number.isFinite(x.time)).slice(-30).map(x=>({id:x.id.slice(0,60),text:x.text.slice(0,300),time:x.time}));
  if(v.dialogueCursor && typeof v.dialogueCursor === 'object') for(const [k,n] of Object.entries(v.dialogueCursor).slice(0,200)) if(/^[a-z:]+$/.test(k)&&typeof n==='number'&&Number.isSafeInteger(n)&&n>=0)d.dialogueCursor[k]=n%1000;
  if (v.settings?.adultMode !== true) { d.settings.adultMode = false; d.settings.adultAuto = false; if (Appearance.restricted(d.settings)) d.settings.outfit = Appearance.defaults.outfit; }
  if (v.character && typeof v.character === 'object') for (const k of Object.keys(d.character)) if (typeof v.character[k] === 'string') d.character[k] = v.character[k].slice(0, 600);
  d.story=service('canon').companionStory(v.story);
  if (v.bounds && ['x','y'].every(k => Number.isFinite(v.bounds[k]))) d.bounds = {x: Math.round(v.bounds.x), y: Math.round(v.bounds.y)};
  if (v.ai && typeof v.ai === 'object') for (const k of Object.keys(d.ai)) {
    if (typeof v.ai[k] === 'string') d.ai[k] = v.ai[k].slice(0, ['persona','prompt'].includes(k) ? 3000 : k === 'notes' ? 1200 : 500);
  }
  try{d.ai.prompt=Prompts.validate(v.ai?.prompt===undefined?'':v.ai.prompt);}catch{d.ai.prompt='';}
  const persona=PersonaDefaults.resolve(v,characterId,PERSONA);
  d.ai.persona=persona.value;d.personaSource=persona.source;
  try{d.ai.maxOutputTokens=Limits.outputLimit(v.ai?.maxOutputTokens);}catch{d.ai.maxOutputTokens=Limits.DEFAULT_CHAT_TOKENS;}
  if(!['unknown','supported','unsupported'].includes(d.ai.vision))d.ai.vision='unknown';
  d.ai.visionVerified=d.ai.vision==='supported'&&v.ai?.visionVerified===true&&/^[a-f0-9]{64}$/.test(d.ai.visionTarget);
  if (Array.isArray(v.history)) d.history = v.history.filter(m => ['user','assistant'].includes(m?.role) && typeof m.content === 'string').slice(-12).map(m => ({role:m.role, content:m.content.slice(0,m.role==='assistant'?require('./reply-text.cjs').MAX_RECORD:2000)}));
  return d;
}
function validateSettings(patch, current = defaults().settings) {
  const s: typeof current & {pantsReturn?:{outfit:string;substate:string;pose:string}|null} = structuredClone(current); s.mode = 'original'; if (!patch || typeof patch !== 'object') return s;
  const validSubstate=id=>id==='default'||id==='original'||typeof id==='string'&&/^[a-f0-9-]{36}$/.test(id);
  s.outfitSubstates={};
  for(const outfit of Object.keys(Appearance.outfitNames)){
    const choices={};
    for(const map of [current.outfitSubstates,patch.outfitSubstates]){
      const value=map&&typeof map==='object'&&!Array.isArray(map)?map[outfit]:null;
      for(const pose of Object.keys(Appearance.poseNames)){
        if(!art.poses[pose]?.bodies[outfit])continue;
        const id=typeof value==='string'?value:value&&typeof value==='object'&&!Array.isArray(value)?value[pose]:null;
        if(validSubstate(id))choices[pose]=id;
      }
    }
    if(Object.keys(choices).length)s.outfitSubstates[outfit]=choices;
  }
  if (Number.isFinite(patch.height)) s.height = Math.round(clamp(patch.height, 220, 600));
  if (Number.isFinite(patch.cursorScale)) s.cursorScale = Math.round(clamp(patch.cursorScale, 50, 200));
  if(['horizontal','upward'].includes(patch.edgePeekMode))s.edgePeekMode=patch.edgePeekMode;
  if(['economy','balanced','smooth'].includes(patch.performanceMode))s.performanceMode=patch.performanceMode;
  for (const k of ['helmet','adultMode','adultAuto','alwaysOnTop','walking','autoSleep','lockPosition','lockSize','focusMode','clickThrough','toolbarAutoHide','startPanel','proactive','sceneSound','sceneAutoBody','voiceSound']) if (typeof patch[k] === 'boolean') s[k] = patch[k];
  if(Number.isFinite(patch.voiceVolume))s.voiceVolume=Math.round(clamp(patch.voiceVolume,0,100));
  for(const [k,values] of Object.entries({behaviorMode:['fixed','free'],careMode:['light','standard'],activityArea:['screen','bottom','nearby']}))if(values.includes(patch[k]))s[k]=patch[k];
  if(typeof patch.displayId==='string'&&/^(auto|-?\d+)$/.test(patch.displayId))s.displayId=patch.displayId;
  if(typeof patch.walking==='boolean')s.behaviorMode=patch.walking?'free':'fixed';
  if(patch.behaviorMode)s.walking=s.behaviorMode==='free';
  for (const k of ['sleepStart','sleepEnd']) if (Number.isFinite(patch[k])) s[k] = Math.floor(clamp(patch[k], 0, 23));
  for (const [k, values] of Object.entries({outfit:Object.keys(Appearance.outfitNames),pose:Object.keys(Appearance.poseNames),headwear:Object.keys(Appearance.headNames),waist:Object.keys(Appearance.waistNames)})) if (values.includes(patch[k])) s[k] = patch[k];
  if(typeof patch.shoes==='boolean')s.shoes=patch.shoes;
  if(['auto','custom',...Object.keys(Expression.names)].includes(patch.expression))s.expression=patch.expression;
  for(const [key,map] of [['expressionEyes','expressionEyes'],['expressionMouth','expressionMouths']])if(typeof patch[key]==='string'&&(patch[key]===''||Object.values(art.poses).some(p=>Object.hasOwn(p[map]||{},patch[key]))))s[key]=patch[key];
  if(Object.hasOwn(patch,'pantsReturn'))s.pantsReturn=patch.pantsReturn&&Object.hasOwn(Appearance.outfitNames,patch.pantsReturn.outfit)&&typeof patch.pantsReturn.substate==='string'&&typeof patch.pantsReturn.pose==='string'?{outfit:patch.pantsReturn.outfit,substate:patch.pantsReturn.substate.slice(0,160),pose:patch.pantsReturn.pose}:null;
  if(typeof patch.expressionBlush==='boolean')s.expressionBlush=patch.expressionBlush;
  if(!Object.hasOwn(patch,'headwear')&&typeof patch.helmet==='boolean')s.headwear=patch.helmet?'helmet':'none';
  if(!Appearance.outfitNames[s.outfit])s.outfit=Appearance.defaults.outfit;if(!Appearance.poseNames[s.pose]||!art.poses[s.pose]?.bodies[s.outfit])s.pose=Appearance.defaults.pose;
  s.helmet=s.headwear==='helmet';
  if (s.adultMode !== true) { s.adultMode = false; s.adultAuto = false; if (Appearance.restricted(s)) s.outfit = Appearance.defaults.outfit; }
  // Automatic undressing is suspended, including flags from older saves.
  s.adultAuto = false;
  if(!art.poses[s.pose]?.bodies[s.outfit])s.pose=Object.keys(art.poses).find(pose=>art.poses[pose].bodies[s.outfit])||Appearance.defaults.pose;
  if(!['auto','custom',...Object.keys(Expression.names)].includes(s.expression))s.expression='auto';
  for(const [key,map] of [['expressionEyes','expressionEyes'],['expressionMouth','expressionMouths']])if(s[key]&&!Object.values(art.poses).some(p=>Object.hasOwn(p[map]||{},s[key])))s[key]='';
  return s;
}
function startSession(s) {
  if(reset===true||reset!==false&&adapter==='bunji-v1'){
    // A fresh session must not inherit a transient body recipe or workshop default.
    const outfitSubstates=Object.fromEntries(Object.keys(Appearance.outfitNames).map(outfit=>[outfit,Object.fromEntries(Object.entries<{bodies:Record<string,unknown>}>(art.poses).filter(([,info])=>info.bodies[outfit]).map(([pose])=>[pose,'original']))]));
    s.settings = validateSettings({outfit:Appearance.defaults.outfit,mode:'original',outfitSubstates,expression:'auto'}, s.settings);
  }
  return s;
}
function sleeping(s, now = Date.now()) {
  if (s.sleepOverride && s.sleepOverride.until > now) return s.sleepOverride.value;
  return sleepPolicy?sleepPolicy(s,now):require('./plugins/routine-policy.cjs').automaticSleep(s,now);
}
function advance(s, now = Date.now(), offline=false) {
  carePolicy.advance(s,now,offline,sleeping);
  if (s.sleepOverride?.until <= now) s.sleepOverride = null;
  return s;
}
function interact(s, action, now = Date.now()) {
  advance(s, now);
  if(Object.hasOwn(service('daily').cooldowns,action)){
    if(sleeping(s,now))return {...service('dialogue').action(s,'sleep'),expression:'sleep',applied:false};
    const ready=carePolicy.enabled&&!carePolicy.ready(s,action,now,service('daily').cooldowns);
    const result={...service('daily').reaction(s,action),applied:ready,carePaused:!carePolicy.enabled};
    if(!carePolicy.enabled)return result;
    if(!ready)return {...result,text:action==='bath'?'刚洗过。先把毛吹干，再忙别的。':'刚才已经弄过了，歇一会儿再来。',emotion:'neutral'};
    carePolicy.apply(s,action,now);
    return result;
  }
  if(action==='sitChat'){
    if(!art.poses.sitting?.bodies[s.settings.outfit])return {...service('dialogue').action(s,'hello'),applied:false};
    s.settings.pose='sitting';s.sleepOverride={value:false,until:now+2*HOUR};
    return {...service('dialogue').context(s,'familiar'),animation:'talk'};
  }
  if (action === 'festival') {
    if(!Appearance.outfitNames.matsuri)return {...service('dialogue').action(s,'hello'),applied:false};
    s.settings.outfit = 'matsuri';
    return {...service('dialogue').action(s,'festival'), expression:'happy', outfit:'matsuri'};
  }
  if (action === 'rest') {
    s.sleepOverride = {value:!sleeping(s,now), until:now+2*HOUR};
    return {...service('dialogue').action(s,s.sleepOverride.value?'rest':'wake'), expression:s.sleepOverride.value ? 'sleep':'neutral', outfit:s.settings.outfit};
  }
  if (action === 'schedule') { s.sleepOverride=null; return {...service('dialogue').action(s,'schedule'), expression:'neutral'}; }
  if (!['feed','pet','play','hello'].includes(action)) throw new Error('未知互动');
  if (action === 'hello') {
    const result=sleeping(s,now)?service('dialogue').action(s,'sleep'):carePolicy.enabled&&s.hunger<(s.settings.careMode==='light'?45:25)?service('dialogue').action(s,'hungry'):service('dialogue').context(s,'familiar');
    if(!sleeping(s,now)&&s.character.address.trim())result.text=s.character.address.trim().slice(0,24)+'，'+result.text.replace(/^……/,'');
    return {...result,expression:sleeping(s,now)?'sleep':'neutral'};
  }
  if (sleeping(s, now)) return {...service('dialogue').action(s,'sleep'), expression:'sleep'};
  if(!carePolicy.enabled)return {...service('dialogue').action(s,action),applied:false,carePaused:true,expression:action==='pet'?'shy':'happy'};
  const blocked=carePolicy.ready(s,action,now,{});
  if(blocked)return {...service('dialogue').action(s,blocked),applied:false,expression:blocked==='tired'?'sad':blocked==='full'?'happy':'neutral'};
  carePolicy.apply(s,action,now);
  return {...service('dialogue').action(s,action),expression:action==='pet'?'shy':'happy',animation:action==='feed'?'eat':action==='play'?'bounce':null,...(action==='play'?{effects:{activitySweat:true}}:{})};
}
function partInteract(s, part, now = Date.now(), pose=s.settings.pose) {
  advance(s, now);
  const result=service('dialogue').part(s,part,pose);
  part=result.part;
  const touch=s.recentTouch,same=(touch?.part==='head'||touch?.part==='crown'? 'crown':touch?.part)===part&&now-touch.time<6000;
  s.recentTouch={part,time:now,count:same?touch.count+1:1};
  if(s.recentTouch.count>=3)return {...service('dialogue').context(s,'repeat',result),touchOverride:'repeat',part,scene:result.scene,outfit:result.outfit,helmet:result.helmet};
  if(sleeping(s,now))return {...service('dialogue').context(s,'sleep',result),touchOverride:'sleep',part,scene:result.scene,outfit:result.outfit,helmet:result.helmet};
  if(carePolicy.enabled&&s.interactions.feed&&now-s.interactions.feed<5*60000&&['abdomen','chest'].includes(part))return {...service('dialogue').context(s,'afterMeal',result),touchOverride:'afterMeal',part,scene:result.scene,outfit:result.outfit,helmet:result.helmet};
  if(carePolicy.enabled&&s.energy<(s.settings.careMode==='light'?40:20))return {...service('dialogue').context(s,'tired',result),touchOverride:'tired',part,scene:result.scene,outfit:result.outfit,helmet:result.helmet};
  if(carePolicy.enabled&&s.hunger<(s.settings.careMode==='light'?45:25)&&['abdomen','chest'].includes(part))return {...service('dialogue').context(s,'hungry',result),touchOverride:'hungry',part,scene:result.scene,outfit:result.outfit,helmet:result.helmet};
  return result;
}
function load(file, now=Date.now()) {
  const read=f=>{const raw=JSON.parse(fs.readFileSync(f,'utf8'));if(!raw||!Number.isFinite(raw.hunger)||typeof raw.settings!=='object')throw new Error('invalid state');return advance(normalize(raw,now),now,true);};
  try { return read(file); }
  catch {
    let s;try{s=read(file+'.bak');Object.defineProperty(s,'recoveryNotice',{value:'主存档损坏，已恢复最近一次有效备份。',enumerable:false});}catch{s=defaults(now);if(fs.existsSync(file))Object.defineProperty(s,'recoveryNotice',{value:'存档与备份无法读取，已暂用初始状态；损坏文件已另存保留。',enumerable:false});}
    if(fs.existsSync(file))try{fs.copyFileSync(file,file+'.corrupt-'+now,fs.constants.COPYFILE_EXCL);}catch{}
    return s;
  }
}
const checked=fn=>(s,...args)=>service('canon').annotateLocal(fn(s,...args),{settings:s.settings,story:s.story});
const methods={defaults,defaultSettings,normalize,validateSettings,startSession,sleeping,advance,interact:checked(interact),partInteract:checked(partInteract),load};
  return {...Object.fromEntries(Object.entries(methods).map(([key,fn])=>[key,(...args)=>{assertOpen();return Reflect.apply(fn,undefined,args);}])),
    // Share the existing atomic writer with compatibility callers.
    save:(...args)=>{assertOpen();return module.exports.save(...args);},clamp,
    dispose(){if(disposed)return;disposed=true;Appearance.dispose();}};
}
function save(file, state) {
  fs.mkdirSync(path.dirname(file),{recursive:true});
  fs.writeFileSync(file+'.tmp',JSON.stringify(state,null,2),'utf8');
  try{const previous=JSON.parse(fs.readFileSync(file,'utf8'));if(!Number.isFinite(state.hunger)||Number.isFinite(previous?.hunger)&&previous.settings&&typeof previous.settings==='object')fs.copyFileSync(file,file+'.bak');}catch{}
  fs.renameSync(file+'.tmp',file);
}
let legacy;
function current(){
  if(!legacy){const pack=require('./character-pack.cjs').active();legacy=createStateContext({characterId:pack.manifest.characterId,adapter:pack.manifest.runtime.adapter,appearance:pack.read('appearance'),persona:pack.read('persona'),appearanceRules:pack.read('appearanceRules')});}
  return legacy;
}
module.exports={createStateContext,save,clamp};
for(const key of ['defaults','normalize','validateSettings','startSession','sleeping','advance','interact','partInteract','load'])module.exports[key]=(...args)=>current()[key](...args);

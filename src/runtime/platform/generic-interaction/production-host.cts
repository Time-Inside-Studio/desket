'use strict';
const {profiles}=require('./production-context.cjs');
const {createWorldHost}=require('./world-host.cjs');
const {eligible,near}=require('./engine.cjs');
const {reserveWorldLease,validReserved}=require('./world-lease.cjs');

// Context is pinned for each direct pair and invalidated if settings, runtime
// identity, generation or revision changes before presentation finishes.
function createProductionHost({world,settings,library,config,chatConfig,budget,now,changed,resolveProfiles=null,getPackageGeneration=null}){
 const contexts=new Map(),pending=new Map();let closed=false;
 const liveRoles=()=>[...(settings.liveRoles||new Map()).entries()].map(([id,r])=>({id,characterId:r.characterId,version:r.version}));
 const liveSignature=()=>JSON.stringify(liveRoles());
 const rows=event=>{
  const entries=contexts.get(event?.key)||new Map(),expected=entries.values().next().value?.packageGeneration;
  if(expected!==undefined)try{if(getPackageGeneration()!==expected||entries.values().next().value.liveSignature!==liveSignature())return [];}catch{return [];}
  return [...entries.entries()].flatMap(([id,entry])=>{
   const r=world.read(id);let revision;try{revision=settings.core().revision;}catch{return [];}
   if(!r||revision!==entry.settingsRevision||r.characterId!==entry.characterId||r.version!==entry.version||r.generation!==entry.generation||r.revision!==entry.revision)return [];
   const parent=world.sessions.get(world.locks.get(event.ids[0])),owner=world.sessions.get(world.locks.get(id)),owned=owner&&(owner===parent||owner.parentId===parent?.id);
   return [{...r,busy:r.busy||!!owner&&!owned,profile:entry.profile}];
  });
 };
 const host=createWorldHost({world,rows,config,chatConfig,budget,now,changed,includeObservers:true});
 function dispatch(event,signal,deadline){
  if(!Array.isArray(event?.ids)||event.ids.length!==2||new Set(event.ids).size!==2)throw Error('请选择两个不同的角色');
  if(closed||contexts.has(event.key)||pending.has(event.key))throw Error('接触正在其他互动中');
  const participants=event.ids.map(id=>world.read(id));
  if(participants.some(r=>!r||!r.version||!r.capabilities?.expressions?.includes('neutral')))throw Error('角色版本或当前姿态表现能力不可用');
  const candidates=[...world.roles.keys()].filter(id=>!event.ids.includes(id)&&!world.locks.has(id)&&!world.seats.held(id)).map(id=>world.read(id)).filter(r=>eligible(r)&&!r.dragging&&r.version&&r.capabilities?.expressions?.includes('neutral')&&near(r,participants));
  if(resolveProfiles&&getPackageGeneration)return dispatchBackground(event,signal,deadline,participants,candidates);
  const before=settings.core().revision;let selected=[...participants,...candidates],context;
  // The common case resolves the complete set once. If a spectator is broken
  // or conflicts with another, isolate candidates without excluding the pair.
  try{context=profiles({settings,library,participants:selected});}
  catch{selected=[...participants];context=profiles({settings,library,participants:selected});
   for(const candidate of candidates){try{const next=[...selected,candidate],resolved=profiles({settings,library,participants:next});selected=next;context=resolved;}catch{}}
  }
  if(settings.core().revision!==before)throw Error('角色资料已改变，请重试');
  const entries=new Map(selected.map(r=>[r.id,{characterId:r.characterId,version:r.version,generation:r.generation,revision:r.revision,settingsRevision:before,profile:context.get(r.id)}]));contexts.set(event.key,entries);
  const cleanup=()=>{if(contexts.get(event.key)===entries)contexts.delete(event.key);};
  try{
   const task=host.dispatch(event,signal,deadline);if(!task){cleanup();return null;}
   return {...task,done:task.done.finally(cleanup)};
  }catch(error){cleanup();throw error;}
 }
 function dispatchBackground(event,signal,deadline,participants,candidates){
  const snapshot=settings.core(),generation=getPackageGeneration(),live=liveRoles(),signature=JSON.stringify(live),session=reserveWorldLease({world,event,signal,deadline});
  const record={event,session};pending.set(event.key,record);
  const available=new Map([...participants,...candidates].map(r=>[r.id,r]));
  const controller=session.controller;
  // Race even a faulty resolver that ignores cancellation; no late result can
  // keep the pair reserved or proceed after the world cancels the session.
  const wait=task=>new Promise((resolve,reject)=>{let settled=false;const stop=()=>finish(reject,Error('cancelled'));function finish(fn,value){if(settled)return;settled=true;controller.signal.removeEventListener('abort',stop);fn(value);}controller.signal.addEventListener('abort',stop,{once:true});if(controller.signal.aborted)return stop();Promise.resolve(task).then(value=>finish(resolve,value),error=>finish(reject,error));});
  const done=(async()=>{
   try{
    let result;
    try{result=await wait(Promise.resolve().then(()=>resolveProfiles({root:settings.root,settings:snapshot,participants,candidates,liveRoles:live,signal:controller.signal})));}
    catch(error){
     // Optional hold/release lines must not become a fresh contact response.
     const current=()=>{try{return !controller.signal.aborted&&!closed&&participants.every(row=>{const live=world.read(row.id);return live&&live.characterId===row.characterId&&live.version===row.version;})&&validReserved({world,event,session})&&settings.core().revision===snapshot.revision&&getPackageGeneration()===generation&&liveSignature()===signature;}catch{return false;}};
     if(event.kind==='release'||event.phase&&event.phase!=='start'||!current())throw error;
     const localEvent=event.localEvent||(event.kind==='pressure'?'above-pressure':event.kind==='squeeze'?'edge-squeeze':'side-contact');
     return await world.fallbackContact(session,localEvent,current);
    }
    if(!validReserved({world,event,session})||settings.core().revision!==snapshot.revision||getPackageGeneration()!==generation||liveSignature()!==signature||result.revision!==snapshot.revision||result.generation!==generation)throw Error('互动资料已改变');
    if(!Array.isArray(result.selected)||!(result.profiles instanceof Map)||result.selected.length<2||result.selected[0]!==event.ids[0]||result.selected[1]!==event.ids[1]||new Set(result.selected).size!==result.selected.length||result.selected.some(id=>!available.has(id)||!result.profiles.has(id)))throw Error('互动资料无效');
    const selected=result.selected.map(id=>available.get(id));
    const entries=new Map(selected.map(r=>[r.id,{characterId:r.characterId,version:r.version,generation:r.generation,revision:r.revision,settingsRevision:snapshot.revision,packageGeneration:generation,liveSignature:signature,profile:result.profiles.get(r.id)}]));contexts.set(event.key,entries);
    try{const task=host.dispatch(event,signal,deadline,session);if(!task)return {status:'dropped',reason:'互动未获调度'};return await task.done;}
    finally{if(contexts.get(event.key)===entries)contexts.delete(event.key);}
   }catch{
    const cancelled=controller.signal.aborted||!validReserved({world,event,session});
    if(world.sessions.get(session.id)===session)world.finish(session,cancelled?'cancelled':'failed',cancelled?'互动状态已改变':'角色档案解析失败');
    return {status:cancelled?'cancelled':'failed',reason:cancelled?'interrupted':'profile-unavailable'};
   }finally{if(pending.get(event.key)===record)pending.delete(event.key);}
  })();
  return {sessionId:session.id,done,cancel:()=>{if(world.sessions.get(session.id)===session)world.finish(session,'cancelled','用户取消');}};
 }
  return {dispatch,tick:()=>{for(const record of Array.from(pending.values()))if(!validReserved({world,event:record.event,session:record.session})&&world.sessions.get(record.session.id)===record.session)world.finish(record.session,'cancelled','互动状态已改变');host.tick();},close:()=>{if(closed)return;closed=true;for(const record of Array.from(pending.values()))if(world.sessions.get(record.session.id)===record.session)world.finish(record.session,'cancelled','平台退出');host.close();},view:()=>host.reactions.view()};
}
module.exports={createProductionHost};

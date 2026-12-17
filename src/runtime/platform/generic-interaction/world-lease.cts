'use strict';
const {randomUUID}=require('node:crypto');
function currentContact(world,event){const contact=world.contacts.get(event.key);return !!contact&&world.touching(contact)&&!(event.kind==='push'&&event.initiator&&contact.initiator!==event.initiator);}

// Own only the direct pair. The reaction host must independently reserve or
// exclude observers before presenting them; this bridge does not do that.
function reserveWorldLease({world,event,signal,deadline}){
 if(!signal||signal.aborted)throw Error('共同互动已取消');
 if(!event||!['seat','push','squeeze','pressure','release'].includes(event.kind)||event.phase&&!((event.phase==='start')||(event.kind==='seat'&&event.phase==='hold')||(event.kind==='release'&&event.phase==='release'))||typeof event.key!=='string')throw Error('接触事件无效');
 const seatKind=event.kind==='seat',releaseKind=event.kind==='release';
 if(seatKind!==event.key.startsWith('seat:')||releaseKind!==event.key.startsWith('release:'))throw Error('接触事件无效');
 const release=event.kind==='release'?world.releases.get(event.key):null;
 if(event.kind==='release'&&(!world.validRelease(release)||release.state!=='dispatching'||release.ids.some((id,i)=>id!==event.ids[i])))throw Error('解除回应已失效');
 const session=world.reserveExternal({id:randomUUID(),instanceIds:event.ids,signal,deadline,kind:release?'greet':'contact',contactKey:release?null:event.key});
 if(release){session.releaseKey=event.key;if(!world.validRelease(release)){world.finish(session,'cancelled','解除回应已失效');throw Error('解除回应已失效');}}
 session.requiredDrag=event.kind==='pressure'?event.ids.filter(id=>world.read(id)?.dragging):[];
 return session;
}
function validReserved({world,event,session}){
 if(!session||world.closed||world.suspended||world.sessions.get(session.id)!==session||session.controller.signal.aborted||world.now()>session.deadline||session.ids.length!==event.ids.length||session.ids.some((id,i)=>id!==event.ids[i]||world.locks.get(id)!==session.id))return false;
 const rows=event.ids.map(id=>world.read(id));
 if(rows.some((r,i)=>{const v=session.expected.get(event.ids[i]);return !r||!v||!r.visible||!r.enabled||r.busy||r.sleeping||r.locked||r.generation!==v.generation||r.revision!==v.revision;}))return false;
 if(rows.some(r=>r.displayId!==rows[0].displayId))return false;
 if(event.kind==='release')return session.releaseKey===event.key&&world.validRelease(world.releases.get(event.key));
 if(session.kind!=='contact'||session.contactKey!==event.key)return false;
 if(event.kind==='seat')return [...world.seats.seats.values()].some(s=>s.phase==='seated'&&'seat:'+s.token===event.key&&s.upper===event.ids[0]&&s.lower===event.ids[1]);
 const contact=world.contacts.get(event.key);if(!currentContact(world,event))return false;
 if(event.kind==='pressure')return contact.axis==='y'&&contact.pressure>18&&world.now()-contact.lastPush<=220&&session.requiredDrag.every(id=>world.read(id)?.dragging);
 return true;
}
function dispatchWithWorldLease({world,reactions,event,signal,deadline,includeObservers=false,reserved=null}){
 const session=reserved||reserveWorldLease({world,event,signal,deadline});
 if(reserved&&!validReserved({world,event,session})){if(world.sessions.get(session.id)===session)world.finish(session,'cancelled','互动状态已改变');throw Error('互动状态已改变');}
 let dispatch;
 try{
  const requiredDrag=session.requiredDrag||[];
  dispatch=reactions.dispatch({...event,includeObservers,requiredDrag,deferStart:event.kind==='pressure'||event.kind==='release',onAdmitted:id=>{session.genericEventId=id;}});
  if(!dispatch){world.finish(session,'cancelled','互动未获调度');return null;}
  session.genericEventId=dispatch.id;
 }catch(error){world.finish(session,'failed','互动调度失败');throw error;}
 const stop=()=>reactions.cancelEvent(dispatch.id,'世界会话已结束');
 session.controller.signal.addEventListener('abort',stop,{once:true});
 if(session.controller.signal.aborted)stop();
 const done=Promise.resolve(dispatch.done).then(result=>{
  session.controller.signal.removeEventListener('abort',stop);
  if(world.sessions.get(session.id)===session)world.finish(session,result.status==='completed'?'completed':result.status==='failed'?'failed':'cancelled',result.reason||'互动结束');
  return result;
 },error=>{
  session.controller.signal.removeEventListener('abort',stop);
  if(world.sessions.get(session.id)===session)world.finish(session,'failed','互动调度失败');
  throw error;
 });
 return {id:dispatch.id,sessionId:session.id,done,cancel:()=>reactions.cancelEvent(dispatch.id)};
}
module.exports={dispatchWithWorldLease,reserveWorldLease,validReserved,currentContact};

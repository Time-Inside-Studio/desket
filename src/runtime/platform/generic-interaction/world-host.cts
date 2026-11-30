'use strict';
const {Reactions}=require('./engine.cjs');
const {dispatchWithWorldLease,currentContact}=require('./world-lease.cjs');
const {presentSpeech}=require('./world-presentation.cjs');

// Host is explicitly constructed by its caller; merely loading it does not
// replace the production world's existing contact behaviour.
function createWorldHost({world,rows,config,chatConfig,budget,now=Date.now,changed=()=>{},includeObservers=false}){
 const observers=new Map();
 const reactions=new Reactions({rows,config,chatConfig,budget,now,changed,
  valid:event=>{
   const owner=world.sessions.get(world.locks.get(event.ids[0]));
   if(!owner||owner.genericEventId!==event.id||owner.controller.signal.aborted||event.ids.some(id=>world.locks.get(id)!==owner.id))return false;
   if(event.kind==='release')return owner.releaseKey===event.key&&world.validRelease(world.releases.get(event.key));
   if(event.kind==='seat')return [...world.seats.seats.values()].some(s=>s.phase==='seated'&&'seat:'+s.token===event.key&&s.upper===event.ids[0]&&s.lower===event.ids[1]);
   const contact=world.contacts.get(event.key);if(!currentContact(world,event))return false;
   // A press is only current while recent samples still show pressure. Do
   // not let a slow model or display receipt outlive the user's push.
   if(event.kind==='pressure')return contact.axis==='y'&&contact.pressure>18&&world.now()-contact.lastPush<=220&&event.requiredDrag.every(id=>world.read(id)?.dragging);
   return true;
  },
  present:(id,visual,signal)=>{
   const event=reactions.active,session=event&&world.sessions.get(world.locks.get(event.ids[0]));
   if(!session||session.genericEventId!==visual.eventId)throw Error('互动租约已失效');
   if(event.ids.includes(id))return presentSpeech({world,session,id,visual,signal});
   const child=world.reserveObserver(session,id),key=visual.eventId+'|'+id;observers.set(key,child);
   return presentSpeech({world,session:child,id,visual,signal}).finally(()=>{if(observers.get(key)===child)observers.delete(key);if(world.sessions.get(child.id)===child)world.finish(child,'completed','旁观表现结束');});
  },
  // The existing say adapter clears its own line on receipt or cancellation.
  clear:(id,eventId)=>{const key=eventId+'|'+id,child=observers.get(key);if(child){observers.delete(key);if(world.sessions.get(child.id)===child)world.finish(child,'cancelled','旁观表现已结束');}}
 });
 return {reactions,dispatch:(event,signal,deadline,reserved)=>dispatchWithWorldLease({world,reactions,event,signal,deadline,includeObservers,reserved}),tick:()=>reactions.tick(),close:()=>reactions.close()};
}
module.exports={createWorldHost};

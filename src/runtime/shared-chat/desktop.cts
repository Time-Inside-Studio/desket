// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const crypto=require('node:crypto');
const delay=(ms,signal)=>new Promise((resolve,reject)=>{if(signal.aborted)return reject(Error('已取消'));const abort=()=>{clearTimeout(timer);signal.removeEventListener('abort',abort);reject(Error('已取消'));};const timer=setTimeout(()=>{signal.removeEventListener('abort',abort);resolve();},ms);signal.addEventListener('abort',abort,{once:true});});
class Desktop{
 constructor(world){this.world=world;}
 reserve(chat,signal){const w=this.world;return w.reserveExternal({id:chat.id,instanceIds:chat.participants.map(p=>p.instanceId),signal,deadline:chat.deadline,prepare:rows=>w.plan(rows)});}
 async prepare(s,signal){const w=this.world,until=Date.now()+12000;let stalled=Date.now();
  while(Date.now()<until){if(signal.aborted||!w.sessions.has(s.id)||s.controller.signal.aborted)throw Error('桌面参与者状态已改变');let all=true,moved=false;
   for(const id of s.ids){const row=w.read(id),target=s.targets.get(id);if(!row)throw Error('桌宠已经离开');const d=Math.hypot(row.bounds.x-target.x,row.bounds.y-target.y);if(d>2){all=false;const k=Math.min(1,12/d),result=w.move(id,{x:row.bounds.x+(target.x-row.bounds.x)*k,y:row.bounds.y+(target.y-row.bounds.y)*k},{source:'session',push:false});moved||=!!result?.moves.length;}}
   if(all){for(const id of s.ids){const row=w.read(id),peer=w.read(s.ids.find(other=>other!==id));w.control(s,id,{direction:row.bounds.x<=peer.bounds.x?1:-1,action:null});}return;}
   if(moved)stalled=Date.now();else if(Date.now()-stalled>2500)throw Error('靠近路线被阻挡，请移开桌宠后重试');await delay(40,signal);
  }throw Error('桌宠就位超时');
 }
 async present(s,line,{signal,segments,action}){
  const w=this.world;if(signal.aborted||!w.sessions.has(s.id))throw Error('桌面会话已失效');
  const participant=s.ids.find(id=>w.read(id)?.characterId===line.speaker),adapter=w.roles.get(participant)?.adapter;if(!adapter)throw Error('说话者已离开');
  const release=w.audio?.(participant)||(()=>{}),token=crypto.randomUUID();w.speaker={token,id:participant,sessionId:s.id};
  w.control(s,participant,{action:['nod','bounce'].includes(action)?action:null});
  const clear=setTimeout(()=>{if(w.sessions.has(s.id))w.control(s,participant,{action:null});},900);
  try{const receipt=await adapter.say({id:line.id,text:line.text,source:'world-ai-chat',signal,sessionId:s.id,presentation:segments,face:segments[0]?{reaction:segments[0].emotion,settle:segments.at(-1).emotion}:undefined});if(receipt?.status!=='presented')throw Error('桌宠发言未完整展示');}
  finally{clearTimeout(clear);if(w.sessions.has(s.id))w.control(s,participant,{action:null});release();if(w.speaker?.token===token)w.speaker=null;w.changed();}
 }
}
module.exports={Desktop,delay};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {randomUUID}=require('node:crypto');

// Direct speech uses the existing desktop receipt path and world audio lease.
// Silent reactions use a separate renderer acknowledgement without audio.
async function presentSpeech({world,session,id,visual,signal}){
 if(signal?.aborted||session.controller.signal.aborted||world.sessions.get(session.id)!==session||world.locks.get(id)!==session.id)throw Error('互动会话已失效');
 if(visual?.response?.silent){
  const adapter=world.roles.get(id)?.adapter;if(typeof adapter?.silent!=='function')return {status:'unavailable'};
  const combined=AbortSignal.any([signal,session.controller.signal]);
  const receipt=await new Promise((resolve,reject)=>{
   let settled=false;const finish=(fn,value)=>{if(settled)return;settled=true;combined.removeEventListener('abort',abort);fn(value);},abort=()=>finish(resolve,{status:'cancelled'});
   combined.addEventListener('abort',abort,{once:true});if(combined.aborted)return abort();
   Promise.resolve().then(()=>combined.aborted?{status:'cancelled'}:adapter.silent({emotion:visual.plan?.emotion||'neutral',holdMs:visual.holdMs,signal:combined})).then(value=>finish(resolve,value),error=>finish(reject,error));
  });
  if(combined.aborted||world.sessions.get(session.id)!==session||world.locks.get(id)!==session.id)return {status:'cancelled'};
  return receipt?.status==='presented'?{status:'presented'}:{status:receipt?.status||'failed'};
 }
 if(typeof visual?.response?.text!=='string'||!visual.response.text.trim())throw Error('互动台词为空');
 if(world.speaker)throw Error('其他共同互动正在发言');
 const adapter=world.roles.get(id)?.adapter;if(typeof adapter?.say!=='function')throw Error('角色发言能力不可用');
 const token=randomUUID(),combined=AbortSignal.any([signal,session.controller.signal]);
 const release=world.audio?.(id)||(()=>{});
 world.speaker={token,id,sessionId:session.id};world.changed();
 try{
  const segments=visual.plan?.segments;
  const receipt=await new Promise((resolve,reject)=>{
   let settled=false;const finish=(fn,value)=>{if(settled)return;settled=true;combined.removeEventListener('abort',abort);fn(value);},abort=()=>finish(resolve,{status:'cancelled'});
   combined.addEventListener('abort',abort,{once:true});if(combined.aborted)return abort();
   Promise.resolve().then(()=>{if(combined.aborted)return {status:'cancelled'};return adapter.say({id:randomUUID(),text:visual.response.text,source:'world-generic-interaction',signal:combined,sessionId:session.id,presentation:segments,face:segments?.length?{reaction:segments[0].emotion,settle:segments.at(-1).emotion}:undefined});}).then(value=>finish(resolve,value),error=>finish(reject,error));
  });
  if(combined.aborted||world.sessions.get(session.id)!==session||world.locks.get(id)!==session.id)return {status:'cancelled'};
  return receipt?.status==='presented'?{status:'presented'}:{status:receipt?.status||'failed'};
 }finally{try{release();}finally{if(world.speaker?.token===token)world.speaker=null;world.changed();}}
}
module.exports={presentSpeech};

'use strict';
const Planner=require('../../shared-chat/expression-plan.cjs'),P=require('../../presentation.js');
const Dialogue=require('./dialogue.cjs');
async function generate({role,response,event,config,signal,budget,timeoutMs=5000,planner=Planner.plan}){
 if(signal.aborted)throw Error('cancelled');
 const text=response.silent?response.meaning:response.text;
 const supported=role.capabilities.expressions;
 const fallback=P.segments(text).map(s=>({...s,emotion:supported.includes(response.emotion)?response.emotion:'neutral'}));
 if(!config?.enabled)return {segments:fallback,emotion:fallback[0]?.emotion||'neutral',status:'local',detail:'本地语境生成；模型未启用',silent:response.silent};
 const child=new AbortController(),combined=AbortSignal.any([signal,child.signal]);
 let timer,abort;
 try{
  const run=()=>{const context=Dialogue.context(role,event,response.part,event.lines||[]);return planner({role:{name:role.name,capabilities:role.capabilities},text,prepared:{messages:[{role:'user',content:JSON.stringify({...context,meaning:response.meaning,silent:response.silent,instruction:context.instruction+(response.silent?'这是无台词反应的语境描述，不作为台词播放；仅判断本人表情。':'判断当前角色本人，不把对方的情绪当作本人情绪。')})}]},config,signal:combined});};
  const task=budget?budget.scope(role.id,combined,run,1):run();
  const planned=await Promise.race([task,new Promise((_,reject)=>{abort=()=>reject(Error('cancelled'));combined.addEventListener('abort',abort,{once:true});if(combined.aborted)return abort();timer=setTimeout(()=>{reject(Error('timeout'));child.abort();},timeoutMs);})]);
  if(combined.aborted)throw Error('cancelled');
  const segments=P.validate(text,planned.segments).map(s=>({...s,emotion:supported.includes(s.emotion)?s.emotion:'neutral'}));
  return {segments,emotion:segments[0]?.emotion||'neutral',status:'model',detail:'已调用现有表情推理',silent:response.silent};
 }catch(error){
  if(signal.aborted)throw error;
  return {segments:fallback,emotion:fallback[0]?.emotion||'neutral',status:'fallback',detail:'表情推理不可用／超时，已本地降级',silent:response.silent};
 }finally{clearTimeout(timer);combined.removeEventListener('abort',abort);child.abort();}
}
module.exports={generate};

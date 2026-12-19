// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const path=require('node:path'),crypto=require('node:crypto');
const Companion=require('../companion-store.cjs'),{hash}=require('./store.cjs');
function writer({source,text,names}){return data=>{
 const content=('共同互动（'+names.map(n=>n.slice(0,20)).join('、')+'）：'+text).slice(0,600);
 const prior=data.memories.find(m=>m.sources.includes(source));if(prior){if(prior.text!==content)throw Error('本条摘要已写入其他内容；请查看目标角色记忆，并重试原摘要');return {id:prior.id,duplicate:true,text:prior.text};}
 const saved=Companion.putMemory(data,{text:content,sources:[source,'共同互动；用户确认；非原作事实'],topics:['共同互动'],pinned:true,importance:50});
 if(!saved)throw Error('相关内容已被遗忘，未重新添加');return {id:saved.id,text:saved.text};
};}
class Memory{
 constructor(deps){Object.assign(this,deps);}
 async put(participant,input){
  if(!this.plugins.get('character.memory','memory'))throw Error('记忆插件已停用');
  const loc=this.profiles.findPrimary(participant.characterId);if(!loc||loc.profile.profileId!==participant.profileId)throw Error('目标档案身份不匹配，请重新核对');
  const live=this.controller.view().instances.find(r=>r.characterId===participant.characterId);
  const direct=this.settings.getLive?.(participant.characterId);
  if(direct?.textOnly)return direct.sharedChat.memory(writer(input));
  if(live){if(live.phase!=='running'||live.syncError)throw Error('角色正在启动、停止或等待保存，请稍后重试');const port=this.settings.liveRoles.get(live.instanceId)?.sharedChat;if(!port)throw Error('运行角色暂不支持确认写入');if(port.read().busy)throw Error('角色正在私聊或其他活动，请稍后重试');return port.memory(writer(input));}
  const pack=this.library.resolve(participant.characterId,participant.version),binding=this.profiles.bindPrimary({schemaVersion:1,characterId:participant.characterId,packageVersion:pack.manifest.packageVersion},{worldId:this.worldId,instanceId:crypto.randomUUID()});
  const lease=this.leases.acquire(binding.binding);if(lease.status!=='accepted')throw Error('档案已有写入者，请稍后重试');
  try{
   const database=this.settings.database;
   const file=path.join(loc.dataRoot,'companion.json');
   require('../collection-worldbook.cjs').safe(file);
   if(!lease.canWrite())throw Error('写入租约失效');
   return database.transaction(()=>{
    database.ensureChatProfile({...loc.profile,name:pack.manifest.name||loc.profile.characterId});
    return new Companion.Store(file,{database,profile:loc.profile}).change(writer(input));
   });
  }finally{lease.release();}
 }
 async confirm({sessionId,candidateId,text,targets}){
  const row=this.store.session(sessionId),candidate=row.candidates.find(c=>c.id===candidateId);
  for(const p of row.participants)if(this.profiles.findPrimary(p.characterId)?.profile.profileId!==p.profileId)throw Error('历史档案身份不匹配，请先核对并绑定本机角色档案');
  if(row.status==='active'||!candidate||typeof text!=='string'||!text.trim()||text.trim().length>500||!Array.isArray(targets)||!targets.length||new Set(targets).size!==targets.length||targets.some(id=>!row.participants.some(p=>p.characterId===id)))throw Error('请选择有效摘要及本场参与角色');
  const key=hash(sessionId+'|'+candidateId),prior=this.store.data.receipts[key];if(prior?.results.some(r=>r.ok)&&prior.text!==text.trim())throw Error('该摘要已有成功写入，内容已锁定；失败目标可重试');
  const results=[...(prior?.results||[])];
  for(const id of targets){const p=row.participants.find(p=>p.characterId===id),index=results.findIndex(r=>r.characterId===id),previous=results[index];let result;
   if(previous?.ok)result=previous;else try{result={characterId:id,profileId:p.profileId,ok:true,...await this.put(p,{source:'multi-chat:'+hash(key+'|'+p.profileId),text:text.trim(),names:row.participants.map(p=>p.name)})};}catch(e){result={characterId:id,ok:false,error:e.message};}
   if(index<0)results.push(result);else results[index]=result;
  }
  let receiptWarning='';try{this.store.change(v=>{v.receipts[key]={sessionId,candidateId,text:text.trim(),results};v.sessions.find(r=>r.id===sessionId).candidates.find(c=>c.id===candidateId).text=text.trim();});}catch{receiptWarning='共同收据保存失败；目标记忆保留去重来源，可重试检查';}
  return {results,receiptWarning};
 }
}
module.exports={Memory,writer};

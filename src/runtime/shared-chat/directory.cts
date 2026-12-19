// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
class Directory{
 constructor({library,controller,world,profiles,settings,snapshotMs=0}){Object.assign(this,{library,controller,world,profiles,settings,snapshotMs});this.avatars=new Map();}
 rows(surface,sessionId=null,{avatars=true,fresh=false}={}){
  const stamp=Date.now();if(fresh||!this.snapshot||stamp-this.snapshot.time>=this.snapshotMs){const view=this.controller.view();this.snapshot={time:stamp,live:view.instances,items:view.items||this.library.view().items};}
  const live=this.snapshot.live,items=this.snapshot.items,byId=new Map();
  for(const item of items)if(!byId.has(item.characterId)||item.current)byId.set(item.characterId,item);
  for(const r of live){const item=items.find(i=>i.characterId===r.characterId&&i.version===r.version);if(item)byId.set(r.characterId,item);}
  return [...byId.values()].filter(i=>surface!=='desktop'||live.some(r=>r.characterId===i.characterId)).map(i=>{
   const runtime=live.find(r=>r.characterId===i.characterId),state=runtime&&this.world.read(runtime.instanceId),port=(runtime?this.settings.liveRoles.get(runtime.instanceId):this.settings.getLive?.(i.characterId))?.sharedChat;
   let reason='';
   if(runtime&&runtime.phase!=='running')reason='角色正在'+runtime.phase;
   else if(runtime?.syncError)reason='角色配置需要重新同步';
   else if(port?.read().busy)reason='正在私聊或其他活动';
   else if(surface==='window'&&runtime&&(this.world.locks.has(runtime.instanceId)||this.world.seats.held(runtime.instanceId)))reason='正在桌面共同互动';
   else if(surface==='desktop')reason=!state?'尚未登记桌面能力':!state.visible?'桌宠已隐藏':!state.enabled?'互动已关闭或处于专注模式':state.sleeping?'正在睡眠':state.dragging?'正在拖动':state.locked?'位置已锁定':state.busy?'正在忙碌':this.world.locks.has(runtime.instanceId)&&this.world.locks.get(runtime.instanceId)!==sessionId||this.world.seats.held(runtime.instanceId)?'正在其他共同互动':'';
   return {characterId:i.characterId,version:i.version,name:i.name,profileId:this.profiles.findPrimary(i.characterId)?.profile.profileId||null,instanceId:runtime?.instanceId||null,generation:state?.generation||null,displayId:state?.displayId||null,phase:runtime?.phase||'not-running',eligible:!reason,reason,...(avatars?{avatar:this.avatar(i)}:{})};
  });
 }
 avatar(row){const key=row.characterId+'@'+row.version;if(this.avatars.has(key))return this.avatars.get(key);let url=null;
  try{const pack=this.library.resolve(row.characterId,row.version),file=pack.manifest.presentation?.avatar;if(file){const target=pack.file(file),mime={'.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'}[path.extname(file).toLowerCase()];if(mime&&fs.statSync(target).size<=2*1024*1024)url=require('../window-media.cjs').url(target,mime);}}catch{}
  this.avatars.set(key,url);return url;
 }
 voice(role){
  try{
   const pack=this.library.resolve(role.characterId,role.version);
   const asset=pack.manifest.presentation?.voice;
   if(!asset)return null;
   const volume=this.voiceVolume(role);
   if(!volume)return null;
   const file=pack.file(asset),stat=fs.statSync(file);
   if(!stat.isFile()||stat.size>256*1024)return null;
   return {bytes:fs.readFileSync(file).toString('base64'),volume};
  }catch{return null;}
 }
 voiceVolume(role){
  try{
   const {voiceSound,voiceVolume,focusMode,clickThrough}=this.settings.role(role.characterId,role.version).effective;
   return voiceSound&&!focusMode&&!clickThrough&&Number.isFinite(voiceVolume)?Math.min(100,Math.max(0,voiceVolume))/100:0;
  }catch{return 0;}
 }
 bind(surface,ids,{byInstance=false,limit=4,minimum=2}={}){
  this.snapshot=null;
  if(!['window','desktop'].includes(surface)||!Array.isArray(ids)||ids.length<minimum||ids.length>limit||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))throw Error(`请选择${minimum}–${limit}个不同角色`);
  if(byInstance&&surface!=='desktop')throw Error('仅桌面聊天使用运行实例');
  const available=this.rows(surface,null,{avatars:false});
  const rows=ids.map(id=>{const row=available.find(candidate=>(byInstance?candidate.instanceId:candidate.characterId)===id);if(!row)throw Error('角色已离开当前名单，请重新选择');if(!row.eligible)throw Error(row.name+'：'+row.reason);return row;});
  if(surface==='desktop'&&!rows.every(r=>r.displayId===rows[0].displayId))throw Error('请将参与桌宠移到同一屏幕');
  return rows.map(row=>({...row,profileId:this.profiles.ensurePrimary(row.characterId).profile.profileId}));
 }
 valid(participants,surface,sessionId){const rows=this.rows(surface,sessionId);return participants.every(p=>{const r=rows.find(r=>r.characterId===p.characterId);return r?.eligible&&r.profileId===p.profileId&&r.version===p.version&&(surface!=='desktop'||r.instanceId===p.instanceId&&r.generation===p.generation&&r.displayId===p.displayId);});}
}
module.exports={Directory};

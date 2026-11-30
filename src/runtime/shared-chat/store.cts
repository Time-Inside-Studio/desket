// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const safe=require('../collection-worldbook.cjs').safe;
const {scenarioCapacity}=require('../scenario-stage/layout.cjs');
const FORMAT='pet-multi-chat-live',BACKUP='pet-multi-chat-live-backup',LIMIT=8*1024*1024;
const clone=structuredClone,hash=v=>crypto.createHash('sha256').update(v).digest('hex');
const fresh=()=>({format:FORMAT,version:1,revision:0,settings:{autonomous:false,excluded:[],intervalMinutes:20,sidebarFontSize:14,sidebarCollapsed:false,selected:{window:[],desktop:[]},attempts:[],lastAttempt:0},sessions:[],receipts:{}});
const recordCapacity=row=>row.scenarioTravel===true?8:row.surface==='window'&&!row.autonomous?Math.max(4,scenarioCapacity('break',row.participants.map(role=>role?.characterId))):4;
function validate(v){
 if(!v||Object.keys(v).some(k=>!['format','version','revision','settings','sessions','receipts'].includes(k)))throw Error('共同资料包含不允许的字段');
 const s=v?.settings;
 if(s&&Object.keys(s).some(k=>!['autonomous','excluded','intervalMinutes','sidebarFontSize','sidebarCollapsed','selected','attempts','lastAttempt'].includes(k)))throw Error('共同偏好包含不允许的字段');
 if(v?.format!==FORMAT||v.version!==1||!Number.isSafeInteger(v.revision)||v.revision<0||!s||typeof s.autonomous!=='boolean'||!Array.isArray(s.excluded)||s.excluded.length>1000||s.excluded.some(x=>typeof x!=='string')||!Number.isInteger(s.intervalMinutes)||s.intervalMinutes<1||s.intervalMinutes>180||![12,14,16,18,20].includes(s.sidebarFontSize)||typeof s.sidebarCollapsed!=='boolean'||!Array.isArray(s.attempts)||s.attempts.length>120||s.attempts.some(x=>!Number.isFinite(x))||!Number.isFinite(s.lastAttempt)||!s.selected||['window','desktop'].some(k=>!Array.isArray(s.selected[k])||s.selected[k].length>4||new Set(s.selected[k]).size!==s.selected[k].length||s.selected[k].some(x=>typeof x!=='string'))||!Array.isArray(v.sessions)||v.sessions.length>100||!v.receipts||typeof v.receipts!=='object'||Array.isArray(v.receipts))throw Error('共同聊天资料格式无效，原文件保留');
 const ids=new Set();
 for(const r of v.sessions){
  const traveling=r?.scenarioTravel===true;
  if(!r||typeof r.id!=='string'||ids.has(r.id)||!['window','desktop'].includes(r.surface)||traveling&&(r.surface!=='window'||r.autonomous)||!['active','completed','cancelled','failed','interrupted'].includes(r.status)||typeof r.topic!=='string'||r.topic.length>(traveling?1000:500)||!Number.isFinite(r.started)||!Array.isArray(r.participants)||r.participants.length<(traveling?1:2)||r.participants.length>recordCapacity(r)||r.participants.some(p=>!p||['characterId','profileId','version','name'].some(k=>typeof p[k]!=='string'||!p[k]||p[k].length>200))||new Set(r.participants.map(p=>p.characterId)).size!==r.participants.length||!Array.isArray(r.lines)||r.lines.length>80||r.lines.some(l=>!l||typeof l.id!=='string'||!['user','assistant'].includes(l.kind)||typeof l.text!=='string'||l.text.length>2000||l.kind==='assistant'&&!r.participants.some(p=>p.characterId===l.speaker))||!Array.isArray(r.candidates)||r.candidates.length>3||r.candidates.some(c=>!c||typeof c.id!=='string'||typeof c.text!=='string'||c.text.length>500))throw Error('共同聊天记录无效');
  ids.add(r.id);
 }
 for(const receipt of Object.values(v.receipts))if(!receipt||typeof receipt.sessionId!=='string'||typeof receipt.candidateId!=='string'||typeof receipt.text!=='string'||receipt.text.length>500||!Array.isArray(receipt.results)||receipt.results.length>Math.max(4,v.sessions.find(row=>row.id===receipt.sessionId)?.participants.length??0)||receipt.results.some(r=>!r||typeof r.characterId!=='string'||typeof r.ok!=='boolean'))throw Error('记忆确认收据无效');
 if(Buffer.byteLength(JSON.stringify(v))>LIMIT)throw Error('共同记录已满8 MB，请备份并清理');
 return v;
}
class Store{
 constructor(root){this.root=path.join(root,'multi-chat');safe(this.root);fs.mkdirSync(this.root,{recursive:true});this.file=path.join(this.root,'workspace.json');this.data=fresh();this.fatal='';
  if(fs.existsSync(this.file))try{safe(this.file);if(fs.statSync(this.file).size>LIMIT)throw Error('资料过大');this.data=validate(JSON.parse(fs.readFileSync(this.file,'utf8')));}catch{this.fatal='共同资料读取失败，已停止写入；原件保留，可恢复有效备份';}
  if(!this.fatal&&this.data.sessions.some(r=>r.status==='active'))this.change(v=>{for(const r of v.sessions)if(r.status==='active')Object.assign(r,{status:'interrupted',ended:Date.now(),reason:'上次运行中断，不自动重放'});});
 }
 check(){if(this.fatal)throw Error(this.fatal);}
 write(v){safe(this.file);const tmp=this.file+'.'+crypto.randomUUID()+'.tmp';safe(tmp);let owned=false;try{if(fs.existsSync(this.file)){safe(this.file+'.bak');fs.copyFileSync(this.file,this.file+'.bak');}const fd=fs.openSync(tmp,'wx');owned=true;try{fs.writeFileSync(fd,JSON.stringify(v,null,2));}finally{fs.closeSync(fd);}fs.renameSync(tmp,this.file);owned=false;}finally{if(owned&&fs.existsSync(tmp))fs.unlinkSync(tmp);}}
 change(fn){this.check();const next=clone(this.data),result=fn(next);next.revision++;validate(next);this.write(next);this.data=next;return result;}
 record(row){this.change(v=>{const i=v.sessions.findIndex(r=>r.id===row.id);if(i<0)v.sessions.push(clone(row));else v.sessions[i]=clone(row);});}
 session(id){this.check();const row=this.data.sessions.find(r=>r.id===id);if(!row)throw Error('共同记录不存在');return clone(row);}
 remove(id){this.change(v=>{v.sessions=id?v.sessions.filter(r=>r.id!==id):[];if(!id)v.receipts={};else for(const [key,r]of Object.entries(v.receipts))if(r.sessionId===id)delete v.receipts[key];});}
 backup(){this.check();const payload=clone(this.data);return {format:BACKUP,version:1,payload,sha256:hash(JSON.stringify(payload))};}
 inspect(raw){if(Buffer.byteLength(raw)>LIMIT+1024)throw Error('备份过大');const b=JSON.parse(raw);if(b.format!==BACKUP||b.version!==1||b.sha256!==hash(JSON.stringify(b.payload)))throw Error('共同备份格式或校验无效');return clone(validate(b.payload));}
 restore(payload){validate(payload);const recovery=path.join(this.root,'before-restore-'+crypto.randomUUID()+'.json');safe(recovery);if(fs.existsSync(this.file)){safe(this.file);fs.copyFileSync(this.file,recovery,fs.constants.COPYFILE_EXCL);}const next=clone(payload);next.revision=this.data.revision+1;next.settings.autonomous=false;next.settings.attempts=[];next.settings.lastAttempt=0;for(const r of next.sessions)if(r.status==='active')Object.assign(r,{status:'interrupted',ended:Date.now(),reason:'从备份恢复的未完成场次，不重放'});this.write(next);this.data=next;this.fatal='';return {ok:true};}
}
module.exports={Store,validate,fresh,hash,FORMAT,BACKUP};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const MemoryRules=require('./core-companion-store.cjs');
const V=require('./validation.cjs');
const BotAdapters=require('./bot-adapters.cjs');
const {MemorySearch,retrieve}=require('./memory-search.cjs');
const clone=x=>JSON.parse(JSON.stringify(x));
const hash=x=>crypto.createHash('sha256').update(String(x).normalize('NFKC').trim()).digest('hex');
function defaults(){return {...MemoryRules.defaults(),qq:{adapter:'onebot-v11',enabled:false,baseUrl:'http://127.0.0.1:3000',player:'',self:'',binding:'',eventPort:3001,appId:'',targetId:'',targetKind:'private',proactive:false,quietStart:23,quietEnd:8,minHours:2,maxHours:6},qqSeen:[],qqInbox:[],outbox:[]};}
function validate(v){
  MemoryRules.validate(v,{assert:V.assert,byteLength:Buffer.byteLength});
  for(const row of v.qqInbox||[]){V.assert('inbox',row,'QQ 接收队列无效');V.assert('inboxMedia',row,'QQ 图片资料无效');}
  for(const row of v.outbox)V.assert('outbox',row,'QQ 发送队列无效');
  for(const row of v.outbox)if(row.parts!==undefined){
    if(!Array.isArray(row.parts)||!row.parts.length||row.parts.length>row.text.length||!Number.isInteger(row.partIndex)||row.partIndex<0||row.partIndex>row.parts.length||!Number.isFinite(row.nextSendAt)||row.nextSendAt<0)throw new Error('QQ 分句进度无效');
    let end=0;
    for(const [i,part] of row.parts.entries()){
      if(!part||!Number.isInteger(part.start)||!Number.isInteger(part.end)||part.start<end||part.end<=part.start||part.end>row.text.length||typeof part.text!=='string'||!part.text.trim()||row.text.slice(part.start,part.end)!==part.text||part.messageId!==undefined&&typeof part.messageId!=='string'||part.sentAt!==undefined&&!Number.isFinite(part.sentAt)||i<row.partIndex&&(!part.messageId||!Number.isFinite(part.sentAt)))throw new Error('QQ 分句记录无效');
      end=part.end;
    }
    if(['pending','sending','failed','uncertain'].includes(row.status)&&row.partIndex===row.parts.length||row.status==='sent'&&row.partIndex!==row.parts.length)throw new Error('QQ 分句状态无效');
  }
  BotAdapters.validateConfig(v.qq);if(v.qqSeen.some(x=>typeof x!=='string'))throw new Error('机器人调度资料无效');
  return v;
}
class Store{
  constructor(file,{database=null,profile=null}={}){this.file=file;this.database=database;this.profile=profile;this.profileId=profile?.profileId||null;this.characterId=profile?.characterId||this.profileId;this.error='';this.fatal=false;this.revision=0;let value;
    for(const name of [file,file+'.bak'])try{if(fs.statSync(name).size>8*1024*1024)throw new Error('文件过大');value=validate(JSON.parse(fs.readFileSync(name,'utf8')));if(name!==file)this.error='主资料损坏，已从备份恢复；损坏原件仍保留。';break;}catch(e){if(e.code!=='ENOENT')this.error='陪伴资料无法读取。';}
    if(!value&&this.error){this.fatal=true;this.error='陪伴资料及备份无法读取，已停止写入和后台发送，原件保留。';}this.data=value||defaults();this.data.qq={...defaults().qq,...BotAdapters.validateConfig(this.data.qq)};this.data.qqInbox||=[];
    if(this.database&&this.profileId){
      const storedMemories=this.database.listMemories(this.profileId),storedEvents=this.database.listImportantEvents('character',this.characterId);
      this.data.memories=storedMemories;
      this.data.events=storedEvents;
    }
    const interrupted=MemoryRules.recover(this.data,this.data.qq);
    for(const job of this.data.outbox)if(job.status==='sending')job.status='uncertain';
    for(const job of this.data.qqInbox){if(job.status==='generating'){job.status='failed';job.error='上次生成被中断，请重新发送消息';}if(job.status!=='pending')job.media=[];}
    if(interrupted)for(const row of this.data.outbox)if(row.kind==='proactive'&&row.id===interrupted&&['pending','sending'].includes(row.status))row.status='uncertain';
    this.searchIndex=new MemorySearch(this.data.memories);
  }
  change(fn){
    if(this.fatal)throw new Error(this.error);
    const next=clone(this.data),result=fn(next);validate(next);
    const persisted=this.database&&this.profileId?{...next,memories:[],events:[]}:next;
    const text=JSON.stringify(persisted,null,2);if(Buffer.byteLength(text)>8*1024*1024)throw new Error('陪伴资料超过 8 MB，请清理记录');
    const previousMemories=clone(this.data.memories),previousEvents=clone(this.data.events),hasDatabase=!!(this.database&&this.profileId);
    if(hasDatabase)this.database.transaction(()=>{this.database.replaceMemories(this.profileId,next.memories);this.database.replaceImportantEvents('character',this.characterId,next.events);});
    try{
      fs.mkdirSync(path.dirname(this.file),{recursive:true});if(fs.existsSync(this.file))fs.copyFileSync(this.file,this.error?this.file+'.damaged-'+Date.now():this.file+'.bak');fs.writeFileSync(this.file+'.tmp',text);fs.renameSync(this.file+'.tmp',this.file);
    }catch(error){
      try{if(hasDatabase)this.database.transaction(()=>{this.database.replaceMemories(this.profileId,previousMemories);this.database.replaceImportantEvents('character',this.characterId,previousEvents);});}catch{}
      throw error;
    }
    this.data=next;this.error='';this.revision++;this.searchIndex.sync(next.memories);
    if(this.database?.onDataChanged){
      if(JSON.stringify(previousMemories)!==JSON.stringify(next.memories))this.database.onDataChanged('memories');
      if(JSON.stringify(previousEvents)!==JSON.stringify(next.events))this.database.onDataChanged('events');
    }
    return result;
  }
  retrieve(query,session){
    if(this.data.useMemories===false)return [];
    const rows=require('./memory-recall-facts.cjs').visible(this.data.memories,session);
    return rows.length===this.data.memories.length?this.searchIndex.search(query):new MemorySearch(rows).search(query);
  }
  explain(query,session){
    const rows=this.data.useMemories===false ? [] : require('./memory-recall-facts.cjs').visible(this.data.memories,session);
    return new MemorySearch(rows).explain(query);
  }
}
function putMemory(data,input,now=Date.now()){
  return MemoryRules.putMemory(data,input,{hash,randomId:()=>crypto.randomUUID(),byteLength:Buffer.byteLength},now);
}
function forget(data,id){return MemoryRules.forget(data,id,{hash});}
module.exports={Store,defaults,validate,hash,retrieve,putMemory,forget,clone};

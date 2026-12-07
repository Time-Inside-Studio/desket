// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const Limits=require('./generation-limits.cjs');
const Prompts=require('./model-prompts.js');
const Concepts=require('./memory-concepts.cjs');
const V=require('./validation.cjs');
const Proactive=require('./proactive-config.cjs');
const BotAdapters=require('./bot-adapters.cjs');
const {MemorySearch,retrieve}=require('./memory-search.cjs');
const clone=x=>JSON.parse(JSON.stringify(x));
const hash=x=>crypto.createHash('sha256').update(String(x).normalize('NFKC').trim()).digest('hex');
function defaults(){return {version:1,image:{baseUrl:'',model:''},routes:{presentation:{prompt:'',provider:'jev',baseUrl:'https://api.typesafe.ai/v1',model:'jev-latest',enabled:false,maxOutputTokens:Limits.DEFAULT_PLAN_TOKENS,timeoutMs:Limits.DEFAULT_PLAN_TIMEOUT},memory:{prompt:'',provider:'chat',baseUrl:'',model:'',enabled:false}},automaticMemory:true,memories:[],forgotten:[],pending:[],memoryPaused:false,events:[],occurrences:{},usage:{},qq:{adapter:'onebot-v11',enabled:false,baseUrl:'http://127.0.0.1:3000',player:'',self:'',binding:'',eventPort:3001,appId:'',targetId:'',targetKind:'private',proactive:false,quietStart:23,quietEnd:8,minHours:2,maxHours:6},qqSeen:[],qqInbox:[],outbox:[],proactiveConfig:Proactive.defaults(),proactive:Proactive.state({day:'',attempts:0,next:0,lastChat:0})};}
function validate(v){
  if(v?.image!==undefined)V.assert('image',v.image,'生图设置格式无效');
  V.assert('companion',v,'陪伴资料格式无效或超出容量');
  if(Buffer.byteLength(JSON.stringify(v.memories))>4*1024*1024)throw new Error('陪伴资料超出容量');
  for(const m of v.memories)V.assert('memory',m,'记忆格式无效');
  for(const role of ['presentation','memory']){const r=v.routes[role];if(role==='memory'&&r.provider==='jev')throw new Error('模型分区格式无效');Prompts.validate(r.prompt===undefined?'':r.prompt);}
  Limits.planningLimit(v.routes.presentation.maxOutputTokens);Limits.planningTimeout(v.routes.presentation.timeoutMs);
  for(const row of v.pending)V.assert('pending',row,'记忆设置格式无效');
  for(const mark of v.forgotten)V.assert('forgotten',mark,'记忆设置格式无效');
  for(const e of v.events)V.assert('event',e,'事件格式无效');
  for(const e of v.events)require('./important-events.cjs').parse(e.when);
  for(const o of Object.values(v.occurrences))V.assert('occurrence',o,'事件执行记录无效');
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
  if(v.proactiveConfig!==undefined)Proactive.config(v.proactiveConfig);Proactive.validateState(Proactive.state(v.proactive));
  BotAdapters.validateConfig(v.qq);V.assert('proactive',v.proactive,'机器人调度资料无效');if(v.qqSeen.some(x=>typeof x!=='string'))throw new Error('机器人调度资料无效');
  return v;
}
class Store{
  constructor(file,{database=null,profile=null}={}){this.file=file;this.database=database;this.profile=profile;this.profileId=profile?.profileId||null;this.characterId=profile?.characterId||this.profileId;this.error='';this.fatal=false;this.revision=0;let value;
    for(const name of [file,file+'.bak'])try{if(fs.statSync(name).size>8*1024*1024)throw new Error('文件过大');value=validate(JSON.parse(fs.readFileSync(name,'utf8')));if(name!==file)this.error='主资料损坏，已从备份恢复；损坏原件仍保留。';break;}catch(e){if(e.code!=='ENOENT')this.error='陪伴资料无法读取。';}
    if(!value&&this.error){this.fatal=true;this.error='陪伴资料及备份无法读取，已停止写入和后台发送，原件保留。';}this.data=value||defaults();this.data.qq={...defaults().qq,...BotAdapters.validateConfig(this.data.qq)};this.data.qqInbox||=[];
    if(this.database&&this.profileId){
      const storedMemories=this.database.listMemories(this.profileId),storedEvents=this.database.listImportantEvents('character',this.characterId);
      if(storedMemories.length||!this.data.memories.length)this.data.memories=storedMemories;
      else this.database.transaction(()=>this.database.replaceMemories(this.profileId,this.data.memories));
      if(storedEvents.length||!this.data.events.length)this.data.events=storedEvents;
      else this.database.transaction(()=>this.database.replaceImportantEvents('character',this.characterId,this.data.events));
    }
    for(const role of ['presentation','memory'])this.data.routes[role].prompt??='';
    this.data.image||={baseUrl:'',model:''};
    this.data.routes.presentation.maxOutputTokens??=Limits.DEFAULT_PLAN_TOKENS;
    this.data.routes.presentation.timeoutMs??=Limits.DEFAULT_PLAN_TIMEOUT;
    // An interrupted external action is not safe to retry automatically.
    for(const job of Object.values(this.data.occurrences)){if(job.generation==='running')job.generation='failed';if(job.delivery==='sending')job.delivery='uncertain';}
    for(const job of Object.values(this.data.occurrences))for(const channel of Object.values(job.channels||{}))if(channel.status==='sending')channel.status='uncertain';
    for(const job of this.data.outbox)if(job.status==='sending')job.status='uncertain';
    for(const job of this.data.qqInbox){if(job.status==='generating'){job.status='failed';job.error='上次生成被中断，请重新发送消息';}if(job.status!=='pending')job.media=[];}
    this.data.proactiveConfig=Proactive.config(this.data.proactiveConfig||Proactive.legacy(this.data.qq));this.data.proactive=Proactive.state(this.data.proactive);
    const proactiveTask=this.data.proactive.task;if(proactiveTask&&['generating','sending','queued'].includes(proactiveTask.status)){proactiveTask.status=proactiveTask.status==='generating'?'failed':'uncertain';this.data.proactive.lastResult='上次任务已中断，不自动重发';for(const row of this.data.outbox)if(row.kind==='proactive'&&row.id===proactiveTask.id&&['pending','sending'].includes(row.status))row.status='uncertain';}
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
    this.data=next;this.error='';this.revision++;this.searchIndex.sync(next.memories);return result;
  }
  retrieve(query){return this.searchIndex.search(query);}
  explain(query){return this.searchIndex.explain(query);}
}
function putMemory(data,input,now=Date.now()){
  const text=String(input.text||'').trim();if(!text||text.length>600)throw new Error('记忆须为 1–600 字');
  const fingerprint=hash(text),facts=Concepts.describe(text);
  if(data.forgotten.includes(fingerprint)||facts.keys.some(k=>data.forgotten.includes(hash('fact:'+k))))return null;
  const existing=data.memories.find(m=>m.fingerprint===fingerprint||facts.keys.length&&Concepts.describe(m.text).keys.join('|')===facts.keys.join('|'));
  if(existing){existing.mentions++;existing.updated=now;existing.pinned||=input.pinned===true;existing.sources=[...new Set([...existing.sources,...(input.sources||[]).filter(s=>typeof s==='string')])].slice(-12);return existing;}
  const memory={id:crypto.randomUUID(),fingerprint,text,topics:Array.isArray(input.topics)?input.topics.filter(t=>typeof t==='string').slice(0,8).map(t=>t.slice(0,40)):[],importance:Math.max(0,Math.min(100,Number(input.importance)||50)),sources:(input.sources||[]).filter(t=>typeof t==='string').slice(0,12),pinned:input.pinned===true,created:now,updated:now,mentions:0};
  data.memories.push(memory);
  while(data.memories.length>1000||Buffer.byteLength(JSON.stringify(data.memories))>4*1024*1024){
    const removable=data.memories.filter(m=>!m.pinned&&!data.events.some(e=>e.enabled&&e.memoryId===m.id));
    const weight=m=>m.importance+Math.min(20,m.mentions*2)+Math.max(0,20-(now-m.updated)/86400000);
    removable.sort((a,b)=>weight(a)-weight(b)||a.updated-b.updated);const victim=removable[0];if(!victim||victim.id===memory.id)throw new Error('记忆容量已满且没有更低权重的可淘汰项，请清理或取消置顶');data.memories=data.memories.filter(m=>m.id!==victim.id);
  }return memory;
}
function forget(data,id){const m=data.memories.find(m=>m.id===id);if(!m)throw new Error('记忆不存在');const marks=[m.fingerprint,...Concepts.describe(m.text).keys.map(k=>hash('fact:'+k))];if(data.forgotten.length+marks.length>10000)throw new Error('遗忘标记已满，请先导出并整理资料');data.forgotten=[...new Set([...data.forgotten,...marks])];data.memories=data.memories.filter(m=>m.id!==id);data.pending=[];return true;}
module.exports={Store,defaults,validate,hash,retrieve,putMemory,forget,clone};

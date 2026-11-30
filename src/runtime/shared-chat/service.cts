// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const crypto=require('node:crypto');
const Context=require('./context.cjs'),Expression=require('./expression-plan.cjs');
const {Desktop}=require('./desktop.cjs');
const Backdrops=require('../scenario-backdrops.cjs');
const {scenarioLayout,scenarioCapacity}=require('../scenario-stage/layout.cjs');
const StageFaces=require('./stage-faces.cjs');
function bounded(task,signal,ms,message){return new Promise((resolve,reject)=>{let done=false;const finish=(fn,value)=>{if(done)return;done=true;clearTimeout(timer);signal.removeEventListener('abort',abort);fn(value);};const abort=()=>finish(reject,Error('共同聊天已取消')),timer=setTimeout(()=>finish(reject,Error(message)),ms);signal.addEventListener('abort',abort,{once:true});if(signal.aborted)return abort();Promise.resolve().then(task).then(v=>finish(resolve,v),e=>finish(reject,e));});}
class Service{
 constructor({now=Date.now,idle=()=>0,presentWindow=async()=>{},changed=()=>{},generate=Context.generateRound,randomInt=crypto.randomInt,...deps}){
  Object.assign(this,deps,{now,idle,presentWindow,changed,generate});this.desktop=new Desktop(this.world);this.active=null;this.summaryTask=null;this.started=now();this.lastInput=now();this.lastUsed=new Map();this.eligibleSince=new Map();this.unsaved=new Map();this.error='';this.closed=false;this.suspended=false;
  this.randomInt=randomInt;
 }
 notify(){this.changed();}
 status(){
  this.observeEligibility();
  const cfg=this.store.data.settings,now=this.now();if(!cfg.autonomous)return {code:'off',message:'自动闲聊已关闭'};
  if(this.suspended||this.world.suspended)return {code:'suspended',message:'锁屏或挂起期间等待，不补发'};
  if(this.active||this.summaryTask||this.confirming)return {code:'occupied',message:'等待当前聊天或记忆操作结束'};
  if(this.store.fatal||this.unsaved.size||this.store.data.sessions.length>=100)return {code:'storage',message:'请先处理共同记录保存或清理已满记录'};
  try{this.provider('chat');Context.route(this.settings,'chat');}catch(e){return {code:'model',message:e.message};}
  const interval=cfg.intervalMinutes*60000,attempts=cfg.attempts.filter(t=>now-t<3600000),cap=Math.ceil(60/cfg.intervalMinutes),nextAt=Math.max(this.started+interval,cfg.lastAttempt+interval,attempts.length>=cap?attempts.at(-cap)+3600000:0);
  if(now<nextAt)return {code:'interval',nextAt,message:'等待间隔结束，随后由桌宠自动聊几句'};
  if(this.idle()<60||now-this.lastInput<60000)return {code:'idle',message:'等待电脑和角色空闲至少60秒'};
  if(this.pair().length<2)return {code:'roles',message:'等待同屏至少两位可见、空闲且未排除的运行桌宠'};
  return {code:'ready',message:'已就绪，将自动在原桌宠气泡中触发'};
 }
 provider(purpose){const capability={chat:['character.dialogue','dialogue'],presentation:['character.presentation','presentation'],memory:['character.memory','memory']}[purpose],p=this.plugins.get(...capability);if(!p)throw Error(({chat:'角色对话',presentation:'角色表现',memory:'记忆'}[purpose])+'插件已停用');return p;}
 observeEligibility(){const rows=this.directory.rows('desktop',this.active?.id),present=new Set();for(const r of rows){present.add(r.characterId);const key=(r.instanceId||r.characterId)+'|'+(r.generation||'');if(!r.eligible){this.eligibleSince.delete(r.characterId);continue;}if(this.eligibleSince.get(r.characterId)?.key!==key)this.eligibleSince.set(r.characterId,{key,since:this.now()});}for(const id of this.eligibleSince.keys())if(!present.has(id))this.eligibleSince.delete(id);}
 pair(size=2){this.observeEligibility();const excluded=this.store.data.settings.excluded,groups=new Map(),rows=this.directory.rows('desktop').filter(r=>r.eligible&&!excluded.includes(r.characterId)&&this.now()-(this.eligibleSince.get(r.characterId)?.since??this.now())>=60000).sort((a,b)=>(this.lastUsed.get(a.characterId)||0)-(this.lastUsed.get(b.characterId)||0)||a.characterId.localeCompare(b.characterId));for(const r of rows){const group=groups.get(r.displayId)||[];group.push(r);groups.set(r.displayId,group);}return [...groups.values()].filter(g=>g.length>=2).sort((a,b)=>((this.lastUsed.get(a[0].characterId)||0)+(this.lastUsed.get(a[1].characterId)||0))-((this.lastUsed.get(b[0].characterId)||0)+(this.lastUsed.get(b[1].characterId)||0)))[0]?.slice(0,size)||[];}
 settingsChange(input){
  this.observeEligibility();
  this.store.change(v=>{const s=v.settings;for(const k of ['autonomous','intervalMinutes','sidebarFontSize','sidebarCollapsed'])if(Object.hasOwn(input,k))s[k]=input[k];if(input.excluded!==undefined)s.excluded=input.excluded;if(input.selected!==undefined){if(this.active)throw Error('请先停止聊天再修改参与者');s.selected=input.selected;}if(input.autonomous===true&&!this.store.data.settings.autonomous||input.intervalMinutes!==undefined&&input.intervalMinutes!==this.store.data.settings.intervalMinutes)s.lastAttempt=this.now();});
  if(this.active?.row.autonomous&&(!this.store.data.settings.autonomous||this.active.row.participants.some(p=>this.store.data.settings.excluded.includes(p.characterId))))this.stop('自动闲聊已关闭或参与角色被排除');this.notify();return {ok:true};
 }
 async start({surface='window',ids,byInstance=false,topic='今天一起休息一下',autonomous=false,backdropId,scene}){
  this.store.check();if(this.closed||this.suspended||this.world.suspended)throw Error('共同聊天暂不可用');if(this.active||this.summaryTask||this.confirming)throw Error('已有共同聊天或记忆操作，请稍候');if(this.unsaved.size)throw Error('请先重试保存内存记录');if(this.store.data.sessions.length>=100)throw Error('已保存100场，请先备份并清理');
  if(typeof topic!=='string'||!topic.trim()||topic.length>(scene?1000:500))throw Error(`话题须为1–${scene?1000:500}字`);
  let limit=4;
  if(backdropId!==undefined){
   if(surface!=='window'||autonomous||!Array.isArray(ids)||ids.length<2)throw Error('多人情景聊天须手动选择至少两位角色');
   limit=scenarioCapacity(backdropId,ids);
   if(ids.length>limit)throw Error(scenarioLayout(backdropId)&&limit===3?'四或五位同场时，请选择雨天休息室有固定站位的角色':`多人情景聊天须选择2–${limit}位角色`);
  }
  const backdrop=scene|| (backdropId===undefined?null:Backdrops.get(backdropId,ids));
  const provider=this.provider('chat');Context.route(this.settings,'chat');const participants=this.directory.bind(surface,ids,{byInstance,limit:scene?8:limit,minimum:scene?1:2});
  const id=crypto.randomUUID(),now=this.now(),controller=new AbortController(),row={id,surface,autonomous,participants,topic:topic.trim(),started:now,ended:null,status:'active',reason:'',lines:[],candidates:[],...(scene?{scenarioTravel:true}:{})};
  const s={id,row,controller,provider,stage:backdrop?'waiting':'preparing',deadline:now+(autonomous?180000:600000),queue:[],live:null,worldSession:null,backdrop,
   scenarioSpoken:backdrop&&participants.length>3?new Set():null,...(scene?{cast:participants,audience:new Map()}:null)};
  if(surface==='desktop')this.reserveDesktop(s);
  this.active=s;try{this.store.record(row);}catch(e){this.finish(s,'failed',e.message);throw e;}
  for(const p of participants)this.lastUsed.set(p.characterId,now);
  this.notify();if(!backdrop)s.task=this.run(s).catch(e=>{if(this.active===s)this.finish(s,'failed',e.message);});return {ok:true,sessionId:id};
 }
 isLive(s){return this.active===s&&!s.controller.signal.aborted&&!this.closed;}
 cast(s){return s.cast||s.row.participants;}
 remember(s,line){s.audience?.set(line.id,new Set(this.cast(s).map(role=>role.characterId)));s.row.lines.push(line);}
 moveScenario(s,participants,backdrop){
  if(!this.isLive(s)||!s.audience||s.batch||s.stage!=='waiting')throw Error('请先结束本轮对白，或停止接话');
  this.check(s);
  if(!this.directory.valid(participants,'window',s.id))throw Error('下一幕角色状态或档案已经改变');
  const all=new Map(s.row.participants.map(role=>[role.characterId,role]));
  for(const role of participants){const previous=all.get(role.characterId);if(previous&&(previous.version!==role.version||previous.profileId!==role.profileId))throw Error('场内不可更换同一角色的版本或档案');all.set(role.characterId,role);}
  if(s.row.lines.length>=80)throw Error('达到本场聊天记录上限');
  const line={id:crypto.randomUUID(),kind:'user',speaker:'scene',name:'换场',text:`来到${backdrop.name}。现在在场：${participants.map(role=>role.name).join('、')}。`,time:this.now()};
  const row={...s.row,participants:[...all.values()],lines:[...s.row.lines,line]};
  this.store.record(row);
  s.row=row;s.cast=participants;s.backdrop=backdrop;s.failure=null;s.sceneAction=null;s.scenarioSpoken=participants.length>3?new Set():null;
  s.audience.set(line.id,new Set(participants.map(role=>role.characterId)));this.notify();
 }
 async request(s,role,run,signal=s.controller.signal){
  const owner=role.instanceId||'shared-chat:'+role.profileId;
  const requestSignal=AbortSignal.any([signal,AbortSignal.timeout(30000)]);
  return bounded(()=>this.budget.scope(owner,requestSignal,()=>run(requestSignal),s.row.autonomous?0:1),signal,30000,'模型生成超时');
 }
 reserveDesktop(s){
  const lease=new AbortController();
  s.worldSession=this.desktop.reserve({...s.row,deadline:s.deadline},AbortSignal.any([lease.signal,s.controller.signal]));s.lease=lease;
 }
 releaseDesktop(s){s.lease?.abort();s.lease=null;s.worldSession=null;}
 order(cast,count,target){
  const pool=cast.filter(role=>role!==target),order=target?[target]:[];
  while(order.length<count)order.push(pool.splice(this.randomInt(pool.length),1)[0]);
  return order;
 }
 scenarioOrder(s,count,target){
  const cast=this.cast(s),spoken=s.scenarioSpoken;
  if(!spoken)return this.order(cast,count,target);
  const order=target?[target]:[];
  while(order.length<count){
   const remaining=cast.filter(role=>!order.includes(role)),fresh=remaining.filter(role=>!spoken.has(role.characterId));
   const pool=fresh.length?fresh:remaining;
   order.push(pool[this.randomInt(pool.length)]);
  }
  return order;
 }
 async run(s,retry){
  const signal=s.controller.signal;if(s.worldSession)await this.desktop.prepare(s.worldSession,signal);
  const limit=s.row.autonomous?4:8;
  while(s.row.lines.filter(line=>line.kind==='assistant').length<limit){
   if(!this.isLive(s))return;this.check(s);
   if(!retry){
    for(const text of s.queue.splice(0))s.row.lines.push({id:crypto.randomUUID(),kind:'user',speaker:'user',name:'你',text,time:this.now()});
    if(s.row.lines.length)this.save(s.row);
   }
   const cast=s.row.participants,count=Math.min(cast.length,limit-s.row.lines.filter(line=>line.kind==='assistant').length);
   if(!await this.round(s,retry?.order||this.order(cast,count),signal))return;
   if(retry&&s.row.lines.filter(line=>line.kind==='assistant').length<limit){this.releaseDesktop(s);s.stage='waiting';this.notify();return;}
  }
  if(this.isLive(s))this.finish(s,'completed','达到本场发言上限');
 }
 async round(s,order,signal,{follow=false}={}){
  s.stage='generating';s.batchStep=0;s.turn=s.row.lines.filter(line=>line.kind==='assistant').length;this.notify();
  const prepared=Context.buildRound({settings:this.settings,library:this.library,root:this.root,order,participants:this.cast(s),session:s.row,backdrop:s.backdrop,audience:s.audience});
  let turns;
  try{turns=await this.request(s,order[0],requestSignal=>this.generate(prepared,requestSignal),signal);}
  catch(error){
   if(!this.isLive(s)||signal.aborted)return false;
   this.check(s);
   if(s.row.autonomous)throw error;
   this.releaseDesktop(s);s.failure={order:follow&&!s.following?order.slice(0,1):order,message:error.message};s.stage='waiting';this.notify();return false;
  }
  if(!this.isLive(s)||signal.aborted)return false;
  const beats=order.map((role,index)=>({id:crypto.randomUUID(),speaker:role.characterId,text:turns[index].text||`（${turns[index].action}）`}));
  let faces;
  if(s.stageActors){
   const cast=StageFaces.castOptions(s.stageActors),fallback=StageFaces.localFaces(beats,cast);
   faces=fallback;
   try{
    const provider=this.provider('presentation'),config=Context.route(this.settings,'presentation');
    if(config.provider==='chat'){
     const faceSignal=AbortSignal.any([signal,AbortSignal.timeout(2500)]);
     const planned=await bounded(()=>this.request(s,order[0],requestSignal=>StageFaces.requestFaces(config,beats,cast,s.backdrop?.conditions,requestSignal,fallback),faceSignal),faceSignal,2500,'表情规划超时');
     if(this.provider('presentation')===provider)faces=planned;
    }
   }catch{}
  }
  for(let index=0;index<order.length;index++){
   if(!this.isLive(s)||signal.aborted)return false;
   if(index>0&&follow&&!s.following)break;
   this.check(s);s.batchStep=index;s.turn=s.row.lines.filter(line=>line.kind==='assistant').length;
   await this.present(s,order[index],turns[index],prepared.capabilities[index],signal,beats[index].id,faces?.[index]);
  }
  return this.isLive(s)&&!signal.aborted;
 }
 async present(s,role,result,capabilities,signal,id,faces){
   const text=[result.action?`（${result.action}）`:'',result.text].filter(Boolean).join(' ');
   const expressionStatus=s.worldSession&&result.text?'本地表情':'';
   const segments=expressionStatus?Expression.local({name:role.name,capabilities},text):[];
   const line={id,kind:'assistant',speaker:role.characterId,name:role.name,text,time:this.now()};
   const outfit=s.batchStep===0&&s.sceneAction?.actor===role.characterId?s.sceneAction.outfit:null;
   s.stage='presenting';s.live={...line,expressionStatus,...(faces?{motion:result.motion,faces}:null),...(outfit?{actorEvents:[{start:0,actor:role.characterId,outfit}]}:null),...(s.backdrop&&result.text?{speech:result.text,toPlayer:!!s.toPlayer&&s.batchStep===0}:null)};this.notify();
   if(s.worldSession)await bounded(()=>this.desktop.present(s.worldSession,line,{signal,segments,action:capabilities.actions.includes(result.motion)?result.motion:'none'}),signal,require('../platform/world-speech-timing.cjs').receiptTimeout(line.text)+2000,'桌宠气泡展示超时');
   else await bounded(()=>this.presentWindow(line,signal),signal,20000,'聊天窗口展示超时');
   if(!this.isLive(s)||signal.aborted)return;this.check(s);this.remember(s,line);s.live=null;this.save(s.row);
   if(s.scenarioSpoken){s.scenarioSpoken.add(role.characterId);if(s.scenarioSpoken.size===this.cast(s).length)s.scenarioSpoken.clear();}
   this.notify();
 }
 scenarioTurn({text='',action='',target='',follow=false}={},nudge=false,sceneAction=null){
  const s=this.active;
  if(!s?.backdrop)throw Error('请先进入多人情景聊天');
  if(s.travelPending)throw Error('正在加载新取景');
  this.check(s);
  if(nudge&&s.batch)throw Error('请等待当前接话结束');
  if([text,action].some(value=>typeof value!=='string'||value.length>500)||typeof target!=='string'||typeof follow!=='boolean')throw Error('台词和动作各限500字');
  const cast=this.cast(s);
  const addressed=target?cast.findIndex(role=>role.characterId===target):-1;
  if(target&&addressed<0)throw Error('点名角色不在本场');
  if(!nudge&&!text.trim()&&!action.trim())throw Error('请输入台词或动作');
  s.toPlayer=!nudge;s.sceneAction=sceneAction;
  const count=nudge||follow?Math.min(cast.length,scenarioLayout(s.backdrop.id)?.beatsPerRound??3):1;
  if(s.row.lines.length+(nudge?0:1)+count>80){this.finish(s,'completed','达到本场聊天记录上限');return {ok:true};}
  s.batch?.abort();s.live=null;s.failure=null;
  if(!nudge){
   const prefix=addressed<0?'':`@${cast[addressed].name} `;
   const body=[text.trim(),action.trim()&&`（动作：${action.trim()}）`].filter(Boolean).join('\n');
   this.remember(s,{id:crypto.randomUUID(),kind:'user',speaker:'user',name:'你',text:prefix+body,time:this.now()});
   try{this.save(s.row);}catch(error){this.finish(s,'failed',error.message);throw error;}
  }
  return this.startScenarioRound(s,this.scenarioOrder(s,count,cast[addressed]),!nudge&&follow);
 }
 startScenarioRound(s,order,follow=false){
  const batch=new AbortController(),signal=AbortSignal.any([batch.signal,s.controller.signal]);s.batch=batch;s.following=follow;
  s.task=this.round(s,order,signal,{follow}).catch(error=>{if(!signal.aborted&&this.isLive(s))this.finish(s,'failed',error.message);}).finally(()=>{
   if(!this.isLive(s)||s.batch!==batch)return;
   s.batch=null;s.stage='waiting';this.notify();
  });
  return {ok:true};
 }
 retryRound(){
  const s=this.active;
  if(!s?.failure||s.batch||s.travelPending||s.stage!=='waiting')throw Error('没有可重试的回复');
  this.check(s);
  const retry=s.failure;
  if(s.row.surface==='desktop')this.reserveDesktop(s);
  s.failure=null;
  if(s.backdrop)return this.startScenarioRound(s,retry.order);
  s.stage='preparing';this.notify();s.task=this.run(s,retry).catch(error=>this.finish(s,'failed',error.message));return {ok:true};
 }
 stopScenarioTurn(followOnly=false){
  const s=this.active;if(!s?.backdrop)throw Error('没有多人情景聊天');
  if(followOnly){
   if(!s.batch||!s.following)return {ok:true};
   s.following=false;
   if(s.batchStep===0)return {ok:true};
  }
  s.batch?.abort();s.batch=null;s.live=null;s.stage='waiting';this.notify();return {ok:true};
 }
 check(s){if(this.now()>=s.deadline)throw Error('共同聊天达到时限');if(this.plugins.get('character.dialogue','dialogue')!==s.provider)throw Error('对话插件已停用或重新加载');Context.route(this.settings,'chat');if(!this.directory.valid(this.cast(s),s.row.surface,s.id))throw Error('参与角色状态或档案已经改变');if(s.worldSession&&(!this.world.sessions.has(s.id)||s.worldSession.controller.signal.aborted))throw Error('桌面互动已经中断');}
 save(row){try{this.store.record(row);this.unsaved.delete(row.id);}catch(e){this.unsaved.set(row.id,structuredClone(row));this.error=e.message;throw e;}}
 finish(s,status,reason){if(this.active!==s)return;this.active=null;s.controller.abort();s.live=null;s.row.status=status;s.row.reason=reason;s.row.ended=this.now();s.row.queuedDropped=s.queue.length;try{this.save(s.row);}catch{}this.notify();}
 stop(reason='用户停止'){if(this.active)this.finish(this.active,'cancelled',reason);return {ok:true};}
 insert(text){const s=this.active;if(!s)throw Error('当前没有共同聊天');if(typeof text!=='string'||!text.trim()||text.length>500||s.queue.length>=3)throw Error('插话须为1–500字，最多等待3条');if(s.stage==='waiting'&&s.row.surface==='desktop')this.reserveDesktop(s);s.queue.push(text.trim());if(s.stage==='waiting'){s.failure=null;s.stage='preparing';s.task=this.run(s).catch(error=>this.finish(s,'failed',error.message));}this.notify();return {ok:true};}
 noteInput(){this.lastInput=this.now();if(this.active?.row.autonomous)this.stop('用户开始操作');}
 pulse(){
  if(this.closed)return;
  if(this.summaryTask){try{if(this.plugins.get('character.memory','memory')!==this.summaryTask.provider)throw Error('记忆插件已停用');Context.route(this.settings,'memory');}catch{this.summaryTask.controller.abort();}}
  if(this.active){try{if(this.active.stage!=='waiting'||this.active.row.surface!=='desktop')this.check(this.active);else if(this.now()>=this.active.deadline)throw Error('共同聊天达到时限');if(this.active.row.autonomous&&this.idle()<60)this.noteInput();}catch(e){this.stop(e.message);}}
  const state=this.status();if(state.code==='ready'){
   const ids=this.pair(3).map(p=>p.characterId),now=this.now();
   try{this.store.change(v=>{v.settings.lastAttempt=now;v.settings.attempts=v.settings.attempts.filter(t=>now-t<3600000).concat(now);});this.start({surface:'desktop',ids,topic:'空闲时互相问候，自然聊聊今天的日常。',autonomous:true}).catch(e=>{this.error=e.message;this.notify();});}catch(e){this.error=e.message;}
  }
  const signature=JSON.stringify(this.status());if(signature!==this.statusSignature){this.statusSignature=signature;this.notify();}
 }
 async summary(id){if(this.active||this.summaryTask||this.confirming)throw Error('请先结束当前聊天或记忆操作');const row=this.store.session(id);if(row.scenarioTravel)throw Error('换场记录只保留本场历史，不整理成共享长期记忆');if(row.status==='active'||!row.lines.some(l=>l.kind==='assistant'))throw Error('没有可整理的已完成对白');if(row.candidates.length)return {items:row.candidates};const provider=this.provider('memory');Context.route(this.settings,'memory');const controller=new AbortController();this.summaryTask={id,controller,provider};this.notify();
  try{const items=await bounded(()=>this.budget.scope('shared-chat-summary',controller.signal,()=>Context.summarize({settings:this.settings,session:row,signal:controller.signal}),1),controller.signal,30000,'摘要生成超时，没有写入记忆');if(controller.signal.aborted||this.plugins.get('character.memory','memory')!==provider)throw Error('摘要已取消');row.candidates=items.map(text=>({id:crypto.randomUUID(),text}));this.store.record(row);return {items:row.candidates};}finally{this.summaryTask=null;this.notify();}}
 async confirm(input){if(this.active||this.summaryTask||this.confirming)throw Error('请等待当前聊天或记忆操作结束');if(this.store.data.sessions.find(row=>row.id===input.sessionId)?.scenarioTravel)throw Error('换场记录不写入共享长期记忆');this.confirming=true;try{return await this.memory.confirm(input);}finally{this.confirming=false;this.notify();}}
 retrySave(){for(const row of this.unsaved.values())this.store.record(row);this.unsaved.clear();this.error='';this.notify();return {ok:true};}
 pause(){this.suspended=true;this.stop('系统锁屏或挂起');this.summaryTask?.controller.abort();this.notify();}
 resume(){this.suspended=false;this.lastInput=this.now();this.notify();}
 close(){this.closed=true;this.stop('平台退出');this.summaryTask?.controller.abort();}
 view(){return {active:this.active?{...structuredClone(this.active.row),stage:this.active.stage,turn:this.active.turn||0,live:structuredClone(this.active.live),queued:this.active.queue.length}:null,autonomy:this.status(),settings:structuredClone(this.store.data.settings),sessions:structuredClone(this.store.data.sessions),receipts:structuredClone(this.store.data.receipts),summary:this.summaryTask?.id||null,unsaved:this.unsaved.size,error:this.store.fatal||this.error};}
}
module.exports={Service,bounded};

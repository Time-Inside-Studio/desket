// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const crypto=require('node:crypto');
const Context=require('./context.cjs'),Expression=require('./expression-plan.cjs');
const {Desktop}=require('./desktop.cjs');
const {groupWindow,groupLimits}=require('../platform/group-dialogue.cjs');
const {collectDelay,replyDelay,replySpeed}=require('../im-chat.cjs');
const {setTimeout:wait}=require('node:timers/promises');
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
  if(this.runtimeServices?.quiet())return {code:'quiet',message:'桌面免打扰已开启'};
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
 async start({surface='window',ids,byInstance=false,topic='今天一起休息一下',autonomous=false,backdropId,backdropCatalog}){
  this.store.check();if(this.closed||this.suspended||this.world.suspended)throw Error('共同聊天暂不可用');if(this.active||this.summaryTask||this.confirming)throw Error('已有共同聊天或记忆操作，请稍候');if(this.unsaved.size)throw Error('请先重试保存内存记录');if(this.store.data.sessions.length>=100)throw Error('已保存100场，请先备份并清理');
  if(typeof topic!=='string'||topic.length>500||(!topic.trim()&&(surface!=='window'||backdropId!==undefined)))throw Error('话题须为1–500字');
  let backdrop=null;
  let limit=4;
  if(backdropId!==undefined){
   if(surface!=='window'||autonomous||!Array.isArray(ids)||ids.length<2)throw Error('多人情景聊天须手动选择至少两位角色');
   backdrop=backdropCatalog?.get(backdropId);
   if(!backdrop?.collectionId)throw Error('请选择已启用集合包中的场景');
   const seats=backdrop.layout?.seats;
   if(seats&&!ids.every(id=>seats.some(seat=>seat.characterId===id)))throw Error('请选择此场景设有站位的角色');
   if(backdrop.script?.some(step=>!ids.includes(step.speaker)))throw Error('请选择剧本中的全部发言角色');
   limit=seats?.length??3;
   if(ids.length>limit)throw Error(`多人情景聊天须选择2–${limit}位角色`);
  }
  const provider=backdrop?.script?null:this.provider('chat');
  if(!backdrop?.script)Context.route(this.settings,'chat');
  const participants=this.directory.bind(surface,ids,{byInstance,limit});
  const im=surface==='window'&&!backdrop&&!autonomous;
  const id=crypto.randomUUID(),now=this.now(),controller=new AbortController(),row={id,surface,autonomous,participants,topic:topic.trim()||participants.map(p=>p.name).join('、').slice(0,500),started:now,ended:null,status:'active',reason:'',lines:[],candidates:[],...(backdrop?{collectionScene:backdrop.id}:{})};
  const s={id,row,controller,provider,stage:backdrop?'waiting':'preparing',deadline:now+(autonomous?180000:600000),queue:[],live:null,worldSession:null,backdrop,
   scenarioSpoken:backdrop&&participants.length>3?new Set():null, scriptIndex:0};
  if(im&&!topic.trim()){
   this.store.record({...row,status:'completed',ended:now});this.notify();return {ok:true,sessionId:id};
  }
  if(surface==='desktop')this.reserveDesktop(s);
  this.active=s;try{this.store.record(row);}catch(e){this.finish(s,'failed',e.message);throw e;}
  for(const p of participants)this.lastUsed.set(p.characterId,now);
  this.notify();if(im)this.scheduleGroup(s);else if(!backdrop)s.task=this.run(s).catch(e=>{if(this.active===s)this.finish(s,'failed',e.message);});return {ok:true,sessionId:id};
 }
 isLive(s){return this.active===s&&!s.controller.signal.aborted&&!this.closed;}
 cast(s){return s.row.participants;}
 remember(s,line){s.row.lines.push(line);}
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
 // Text groups persist even when nobody is typing. Only this burst owns a model request.
 scheduleGroup(s){
  s.burst?.abort();
  const burst=s.burst=new AbortController();
  const signal=AbortSignal.any([burst.signal,s.controller.signal]);
  s.failure=null;s.stage='preparing';s.typing='';s.deadline=this.now()+600000;
  const active=()=>this.isLive(s)&&!signal.aborted&&s.burst===burst;
  const run=async()=>{
   const speed=replySpeed(this.settings.core?.().data.replySpeeds?.group);
   await wait(collectDelay(speed),undefined,{signal});
   while(active()&&groupWindow(s.row).remaining){
    this.check(s);s.stage='generating';s.typing='';this.notify();
    const order=this.cast(s);
    const prepared=Context.buildRound({settings:this.settings,library:this.library,order,participants:order,session:s.row,im:true,unsent:s.unsent});
    const plan=await this.request(s,order[0],token=>this.generate(prepared,token),signal);
    if(!active())return;
    s.unsent=plan.beats.map(({speaker,text})=>({speaker,text}));
    for(const beat of plan.beats){
     if(!active())return;
     s.typing=beat.name;s.stage='presenting';this.notify();
     await wait(replyDelay(beat.delayMs,speed,beat.text,beat===plan.beats[0]),undefined,{signal});
     if(!active())return;
     this.check(s);
     const line={id:crypto.randomUUID(),kind:'assistant',name:beat.name,speaker:beat.speaker,text:beat.text,time:this.now(),mode:beat.mode};
     this.remember(s,line);s.unsent.shift();s.typing='';this.save(s.row);this.notify();
    }
    if(!plan.continue||!plan.beats.length)break;
    if(plan.followUpMs && speed!=='fast'){s.stage='waiting';this.notify();await wait(plan.followUpMs,undefined,{signal});}
   }
   if(active())this.finish(s,'completed','');
  };
  s.task=run().catch(error=>{
   if(!active())return;
   s.stage='waiting';s.typing='';s.failure={order:this.cast(s),message:error.message};this.notify();
  });
  this.notify();return {ok:true,sessionId:s.id};
 }
 sendGroup(id,text,retry=false){
  const s=this.active;
  if(s&&(!s.burst||s.id!==id)||this.closed||this.suspended||this.summaryTask||this.confirming)throw Error('请先完成当前操作');
  if(!retry&&(typeof text!=='string'||!text.trim()||text.length>groupLimits.message))throw Error('请发送 1–500 字的消息');
  const previous=s?.row||this.store.session(id);
  if(previous.surface!=='window'||previous.collectionScene||previous.scenarioTravel||previous.autonomous)throw Error('请打开文字群聊');
  if(previous.lines.length>=groupLimits.history)throw Error('群聊记录已满，请新建群聊');
  const participants=s?this.cast(s):this.directory.bind('window',previous.participants.map(p=>p.characterId));
  if(participants.some((p,i)=>p.profileId!==previous.participants[i].profileId||p.version!==previous.participants[i].version))throw Error('请核对群聊成员的版本和档案');
  if(retry&&(s||!['failed','interrupted','cancelled'].includes(previous.status)))throw Error('群聊已更新');
  const row={...previous,participants,lines:retry?previous.lines:[...previous.lines,{id:crypto.randomUUID(),kind:'user',name:'你',speaker:'user',text:text.trim(),time:this.now()}],
   candidates:[],status:'active',ended:null,reason:''};
  const next=s||{id,controller:new AbortController(),provider:this.provider('chat'),queue:[],live:null};
  this.store.record(row);next.row=row;this.active=next;
  return this.scheduleGroup(next);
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
  const prepared=Context.buildRound({settings:this.settings,library:this.library,order,participants:this.cast(s),session:s.row,backdrop:s.backdrop,stageMarks:s.stageMarks});
  let turns;
  try{turns=await this.request(s,order[0],requestSignal=>this.generate(prepared,requestSignal),signal);}
  catch(error){
   if(!this.isLive(s)||signal.aborted)return false;
   this.check(s);
   if(s.row.autonomous)throw error;
   this.releaseDesktop(s);s.failure={order:follow&&!s.following?order.slice(0,1):order,message:error.message};s.stage='waiting';this.notify();return false;
  }
  if(!this.isLive(s)||signal.aborted)return false;
  const remaining=s.backdrop?Math.min(order.length,80-s.row.lines.length):(s.row.autonomous?4:8)-s.turn;
  turns=turns.slice(0,remaining);
  if(!turns.length)throw Error('本轮缺少发言');
  const beats=turns.map((turn,index)=>({id:crypto.randomUUID(),speaker:turn.speaker||order[index]?.characterId,text:turn.text||('（'+turn.action+'）')}));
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
  for(let index=0;index<turns.length;index++){
   if(!this.isLive(s)||signal.aborted)return false;
   if(index>0&&follow&&!s.following)break;
   this.check(s);s.batchStep=index;s.turn=s.row.lines.filter(line=>line.kind==='assistant').length;
   const speaker=order.findIndex(role=>role.characterId===beats[index].speaker);
   if(speaker<0)throw Error('本轮发言人无效');
   const delayMs=(turns[index].pauseMs||0)+(turns[index].typingMs||0);
   if(delayMs){
    await require('node:timers/promises').setTimeout(delayMs,undefined,{signal});
    if(!this.isLive(s)||signal.aborted)return false;
    if(index>0&&follow&&!s.following)break;
    this.check(s);
   }
   await this.present(s,order[speaker],turns[index],prepared.capabilities[speaker],signal,beats[index].id,faces?.[index]);
  }
  return this.isLive(s)&&!signal.aborted;
 }
 async present(s,role,result,capabilities,signal,id,faces){
   const text=[result.action?`（${result.action}）`:'',result.text].filter(Boolean).join(' ');
   const expressionStatus=s.worldSession&&result.text?'本地表情':'';
   const segments=expressionStatus?Expression.local({name:role.name,capabilities},text):[];
   const line={id,kind:'assistant',speaker:role.characterId,name:role.name,text,time:this.now(),
    ...(result.usage ? {usage:result.usage} : {})};
   const outfit=s.batchStep===0&&s.sceneAction?.actor===role.characterId?s.sceneAction.outfit:null;
   const stageMark=s.stageMarks?.(role.characterId).includes(result.stageMark)?result.stageMark:undefined;
   s.stage='presenting';s.live={...line,expressionStatus,...(faces?{motion:result.motion,faces}:null),...(outfit?{actorEvents:[{start:0,actor:role.characterId,outfit}]}:null),...(s.backdrop&&result.text?{speech:result.text,toPlayer:!!s.toPlayer&&s.batchStep===0}:null),...(s.backdrop?.script?{cue:{motion:result.motion,emotion:result.emotion,camera:result.camera,stance:result.stance,voice:result.voice}}:null),...(stageMark?{stageMark}:null)};this.notify();
   if(s.worldSession)await bounded(()=>this.desktop.present(s.worldSession,line,{signal,segments,action:capabilities.actions.includes(result.motion)?result.motion:'none'}),signal,require('../platform/world-speech-timing.cjs').receiptTimeout(line.text)+2000,'桌宠气泡展示超时');
   else await bounded(()=>this.presentWindow(line,signal),signal,result.voice?120000:20000,'聊天窗口展示超时');
   if(!this.isLive(s)||signal.aborted)return;this.check(s);this.remember(s,line);s.live=null;this.save(s.row);
   if(s.scenarioSpoken){s.scenarioSpoken.add(role.characterId);if(s.scenarioSpoken.size===this.cast(s).length)s.scenarioSpoken.clear();}
   this.notify();
 }
 scenarioTurn({text='',action='',target='',follow=false}={},nudge=false,sceneAction=null){
  const s=this.active;
  if(!s?.backdrop)throw Error('请先进入多人情景聊天');
  this.check(s);
  if(s.backdrop.script){
   if(!nudge || s.batch)throw Error('请通过舞台继续按钮推进剧本');
   return this.playScript(s,true);
  }
  if(nudge&&s.batch)throw Error('请等待当前接话结束');
  if([text,action].some(value=>typeof value!=='string'||value.length>500)||typeof target!=='string'||typeof follow!=='boolean')throw Error('台词和动作各限500字');
  const cast=this.cast(s);
  const addressed=target?cast.findIndex(role=>role.characterId===target):-1;
  if(target&&addressed<0)throw Error('点名角色不在本场');
  if(!nudge&&!text.trim()&&!action.trim())throw Error('请输入台词或动作');
  s.toPlayer=!nudge;s.sceneAction=sceneAction;
  const count=nudge||follow?Math.min(cast.length,s.backdrop.layout?.beatsPerRound??3):1;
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
 playScript(s, continued=false){
  const batch=new AbortController();
  const signal=AbortSignal.any([batch.signal,s.controller.signal]);
  s.batch=batch;
  s.task=this.runScript(s,signal,continued).catch(error=>{
   if(!signal.aborted&&this.isLive(s))this.finish(s,'failed',error.message);
  }).finally(()=>{
   if(!this.isLive(s)||s.batch!==batch)return;
   s.batch=null;s.stage='waiting';this.notify();
  });
  return {ok:true};
 }
 async runScript(s,signal,continued){
  const script=s.backdrop.script;
  while(this.isLive(s)&&!signal.aborted){
   this.check(s);
   const step=script[s.scriptIndex];
   if(!step){
    s.stage='waiting';this.notify();return;
   }
   if(step.waitFor==='continue'&&!continued)return;
   continued=false;
   const role=this.cast(s).find(participant=>participant.characterId===step.speaker);
   s.turn=s.scriptIndex;
   await this.present(s,role,step,null,signal,crypto.randomUUID());
   if(s.row.lines.length>s.scriptIndex)s.scriptIndex++;
  }
 }
 finishScript(){
  const s=this.active;
  if(!s?.backdrop?.script || s.batch || s.scriptIndex!==s.backdrop.script.length)throw Error('剧本尚未演完');
  this.finish(s,'completed','剧本演出结束');
  return {ok:true};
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
  if(!s?.failure||s.batch||s.stage!=='waiting')throw Error('没有可重试的回复');
  this.check(s);
  if(s.burst)return this.scheduleGroup(s);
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
 check(s){if(this.now()>=s.deadline)throw Error('共同聊天达到时限');if(!s.backdrop?.script){if(this.plugins.get('character.dialogue','dialogue')!==s.provider)throw Error('对话插件已停用或重新加载');Context.route(this.settings,'chat');}if(!this.directory.valid(this.cast(s),s.row.surface,s.id))throw Error('参与角色状态或档案已经改变');if(s.worldSession&&(!this.world.sessions.has(s.id)||s.worldSession.controller.signal.aborted))throw Error('桌面互动已经中断');}
 save(row){try{this.store.record(row);this.unsaved.delete(row.id);}catch(e){this.unsaved.set(row.id,structuredClone(row));this.error=e.message;throw e;}}
 finish(s,status,reason){if(this.active!==s)return;this.active=null;s.controller.abort();s.live=null;s.row.status=status;s.row.reason=reason;s.row.ended=this.now();s.row.queuedDropped=s.queue.length;try{this.save(s.row);}catch{}this.notify();}
 stop(reason='用户停止'){if(this.active)this.finish(this.active,'cancelled',reason);return {ok:true};}
 insert(text){const s=this.active;if(s?.burst)return this.sendGroup(s.id,text);if(!s)throw Error('当前没有共同聊天');if(typeof text!=='string'||!text.trim()||text.length>500||s.queue.length>=3)throw Error('插话须为1–500字，最多等待3条');if(s.stage==='waiting'&&s.row.surface==='desktop')this.reserveDesktop(s);s.queue.push(text.trim());if(s.stage==='waiting'){s.failure=null;s.stage='preparing';s.task=this.run(s).catch(error=>this.finish(s,'failed',error.message));}this.notify();return {ok:true};}
 noteInput(){this.lastInput=this.now();if(this.active?.row.autonomous)this.stop('用户开始操作');}
 pulse(){
  if(this.closed)return;
  if(this.summaryTask){try{if(this.plugins.get('character.memory','memory')!==this.summaryTask.provider)throw Error('记忆插件已停用');Context.route(this.settings,'memory');}catch{this.summaryTask.controller.abort();}}
  if(this.active){try{if(this.active.stage!=='waiting'||this.active.row.surface!=='desktop')this.check(this.active);else if(this.now()>=this.active.deadline)throw Error('共同聊天达到时限');if(this.active.row.autonomous&&this.runtimeServices?.quiet())this.stop('桌面免打扰已开启');else if(this.active.row.autonomous&&this.idle()<60)this.noteInput();}catch(e){this.stop(e.message);}}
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

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path');
const {Store,clone}=require('./companion-store.cjs');
const Models=require('./model-routes.cjs');
const Mood=require('./mood-plan.cjs');
const ModelLog=require('./model-log.cjs');
const AppearanceOutcome=require('./appearance-outcome.cjs');
const {AppearanceRequests}=require('./appearance-requests.cjs');
class Companion{
  constructor({root,secretRoot=root,safe,reply,onChange=()=>{},onPresentation=()=>{},deliver=()=>{},available=()=>true,expressionLabels=()=>undefined,mood=Mood,characterState,substates,logger=ModelLog,getReminders,getMemory,getDialogue,getProactive,proactiveGenerate,proactiveModelReady,proactiveBlocked,deliverProactive,memoryEngine,roleId,database,profile}){
    if(!mood||['context','reconcile','complete','validate'].some(key=>typeof mood[key]!=='function'))throw new TypeError('陪伴服务缺少心情上下文');
    if(substates!==undefined&&(!substates||typeof substates.visualRequest!=='function'))throw new TypeError('陪伴服务缺少显式子状态服务');
    this.proactiveManaged=typeof getProactive==='function';this.getProactive=getProactive;this.proactiveGenerate=proactiveGenerate;this.proactiveModelReady=proactiveModelReady;this.proactiveBlocked=proactiveBlocked;this.deliverProactive=deliverProactive;
    this.getDialogue=getDialogue;
    this.substates=substates;
    this.remindersManaged=typeof getReminders==='function';this.getReminders=getReminders;
    this.fallbackReminders=this.remindersManaged?null:require('./plugins/reminders-runtime.cjs').createReminderRuntime();
    this.memoryManaged=typeof getMemory==='function';this.getMemory=getMemory;this.memoryContext=require('node:crypto').randomUUID();
    this.fallbackMemory=this.memoryManaged?null:require('./plugins/memory-runtime.cjs').createMemoryRuntime();
    this.logger=logger;this.mood=mood;this.moodRoutes=logger===ModelLog&&mood===Mood&&characterState===undefined?Models:Models.createMoodRoutes({mood,characterState,logger});
    this.expressionLabels=expressionLabels;
    this.appearanceRequests=new AppearanceRequests();
    this.store=new Store(path.join(root,'companion.json'),{database,profile});this.secrets=new Models.Secrets(secretRoot,safe);this.reply=reply;this.onChange=onChange;this.onPresentation=onPresentation;this.deliver=deliver;this.available=available;this.jobs=new Map();this.pendingJobs=new Set();this.epoch=0;this.memoryEpoch=0;this.presentationEpoch=0;this.eventBusy=false;
    this.memoryEngine=memoryEngine;this.roleId=roleId;this.releaseMemory=memoryEngine?.register(roleId,this.store);
  }
  change(fn){if(this.stopped)return;const result=this.store.change(fn);this.onChange();return result;}
  reminderService(){return this.remindersManaged?this.getReminders():this.fallbackReminders;}
  proactiveService(){return this.proactiveManaged?this.getProactive():null;}
  noteUser(now=Date.now()){const service=this.proactiveService();if(service)service.noteUser(this,now);else this.change(d=>{d.proactive.lastChat=now;d.proactive.unanswered=0;});}
  memoryService(){return this.memoryManaged?this.getMemory():this.fallbackMemory;}
  summary(){const d=this.store.data,reminders=this.reminderService(),memory=this.memoryService();return {memoryContext:this.memoryContext,proactiveEnabled:!!this.proactiveService(),proactiveOwner:this.proactiveService()?.owner||null,proactiveStatus:this.proactiveService()?.status(this)||{reason:'插件已停用'},memoryEnabled:!!memory,memoryOwner:memory?.owner||null,remindersEnabled:!!reminders,reminderOwner:reminders?.owner||null,revision:this.store.revision,error:this.store.error,memories:d.memories.length,events:d.events.length,memoryPaused:d.memoryPaused,busy:[...this.jobs.keys()],qqEnabled:d.qq.enabled,qqStatus:this.qq?.summary()};}
  view(){const d=clone(this.store.data);delete d.pending;for(const row of [...d.qqInbox||[],...d.outbox]){delete row.media;delete row.replyContext;}d.image={...d.image,hasKey:!!this.secrets.get('image'),keyPersisted:this.secrets.persisted.has('image')};d.routes=Object.fromEntries(Object.entries(d.routes).map(([role,config])=>[role,{...config,hasKey:!!this.secrets.get(role),keyPersisted:this.secrets.persisted.has(role)}]));return {...d,...this.summary(),memoryContext:this.memoryContext,memoryItems:require('./memory-recall-facts.cjs').items(d.memories),eventItems:d.events,...(this.memoryEngine?{memoryAdvanced:this.memoryEngine.view(this.roleId,this.store)}:{})};}
  cancel(role,reason='manual'){if(role==='proactive')this.proactiveEpoch=(this.proactiveEpoch||0)+1;if(role==='memory'){this.memoryEpoch++;this.memoryCancelReason=reason;}if(role==='presentation')this.presentationEpoch++;this.jobs.get(role)?.abort();}
  clearPendingChat(){
    this.proactiveService()?.cancel(this,'聊天记录已清理');
    this.appearanceRequests.clear();
    this.lastMood=null;
    this.memoryCleared=(this.memoryCleared||0)+1;this.cancel('memory');this.cancel('presentation');
    this.change(d=>{
      d.pending=[];d.memoryPaused=false;
      // Keep bridge audit records, but do not replay queued old chats after cleanup.
      for(const row of d.qqInbox)if(['pending','generating'].includes(row.status)){row.status='expired';row.media=[];row.error='聊天记录已清理，请重新发送消息';}
      for(const row of d.outbox)if(row.status==='pending'&&['reply','proactive'].includes(row.kind))row.status='expired';
    });
  }
  stop(){this.releaseMemory?.();this.stopped=true;this.epoch++;this.proactiveService()?.cancel(this,'角色已停止');this.reminderService()?.cancel?.(this);for(const controller of this.jobs.values())controller.abort();this.qq?.stop();if(this.fallbackReminders)void this.fallbackReminders.close();if(this.fallbackMemory)void this.fallbackMemory.close();}
  async drain(){await Promise.allSettled([...this.pendingJobs]);await this.qq?.drain();}
  job(role,run){
    if(this.stopped)return Promise.reject(new Error('角色任务已停止'));
    const task=this.runJob(role,run);this.pendingJobs.add(task);
    task.then(()=>this.pendingJobs.delete(task),()=>this.pendingJobs.delete(task));return task;
  }
  async runJob(role,run){
    if(this.jobs.has(role))return null;const controller=new AbortController(),epoch=this.epoch,memory=this.memoryService(),memoryEpoch=this.memoryEpoch;const proactive=this.proactiveService(),proactiveEpoch=this.proactiveEpoch;const dialogue=this.getDialogue?.(),dialogueOwner=dialogue?.owner;const canRecord=()=>['dialogue','presentation'].includes(role)&&dialogue?dialogue.enabled&&dialogue.owner===dialogueOwner&&!controller.signal.aborted:role==='proactive'&&this.proactiveManaged?proactiveEpoch===this.proactiveEpoch&&proactive===this.proactiveService()&&proactive?.sendSignal(this)?.aborted===false:role!=='memory'||!this.stopped&&memory===this.memoryService()&&(memoryEpoch===this.memoryEpoch||this.memoryCancelReason==='manual');this.jobs.set(role,controller);this.onChange();const start=Date.now();
    try{const result=await run(controller.signal);if(controller.signal.aborted||epoch!==this.epoch)throw new Error('已取消');try{if(canRecord())this.change(d=>{const u=d.usage[role]||={attempts:0,success:0,failed:0};u.attempts++;u.success++;u.lastLatencyMs=Date.now()-start;u.lastError='';});}catch{}return result;}
    catch(error){if(!this.stopped&&!this.store.fatal)try{if(canRecord())this.change(d=>{const u=d.usage[role]||={attempts:0,success:0,failed:0};u.attempts++;u.failed++;u.lastError=controller.signal.aborted?'已取消':String(error.message).slice(0,240);});}catch{}throw error;}
    finally{if(this.jobs.get(role)===controller)this.jobs.delete(role);if(!this.stopped)this.onChange();}
  }
  memories(text){return this.memoryService()?.retrieve(this,text)||[];}
  async prepareMemories(text,signal){const memory=this.memoryService();return memory?.prepare?memory.prepare(this,text,signal):this.memories(text);}
  async planTurn(options,signal){const run=s=>require('./plugins/dialogue-turn.cjs').planTurn.call(this,options,s);return this.getDialogue?this.getDialogue().run(run,signal):run(signal);}
  async generateTurn(options,generate){
    const run=signal=>this.logger.scope(()=>this.generateScopedTurn({...options,signal:signal||options.signal},generate));
    return this.getDialogue?this.getDialogue().run(run,options.signal):run();
  }
  async generateScopedTurn(...args){return require('./plugins/dialogue-turn.cjs').generateScopedTurn.apply(this,args);}
  commitMood(plan){
    if(plan)this.lastMood={plan:this.mood.validate(plan),time:Date.now()};
  }
  async analyze(...args){const run=signal=>require('./plugins/dialogue-turn.cjs').analyze.call(this,...args,signal);return this.getDialogue?this.getDialogue().run(run):run();}
  afterChat(user,assistant,context='',successful=true,analyzePresentation=false){
    this.change(d=>d.proactive.lastChat=Date.now());
    this.memoryService()?.afterChat(this,user,successful);
    if(analyzePresentation)void this.analyze(assistant,context);
  }
  async extract(explicit,sourceId){
    const memory=this.memoryService();if(!memory)throw Error('记忆插件已停用，请在插件启用。');return memory.extract(this,explicit,sourceId);
  }
  async command(command,input={}){
    if(!input||typeof input!=='object')throw new Error('参数无效');
    if(command==='proactive:preview')return this.proactiveService()?.preview(this,input)||{error:'主动关心插件已停用'};
    if(command.startsWith('image:'))return require('./image-api.cjs').command(this,command,input);
    if(command.startsWith('qq:')||command.startsWith('bot:')){if(!this.qq)throw new Error('机器人功能尚未初始化');return this.qq.command(command,input);}
    if(command==='view')return this.view();
    if(command.startsWith('memory:')||command.startsWith('route:')&&input.role==='memory'){const memory=this.memoryService();if(!memory)throw Error('记忆插件已停用，请在插件启用。');return memory.command(this,command,input);}
    if(command.startsWith('route:')){if(command==='route:save')this.getDialogue?.().invalidate();const run=signal=>require('./plugins/dialogue-turn.cjs').command(this,command,input,signal);return this.getDialogue?this.getDialogue().run(run):run();}
    if(command.startsWith('event:')){const reminders=this.reminderService();if(!reminders)throw Error('提醒插件已停用，请在插件启用。');return reminders.command(this,command,input);}
    throw new Error('未知陪伴操作');
  }
  async tick(now=Date.now()){await this.reminderService()?.tick(this,now);return this.proactiveService()?.tick(this,now);}
}
module.exports={Companion};

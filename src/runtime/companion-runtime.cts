// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path');
const {Store,clone}=require('./companion-store.cjs');
const Models=require('./model-routes.cjs');
const Mood=require('./mood-plan.cjs');
const ModelLog=require('./model-log.cjs');
const {AppearanceRequests}=require('./appearance-requests.cjs');
const CompanionRules=require('./core-companion-runtime.cjs');
class Companion{
  constructor({root,secretRoot=root,safe,reply,onChange=()=>{},onPresentation=()=>{},deliver=()=>{},available=()=>true,expressionLabels=()=>undefined,mood=Mood,characterState,substates,logger=ModelLog,getReminders,getMemory,getDialogue,getProactive,proactiveGenerate,proactiveModelReady,proactiveBlocked,deliverProactive,memoryEngine,roleId,database,profile}){
    if(!mood||['context','reconcile','complete','validate'].some(key=>typeof mood[key]!=='function'))throw new TypeError('陪伴服务缺少心情上下文');
    if(substates!==undefined&&(!substates||typeof substates.visualRequest!=='function'))throw new TypeError('陪伴服务缺少显式子状态服务');
    this.proactiveManaged=typeof getProactive==='function';this.getProactive=getProactive;this.proactiveGenerate=proactiveGenerate;this.proactiveModelReady=proactiveModelReady;this.proactiveBlocked=proactiveBlocked;this.deliverProactive=deliverProactive;
    this.getDialogue=getDialogue;
    this.substates=substates;
    this.characterState=characterState;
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
  noteUser(now=Date.now()){const service=this.proactiveService();if(service)service.noteUser(this,now);else this.change(d=>CompanionRules.noteUser(d,now));}
  memoryService(){return this.memoryManaged?this.getMemory():this.fallbackMemory;}
  summary(){const d=this.store.data,reminders=this.reminderService(),memory=this.memoryService(),proactive=this.proactiveService();return CompanionRules.summary({memoryContext:this.memoryContext,proactive:proactive&&{owner:proactive.owner,status:()=>proactive.status(this)},memory,reminders,revision:this.store.revision,error:this.store.error,memories:d.memories.length,events:d.events.length,memoryPaused:d.memoryPaused,busy:[...this.jobs.keys()],qqEnabled:d.qq.enabled,qqStatus:this.qq?.summary()});}
  view(){const d=CompanionRules.viewData(clone(this.store.data),role=>({hasKey:!!this.secrets.get(role),keyPersisted:this.secrets.persisted.has(role)}));return {...d,...this.summary(),memoryContext:this.memoryContext,memoryItems:require('./memory-recall-facts.cjs').items(d.memories),eventItems:d.events,...(this.memoryEngine?{memoryAdvanced:this.memoryEngine.view(this.roleId,this.store)}:{})};}
  cancel(role,reason='manual'){CompanionRules.cancel(this,role,reason);}
  clearPendingChat(){CompanionRules.clearPendingChat(this);}
  stop(){this.releaseMemory?.();this.stopped=true;this.epoch++;this.proactiveService()?.cancel(this,'角色已停止');this.reminderService()?.cancel?.(this);for(const controller of this.jobs.values())controller.abort();this.qq?.stop();if(this.fallbackReminders)void this.fallbackReminders.close();if(this.fallbackMemory)void this.fallbackMemory.close();}
  async drain(){await Promise.allSettled(this.pendingJobs);await this.qq?.drain();}
  job(role,run){
    return CompanionRules.trackJob(this,()=>this.runJob(role,run));
  }
  async runJob(role,run){
    if(this.jobs.has(role))return null;const memory=this.memoryService(),memoryEpoch=this.memoryEpoch;const proactive=this.proactiveService(),proactiveEpoch=this.proactiveEpoch;const dialogue=this.getDialogue?.(),dialogueOwner=dialogue?.owner;
    return CompanionRules.runJob(this,role,{controller:()=>new AbortController(),now:Date.now,changed:()=>this.onChange(),fatal:()=>this.store.fatal,
      canRecord:controller=>CompanionRules.canRecordUsage(role,{dialogue,dialogueOwner,aborted:controller.signal.aborted,proactiveManaged:this.proactiveManaged,proactiveEpoch,currentProactiveEpoch:this.proactiveEpoch,proactive,currentProactive:()=>this.proactiveService(),proactiveSendAborted:()=>proactive?.sendSignal(this)?.aborted,stopped:this.stopped,memory,currentMemory:()=>this.memoryService(),memoryEpoch,currentMemoryEpoch:this.memoryEpoch,memoryCancelReason:this.memoryCancelReason}),
      record:result=>this.change(d=>CompanionRules.recordUsage(d,role,result))},run);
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
    CompanionRules.commitMood(this,plan,Date.now);
  }
  async analyze(...args){const run=signal=>require('./plugins/dialogue-turn.cjs').analyze.call(this,...args,signal);return this.getDialogue?this.getDialogue().run(run):run();}
  afterChat(...args){CompanionRules.afterChat(this,Date.now,...args);}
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
  async tick(now=Date.now()){return CompanionRules.tick(this,now);}
}
module.exports={Companion};

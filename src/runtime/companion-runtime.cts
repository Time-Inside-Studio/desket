// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path');
const {Store,clone}=require('./companion-store.cjs');
const Models=require('./model-routes.cjs');
const Mood=require('./mood-plan.cjs');
const ModelLog=require('./model-log.cjs');
const {AppearanceRequests}=require('./appearance-requests.cjs');
const CompanionRules=require('./core-companion-runtime.cjs');
class Companion{
  constructor({root,secretRoot=root,safe,reply,onChange=()=>{},onPresentation=()=>{},deliver=()=>{},available=()=>true,expressionLabels=()=>undefined,mood=Mood,characterState,substates,logger=ModelLog,getReminders,getMemory,getDialogue,getProactive,proactiveGenerate,proactiveModelReady,proactiveBlocked,deliverProactive,memoryEngine,roleId,database,profile,memorySession,memorySources,readMemorySources}){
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
    this.memorySession=memorySession;
    this.memorySources=memorySources;
    this.readMemorySources=readMemorySources;
    this.deliveredProposal=null;this.proposalGeneration=0;
    this.memoryEngine=memoryEngine;this.roleId=roleId;this.releaseMemory=memoryEngine?.register(roleId,this.store);
  }
  change(fn){if(this.stopped)return;const result=this.store.change(fn);this.onChange();return result;}
  reminderService(){return this.remindersManaged?this.getReminders():this.fallbackReminders;}
  proactiveService(){return this.proactiveManaged?this.getProactive():null;}
  activeSessionId(){
    const binding = this.store.data.proactive?.activeSession;
    if (binding?.mode === 'manual' && binding.id && this.memorySources?.()?.has(binding.id)) return binding.id;
    return this.memorySession?.()?.id ?? null;
  }
  botSession(){
    // A channel refresh replaces qq, so keep the role's pinned chat outside its adapter config.
    const id = this.store.data.botSessionId;
    if (id && this.memorySources?.()?.has(id)) return { id, mode: 'manual' };
    return { id: this.memorySession?.()?.id ?? null, mode: 'last-used' };
  }
  setBotSession(id, mode){
    if (mode === 'manual' && !this.memorySources?.()?.has(id)) throw Error('会话不存在');
    this.change(data => {
      if (mode === 'manual') data.botSessionId = id;
      else delete data.botSessionId;
    });
  }
  proactiveSessionId(){
    return this.memorySession ? this.activeSessionId() : undefined;
  }
  setActiveSession(id, mode='manual', now=Date.now()){
    const current = this.memorySession?.();
    if (mode === 'last-used') id = current?.id;
    if (!id || !current || (id !== current.id && !this.memorySources?.()?.has(id))) throw Error('会话不存在');
    this.proactiveService()?.cancel(this, '主动消息目标会话已更新');
    this.change(data => {
      if (data.proactive.activeSession?.id !== id) delete data.proactive.pendingReply;
      data.proactive.activeSession = { id, mode, updatedAt: now };
    });
    return id;
  }
  noteSessionUsed(id, now=Date.now()){
    if (this.deliveredProposal && this.deliveredProposal.sessionId !== id) this.clearDeliveredProposal();
    if (this.store.fatal) return;
    const binding = this.store.data.proactive?.activeSession;
    if (binding?.mode === 'manual' && this.memorySources?.()?.has(binding.id)) return binding.id;
    if (binding?.mode === 'last-used' && binding.id === id) return id;
    return this.setActiveSession(id, 'last-used', now);
  }
  noteUser(now=Date.now()){const service=this.proactiveService();if(service)service.noteUser(this,now);else this.change(d=>CompanionRules.noteUser(d,now));}
  memoryService(){return this.memoryManaged?this.getMemory():this.fallbackMemory;}
  memoryTarget(){
    const route=this.store.data.routes.memory;
    return this.store.data.onlineChat!==false && route.enabled && route.model && route.baseUrl ? require('./companion-store.cjs').hash(JSON.stringify([route.baseUrl,route.model])) : '';
  }
  recordDeliveredProposal(proposal){
    if(this.stopped)return -1;
    this.proposalGeneration++;
    this.deliveredProposal=proposal?{...proposal,generation:this.proposalGeneration,refs:Array.isArray(proposal.refs)?proposal.refs.slice():[]}:null;
    return this.proposalGeneration;
  }
  clearDeliveredProposal(){
    this.proposalGeneration++;
    this.deliveredProposal=null;
  }
  getProposalForCapture(eligibility){
    const proposal=this.deliveredProposal;
    if(!proposal||!eligibility||proposal.hasUnverifiablePart||!Array.isArray(proposal.refs)||!proposal.refs.length)return null;
    const rules=require('./core-memory-runtime.cjs');
    if(!rules.contextAllowed(this.store.data,eligibility.target))return null;
    const session=this.memorySession?.();
    if(session&&(session.id!==eligibility.sessionId||session.storyKey||session.memoryPolicy==='isolated'))return null;
    if(
      proposal.owner!==eligibility.owner ||
      proposal.target!==eligibility.target ||
      proposal.sessionId!==eligibility.sessionId ||
      proposal.timelineId!==eligibility.timelineId ||
      proposal.timelineOrder!==eligibility.timelineOrder ||
      proposal.startedAt!==eligibility.startedAt ||
      proposal.memoryCleared!==(this.memoryCleared||0)
    )return null;
    return {
      contextConsent:eligibility.target,
      contextRefs:proposal.refs.slice(0,4).map(ref=>({
        id:ref.id,
        time:ref.time,
        sequence:ref.sequence,
        ...(ref.turnId?{turnId:ref.turnId}:{}),
      })),
    };
  }
  memoryNotice(){
    const d=this.store.data;
    if(!this.lastMemoryId || d.memoryNotices===false || !this.memoryService())return;
    const session=this.memorySession?.();
    if(session?.memoryPolicy==='isolated')return;
    const row=d.memories.find(item=>item.id===this.lastMemoryId);
    if(row && (!row.origin || row.origin.sessionId===session?.id))return {id:row.id,review:!!row.review,updated:!!row.supersedes};
  }
  summary(){const d=this.store.data,reminders=this.reminderService(),memory=this.memoryService(),proactive=this.proactiveService(),rules=require('./core-memory-runtime.cjs'),storeHash=require('./companion-store.cjs').hash,strictByOrigin=typeof this.memorySession==='function',target=this.memoryTarget(),refs=Array.isArray(d.pendingRefs)?d.pendingRefs:[],issueRows=d.pending.filter(row=>!!row.issue),issueRefRows=refs.filter(ref=>!!ref.issue),issueReasons=[...new Set([...issueRows.map(row=>row.issue),...issueRefRows.map(ref=>ref.issue)])],issueBatch=rules.issueBatchSummary(d,strictByOrigin,storeHash);return {memoryNotice:this.memoryNotice(),memoryOnline:rules.onlineAllowed(d,target),memoryContextAllowed:rules.contextAllowed(d,target),...CompanionRules.summary({memoryContext:this.memoryContext,proactive:proactive&&{owner:proactive.owner,status:()=>proactive.status(this)},memory,reminders,revision:this.store.revision,error:this.store.error,memories:d.memories.length,events:d.events.length,pendingCount:d.pending.length,normalPendingCount:d.pending.length-issueRows.length,pendingRefCount:refs.length-issueRefRows.length,issueRefCount:issueRefRows.length,uncollectedCount:d.pendingUncollected||0,issueCount:issueRows.length+issueRefRows.length,issueReasons,issueBatch,memoryContextAllowed:rules.contextAllowed(d,target),memoryPaused:d.memoryPaused,busy:[...this.jobs.keys()],qqEnabled:d.qq.enabled,qqStatus:this.qq?.summary()})};}
  view(){
    const sources=this.store.data.memories.some(row=>row.origin) ? this.memorySources?.() : undefined;
    const d=CompanionRules.viewData(clone(this.store.data),role=>({hasKey:!!this.secrets.get(role),keyPersisted:this.secrets.persisted.has(role)}));return {...d,...this.summary(),memoryContext:this.memoryContext,memoryItems:require('./memory-recall-facts.cjs').journalEntries(d.memories).map(row=>({...row,source:sources?.get(row.origin?.sessionId)})),eventItems:d.events,...(this.memoryEngine?{memoryAdvanced:this.memoryEngine.view(this.roleId,this.store)}:{})};}
  cancel(role,reason='manual'){if(role==='memory'&&(reason==='mutation'||reason==='plugin'))this.clearDeliveredProposal();CompanionRules.cancel(this,role,reason);}
  clearPendingChat(){this.clearDeliveredProposal();CompanionRules.clearPendingChat(this);}
  stop(){this.clearDeliveredProposal();this.releaseMemory?.();this.stopped=true;this.epoch++;this.proactiveService()?.cancel(this,'角色已停止');this.reminderService()?.cancel?.(this);for(const controller of this.jobs.values())controller.abort();this.qq?.stop();if(this.fallbackReminders)void this.fallbackReminders.close();if(this.fallbackMemory)void this.fallbackMemory.close();}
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
  memories(text,session=this.memorySession?.()){return this.memoryService()?.retrieve(this,text,session)||[];}
  localMemory(user,session,lastUserId){
    const rules=require('./core-memory-runtime.cjs');
    if(!this.memoryService() || !rules.memoryIntent(user.text))return;
    const next=clone(this.store.data);
    const result=rules.localCommand(next,user,session,{
      hash:require('./companion-store.cjs').hash,
      randomId:require('node:crypto').randomUUID,
      byteLength:Buffer.byteLength,
    },lastUserId);
    if(!result)return;
    return {message:result.message,commit:()=>{
      if(!result.changed)return;
      this.cancel('memory','mutation');
      this.lastMemoryId=result.id;
      this.change(data=>{
        for(const key of ['memories','events','pending','pendingRefs','forgotten','deletedIds']){
          if(key==='pendingRefs'&&!('pendingRefs' in next))continue;
          data[key]=next[key];
        }
      });
      this.memoryEngine?.sync(this.roleId,this.store);
    }};
  }
  clearSessionMemories(id,ids,removeSaved){
    this.clearDeliveredProposal();
    this.cancel('memory','mutation');
    this.change(data=>require('./core-memory-runtime.cjs').clearSession(data,id,ids,removeSaved,require('./companion-store.cjs')));
    this.memoryEngine?.sync(this.roleId,this.store);
  }
  async prepareMemories(text,signal,session=this.memorySession?.()){
    if(session?.memoryPolicy==='isolated' || this.store.data.useMemories===false)return [];
    const memory=this.memoryService();
    return memory?.prepare?memory.prepare(this,text,signal,session):this.memories(text,session);
  }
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

'use strict';
const {randomUUID}=require('node:crypto'),{Content}=require('./content.cjs'),Expression=require('./expression.cjs'),Dialogue=require('./dialogue.cjs');
type Role = { id: string; characterId: string; name: string; displayId: string; generation: number; revision: number; visible: boolean; enabled: boolean; busy: boolean; sleeping: boolean; locked: boolean; dragging?: boolean; bounds: {x:number;y:number}; shape: {x:number;y:number;width:number;height:number}; profile?: { relationships?: Array<{peerCharacterId?:string;sourceIds?:string[];warning?:unknown}> }; capabilities?: { expressions?: string[] } };
type EventLine = { id: string; name: string; text: string; silent?: boolean; key: string; pair: string; kind: string };
type InteractionEvent = { id:string; kind:string; phase:string; ids:string[]; key:string; revision:number; initiator:string|null; ready:boolean; requiredDrag:string[]; roles:Array<Pick<Role,'id'|'characterId'|'name'>>; lines:EventLine[]; created:number; deadline:number; observers:string[]; versions:Map<string,{generation:number;revision:number}>; resolve?: (result: {id:string;status:string;reason:string})=>void; controller?:AbortController; shown?:Set<string> };
type Response = { text:string; silent?:boolean; observerSilent?:boolean; meaning:string; emotion:string; part:string; dialogueStatus?:string; dialogueDetail?:string };
type Plan = { segments:Array<{emotion:string}>; emotion:string; status:string; detail:string };
type Receipt = { status:string };
type Budget = { view?:()=>{limit:number;active:number;waiting:number}; scope?:(roleId:string,signal:AbortSignal,task:()=>Promise<unknown>,weight:number)=>Promise<unknown> };
type ReactionsOptions = { rows:(context:Pick<InteractionEvent,'kind'|'phase'|'ids'|'key'>|InteractionEvent)=>Role[]; now?:()=>number; config?:()=>{enabled?:boolean}|null; chatConfig?:()=>unknown; present:(id:string,visual:{eventId:string;response:Response;plan:Plan;holdMs:number},signal:AbortSignal)=>Promise<Receipt>; clear:(id:string,eventId:string)=>void; changed?:()=>void; valid?:(event:InteractionEvent)=>boolean; generate?:(input:Record<string,unknown>)=>Promise<Plan>; generateDialogue?:(input:Record<string,unknown>)=>Promise<Response>; budget?:Budget };
const holdFor=(text:string)=>Math.min(5000,Math.max(2500,[...text].length*120));
function eligible(r:Role|undefined):r is Role{return !!(r&&r.visible&&r.enabled&&!r.busy&&!r.sleeping&&!r.locked);}
function near(r:Role,targets:Array<Role|undefined>,max=430):boolean{return targets.some(t=>!!t&&t.displayId===r.displayId&&Math.hypot(r.bounds.x+r.shape.x+r.shape.width/2-t.bounds.x-t.shape.x-t.shape.width/2,r.bounds.y+r.shape.y+r.shape.height/2-t.bounds.y-t.shape.y-t.shape.height/2)<max);}
function abortable<T>(task:Promise<T>|T,signal:AbortSignal):Promise<T>{return new Promise((resolve,reject)=>{const abort=()=>finish(Error('cancelled'));let settled=false;function finish(error?:Error,value?:T){if(settled)return;settled=true;signal.removeEventListener('abort',abort);if(error)reject(error);else resolve(value as T);}signal.addEventListener('abort',abort,{once:true});if(signal.aborted)abort();Promise.resolve(task).then(value=>finish(undefined,value),error=>finish(error));});}
class Reactions{
 rows: ReactionsOptions['rows']; now: NonNullable<ReactionsOptions['now']>; config: NonNullable<ReactionsOptions['config']>; chatConfig: NonNullable<ReactionsOptions['chatConfig']>; present: ReactionsOptions['present']; clear: ReactionsOptions['clear']; changed: NonNullable<ReactionsOptions['changed']>; valid: NonNullable<ReactionsOptions['valid']>; generate: NonNullable<ReactionsOptions['generate']>; generateDialogue: NonNullable<ReactionsOptions['generateDialogue']>; budget?: Budget;
 content: InstanceType<typeof Content>; active: InteractionEvent|null; queue: InteractionEvent[]; cooldowns: Map<string,number>; history:Array<Record<string,unknown>>; events:Array<Record<string,unknown>>; recent:EventLine[]; closed:boolean; observerSpeech:boolean; observerTurn:number;
 constructor({rows,now=Date.now,config=()=>null,chatConfig=()=>null,present,clear,changed=()=>{},valid=()=>true,generate=Expression.generate,generateDialogue=Dialogue.generate,budget}:ReactionsOptions){Object.assign(this,{rows,now,config,chatConfig,present,clear,changed,valid,generate,generateDialogue,budget});this.content=new Content();this.active=null;this.queue=[];this.cooldowns=new Map();this.history=[];this.events=[];this.recent=[];this.closed=false;this.observerSpeech=true;this.observerTurn=0;}
 note(type,value){this.history.unshift({type,time:this.now(),...value});this.history.length=Math.min(this.history.length,80);this.changed();}
 emit(options){return this.dispatch(options)?.id||null;}
 dispatch({kind,phase='start',ids,key,revision=0,includeObservers=true,onAdmitted,deferStart=false,requiredDrag=[],initiator=null}){
  if(this.closed||!Array.isArray(ids)||ids.length!==2||new Set(ids).size!==2||ids.some(id=>typeof id!=='string'||!id)||typeof key!=='string'||!key)return null;const context={kind,phase,ids,key},available=this.rows(context),direct=ids.map(id=>available.find(r=>r.id===id));if(direct.some(r=>!eligible(r)))return null;
  const semantic=(kind==='seat'||kind==='pressure'||kind==='release'?ids:[...ids].sort()).join('|')+'|'+kind+'|'+phase,last=this.cooldowns.get(semantic);
  if(last!==undefined&&this.now()-last<8000)return null;
  if(this.active?.key===key&&this.active.kind===kind&&this.active.phase===phase||this.queue.some(e=>e.key===key&&e.kind===kind&&e.phase===phase))return null;
  const observers=includeObservers?available.filter(r=>!ids.includes(r.id)&&eligible(r)&&!r.dragging&&near(r,direct)).sort((a,b)=>a.id.localeCompare(b.id)):[];
  const e:InteractionEvent={id:randomUUID(),kind,phase,ids:[...ids],key,revision,initiator:ids.includes(initiator)?initiator:null,ready:!deferStart,requiredDrag:[...requiredDrag],roles:[...direct,...observers].map(r=>({id:r.id,characterId:r.characterId,name:r.name})),lines:[],created:this.now(),deadline:this.now()+85000,observers:observers.map(r=>r.id),versions:new Map([...direct,...observers].map(r=>[r.id,{generation:r.generation,revision:r.revision}]))};
  onAdmitted?.(e.id);
  const done=new Promise(resolve=>{e.resolve=resolve;});
  this.cooldowns.set(semantic,this.now());this.events.push({id:e.id,kind,phase,ids:[...ids],observers:[...e.observers]});this.events=this.events.slice(-100);
  this.queue.push(e);if(this.queue.length>4){const stale=this.queue.shift();this.note('dropped',{event:stale.id,reason:'queue-full'});this.settle(stale,'dropped','queue-full');}this.changed();if(deferStart)setTimeout(()=>{e.ready=true;void this.pump();},0);else void this.pump();return {id:e.id,done};
 }
 settle(e,status,reason=''){if(!e.resolve)return;const resolve=e.resolve;e.resolve=null;resolve({id:e.id,status,reason});}
 fresh(e,id){const rows=this.rows(e),r=rows.find(row=>row.id===id),v=e.versions.get(id);return eligible(r)&&v&&r.generation===v.generation&&r.revision===v.revision&&this.now()<=e.deadline&&this.valid(e)&&(!e.observers.includes(id)||!r.dragging&&near(r,e.ids.map(x=>rows.find(row=>row.id===x)).filter(Boolean)));}
 async pump(){
  if(this.active||this.closed)return;
  while(this.queue.length&&!this.closed){
   if(!this.queue[0].ready)return;
   const e=this.queue.shift();if(!e.ids.every(id=>this.fresh(e,id))){this.note('dropped',{event:e.id,reason:'stale'});this.settle(e,'dropped','stale');continue;}
   // A spectator can leave while this event waits without invalidating the pair.
   e.observers=e.observers.filter(id=>this.fresh(e,id));e.roles=e.roles.filter(r=>e.ids.includes(r.id)||e.observers.includes(r.id));
   const speakingObserver=this.observerSpeech&&e.observers.length?e.observers[this.observerTurn++%e.observers.length]:null;
   this.active=e;e.controller=new AbortController();e.shown=new Set();this.note('event',{event:e.id,kind:e.kind,phase:e.phase,ids:e.ids,observers:e.observers});
   let outcome='completed',reason='';try{
    const responses=[...e.ids,...e.observers].map((id,index)=>{
     const role=this.rows(e).find(r=>r.id===id),part=index>=e.ids.length?'observer':e.kind==='seat'?(e.phase==='release'?(index?'releaseLower':'releaseUpper'):e.phase==='pressure'?(index?'pressLower':'pressUpper'):e.phase==='hold'?(index?'holdLower':'holdUpper'):(index?'lower':'upper')):e.kind==='release'?(index?'releaseLower':'releaseUpper'):e.kind==='pressure'?(index?'pressLower':'pressUpper'):e.kind==='squeeze'?'squeeze':!e.initiator?'contact':id===e.initiator?'push':'pushed';
     const response={...this.content.choose(role,part,e),part};if(part==='observer'&&id!==speakingObserver){response.text='';response.silent=true;response.observerSilent=true;response.meaning='本人在附近看到'+e.roles.filter(r=>e.ids.includes(r.id)).map(r=>r.name).join('与')+'发生'+e.kind+'互动。结合本人性格和关系，仅作无台词表情反应。';}
     return {id,response};
    });
    // A silent spectator reacts while the direct participants speak; no synthetic speech.
    const quiet=responses.filter(r=>r.response.part==='observer'&&r.response.silent);
    // A silent spectator's model can be slow or never settle. Its expression
    // must not hold up either direct participant; completion aborts late work.
    void (async()=>{for(const r of quiet){if(e.controller.signal.aborted)break;try{await this.showObserverSafe(e,r,false);}catch{
     if(!e.controller.signal.aborted)this.note('observer-failed',{event:e.id,role:r.id,reason:'presentation-failed'});
    }}})();
    for(const r of responses.filter(r=>!quiet.includes(r))){if(e.controller.signal.aborted)break;if(e.observers.includes(r.id))await this.showObserverSafe(e,r,true);else await this.show(e,r,true);}
    if(e.controller.signal.aborted)throw Error('cancelled');
    this.note('completed',{event:e.id});
   }catch{outcome=e.controller.signal.aborted?'cancelled':'failed';reason=e.controller.signal.aborted?'interrupted':'presentation-failed';this.note(outcome,{event:e.id,reason});}
   finally{e.controller.abort();for(const id of e.shown){try{this.clear(id,e.id);}catch{}}if(this.active===e)this.active=null;this.changed();this.settle(e,outcome,reason);}
  }
 }
 async showObserverSafe(e,response,wait){
  try{return await this.show(e,response,wait);}
  catch(error){if(!e.controller.signal.aborted){this.note(this.fresh(e,response.id)?'observer-failed':'observer-dropped',{event:e.id,role:response.id,reason:'unavailable'});return;}throw error;}
 }
 async show(e,{id,response},wait){
  if(!this.fresh(e,id)){if(e.observers.includes(id))return;throw Error('stale');}
  const signal=e.controller.signal,role=this.rows(e).find(r=>r.id===id);
  if(!response.observerSilent)response=await abortable(this.generateDialogue({role,event:e,part:response.part,lines:e.lines,recent:this.recent.filter(l=>l.id===id&&l.pair===e.ids.join('|')&&l.kind===e.kind).slice(-3),config:this.chatConfig(),signal,budget:this.budget,fallback:response}),signal);
  else response={...response,dialogueStatus:'silent',dialogueDetail:'旁观仅表情'};
  if(signal.aborted||!this.fresh(e,id)){if(e.observers.includes(id))return;throw Error('stale');}
  this.note('dialogue',{event:e.id,role:id,part:response.part,status:response.dialogueStatus,silent:response.silent});
  const expressionConfig=this.config(),capacity=this.budget?.view?.();
  // Silent observers are secondary. Preserve a shared request slot for the
  // direct pair when capacity is tight; do not claim a model was called.
  const reserve=!!(response.observerSilent&&expressionConfig?.enabled&&capacity&&Number.isInteger(capacity.limit)&&Number.isInteger(capacity.active)&&(capacity.active>=capacity.limit-1||capacity.waiting>0));
  const plan=await abortable(this.generate({role,response,event:e,config:reserve?null:expressionConfig,signal,budget:this.budget}),signal);
  if(reserve){plan.status='local-busy';plan.detail='模型通道繁忙，为直接互动保留容量，使用本地表情规划';}
  if(signal.aborted||!this.fresh(e,id)){if(e.observers.includes(id))return;throw Error('stale');}
  this.note('expression',{event:e.id,role:id,part:response.part,status:plan.status,emotion:plan.emotion,silent:response.silent});
  e.shown.add(id);
  const task=this.present(id,{eventId:e.id,response,plan,holdMs:response.silent?3000:holdFor(response.text)},signal);
  if(wait){const result=await abortable(task,signal);if(result?.status!=='presented')throw Error('receipt');const line={id,name:role.name,text:response.text,silent:response.silent,key:e.key,pair:e.ids.join('|'),kind:e.kind};e.lines.push(line);this.recent.push(line);this.recent=this.recent.slice(-12);}
  else void task.catch(()=>{});
 }
 cancel(id,reason='用户中断'){
  for(const pending of this.queue.filter(e=>e.ids.includes(id)))this.settle(pending,'cancelled',reason);this.queue=this.queue.filter(e=>!e.ids.includes(id));for(const pending of this.queue){if(pending.observers.includes(id)){pending.observers=pending.observers.filter(who=>who!==id);pending.roles=pending.roles.filter(role=>role.id!==id);pending.versions.delete(id);}}const e=this.active;
  if(e?.ids.includes(id))this.cancelEvent(e.id,reason);
  else if(e?.observers.includes(id)){this.clear(id,e.id);e.versions.delete(id);}
 }
 cancelEvent(id,reason='用户中断'){
  const index=this.queue.findIndex(e=>e.id===id);if(index>=0){const [e]=this.queue.splice(index,1);this.settle(e,'cancelled',reason);return true;}
  const e=this.active;if(!e||e.id!==id)return false;e.controller.abort();for(const who of e.shown){try{this.clear(who,e.id);}catch{}}this.note('interrupt',{event:e.id,reason});return true;
 }
 tick(){const now=this.now();for(const [key,time] of this.cooldowns)if(now-time>=8000)this.cooldowns.delete(key);const e=this.active;if(e&&!e.controller.signal.aborted&&!e.ids.every(id=>this.fresh(e,id)))this.cancel(e.ids[0],'状态或接触已改变');for(const id of e?.observers||[])if(!this.fresh(e,id))this.clear(id,e.id);}
 close(){this.closed=true;for(const e of this.queue)this.settle(e,'cancelled','MVP退出');this.queue=[];if(this.active)this.cancel(this.active.ids[0],'MVP退出');}
 view(){return {active:this.active?{id:this.active.id,kind:this.active.kind,phase:this.active.phase,ids:this.active.ids,observers:this.active.observers}:null,queued:this.queue.length,history:this.history.slice(0,35),events:this.events.slice(-20)};}
}
module.exports={Reactions,holdFor,near,eligible};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {AsyncLocalStorage}=require('node:async_hooks');
const context=new AsyncLocalStorage();
const cancelled=(message='已取消等待中的模型请求',code='ABORT_ERR')=>Object.assign(Error(message),{code});
function createRequestBudget({limit=2,maxWaiting=32,foregroundWaitMs=60000,backgroundWaitMs=300000,onChange=()=>{}}={}){
  if(!Number.isInteger(limit)||limit<1||!Number.isInteger(maxWaiting)||maxWaiting<1)throw Error('Invalid request limit');
  let active=0,serial=0,servedSerial=0;const waiting=[],owners=new Map(),served=new Map(),paused=new Set();
  const changed=()=>{try{onChange();}catch{}};
  function remove(item,error){const i=waiting.indexOf(item);if(i<0)return;waiting.splice(i,1);item.detach();item.reject(error);changed();}
  function drain(){
    while(active<limit){
      const eligible=waiting.filter(i=>!owners.has(i.owner));if(!eligible.length)break;
      const priority=Math.max(...eligible.map(i=>i.priority)),same=eligible.filter(i=>i.priority===priority).sort((a,b)=>(served.get(a.owner)??-1)-(served.get(b.owner)??-1)||a.serial-b.serial),item=same[0];
      waiting.splice(waiting.indexOf(item),1);item.detach();
      if(item.signal?.aborted){item.reject(cancelled());continue;}
      active++;item.started=true;served.set(item.owner,servedSerial++);owners.set(item.owner,item);changed();
      Promise.resolve().then(()=>{if(item.signal?.aborted)item.controller.abort();if(item.controller.signal.aborted)throw cancelled();return item.run(item.controller.signal);}).then(item.resolve,item.reject).finally(()=>{active--;owners.delete(item.owner);changed();drain();});
    }
  }
  function schedule(run,{signal,owner='platform',purpose='request',priority=1,dedupe=false,onTiming=()=>{}}={}){
    if(signal?.aborted)return Promise.reject(cancelled());
    if(paused.has(owner))return Promise.reject(cancelled('角色配置需要重新同步，请在阵容中重试','SYNC_REQUIRED'));
    if(dedupe)for(const previous of waiting.slice())if(previous.owner===owner&&previous.purpose===purpose)remove(previous,cancelled('已取消过时的后台候选'));
    if(waiting.length>=maxWaiting)return Promise.reject(cancelled('模型等待队列已满，请稍后重试','QUEUE_FULL'));
    return new Promise((resolve,reject)=>{
      const controller=new AbortController(),abort=()=>{controller.abort();if(!item.started)remove(item,cancelled());};
      const queuedAt=Date.now();
      const timing=value=>{try{onTiming(value);}catch{}};
      const item={queuedAt,run:async s=>{const startedAt=Date.now();timing({queueMs:startedAt-queuedAt});signal?.addEventListener('abort',abort,{once:true});try{return await run(s);}finally{timing({serviceMs:Date.now()-startedAt});signal?.removeEventListener('abort',abort);}},signal,controller,owner,purpose,priority,resolve,reject,serial:serial++,started:false};
      const timer=setTimeout(()=>remove(item,cancelled(priority>0?'模型排队超时，请稍后重试':'后台候选等待过久，已跳过','QUEUE_TIMEOUT')),priority>0?foregroundWaitMs:backgroundWaitMs);timer.unref?.();
      item.detach=()=>{clearTimeout(timer);signal?.removeEventListener('abort',abort);};
      signal?.addEventListener('abort',abort,{once:true});waiting.push(item);changed();drain();
    });
  }
  return Object.freeze({schedule,view:()=>({active,waiting:waiting.length,limit,owners:[...owners.keys()],queued:waiting.map(i=>({owner:i.owner,purpose:i.purpose,priority:i.priority,waitMs:Date.now()-i.queuedAt}))}),
    scope(owner,signal,run,priority=0){return context.run({budget:this,owner,signal,priority},run);},
    cancel(owner){for(const item of waiting.slice())if(item.owner===owner)remove(item,cancelled());owners.get(owner)?.controller.abort();served.delete(owner);},
    pause(owner){paused.add(owner);this.cancel(owner);},resume(owner){paused.delete(owner);},release(owner){this.cancel(owner);paused.delete(owner);},
  });
}
function foreground(run){const current=context.getStore();return current?context.run({...current,priority:2},run):run();}
function request(run,{signal,profile='aux',role,trace}={}){
  const current=context.getStore();if(!current)return run(signal);
  const combined=current.signal&&signal?AbortSignal.any([current.signal,signal]):signal||current.signal;
  return current.budget.schedule(run,{signal:combined,owner:current.owner,purpose:role||profile,priority:current.priority,dedupe:current.priority===0,onTiming:value=>trace?.note(value)});
}
module.exports={createRequestBudget,foreground,request};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {ProfileLeases}=require('./ownership.cjs');

function fault(code){const error=Error(code);error.code=code;return error;}
function bounded(promise,ms,signal){
  return new Promise((resolve,reject)=>{
    let timer;
    const abort=()=>finish(reject,fault('cancelled'));
    function finish(fn,value){clearTimeout(timer);signal?.removeEventListener('abort',abort);fn(value);}
    timer=setTimeout(()=>finish(reject,fault('timeout')),ms);
    Promise.resolve(promise).then(value=>finish(resolve,value),error=>finish(reject,error));
    if(signal?.aborted)abort();else signal?.addEventListener('abort',abort,{once:true});
  });
}

// A06 lifecycle core. The caller supplies a durable profile identity and an
// adapter; this module never infers the active character or chooses save paths.
// Share one ProfileLeases registry among all runtimes in the same process.
function createInstanceRuntime({binding,leases,create,timeoutMs=5000,onChange=()=>{},diagnostics}){
  if(!(leases instanceof ProfileLeases)||typeof create!=='function'||binding?.writable===false||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>60000)throw fault('invalid-runtime-options');
  const lease=leases.acquire(binding);
  if(lease.status!=='accepted')throw fault(lease.reasonCode);
  const context=lease.context,abort=new AbortController(),tasks=new Set(),resources=[];
  let phase='starting',reasonCode='none',adapter,epoch=0,saveEpoch=0;
  let initialized=false,needsSave=false,quiesced=false,releasing=false,stopTask=null,closeTask=null,terminal='stopped',terminalReason='none',stopHookError=false;
  const view=()=>Object.freeze({context,phase,reasonCode,writable:lease.canWrite(),accepting:phase==='ready'&&!abort.signal.aborted,runtime:initialized&&!releasing?adapter?.view?.()||null:null});
  const log=diagnostics?.child({instanceId:context.instance.instanceId,profileId:context.profile.profileId,characterId:context.pack.characterId,packageVersion:context.pack.packageVersion});
  log?.event('instance.starting',{module:'instance',category:'state',status:'started',details:{phase:'starting'}});
  const change=(next,reason='none')=>{const previous=phase;phase=next;reasonCode=reason;log?.event('instance.phase.changed',{module:'instance',category:'state',details:{fromPhase:previous,toPhase:next,reason,writable:lease.canWrite()}});try{onChange(view());}catch{}};
  const canCommit=generation=>lease.canWrite()&&!abort.signal.aborted&&generation===epoch&&['starting','ready','confirming'].includes(phase);
  function commit(generation,fn){if(!canCommit(generation))throw fault('scope-stopped');if(typeof fn!=='function')throw fault('invalid-commit');return fn();}
  function track(promise){
    const task=Promise.resolve(promise);tasks.add(task);
    // Attach both handlers immediately, including when a caller ignores a
    // cancelled task. Keep the original promise/result for deliberate callers.
    task.then(()=>tasks.delete(task),()=>tasks.delete(task));return task;
  }
  const scope=Object.freeze({
    context,signal:abort.signal,
    commit:fn=>commit(0,fn),
    task(run){
      if(!['starting','ready'].includes(phase)||!canCommit(epoch)||typeof run!=='function')throw fault('scope-stopped');
      const generation=epoch;
      return track(Promise.resolve().then(()=>{
        if(!canCommit(generation))throw fault('scope-stopped');
        return run({signal:abort.signal,commit:fn=>commit(generation,fn)});
      }));
    },
    own(dispose){
      // Register synchronously when acquiring the resource, before awaiting.
      // A still-pending startup task may register after cancellation; shutdown
      // waits for that task before traversing these resources.
      if(!lease.isActive()||releasing||typeof dispose!=='function')throw fault('scope-stopped');
      if(resources.length>=128)throw fault('too-many-resources');
      resources.push({dispose,task:null,done:false});
    }
  });
  function quiesce(){
    if(quiesced)return;quiesced=true;epoch++;abort.abort();
    // This hook stops adapter-owned input, timers and external connections.
    // Its rejection is retained so a failed stop cannot silently release a
    // writer lease. The adapter must register retryable releases with own().
    if(adapter?.quiesce)runStopHook(adapter.quiesce);
  }
  function runStopHook(hook){
    stopHookError=false;
    track(Promise.resolve().then(()=>hook.call(adapter)).catch(error=>{log?.event('instance.stop-hook.failed',{module:'instance',category:'error',level:'error',status:'failed',error});stopHookError=true;}));
  }
  async function shutdown(){
    // Only adapters with an explicit resumable cleanup contract may retry a
    // rejected stop hook. Ordinary hooks retain the original safety barrier.
    if(stopHookError&&typeof adapter?.retryQuiesce==='function')runStopHook(adapter.retryQuiesce);
    quiesce();
    change('stopping');
    const pending=[...tasks];
    try{
      await bounded(Promise.allSettled(pending),timeoutMs);
      // Rejected ordinary tasks are cancelled work, not failed cleanup.
      if(stopHookError)throw fault('stop-failed');
    }catch(error){change('stop-blocked',error.code==='timeout'?'task-timeout':'stop-failed');return view();}
    if(needsSave){
      change('saving');const generation=++saveEpoch;
      try{
        if(typeof adapter?.save!=='function')throw fault('save-unavailable');
        const save=track(Promise.resolve().then(()=>adapter.save({context,commit:fn=>{
          if(!lease.canWrite()||phase!=='saving'||generation!==saveEpoch)throw fault('scope-stopped');
          if(typeof fn!=='function')throw fault('invalid-commit');return fn();
        }})));
        await bounded(save,timeoutMs);needsSave=false;
      }catch(error){log?.event('instance.save.failed',{module:'storage',category:'error',level:'error',status:'failed',error});saveEpoch++;change('save-failed',error.code==='timeout'?'save-timeout':'save-failed');return view();}
    }
    releasing=true;change('disposing');
    let failed=false;const releaseDeadline=Date.now()+timeoutMs;
    for(const resource of [...resources].reverse()){
      if(resource.done)continue;
      if(!resource.task){
        resource.task=Promise.resolve().then(resource.dispose).then(()=>{resource.done=true;},error=>{resource.task=null;throw error;});
      }
      try{await bounded(resource.task,Math.max(1,releaseDeadline-Date.now()));}catch(error){log?.event('instance.release.failed',{module:'instance',category:'error',level:'error',status:'failed',error});failed=true;}
    }
    if(failed){change('dispose-failed','resource-release-failed');return view();}
    lease.release();change(terminal,terminalReason);return view();
  }
  // One shutdown operation at a time. A failed save or release remains paused
  // with its lease held, and can be retried explicitly with close().
  function stop(){
    if(!stopTask){stopTask=Promise.resolve().then(shutdown).finally(()=>{stopTask=null;});}
    return stopTask;
  }
  const ready=(async()=>{
    try{
      adapter=create(scope);
      if(adapter&&typeof adapter.then==='function'){
        // Observe an invalid asynchronous constructor too: it must settle
        // before ownership can be handed to a replacement instance.
        track(adapter);throw fault('invalid-adapter');
      }
      if(!adapter||typeof adapter.start!=='function')throw fault('invalid-adapter');
      const starting=track(Promise.resolve().then(()=>{
        if(abort.signal.aborted)throw fault('cancelled');return adapter.start();
      }));
      await bounded(starting,timeoutMs,abort.signal);
      if(abort.signal.aborted)throw fault('cancelled');
      initialized=true;change('ready');return view();
    }catch(error){
      log?.event('instance.start.failed',{module:'instance',category:'error',level:'error',status:'failed',details:{phase},error});
      terminal=error.code==='cancelled'?'cancelled':'failed';
      terminalReason=terminal==='cancelled'?'user-request':error.code==='timeout'?'startup-timeout':error.code==='restore-failed'?'restore-failed':'startup-failed';
      await stop();
      return view();
    }
  })();
  async function prepareClose(){
    if(!lease.isActive()||phase!=='ready')return true;
    try{return adapter.confirmClose?!!(await adapter.confirmClose()):true;}catch{return false;}
  }
  function close({confirmed=false}={}){
    if(closeTask)return closeTask;
    closeTask=Promise.resolve().then(async()=>{
      if(!lease.isActive())return view();
      if(!initialized&&!quiesced){terminal='cancelled';abort.abort();return ready;}
      if(phase==='ready'){
        change('confirming');
        let approved;
        try{approved=confirmed||(adapter.confirmClose?await adapter.confirmClose():true);}
        catch{change('ready','confirmation-failed');return view();}
        if(!approved){change('ready');return Object.freeze({...view(),cancelled:true});}
        needsSave=true;
      }
      return stop();
    }).finally(()=>{closeTask=null;});
    return closeTask;
  }
  return Object.freeze({context,ready,view,close,prepareClose,
    cancel(){if(initialized)throw fault('use-close-to-save');return close();},
    show(){if(phase!=='ready')throw fault('instance-not-ready');return adapter.show?.();},
    hide(){if(phase!=='ready')throw fault('instance-not-ready');return adapter.hide?.();},
    chat(){if(phase!=='ready')throw fault('instance-not-ready');return adapter.chat?.();},
    command(name,input){if(phase!=='ready')throw fault('instance-not-ready');if(typeof adapter.command!=='function')throw fault('command-unavailable');return adapter.command(name,input);}
  });
}
module.exports={createInstanceRuntime};

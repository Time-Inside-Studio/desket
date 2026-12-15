// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {createInstanceRuntime}=require('./instance-runtime.cjs');

// Explicit runtime lifecycle; standalone diagnostics retain optional relaunch.
// The platform uses multi mode and releases one character without restarting.
function createLegacyHost({binding,leases,create,restart,timeoutMs=20000,multi=false,onChange,diagnostics}){
  const runtime=createInstanceRuntime({binding,leases,create,timeoutMs,onChange,diagnostics});
  let restarted=false,restartTask=null;
  function restartOnce(){
    if(restarted)return Promise.resolve();
    if(!restartTask)restartTask=Promise.resolve().then(restart).then(()=>{restarted=true;}).finally(()=>{restartTask=null;});
    return restartTask;
  }
  async function stop({relaunch=!multi,confirmed=false}={}){
    const result=await runtime.close({confirmed});
    if(result.cancelled)return result;
    if(!['stopped','cancelled','failed'].includes(result.phase))return result;
    if(relaunch)try{await restartOnce();}catch{return {...result,phase:'restart-failed',reasonCode:'restart-failed',ok:false,closed:true};}
    return {...result,ok:true,restarting:relaunch,closed:true};
  }
  return Object.freeze({context:runtime.context,ready:runtime.ready,view:runtime.view,show:runtime.show,hide:runtime.hide,chat:runtime.chat,command:runtime.command,prepareClose:runtime.prepareClose,stop});
}

// Group registrations to avoid consuming one lifecycle slot for every IPC.
// Remove only this runtime's subscriptions; management IPC belongs to the host.
function createRuntimeResources(scope){
  const input=[],release=[],windows=new Set(),timers=new Set();
  let paused=false;
  function stopped(){return Object.assign(Error('角色资源已停止'),{code:'scope-stopped'});}
  function assertOpen(){if(paused||scope.signal.aborted)throw stopped();}
  function own(fn){assertOpen();if(typeof fn!=='function')throw TypeError('无效资源释放');release.push({fn,done:false});}
  function pause(){
    paused=true;let failed=false;
    for(const item of input.slice().reverse())if(!item.done){try{item.fn();item.done=true;}catch{failed=true;}}
    if(failed)throw Error('resource-input-release-failed');
  }
  scope.own(async()=>{
    let failed=false;
    try{pause();}catch{failed=true;}
    for(const window of [...windows].reverse())try{if(!window.isDestroyed())window.destroy();windows.delete(window);}catch{failed=true;}
    for(const item of release.slice().reverse())if(!item.done){try{await item.fn();item.done=true;}catch{failed=true;}}
    if(failed)throw Error('resource-group-release-failed');
  });
  return {
    own,pause,
    inspect:()=>Object.freeze({paused,inputs:input.filter(item=>!item.done).length,windows:windows.size,timers:timers.size,releases:release.filter(item=>!item.done).length}),
    run(fn){
      // IPC event listeners have no promise error boundary of their own. Keep
      // lifecycle admission failures asynchronous too, so callers can observe
      // or ignore a cancelled receipt without an uncaught main-process error.
      try{if(paused||scope.signal.aborted)return Promise.resolve();return scope.task(fn);}
      catch(error){return Promise.reject(error);}
    },
    handle(ipc,name,fn){assertOpen();ipc.handle(name,(...args)=>{if(paused||scope.signal.aborted)throw stopped();return fn(...args);});input.push({fn:()=>ipc.removeHandler(name),done:false});},
    listen(emitter,name,fn){assertOpen();const listener=(...args)=>{if(!paused&&!scope.signal.aborted)return fn(...args);};emitter.on(name,listener);input.push({fn:()=>emitter.removeListener(name,listener),done:false});},
    interval(fn,ms){assertOpen();const timer=setInterval(()=>{if(!paused&&!scope.signal.aborted)fn();},ms);timers.add(timer);timer.unref();input.push({fn:()=>{clearInterval(timer);timers.delete(timer);},done:false});},
    window(window){assertOpen();windows.add(window);window.once('closed',()=>windows.delete(window));}
  };
}
module.exports={createLegacyHost,createRuntimeResources};

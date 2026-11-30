// @ts-nocheck — Existing JavaScript contracts need explicit types.
const crypto=require('node:crypto');
const {createAI}=require('../ai-factory.cjs');
const {sendChat,backgroundReply}=require('./dialogue-transaction.cjs');
const unavailable=()=>Object.assign(Error('角色对话插件已停用或请求已取消，请重新打开对话。'),{code:'dialogue-unavailable'});

// One provider per plugin owner; each role has its own AI and cancellation epoch.
// Low-level model transport stays shared with the independent memory provider.
function createDialogueRuntime({signal}={}){
  const contexts=new Set(),tasks=new Set(),probes=new Set();let closed=false;
  const alive=()=>!closed&&!signal?.aborted;
  function track(run){let task;try{task=Promise.resolve(run());}catch(error){task=Promise.reject(error);}tasks.add(task);task.then(()=>tasks.delete(task),()=>tasks.delete(task));return task;}
  function create({aiOptions,ports,identity={},signal:roleSignal},{admitted=()=>true}={}){
    if(!alive())throw unavailable();
    const ai=createAI(aiOptions),owner=crypto.randomUUID(),binding=Object.freeze({...identity,characterId:aiOptions.pack.manifest.characterId});let epoch=0,stopped=false,releaseNotified=false,controller=new AbortController();const pending=new Set();
    const live=()=>alive()&&!stopped&&!roleSignal?.aborted&&admitted()&&!ports().quitting;
    function invalidate(){epoch++;controller.abort();controller=new AbortController();ports().onInvalidate?.();}
    function run(fn,externalSignal){
      if(!live())return Promise.reject(unavailable());
      const version=epoch,combined=AbortSignal.any([controller.signal,...[signal,roleSignal,externalSignal].filter(Boolean)]);
      const task=track(async()=>{if(combined.aborted||!live())throw unavailable();const result=await fn(combined);if(combined.aborted||!live()||epoch!==version)throw unavailable();return result;});
      pending.add(task);task.then(()=>pending.delete(task),()=>pending.delete(task));return task;
    }
    const session=Object.freeze({owner,ai,run,invalidate,
      sendChat:(text,options)=>run(ownedSignal=>sendChat(ports(),text,options,ownedSignal)),
      backgroundReply:(text,externalSignal,options)=>run(signal=>backgroundReply(ports(),text,signal,options),externalSignal),
      async dispose(){
        if(!stopped){stopped=true;epoch++;controller.abort();}
        let failure;try{if(!releaseNotified){ports().onInvalidate?.();releaseNotified=true;}}catch(error){failure=error;}
        await Promise.allSettled([...pending]);
        if(failure)throw Error('对话任务已取消，关联资源清理失败，请重试停用');
        contexts.delete(session);roleSignal?.removeEventListener('abort',abort);
      },
      view:()=>({owner,identity:binding,epoch,stopped,pending:pending.size})
    });
    const abort=()=>{void session.dispose().catch(()=>{});};roleSignal?.addEventListener('abort',abort,{once:true});contexts.add(session);return session;
  }
  const service=Object.freeze({owner:crypto.randomUUID(),create,
    probe(fn){if(!alive())return Promise.reject(unavailable());const controller=new AbortController();probes.add(controller);return track(async()=>{try{const result=await fn(AbortSignal.any([controller.signal,...[signal].filter(Boolean)]));if(!alive()||controller.signal.aborted)throw unavailable();return result;}finally{probes.delete(controller);}});},
    view:()=>({active:alive(),contexts:contexts.size,pending:tasks.size}),
    async close(){closed=true;for(const p of probes)p.abort();const disposals=[...contexts].map(c=>c.dispose());const results=await Promise.allSettled([...disposals,...tasks]);if(results.slice(0,disposals.length).some(r=>r.status==='rejected'))throw Error('对话资源未完整释放，请重试停用');}
  });return service;
}
module.exports={createDialogueRuntime};

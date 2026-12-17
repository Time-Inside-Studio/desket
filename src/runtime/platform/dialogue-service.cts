const Factory=require('../ai-factory.cjs');
const unavailable=()=>Error('角色对话插件已停用，请在插件启用“角色对话与模型路由”。');
function createDialogueHandle(getService,options){
  let source=null,current=null,disposed=false;const contexts=new Set<{view():{stopped:boolean;pending:number};dispose():Promise<void>}>();
  function resolve(){
    if(disposed||options.signal?.aborted)throw unavailable();
    const next=getService();
    if(next!==source){if(current)void current.dispose().catch(()=>{});source=next;current=null;}
    if(!next)throw unavailable();
    if(!current){current=next.create(options,{admitted:()=>!disposed&&getService()===next});contexts.add(current);}
    for(const context of contexts)if(context.view().stopped&&!context.view().pending)contexts.delete(context);
    return current;
  }
  const ai={validateCanonResponse:(...args:unknown[])=>resolve().ai.validateCanonResponse(...args),endpoint:Factory.endpoint,outputLimit:Factory.outputLimit,outputBudget:Factory.outputBudget};
  for(const method of ['reply','replyTurn'])ai[method]=input=>{
    try{const session=resolve();return session.run(signal=>session.ai[method]({...input,signal}),input.signal);}catch(error){return Promise.reject(error);}
  };
  const handle={ai,
    get enabled(){return !disposed&&!options.signal?.aborted&&!!getService();},
    get owner(){return handle.enabled?resolve().owner:null;},
    refresh(){if(disposed)return;if(source!==getService()){if(current)void current.dispose().catch(()=>{});source=null;current=null;}},
    invalidate(){current?.invalidate();},
    run(fn,signal){try{return resolve().run(fn,signal);}catch(error){return Promise.reject(error);}},
    probe(fn){try{const session=resolve(),service=getService();return session.run(ownedSignal=>service.probe(signal=>fn(AbortSignal.any([ownedSignal,signal]))));}catch(error){return Promise.reject(error);}},
    sendChat(text,options){try{return resolve().sendChat(text,options);}catch(error){return Promise.reject(error);}},
    backgroundReply(...args){try{return resolve().backgroundReply(...args);}catch(error){return Promise.reject(error);}},
    async dispose(){disposed=true;await Promise.all([...contexts].map(context=>context.dispose()));contexts.clear();source=current=null;}
  };return Object.freeze(handle);
}
module.exports={createDialogueHandle};

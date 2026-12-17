const disabled=()=>({error:'本地互动插件已停用，请在插件启用。',bodyInteractionBlocked:true});
// A new provider creates a fresh per-role context. Stopped roles cannot create
// one even when the provider is subsequently re-enabled.
function createInteractionHandle(getService,services){
  const fixed={touchWaiter:{pending:null},bathWindow:null,bathSession:null,cancelWait(){},scheduleTouchLibrary(){},armTouchMidnight(){},quiesce(){},dispose(){}};
  for(const key of ['speakLocal','beginTouch','doAction','hug','shortVoice','startBath','advanceBath'])fixed[key]=disabled;
  const contexts=new Set<{view():{disposed:boolean};quiesce():Promise<void>;dispose():Promise<void>}>();let source=null,current=null,disposed=false,stopped=false;
  function resolve(){
    if(disposed||stopped||services.quitting||services.signal?.aborted)return fixed;
    for(const context of contexts)if(context.view().disposed)contexts.delete(context);
    const next=getService();
    if(next!==source){source=next;current=null;}
    if(!next)return fixed;
    if(!current){current=next.create(services,{admitted:()=>!stopped&&!disposed&&getService()===next});contexts.add(current);current.start();}
    return current;
  }
  const handle={get owner(){return resolve().view?.().owner||null;},get enabled(){return !disposed&&!stopped&&!services.quitting&&!services.signal?.aborted&&!!getService();},start:()=>resolve(),
    async quiesce(){stopped=true;await Promise.all([...contexts].map(context=>context.quiesce()));},
    async dispose(){stopped=true;await Promise.all([...contexts].map(context=>context.dispose()));services.signal?.removeEventListener('abort',abort);contexts.clear();disposed=true;current=source=null;}};
  function abort(){
    // Abort events are synchronous. Revoke waits before shutdown awaits tasks,
    // then cancel the role's borrowed generator while its write lease is held.
    void handle.quiesce().catch(()=>{});services.cancelGeneration?.();
  }
  if(services.signal?.aborted)abort();else services.signal?.addEventListener('abort',abort,{once:true});
  for(const key of ['touchWaiter','bathWindow','bathSession'])Object.defineProperty(handle,key,{get:()=>resolve()[key]});
  for(const key of ['speakLocal','beginTouch','doAction','hug','shortVoice','startBath','advanceBath','cancelWait','scheduleTouchLibrary','armTouchMidnight'])handle[key]=(...args)=>resolve()[key](...args);
  return Object.freeze(handle);
}
module.exports={createInteractionHandle};

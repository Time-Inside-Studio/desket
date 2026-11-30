// @ts-nocheck — Existing JavaScript contracts need explicit types.
function createCareHandle(getService,{epoch=()=>0,state=()=>null,save,sleeping=()=>false,signal,clock=Date.now}={}){
  let source=null,current=null,disposed=false,anchor=0;const contexts=new Set();
  function resolve(){
    if(disposed||signal?.aborted)return null;
    const next=getService();
    if(next!==source){source=next;current=null;anchor=next?Math.max(clock(),epoch()||0):0;}
    if(!next)return null;
    if(!current){current=next.create({state,save,sleeping,clock});contexts.add(current);}
    return current;
  }
  // Initial loading must honor the persisted resume boundary, without dropping
  // ordinary offline advancement each time a process is started.
  source=getService();anchor=epoch()||0;
  const handle={get enabled(){return !!resolve();},get owner(){return resolve()?.owner||null;},
    status(s,cooldowns={},now=clock()){
      return {enabled:handle.enabled,owner:handle.owner,hunger:s.hunger,energy:s.energy,cleanliness:s.cleanliness,careMode:s.settings.careMode,
        cooldowns:Object.fromEntries(Object.entries({...cooldowns,feed:60000,pet:10000,play:60000}).map(([key,ms])=>[key,Math.max(0,ms-(now-(s.interactions[key]??-Infinity)))]))};
    },
    advance(s,now,offline,sleep){const service=resolve();if(service){s.lastUpdated=Math.max(s.lastUpdated,Math.min(now,anchor));service.advance(s,now,offline,sleep);}else s.lastUpdated=now;return s;},
    ready:(...args)=>resolve()?.ready(...args)||'',
    apply(...args){const service=resolve();if(!service)return false;service.apply(...args);return true;},
    refresh(){resolve();},dispose(){disposed=true;for(const context of contexts)context.dispose();contexts.clear();current=source=null;}
  };return Object.freeze(handle);
}
module.exports={createCareHandle};

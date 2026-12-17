const crypto=require('node:crypto'),Policy=require('./care-policy.cjs');
function createCareRuntime(){
  const sessions=new Set<any>();let closed=false,closing=false;
  return Object.freeze({create(ports: {state?:()=>any;clock?:()=>number;sleeping?:boolean;save?:()=>void}={}){
    if(closed||closing)throw Error('养成与关系服务已停止');
    const owner=crypto.randomUUID();let stopped=false,settled=false;
    const assertOpen=()=>{if(closed||closing||stopped)throw Error('养成与关系服务已停止');};
    const session={owner,get enabled(){return !closed&&!closing&&!stopped;},
      advance(...args){assertOpen();return Policy.advance(...args);},
      ready(...args){assertOpen();return Policy.ready(...args);},apply(...args){assertOpen();return Policy.apply(...args);},
      close(){
        if(stopped)return;
        // Retain the failed session for a retry. The successful settlement is
        // never advanced twice when persistence fails after the calculation.
        const state=ports.state?.();
        if(state&&!settled){Policy.advance(state,(ports.clock||Date.now)(),false,ports.sleeping);settled=true;}
        if(state)ports.save?.();
        stopped=true;sessions.delete(session);
      },dispose(){stopped=true;sessions.delete(session);}};
    sessions.add(session);return Object.freeze(session);
  },close(){closing=true;for(const session of sessions)session.close();closed=true;},view:()=>({closed,sessions:sessions.size})});
}
module.exports={createCareRuntime};

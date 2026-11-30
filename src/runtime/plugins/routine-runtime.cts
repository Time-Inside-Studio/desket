// @ts-nocheck — Existing JavaScript contracts need explicit types.
function createRoutineRuntime(){
  const {Behavior,Orientation,automaticSleep}=require('./routine-policy.cjs'),contexts=new Set();let closed=false;
  return Object.freeze({automaticSleep:(s,now)=>!closed&&automaticSleep(s,now),create({random=Math.random,now=Date.now()}={}){
    if(closed)throw Error('活动与作息服务已停止');
    const behavior=new Behavior(random),orientation=new Orientation(random);let nextProactive=now+20*60000,disposed=false;
    const step=behavior.step.bind(behavior),choose=orientation.choose.bind(orientation);
    behavior.step=(...args)=>disposed?'fixed':step(...args);
    orientation.choose=(now,options={})=>disposed?(options.sleeping?'sitting':options.pose):choose(now,options);
    const context=Object.freeze({behavior,orientation,proactive({now,lastInteraction,state,blocked,dialogue}){
      if(disposed||blocked||now<nextProactive||now-lastInteraction<2*60000||!state.settings.proactive)return null;
      nextProactive=now+20*60000;
      const kind=state.careEnabled!==false&&state.hunger<(state.settings.careMode==='light'?45:25)?'hungry':state.careEnabled!==false&&state.energy<(state.settings.careMode==='light'?40:20)?'tired':'familiar';
      return {...dialogue.context(state,kind),proactive:true};
    },dispose(){if(disposed)return;disposed=true;behavior.reset();orientation.phaseKey=null;orientation.back=false;orientation.frontUntil=0;contexts.delete(context);}});
    contexts.add(context);return context;
  },close(){closed=true;for(const context of [...contexts])context.dispose();},view:()=>({closed,contexts:contexts.size})});
}
module.exports={createRoutineRuntime};

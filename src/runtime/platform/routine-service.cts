// Stable compatibility handles only. All autonomous policy lives in the
// provider. Never retain a stopped provider across disable/re-enable.
function createRoutineHandle(getService){
  const fixed={behavior:{phase:'idle',phaseId:0,until:0,reset(){},step:()=> 'fixed'},orientation:{attend(){},choose:(_now,{pose,sleeping})=>sleeping?'sitting':pose},proactive:()=>null};
  let source=null,current=null,disposed=false;
  function resolve(){
    if(disposed)return fixed;
    const next=getService();
    if(next!==source){current?.dispose();current=null;source=next;}
    if(!next)return fixed;
    return current||=(next.create());
  }
  function handle(key){return new Proxy({}, {get(_target,field){const value=resolve()[key],item=value[field];return typeof item==='function'?item.bind(value):item;},set(_target,field,value){resolve()[key][field]=value;return true;}});}
  return Object.freeze({behavior:handle('behavior'),orientation:handle('orientation'),
    automaticSleep:(s,now)=>!disposed&&(getService()?.automaticSleep(s,now)??false),
    proactive:options=>resolve().proactive(options),
    dispose(){if(disposed)return;current?.dispose();current=null;source=null;disposed=true;}
  });
}
module.exports={createRoutineHandle};

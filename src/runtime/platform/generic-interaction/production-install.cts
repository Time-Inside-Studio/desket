'use strict';
const {createProductionHost}=require('./production-host.cjs');

// Install one owner for the world's automatic reactions. Failure to obtain
// profiles or a lease falls back to the world's existing local contact path.
function installProductionInteractions({world,settings,library,budget,config,chatConfig,createHost=createProductionHost,interval=80,resolveProfiles=null,getPackageGeneration=null}){
 if(!world||world.contactHandler||world.releaseHandler)throw Error('共同互动处理器已安装或世界不可用');
 const host=createHost({world,settings,library,budget,config,chatConfig,resolveProfiles,getPackageGeneration});let closed=false;
 const contact=({instanceIds,contactKey,event,pressure,phase,initiator,deadline})=>{
  if(closed)return null;
  const kind=contactKey.startsWith('seat:')?'seat':event==='edge-squeeze'?'squeeze':['above-pressure','below-pressure'].includes(event)&&pressure>18?'pressure':'push';
  try{const task=host.dispatch({kind,phase,ids:instanceIds,key:contactKey,localEvent:event,initiator},new AbortController().signal,deadline);task?.done.catch(()=>{});return task;}catch{return null;}
 };
 contact.sustainedPressure=true;
 const release=({instanceIds,releaseKey,deadline})=>{
  if(closed)return null;
  try{const task=host.dispatch({kind:'release',phase:'release',ids:instanceIds,key:releaseKey},new AbortController().signal,deadline);task?.done.catch(()=>{});return task;}catch{return null;}
 };
 world.contactHandler=contact;world.releaseHandler=release;
 const timer=setInterval(()=>host.tick(),interval);timer.unref?.();
 return {host,close(){if(closed)return;closed=true;clearInterval(timer);if(world.contactHandler===contact)world.contactHandler=null;if(world.releaseHandler===release)world.releaseHandler=null;host.close();}};
}
module.exports={installProductionInteractions};

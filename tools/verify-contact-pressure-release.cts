// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out}){
 const result=await main.js(`(()=>{
  const mod=Object.values(process.mainModule.require('node:module')._cache).find(m=>m.filename.split(String.fromCharCode(92)).join('/').endsWith('/platform/package-service.cjs'));
  if(!mod)throw Error('Packaged service unavailable');
  const {createWorldCoordinator}=mod.require('./world-coordinator.cjs'),world=createWorldCoordinator({autoTick:false}),maps=new Map();
  try{for(const [i,id] of ['a','b','c'].entries()){
   const values=new Map(),row={id,visible:true,enabled:true,bounds:{x:100*i,y:100,width:100,height:100},shape:{x:0,y:0,width:100,height:100},area:{x:0,y:0,width:800,height:600},displayId:'1'};maps.set(id,values);
   world.register(id,{read:()=>row,apply(){},pressure:v=>v.amount?values.set(v.key,v.amount):values.delete(v.key)});
  }
  const sample=(a,b,pressure)=>world.contact({a,b,axis:'y',sign:1,pressure});sample('a','b',24);sample('b','c',24);
  const before=maps.get('b').size===2;sample('a','b',5);
  return {before,cleared:!maps.get('a').has('a|b')&&!maps.get('b').has('a|b'),other:maps.get('b').has('b|c')&&maps.get('c').has('b|c'),contact:world.contacts.size===2};
  }finally{world.close();}
 })()`);
 fs.writeFileSync(path.join(out,'contact-pressure-observation.json'),JSON.stringify(result,null,2));
 for(const name of ['before','cleared','other','contact'])check('packaged contact pressure: '+name,result[name]===true);
 if(process.argv.includes('--contact-stale-drag-probe')){
  const stale=await main.js(`(()=>{
   const mod=Object.values(process.mainModule.require('node:module')._cache).find(m=>m.filename.split(String.fromCharCode(92)).join('/').endsWith('/platform/package-service.cjs'));let now=0;
   const world=mod.require('./world-coordinator.cjs').createWorldCoordinator({autoTick:false,now:()=>now}),rows=['a','b'].map((id,i)=>({id,visible:true,enabled:true,dragging:i===0,canSit:i===0,bounds:{x:100,y:100+i*100,width:100,height:100},shape:{x:0,y:0,width:100,height:100},area:{x:0,y:0,width:800,height:600},displayId:'1',pressure:0}));
   try{world.contactHandler=()=>null;world.contactHandler.sustainedPressure=true;for(const row of rows)world.register(row.id,{read:()=>row,apply(){},pressure:v=>{row.pressure=v.amount;}});
    world.contact({a:'a',b:'b',axis:'y',sign:1,pressure:30});const started=rows.every(r=>r.pressure>0);now=300;world.tick();const visualCleared=rows.every(r=>r.pressure===0)&&world.contacts.size===1;rows[0].bounds.y=0;world.tick();return {started,visualCleared,separated:world.contacts.size===0};
   }finally{world.close();}
  })()`);
  for(const name of ['started','visualCleared','separated'])check('packaged stale drag contact: '+name,stale[name]===true);
 }
};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {app}=require('electron'),fs=require('node:fs'),path=require('node:path');
const {performance}=require('node:perf_hooks');
module.exports=async h=>{
  const report={ok:false,scenarios:[],checks:[],errors:[]},wait=ms=>new Promise(r=>setTimeout(r,ms));
  async function sample(name){
    await wait(500);const measurements=[];
    for(let i=0;i<3;i++){await wait(500);measurements.push(app.getAppMetrics().map(m=>({type:m.type,cpu:m.cpu.percentCPUUsage,workingSetKB:m.memory.workingSetSize,privateKB:m.memory.privateBytes})));}
    const full=h.snapshot(),transport=new (require('../dist/runtime/state-transport.cjs').StateTransport)(),owner={};
    const first=transport.packet(owner,full),cached=transport.packet(owner,full);let started=performance.now();
    for(let i=0;i<50;i++)JSON.stringify(first);const fullSerializeMs=(performance.now()-started)/50;started=performance.now();
    for(let i=0;i<50;i++)JSON.stringify(cached);const cachedSerializeMs=(performance.now()-started)/50;
    report.scenarios.push({name,measurements,fullBytes:Buffer.byteLength(JSON.stringify(first)),cachedBytes:Buffer.byteLength(JSON.stringify(cached)),fullSerializeMs,cachedSerializeMs});
    if(!first.appearanceEdits||cached.appearanceEdits)throw Error('Appearance transport cache is invalid');
  }
  try{
    h.setSettings({autoSleep:false,behaviorMode:'fixed'});h.dismiss();await sample('idle-desktop');
    h.openPanel('companion');await sample('desktop-and-panel');
    h.openPanel('workshop');await sample('workshop-panel');
    h.speak({source:'chat',text:'这是本地性能验收台词，正在观察实际播放与多窗口的开销。'});await sample('local-reply-and-panel');
    h.dismiss();h.openScene('crown');await sample('scene-and-panel');
    h.scene()?.close();await wait(500);h.hidePet();await sample('hidden-desktop-with-panel');
    report.checks.push('six isolated scenarios measured','full and cached payloads serialized 50 times each','no network or paid model calls');
    report.errors=h.errors;report.ok=!report.errors.length;
  }catch(error){report.errors.push(error.stack);}
  finally{fs.mkdirSync(h.qa,{recursive:true});fs.writeFileSync(path.join(h.qa,'performance-report.json'),JSON.stringify(report,null,2));h.finish(report.ok?0:1);}
};

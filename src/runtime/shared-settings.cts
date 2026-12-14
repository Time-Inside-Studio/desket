// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const {atomic}=require('./character-library.cjs');
const SETTINGS=['height','cursorScale','performanceMode','alwaysOnTop','walking','autoSleep','sleepStart','sleepEnd','lockPosition','lockSize','focusMode','clickThrough','toolbarAutoHide','startPanel','proactive','sceneSound','voiceSound','voiceVolume','behaviorMode','careMode','displayId','activityArea'];
const AI=['baseUrl','model','maxOutputTokens','vision','visionVerified','visionTarget'];
const ROUTE=['baseUrl','model','provider','enabled','maxOutputTokens','timeoutMs'];
const pick=(value,keys)=>Object.fromEntries(keys.filter(k=>Object.hasOwn(value||{},k)).map(k=>[k,value[k]]));
class SharedSettings{
  constructor(root){
    this.file=path.join(root,'shared-settings.json');this.error='';this.data={version:1,settings:{},ai:{},routes:{},image:{}};
    const read=file=>JSON.parse(fs.readFileSync(file,'utf8'));
    if(fs.existsSync(this.file))try{const raw=read(this.file);if(raw.version!==1||!raw.settings||!raw.ai||!raw.routes)throw Error('invalid');this.data=raw;}catch{this.error='公共设置无法读取，原文件已保留；当前角色沿用自己的设置。';}
    else{
      try{const legacy=read(path.join(root,'state.json'));this.data.settings=pick(legacy.settings,SETTINGS);this.data.ai=pick(legacy.ai,AI);}catch{}
      try{const legacy=read(path.join(root,'companion.json'));for(const [role,r]of Object.entries(legacy.routes||{}))this.data.routes[role]=pick(r,ROUTE);this.data.image=pick(legacy.image,['baseUrl','model']);}catch{}
    }
    this.serial=JSON.stringify(this.data);
  }
  state(value){return {...value,settings:{...value.settings,...pick(this.data.settings,SETTINGS)},ai:{...value.ai,...pick(this.data.ai,AI)}};}
  companion(value){for(const [role,r]of Object.entries(this.data.routes||{}))if(value.routes[role])Object.assign(value.routes[role],pick(r,ROUTE));value.image={...value.image,...pick(this.data.image,['baseUrl','model'])};return value;}
  capture(state,companion){
    if(this.error)throw Error(this.error);const next=structuredClone(this.data);next.settings=pick(state.settings,SETTINGS);next.ai=pick(state.ai,AI);
    if(companion){for(const [role,r]of Object.entries(companion.routes))next.routes[role]=pick(r,ROUTE);next.image=pick(companion.image,['baseUrl','model']);}
    const serial=JSON.stringify(next);if(serial!==this.serial||!fs.existsSync(this.file)){atomic(this.file,next);this.data=next;this.serial=serial;}
  }
}
module.exports={SharedSettings,SETTINGS,AI,ROUTE};

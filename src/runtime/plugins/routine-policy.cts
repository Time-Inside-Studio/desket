// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Package-independent activity policy. Window motion and care statistics have
// separate owners; this policy never writes a profile or starts a timer.
class Behavior {
  constructor(random=Math.random){this.random=random;this.phase='idle';this.until=0;this.phaseId=0;}
  reset(now=0){this.phase='idle';this.until=now+12000;this.phaseId++;}
  step(now,{free=false,paused=false,tired=false}={}){
    if(!free){this.reset(now);return 'fixed';}
    if(paused){this.until=Math.max(this.until,now+4000);return 'paused';}
    if(now>=this.until){const r=this.random();this.phase=tired?'sit':this.phase==='walk'?'idle':r<.58?'walk':r<.82?'sit':'idle';this.phaseId++;this.until=now+(this.phase==='walk'?4500+this.random()*5500:16000+this.random()*18000);}
    return this.phase;
  }
}
class Orientation {
  constructor(random=Math.random){this.random=random;this.phaseKey=null;this.back=false;this.frontUntil=0;}
  attend(now,duration=0){this.frontUntil=Math.max(this.frontUntil,now+duration+2000);}
  choose(now,{free=false,phase='idle',phaseId=0,pose='standing',outfit='work',sleeping=false,walking=false,speaking=false,available}={}){
    if(sleeping)return 'sitting';
    if(!free){this.phaseKey=null;return pose;}
    const base=phase==='sit'?'sitting':'standing',key=phase+':'+phaseId;
    if(key!==this.phaseKey){this.phaseKey=key;this.back=['idle','sit'].includes(phase)&&this.random()<.25;}
    if(speaking)this.attend(now);
    const back='back-'+base;
    return this.back&&!walking&&!speaking&&now>=this.frontUntil&&available?.[back]?.bodies[outfit]?back:base;
  }
}
function automaticSleep(s,now){
  if(!s.settings.autoSleep)return false;
  const h=new Date(now).getHours(),{sleepStart:a,sleepEnd:b}=s.settings;
  return a<b?h>=a&&h<b:a>b?h>=a||h<b:false;
}
module.exports={Behavior,Orientation,automaticSleep};

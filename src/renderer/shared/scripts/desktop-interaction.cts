// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){
  const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.DesketDesktopInteraction=api;
})(typeof window!=='undefined'?window:globalThis,()=>{
  const durations={jump:900,hug:2000},positive=new Set(['amused','comic']);
  const identity=()=>({x:0,y:0,scale:1});
  function cue(line){
    if(line?.source==='desktop-hug')return {happiness:0,desktopAction:'hug',manual:true};
    if(line?.source!=='chat'||line.channel!=='desktop'||line.canon?.status==='fallback')return null;
    const diagnostic=line.moodDiagnostic,plan=diagnostic?.finalPlan;
    if(!plan||['disabled','planner-failed','planner-busy','dialogue-fallback','canonical-replacement','text-rule-fallback'].includes(diagnostic.reason)||diagnostic.fallbackLevel==='text')return null;
    return {happiness:plan.happiness===3?3:0,desktopAction:plan.intent!=='decline'&&plan.desktopAction==='hug'?'hug':'none',manual:false};
  }
  class Player{
    constructor(){this.pending=null;this.active=null;this.last={jump:-Infinity,hug:-Infinity};this.serial=0;}
    prepare(line,allowed=true){
      this.cancel();const value=allowed&&cue(line);
      if(value&&(value.happiness===3||value.desktopAction==='hug'))this.pending={...value,id:line.id,version:line.playbackVersion||1};
    }
    frame(frame,now){
      const p=this.pending;
      if(!p||frame?.id!==p.id||frame.version!==p.version)return null;
      const type=p.desktopAction==='hug'?'hug':positive.has(frame.emotion)?'jump':null;
      if(!type)return null;
      this.pending=null;
      if(!p.manual&&now-this.last[type]<(type==='hug'?90000:30000))return null;
      this.last[type]=now;
      return this.active={token:++this.serial,id:p.id,version:p.version,type,start:now,duration:durations[type]};
    }
    tick(now){if(this.active&&now>=this.active.start+this.active.duration){this.active=null;return true;}return false;}
    cancel(){const changed=!!this.pending||!!this.active;this.pending=null;this.active=null;return changed;}
  }
  function shake(event,now){
    const t=now-event.start-350;
    if(event.type!=='hug'||t<0||t>=180)return {x:0,y:0};
    const wave=Math.sin(t/180*Math.PI*6)*2*(1-t/180);
    return {x:wave,y:wave*.45};
  }
  function sample(event,now){
    if(!event||!Object.hasOwn(durations,event.type))return identity();
    const t=now-event.start;if(t<0||t>=durations[event.type])return identity();
    if(event.type==='jump')return {x:0,y:-8*Math.sin(t/450*Math.PI)**2,scale:1};
    const progress=t<350?1-(1-t/350)**3:t<1450?1:(1-(t-1450)/550)**3;
    const s=shake(event,now);return {...s,scale:1+.08*progress};
  }
  // Constrain the visible silhouette to both the canvas and the display viewport.
  function fit(transform,box,limits){
    const cx=box.x+box.width/2,bottom=box.y+box.height;
    const room=Math.min((cx-limits.left)*2/Math.max(1,box.width),(limits.right-cx)*2/Math.max(1,box.width),(bottom-limits.top)/Math.max(1,box.height));
    const scale=Math.min(transform.scale,Math.max(1,room));
    const left=cx-box.width*scale/2,right=cx+box.width*scale/2,top=bottom-box.height*scale;
    const clamp=(v,lo,hi)=>lo<=hi?Math.max(lo,Math.min(hi,v)):0;
    return {scale,x:clamp(transform.x,limits.left-left,limits.right-right),y:clamp(transform.y,limits.top-top,limits.bottom-bottom)};
  }
  function inverse(x,y,transform,pivot){return {x:pivot.x+(x-pivot.x-transform.x)/transform.scale,y:pivot.y+(y-pivot.y-transform.y)/transform.scale};}
  return {Player,cue,sample,shake,fit,inverse,durations,positive};
});

// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.PetEdgeMotion=api;})(typeof globalThis!=='undefined'?globalThis:this,()=>{
  const profiles=Object.freeze({
    kumade:Object.freeze({label:'示例角色C · 慢慢加速',duration:1650,power:2.4,bounces:0}),
    bunji:Object.freeze({label:'示例角色 · 稳步加速',duration:1150,power:2.4,bounces:0}),
    tojiro:Object.freeze({label:'示例角色B · 快速冲入',duration:480,power:2.4,bounces:2}),
    generic:Object.freeze({label:'通用 · 平稳加速',duration:1250,power:2.2,bounces:0})
  });
  const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function profile(id){return profiles[id]||profiles.generic;}
  function intentDistance(depth){return clamp(depth*.45,32,80);}
  function sample(id,side,elapsed,from=0){
    const p=profile(id),t=clamp(elapsed/p.duration,0,1),progress=from+(1-from)*Math.pow(t,p.power);
    if(t<1)return {phase:'entering',progress,inward:0,bounce:0,done:false};
    // Two dissipating ballistic arcs after the bottom impact; no penetration.
    const arcs=p.bounces&&side==='bottom'?[{duration:210,height:13},{duration:150,height:6.5}]:[];
    let rest=elapsed-p.duration;
    for(let i=0;i<arcs.length;i++){const a=arcs[i];if(rest<a.duration){const u=clamp(rest/a.duration,0,1);return {phase:'bouncing',progress:1,inward:4*a.height*u*(1-u),bounce:i+1,done:false};}rest-=a.duration;}
    return {phase:'held',progress:1,inward:0,bounce:0,done:true};
  }
  return {profiles,profile,intentDistance,sample};
});

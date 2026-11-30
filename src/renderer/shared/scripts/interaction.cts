// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){
  const node=typeof module==='object'&&module.exports;
  const createInteraction=(options={})=>factory(options);
  let legacy;
  const api={createInteraction,initializeLegacy(options){const next=createInteraction(options);legacy?.dispose();legacy=next;return legacy;}};
  function current(){return legacy||(legacy=createInteraction({rules:node?require('./character-pack.cjs').active().read('interactionRules'):undefined}));}
  const shape=createInteraction();
  for(const key of Object.keys(shape))Object.defineProperty(api,key,{enumerable:true,get:()=>current()[key]});
  shape.dispose();
  if(node)module.exports=api;else root.DesketInteraction=api;
})(typeof globalThis!=='undefined'?globalThis:this,function({rules:initialRules}={}){
  const labels={},regions={},fallbackParts={};
  const canonicalPart=part=>part==='head'?'crown':part;
  const backOnly=new Set();let disposed=false;
  function configure(value){
    if(disposed)throw new Error('触摸上下文已释放');if(!value)return;
    const next=JSON.parse(JSON.stringify(value));
    for(const [target,source]of [[labels,next.labels],[regions,next.regions],[fallbackParts,next.fallbackParts]]){for(const key of Object.keys(target))delete target[key];Object.assign(target,source);}
    backOnly.clear();for(const part of next.backOnly||[])backOnly.add(part);
  }
  function dispose(){if(disposed)return;disposed=true;for(const table of [labels,regions,fallbackParts])for(const key of Object.keys(table))delete table[key];backOnly.clear();}
  configure(initialRules);
  function partForPose(part,pose='standing'){
    part=canonicalPart(part);
    // Old callers and delayed scene refreshes can still name the previous view's part.
    return (pose.startsWith('back-')?{crown:'occiput',torso:'back'}:{occiput:'crown',back:'torso',buttocks:'legs'})[part]||part;
  }
  function availableParts(pose='standing'){
    return [...new Set((regions[pose]||[]).map(row=>row[0]).concat(fallbackParts[pose]||[]))];
  }
  function updateButtons(container,pose){
    const back=pose.startsWith('back-'),available=availableParts(pose);
    container.querySelectorAll('[data-part]').forEach(button=>{
      const part=button.dataset.part;
      button.hidden=hiddenPart(part,back);
      button.disabled=!available.includes(part);
    });
  }
  function hiddenPart(part,back){return backOnly.has(part)?!back:back&&['crown','torso'].includes(part);}
  function contains(x,y,polygon){let inside=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const [a,b]=polygon[i],[c,d]=polygon[j];if(((b>y)!==(d>y))&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;}return inside;}
  function partAt(x,y,box,contentTop=0,mirrored=false,pose=contentTop>.1?'sitting':'standing'){
    if(disposed||!box||!(box.width>0)||!(box.height>0)||contentTop>=1)return null;
    let u=(x-box.x)/box.width;const v=((y-box.y)/box.height-contentTop)/(1-contentTop);
    if(u<0||u>1||v<0||v>1)return null;if(mirrored)u=1-u;
    for(const [part,polygon] of regions[pose]||regions.standing||[])if(contains(u,v,polygon))return part;
    return v>=.70&&availableParts(pose).includes('legs')?'legs':fallbackParts[pose]||null;
  }
  return {configure,dispose,partAt,labels,regions,contains,canonicalPart,partForPose,availableParts,hiddenPart,updateButtons};
});

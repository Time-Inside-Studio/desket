// @ts-nocheck — Existing JavaScript contracts need explicit types.
function createPresets(pack){
const base=structuredClone(pack.read('presets')),extra=structuredClone(pack.read('wardrobe')),clothing=structuredClone(pack.read('clothing'));
function annotated(scope,item){const {displayName,...meta}=clothing.annotations?.[scope+':'+item.id]||{};return {...item,...meta,name:displayName||item.name};}
const presets={...base,entries:{...base.entries,...extra.entries,...clothing.entries},substates:Object.fromEntries([...new Set([...Object.keys(base.substates),...Object.keys(extra.substates),...Object.keys(clothing.substates)])].map(k=>[k,[...(clothing.substates[k]||[]),...(base.substates[k]||[]),...(extra.substates[k]||[])].map(s=>annotated(k,s))])),assetPrivacy:{...base.assetPrivacy,...extra.assetPrivacy},images:{...base.images,...extra.images}};
if(pack.manifest.runtime.adapter==='bunji-v1'){
// Old menu records omitted their project and silently inherited the workshop default.
// Restore these bundled recipes from the corresponding authored material projects.
const closed={work:'长裤',casual:'便服',suit:'正装',shirt:'长裤',hanra:'长裤',swim:'泳装',underwear:'内裤'};
for(const [scope,items]of Object.entries(presets.substates))for(const item of items){
  const key=scope+':'+item.id;if(presets.entries[key])continue;
  const outfit=scope.split(':')[1];let project;
  if(item.name==='勃起'&&closed[outfit]){
    const source=items.find(i=>i.name==='材质 · '+closed[outfit]+'_勃起');
    project=source&&presets.entries[scope+':'+source.id];
  }else if(scope==='standing:matsuri'&&item.name.startsWith('张开（勃起）')){
    const source=items.find(i=>i.name==='张开（正常）');
    project=structuredClone(presets.entries[scope+':'+source.id]);
    const normal=presets.entries['standing:work:'+base.substates['standing:work'].find(i=>i.name==='张开（正常）').id];
    const aroused=presets.entries['standing:work:'+base.substates['standing:work'].find(i=>i.name==='张开（勃起）').id];
    const old=normal.states[0].layers.at(-1).frames[0],replacement=aroused.states[0].layers.at(-1).frames[0];
    for(const state of project.states)for(const layer of state.layers)layer.frames=layer.frames.map(id=>id===old?replacement:id);
  }else if(scope==='standing:zenra'&&item.name==='正常'||['standing:exposed','sitting:yukata'].includes(scope)&&item.name==='全裸外露（正常）')project=presets.entries[scope];
  if(project)presets.entries[key]={...structuredClone(project),id:item.id,name:item.name};
}
const standingWork=presets.substates['standing:work'].find(i=>i.wear==='shirtless'&&i.bodyKind==='aroused');
if(standingWork){
  const project=structuredClone(presets.entries[standingWork.sourceScope+':'+standingWork.sourceId]);
  const body=pack.read('appearance').composition.poses.standing.bodies.hanra.default;
  for(const state of project.states)for(const layer of state.layers)if(layer.slot==='body'){layer.follow=false;layer.frames=[body];}
  presets.entries['standing:work:'+standingWork.id]={...project,id:standingWork.id,name:standingWork.name};
}
// The unshod sitting recipe inherited the shoe overlay from its material preset.
const sittingWork=presets.substates['sitting:work'].find(i=>i.name==='勃起');
if(sittingWork){
  const parts=pack.read('layerCatalog').assets;
  const bare=parts.find(a=>a.source==='文次_股间_盘腿坐_长裤_勃起.png');
  const shoe=parts.find(a=>a.source==='文次_股间_盘腿坐_长裤_勃起_鞋.png');
  const project=presets.entries['sitting:work:'+sittingWork.id];
  if(bare&&shoe&&project)for(const state of project.states)for(const layer of state.layers)layer.frames=layer.frames.map(id=>id===shoe.id?bare.id:id);
}

}

Object.assign(presets.entries,structuredClone(base.authoringOverrides||{}));return presets;
}
module.exports={createPresets};

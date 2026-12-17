// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createEdgeEvents}=require('../../dist/runtime/edge-events-factory.cjs');
const ids=['edge-sit','edge-lift','edge-bottom','edge-top','edge-left','edge-right'];
function isolated(name,pack){
  const module={exports:{}},file=path.resolve(__dirname,'../../dist/runtime',name);
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,structuredClone,require:id=>{
    if(id==='./edge-events-factory.cjs')return isolated('edge-events-factory.cjs',pack);
    assert.equal(id,'./character-pack.cjs');assert.ok(pack,'cold load must not request character-pack');return pack;
  }});return module.exports;
}
test('cold wrapper and factory run all pure edge operations without loading a role',()=>{
  const api=isolated('edge-events.cjs');
  assert.deepEqual(Object.keys(api.labels),ids);assert.equal(api.isEdge('edge-top'),true);assert.equal(api.isEdge('toString'),false);
  assert.deepEqual(Object.values(api.labels),['底部下压坐下','向上提起起身','坐下后继续下压','顶边受挤','左边受挤','右边受挤']);
  assert.deepEqual(Array.from(api.targets('standing')),['edge-lift','edge-top','edge-left','edge-right']);
  const explicit=api.createEdgeEvents({behavior:{edge:{'edge-top':'selected'}}});assert.equal(explicit.local['edge-top'],'selected');
});
test('factory rejects missing or invalid explicit behavior without consulting active',()=>{
  const factory=isolated('edge-events-factory.cjs').createEdgeEvents;
  for(const behavior of [undefined,null,false,1,'behavior',[]])assert.throws(()=>factory({behavior}),/显式行为/);
  assert.throws(()=>factory(),/显式行为/);
  for(const edge of ['invalid',[],1])assert.throws(()=>factory({behavior:{edge}}),/映射无效/);
});
test('interleaved A/B responses snapshot input and isolate mutations without active',()=>{
  const packs=require('../../dist/runtime/character-pack.cjs'),active=packs.active;
  packs.active=()=>{throw Error('unexpected active');};
  try{
    const behavior={edge:Object.fromEntries(ids.map(id=>[id,'A '+id]))};
    const a=createEdgeEvents({behavior}),b=createEdgeEvents({behavior:{edge:Object.fromEntries(ids.map(id=>[id,'B '+id]))}});
    behavior.edge['edge-top']='changed';
    for(const id of ids){assert.equal(b.local[id],'B '+id);assert.equal(a.local[id],'A '+id);assert.equal(a.isEdge(id),true);}
    a.local['edge-top']='A edited';a.labels['edge-extra']='A only';
    assert.equal(b.local['edge-top'],'B edge-top');assert.equal(b.isEdge('edge-extra'),false);assert.equal(behavior.edge['edge-top'],'changed');
  }finally{packs.active=active;}
});
test('missing edge falls back as a whole while empty and partial maps remain unchanged',()=>{
  for(const edge of [undefined,null,false,0,''])assert.deepEqual(createEdgeEvents({behavior:{edge}}).local,Object.fromEntries(ids.map(id=>[id,'到屏幕边缘了。'])));
  for(const edge of [{},{'edge-top':'  原文\n台词  ','custom-event':'custom'}])assert.deepEqual(createEdgeEvents({behavior:{edge}}).local,edge);
  const api=createEdgeEvents({behavior:{}});
  assert.deepEqual(Object.keys(api.labels),ids);
  for(const pose of ['standing','back-standing'])assert.deepEqual(api.targets(pose),['edge-lift','edge-top','edge-left','edge-right']);
  for(const pose of ['sitting','back-sitting'])assert.deepEqual(api.targets(pose),['edge-sit','edge-bottom','edge-top','edge-left','edge-right']);
});
test('legacy local resolves only when read and keeps one selected snapshot',()=>{
  let activeReads=0,behaviorReads=0;const behavior={edge:{'edge-top':'legacy'}};
  const api=isolated('edge-events.cjs',{active(){activeReads++;return {read(key){assert.equal(key,'behavior');behaviorReads++;return behavior;}};}});
  api.targets('sitting');api.isEdge('edge-top');assert.equal(activeReads,0);
  const local=api.local;behavior.edge['edge-top']='changed';assert.equal(api.local,local);assert.equal(local['edge-top'],'legacy');
  assert.equal(activeReads,1);assert.equal(behaviorReads,1);
});
test('compatibility wrapper preserves the selected package event labels and response text',()=>{
  const edge=Object.fromEntries(ids.map(id=>[id,'样例 '+id])),legacy=isolated('edge-events.cjs',{active:()=>({read:()=>({edge})})});
  assert.deepEqual({...legacy.local},edge);assert.deepEqual({...legacy.labels},createEdgeEvents({behavior:{edge}}).labels);
});

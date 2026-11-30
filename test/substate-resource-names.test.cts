// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {resourceName,repair}=require('../tools/repair_substate_names.cts');
const assets=require('../assets/layered/catalog.json').assets;
const catalog=new Map(assets.map(a=>[a.id,a]));
function project(...sources){return {name:'旧名称',states:[{layers:sources.map(source=>{const row=assets.find(a=>a.source===source);assert.ok(row,source);return {visible:true,opacity:1,frames:[row.id]};})}]};}
test('names come from resources, not the incorrect existing label',()=>{
  assert.equal(resourceName(project('文次_股间_站立_便服_勃起.png'),catalog),'勃起');
  for(const [state,name] of [['平常','正常'],['勃起','勃起']]){
    assert.equal(resourceName(project('文次_股间_站立_便服_张开.png',`文次_性器_站立_${state}.png`),catalog),`张开（${name}）`);
    assert.equal(resourceName(project('文次_身体_盘腿坐_毛巾_全裸外露.png',`文次_性器_盘腿坐_${state}.png`),catalog),`全裸外露（${name}）`);
  }
});
test('mixed and duplicate resources remain explicit without modifying any layer',()=>{
  const p=project('文次_股间_盘腿坐_泳装_勃起.png','文次_股间_盘腿坐_泳装_张开.png','文次_性器_盘腿坐_平常.png');
  assert.equal(resourceName(p,catalog),'张开（正常，叠加勃起素材）');
  const raw={version:3,revision:3,substates:{'sitting:swim':[{id:'a',name:'勃起'},{id:'b',name:'张开（勃起）'}]},entries:{'sitting:swim:a':p,'sitting:swim:b':structuredClone(p)},assetPrivacy:{}};
  const original=structuredClone(raw),{next,changes}=repair(raw,assets);
  assert.deepEqual(raw,original);
  assert.equal(changes.length,2);
  assert.match(next.substates['sitting:swim'][1].name,/重复搭配 2/);
  for(const key of Object.keys(raw.entries))assert.deepEqual(next.entries[key].states,raw.entries[key].states);
  assert.deepEqual(next.assetPrivacy,raw.assetPrivacy);
  assert.deepEqual(repair(next,assets).next,next);
});
test('hidden resources do not affect names and unrelated names remain intact',()=>{
  const p=project('文次_性器_站立_勃起.png','文次_性器_站立_平常.png');
  p.states[0].layers[0].visible=false;
  assert.equal(resourceName(p,catalog),'正常');
  const raw={version:3,revision:1,substates:{'standing:work':[{id:'a',name:'自定义搭配'}]},entries:{'standing:work:a':project('文次_身体_站立_普通.png')}};
  assert.deepEqual(repair(raw,assets).next,raw);
});

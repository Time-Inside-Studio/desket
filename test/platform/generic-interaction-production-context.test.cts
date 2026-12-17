// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {profiles}=require('../../dist/runtime/platform/generic-interaction/production-context.cjs');
function fixture(){
 const participants=[{id:'instance-a',characterId:'a',version:'1'},{id:'instance-b',characterId:'b',version:'2'}];
 const source={identity:{summary:'A'},traits:['t'],speech:['s'],relationships:[
  {id:'valid',sourceIds:['source'],role:'同事'}, {id:'stale',sourceIds:['source']}, {id:'pending',sourceIds:['source']},
  {id:'missing',sourceIds:[]},{id:'conditional',sourceIds:['source'],requiresGroups:['later']},
  {id:'conditional2',sourceIds:['source'],conditions:['later']},{id:'spoiler',sourceIds:['source'],spoiler:true},
  {id:'branch',sourceIds:['source'],requiresBranch:'other-route'}, {id:'invalid-groups',sourceIds:['source'],requiresGroups:'invalid'},
  {id:'invalid-conditions',sourceIds:['source'],conditions:{route:'other'}},
  {id:'other',sourceIds:['source']},{id:'error',sourceIds:['source']}
 ]};
 const calls=[],library={resolve:(id,version)=>({read:()=>id==='a'?source:{relationships:[]}})},series={versions:()=>new Map(),context:versions=>({versions}),resolve:(id,version,r,versions,context)=>{calls.push({id,version,relation:r.id,target:versions.get('b').version,same:context.versions===versions});if(r.id==='error')throw Error('conflict');return {characterId:r.id==='other'?'c':'b',status:r.id==='pending'?'pending':'reviewed',...(r.id==='stale'?{warning:'stale'}:{})};}};
 return {participants,source,calls,library,settings:{series}};
}
test('production profiles resolve only eligible sourced relations against actual running versions',()=>{
 const f=fixture(),rows=profiles(f);assert.deepEqual(rows.get('instance-a').relationships,[{peerCharacterId:'b',role:'同事',attitude:'',sourceIds:['source']}]);
 assert.deepEqual(rows.get('instance-b').relationships,[]);assert.ok(f.calls.every(c=>c.version==='1'&&c.target==='2'&&c.same));assert.ok(!f.calls.some(c=>['missing','conditional','conditional2','spoiler','branch','invalid-groups','invalid-conditions'].includes(c.relation)));
});
test('spoiler opt-in does not admit conditional relations, and incompatible live versions are rejected',()=>{
 const f=fixture();assert.equal(profiles({...f,spoilers:true}).get('instance-a').relationships.length,2);
 assert.throws(()=>profiles({...f,participants:[...f.participants,{id:'other',characterId:'a',version:'3'}]}),/不同运行版本/);
 assert.throws(()=>profiles({...f,participants:[{id:'instance',characterId:'a'}]}),/版本缺失/);
});
test('actual series index drops a manual binding when its target profile changes',()=>{
 const {SeriesIndex}=require('../../dist/runtime/platform/series-index.cjs');let data={},revision='0';
 const packProfiles={a:{relationships:[{id:'peer',name:'同名',role:'同事',sourceIds:['origin']}]},b:{relationships:[]}};
 const items=['a','b'].map(characterId=>({characterId,version:'1',packageVersion:'1.0.0',name:'同名'}));
 const library={view:()=>({items}),resolve(id,v){if(!packProfiles[id]||v!=='1')throw Error('missing');return {read:()=>packProfiles[id]};}};
 const settings={liveRoles:new Map(),core:()=>({data:structuredClone(data),revision}),writeCore(d,r){assert.equal(r,revision);data=d;revision=String(+revision+1);}};
 const content={groupFor:()=> 'test'},series=settings.series=new SeriesIndex({settings,library,content});
 const participants=items.map((r,i)=>({id:'runtime-'+i,characterId:r.characterId,version:r.version}));
 assert.equal(profiles({settings,library,participants}).get('runtime-0').relationships.length,0);
 series.bind({characterId:'a',version:'1',relationId:'peer',targetCharacterId:'b',targetVersion:'1',revision});
 assert.equal(profiles({settings,library,participants}).get('runtime-0').relationships[0].peerCharacterId,'b');
 packProfiles.b.relationships.push({id:'changed',name:'changed'});
 assert.equal(profiles({settings,library,participants}).get('runtime-0').relationships.length,0);
});

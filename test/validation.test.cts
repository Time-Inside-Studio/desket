// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),{temporary}=require('./fixtures/temporary.cts');
const V=require('../dist/runtime/validation.cjs'),Store=require('../dist/runtime/companion-store.cjs');

test('old companion fields remain optional and validation does not default or strip extensions',t=>{
  const data=Store.defaults();delete data.image;delete data.qqInbox;
  delete data.routes.presentation.prompt;delete data.routes.presentation.maxOutputTokens;delete data.routes.presentation.timeoutMs;
  data.futureExtension={enabled:true};const original=structuredClone(data);
  assert.equal(Store.validate(data),data);assert.deepEqual(data,original);
  const dir=temporary(t,'validation-compat-');
  const file=path.join(dir,'companion.json');fs.writeFileSync(file,JSON.stringify(data));const store=new Store.Store(file);
  assert.equal(store.fatal,false);assert.deepEqual(store.data.qqInbox,[]);assert.equal(store.data.routes.presentation.prompt,'');
  assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8')),original);
});
test('schemas reject coercion, nonfinite numbers, illegal queues and capacity overflow',()=>{
  for(const mutate of [d=>d.version='1',d=>d.automaticMemory='false',d=>d.proactive.next=Infinity,d=>d.proactive.attempts='1',d=>d.qqInbox=[{id:'x',text:'x',status:'sending'}],d=>d.pending=Array.from({length:61},()=>({id:'x',text:'x'}))]){
    const data=Store.defaults();mutate(data);assert.throws(()=>Store.validate(data));
  }
});
test('UTF-16 storage limits cannot be bypassed with supplementary Unicode',()=>{
  const data=Store.defaults();const m=Store.putMemory(data,{text:'合成资料'});m.text='😀'.repeat(301);
  assert.throws(()=>Store.validate(data),/记忆/);
  m.text='😀'.repeat(300);assert.equal(Store.validate(data),data);
});
test('optional invalid expressions and appearance keep valid dialogue text',()=>{
  const {pack,canon}=require('./fixtures/companion.cts'),mood=require('../dist/runtime/mood-plan-factory.cjs').createMood({pack,canon});
  const decoded=require('../dist/runtime/dialogue-result.cjs').decode(JSON.stringify({segments:[{text:'收到。',emotion:'unknown'}],appearanceSegment:'0',appearanceSegments:[-1]}),{mood});
  assert.equal(decoded.text,'收到。');assert.equal(decoded.presentation,null);assert.equal(decoded.appearanceOffset,null);assert.deepEqual(decoded.appearanceOffsets,[null]);
});
test('memory extraction validates envelope separately from untrusted individual candidates',()=>{
  assert.equal(V.is('memoryEnvelope',{memories:[null,{text:'合成资料',quote:'资料'},'bad']}),true);
  assert.equal(V.is('memoryCandidate',null),false);assert.equal(V.is('memoryCandidate',{text:'合成资料',quote:'资料',future:true}),true);
  assert.equal(V.is('memoryEnvelope',{memories:Array(13).fill(null)}),false);
});
test('safe schema diagnostics never include input values or attacker property names',()=>{
  const value={text:'synthetic-sensitive-value',quote:123,'synthetic-private-field':'private'};
  assert.throws(()=>V.assert('memoryCandidate',value,'候选记忆格式无效'),error=>{
    const diagnostic=JSON.stringify(error.validation);assert.ok(error.validation.issues.length);
    assert.equal(diagnostic.includes('synthetic'),false);assert.equal(diagnostic.includes('123'),false);return true;
  });
});
test('schema-valid data still obeys calendar and message-slice business rules',()=>{
  const data=Store.defaults();data.events.push({id:'x',title:'合成事件',revision:1,confirmed:false,enabled:false,advanceHours:0,remindMinutes:0,channel:'desktop',when:'2026-02-30T09:00'});
  assert.throws(()=>Store.validate(data));data.events=[];
  data.outbox.push({id:'x',text:'收到',status:'pending',expires:1,parts:[{start:0,end:2,text:'错误'}],partIndex:0,nextSendAt:0});
  assert.throws(()=>Store.validate(data),/分句/);
});

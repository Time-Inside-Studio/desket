// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {MemorySearch}=require('../dist/runtime/memory-search.cjs'),Facts=require('../dist/runtime/memory-recall-facts.cjs'),StorageFacts=require('../dist/runtime/memory-concepts.cjs'),Store=require('../dist/runtime/companion-store.cjs');
const rows=values=>values.map(m=>({id:'m',topics:[],importance:50,updated:1,mentions:0,created:1,sources:['synthetic'],pinned:false,...m}));
for(const item of require('./fixtures/memory-enhancement-cases.json'))test('memory enhancement fixed case: '+item.name,()=>{
  const memories=rows(item.records||[{text:item.text,topics:item.topics||[],pinned:!!item.pinned}]),index=new MemorySearch(memories);
  const report=index.explain(item.query),actual=report.items.map(m=>m.id);
  assert.deepEqual(item.unordered?[...actual].sort():actual,item.unordered?[...item.expected].sort():item.expected);
  assert.deepEqual(index.search(item.query).map(m=>m.id),actual);
  const items=Facts.items(memories);
  for(const [key,field,wanted] of [['constraints','constraint',true],['notConstraints','constraint',false],['conflicts','conflict',true],['notConflicts','conflict',false]])for(const id of item[key]||[])assert.equal(!!items.find(m=>m.id===id)[field],wanted,key+':'+id);
});
test('explanations share ranking and limits, preserve all source/conflict text and never pick a truth by usage date',()=>{
  const index=new MemorySearch(rows([{id:'a',text:'用户喜欢咖啡',updated:999,sources:['user-a']},{id:'b',text:'用户不能喝咖啡',updated:1,sources:['user-b']}]));
  const report=index.explain('推荐一杯咖啡');assert.equal(report.items.length,2);assert.ok(report.items.every(m=>m.conflict));assert.equal(report.items.find(m=>m.id==='b').reasons.some(r=>r.kind==='constraint'),true);
  assert.deepEqual(report.items.find(m=>m.id==='a').sources,['user-a']);assert.deepEqual(index.rows.map(m=>m.updated),[999,1]);
  const many=new MemorySearch(rows(Array.from({length:9},(_,i)=>({id:String(i),text:'温水'+i}))));assert.equal(many.explain('温水').omitted.count,3);assert.equal(many.explain('温水').items.length,6);
  const long=new MemorySearch(rows(Array.from({length:4},(_,i)=>({id:String(i),text:'温水'+i+'。'.repeat(500)}))));const limited=long.explain('温水');assert.equal(limited.items.length,2);assert.equal(limited.omitted.characters,2);assert.ok(limited.characters<=1200);
});
test('fallback exposes its status and uses the same conservative classification without discarded memories',()=>{
  const index=new MemorySearch(rows([{id:'other',text:'朋友对花生过敏'},{id:'self',text:'用户不能喝牛乳'}]));index.index.search=()=>{throw Error('local failure');};
  const failed=index.explain('推荐饮料');assert.equal(failed.fallback,'query-failed');assert.deepEqual(failed.items.map(m=>m.id),['self']);assert.equal(failed.items[0].reasons[0].kind,'constraint');
  assert.equal(index.explain('吃什么').fallback,'index-unavailable');assert.equal(index.explain('吃什么').items.some(m=>m.id==='other'),false);
  index.sync([]);assert.equal(index.explain('推荐饮料').fallback,null);assert.equal(index.explain('推荐饮料').items.length,0);
});
test('retrieval facts do not change persisted concept merge or forgetting identities',()=>{
  assert.equal(StorageFacts.describe('用户不讨厌咖啡').category,'avoid');assert.equal(Facts.describe('用户不讨厌咖啡').constraint,false);
  const d=Store.defaults(),first=Store.putMemory(d,{text:'用户不能喝咖啡'});assert.equal(Store.putMemory(d,{text:'用户不能喝拿铁'}).id,first.id);
  Store.forget(d,first.id);assert.equal(Store.putMemory(d,{text:'用户不能喝美式'}),null);
  // New retrieval synonyms intentionally do not expand the old storage suppression key.
  assert.deepEqual(StorageFacts.describe('用户不能喝牛乳').keys,[]);assert.equal(Facts.describe('用户不能喝牛乳').constraint,true);
});
test('previewing a real synthetic store leaves bytes, revision, usage, mentions and directory contents unchanged',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'memory-preview-'));t.after(()=>{assert.ok(path.basename(dir).startsWith('memory-preview-'));fs.rmSync(dir,{recursive:true,force:true});});
  const store=new Store.Store(path.join(dir,'companion.json'));store.change(d=>Store.putMemory(d,{text:'用户不能喝牛乳',sources:['manual']}));
  const before=fs.readFileSync(store.file),names=fs.readdirSync(dir),revision=store.revision,data=structuredClone(store.data);
  for(let i=0;i<3;i++)assert.equal(store.explain('推荐饮料').items.length,1);
  assert.deepEqual(fs.readFileSync(store.file),before);assert.deepEqual(fs.readdirSync(dir),names);assert.equal(store.revision,revision);assert.deepEqual(store.data,data);
});

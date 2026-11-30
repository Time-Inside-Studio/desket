// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {MemorySearch,legacyRetrieve,retrieve}=require('../dist/runtime/memory-search.cjs'),Store=require('../dist/runtime/companion-store.cjs');
const rows=values=>values.map((m,i)=>({topics:[],importance:50,updated:1,mentions:0,created:1,fingerprint:'f'+i,sources:[],...m}));
for(const item of require('./fixtures/memory-search-cases.json'))test('memory search: '+item.name,()=>{
  const data={memories:rows(item.records)};assert.deepEqual(retrieve(data,item.query).map(m=>m.id),item.expected);
  if(item.legacyExpected)assert.deepEqual(legacyRetrieve(data,item.query).map(m=>m.id),item.legacyExpected);
});
test('indexes update changed content, discard deleted IDs and use live ranking metadata',()=>{
  const values=rows([{id:'b',text:'用户喜欢温水'},{id:'a',text:'用户喜欢温水'}]),search=new MemorySearch(values),index=search.index;
  assert.deepEqual(search.search('温水').map(m=>m.id),['a','b']);
  const replace=index.replace.bind(index);let replacements=0;index.replace=doc=>{replacements++;return replace(doc);};
  search.sync(values.map(m=>({...m,updated:m.id==='b'?2:1})));
  assert.equal(search.index,index);assert.equal(replacements,0);assert.equal(search.search('温水')[0].id,'b');
  search.sync(rows([{id:'b',text:'用户周末游泳'}]));assert.equal(replacements,1);
  assert.equal(search.search('温水').length,0);assert.equal(search.search('游泳')[0].id,'b');assert.equal(index.documentCount,1);
});
test('character indexes stay isolated and successful saves immediately apply edits and forgetting',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'memory-index-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const a=new Store.Store(path.join(dir,'a','companion.json')),b=new Store.Store(path.join(dir,'b','companion.json'));
  a.change(d=>Store.putMemory(d,{text:'用户喜欢 Minecraft'}));b.change(d=>Store.putMemory(d,{text:'用户周末游泳'}));
  assert.equal(a.retrieve('mine').length,1);assert.equal(b.retrieve('mine').length,0);
  assert.equal(new Store.Store(a.file).retrieve('mine').length,1);
  const id=a.data.memories[0].id;a.change(d=>d.memories[0].text='用户喜欢 Jazz');assert.equal(a.retrieve('mine').length,0);assert.equal(a.retrieve('jazz').length,1);
  a.change(d=>Store.forget(d,id));assert.equal(a.retrieve('jazz').length,0);
  assert.deepEqual(fs.readdirSync(path.dirname(a.file)).sort(),['companion.json','companion.json.bak']);
});
test('index failure cannot prevent saving or expose removed memories through fallback',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'memory-fallback-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const store=new Store.Store(path.join(dir,'companion.json'));
  store.searchIndex.index.add=()=>{throw Error('synthetic index failure');};
  assert.doesNotThrow(()=>store.change(d=>Store.putMemory(d,{text:'用户喜欢温水'})));assert.equal(store.searchIndex.healthy,false);
  assert.equal(store.retrieve('温水').length,1);store.change(d=>d.memories=[]);assert.equal(store.retrieve('温水').length,0);assert.equal(store.searchIndex.healthy,true);
  store.searchIndex.index.search=()=>{throw Error('synthetic query failure');};assert.deepEqual(store.retrieve('温水'),[]);
});
test('failed saves leave the live index and data unchanged',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'memory-reject-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const store=new Store.Store(path.join(dir,'companion.json'));
  store.change(d=>Store.putMemory(d,{text:'用户喜欢温水'}));assert.throws(()=>store.change(d=>{d.memories=[];d.automaticMemory='bad';}));assert.equal(store.retrieve('温水').length,1);
});
test('retrieval bounds and explicit development fallback work without persistent settings',()=>{
  const data={memories:rows(Array.from({length:9},(_,i)=>({id:String(i),text:'温水'+String(i)+'。'.repeat(398)})))};
  const found=retrieve(data,'温水');assert.ok(found.length<=6);assert.ok(found.reduce((n,m)=>n+m.text.length,0)<=1200);
  process.argv.push('--memory-search=legacy');try{const d={memories:rows([{id:'x',text:'Minecraft'}])};assert.deepEqual(retrieve(d,'mine'),[]);assert.equal(new MemorySearch(d.memories).search('Minecraft')[0].id,'x');}finally{process.argv.pop();}
});

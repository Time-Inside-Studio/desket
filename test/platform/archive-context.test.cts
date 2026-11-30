// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createArchive,panelOnly}=require('../../dist/runtime/character-archive-bridge.cjs');
function isolated(pack){
  const file=path.resolve(__dirname,'../../dist/runtime/character-archive-bridge.cjs'),module={exports:{}},local=createRequire(file);
  vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,require:id=>{
    if(id==='./character-pack.cjs'){assert.ok(pack,'explicit archive must not load character-pack');return pack;}
    return local(id);
  }});return module.exports;
}
function fixture(t,id){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'archive-'+id+'-'));
  assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,'note.md'),'# '+id+'\n  '+id+' 正文\n<script>仅原文</script>\n');fs.writeFileSync(path.join(root,'facts.json'),'{}');
  const files=[{id:'note',title:id+' 档案',group:id,relative:'note.md',file:'note.md'},{id:'facts',title:id+' 事实',group:id,relative:'facts.json',file:'facts.json'}];
  const relation={id:id+'-relation',instruction:id+' 前情'},fact={id:'Message_1_2',actor:id,ja:id+' ja',zhHans:id+' 事实',zhHant:id+' 繁中',en:id+' en'};
  let factsReads=0;const pack={read(key){if(key==='archive')return {files};if(key==='relationship')return relation;if(key==='facts'){factsReads++;return {evidence:{Message_1_2:fact}};}throw Error('unexpected '+key);},file(file){assert.ok(['note.md','facts.json'].includes(file));return path.join(root,file);}};
  const canon={profile:{identity:{summary:id},canonFacts:[{text:id+' 已核对'}],relationships:[{id:id+'-person'}],topicCoverage:[]},byId:new Map([['Message_1_1',{actor:id,ja:id+' 台词',zhHans:id+' 对白',zhHant:'',en:''}]])};
  const calls=[],shell={openPath:async file=>{calls.push(['open',file]);return '';},showItemInFolder:file=>calls.push(['reveal',file])};
  return {pack,canon,shell,root,files,calls,factsReads:()=>factsReads};
}
test('cold load, panel authorization and explicit construction never import character-pack',async t=>{
  const api=isolated(),f=fixture(t,'cold');assert.equal(typeof api.createArchive,'function');assert.equal(typeof api.panelOnly,'function');assert.ok(Object.keys(api).includes('files'));
  const archive=api.createArchive(f);assert.equal((await archive.read('catalog')).premise.id,'cold-relation');
  assert.match((await archive.read('document','note')).text,/cold 正文/);assert.equal((await archive.read('evidence','Message_1_2')).row.actor,'cold');assert.equal((await archive.open('note','open')).ok,true);
  assert.ok(api.panelOnly(()=>null,()=>{throw Error('forbidden');})({sender:{}}).error);
});
test('real A/B disk archives interleave with distinct catalogs, searches and lazy evidence without active',async t=>{
  const a=fixture(t,'A'),b=fixture(t,'B'),api=isolated(),aa=api.createArchive(a),bb=api.createArchive(b),Packs=require('../../dist/runtime/character-pack.cjs'),active=Packs.active;
  Packs.active=()=>{throw Error('unexpected active');};
  try{
    for(const [archive,f,id,priorReads]of [[aa,a,'A',0],[bb,b,'B',0],[aa,a,'A',1]]){
      const view=await archive.read('catalog');assert.equal(view.profile.identity.summary,id);assert.equal(view.premise.id,id+'-relation');assert.equal(view.relationships[0].id,id+'-person');assert.ok(view.files.every(row=>row.available));assert.equal(f.factsReads(),priorReads);
      assert.deepEqual((await archive.read('search',id+' 正文')).ids,['note']);assert.deepEqual((await archive.read('search',(id==='A'?'B':'A')+' 正文')).ids,[]);
      assert.equal((await archive.read('document','note')).text,fs.readFileSync(path.join(f.root,'note.md'),'utf8'));
      assert.equal((await archive.read('evidence','Message_1_1')).row.actor,id);assert.equal((await archive.read('evidence','Message_1_2')).row.actor,id);
      assert.equal((await archive.open('note','open')).ok,true);assert.equal((await archive.open('facts','reveal')).ok,true);
    }
    assert.equal(a.factsReads(),1);assert.equal(b.factsReads(),1);assert.ok(a.calls.every(row=>row[1].startsWith(a.root+path.sep)));assert.ok(b.calls.every(row=>row[1].startsWith(b.root+path.sep)));
  }finally{Packs.active=active;}
});
test('legacy files resolves once on access while default pack resolves only on an omitted argument',t=>{
  const f=fixture(t,'legacy');let activeReads=0;const api=isolated({active(){activeReads++;return f.pack;}});
  api.createArchive(f);assert.equal(activeReads,0);assert.equal(Object.getOwnPropertyDescriptor(api,'files').enumerable,true);
  assert.equal(api.files,f.files);assert.equal(api.files,f.files);assert.ok(Object.isFrozen(api.files));assert.equal(activeReads,1);
  api.createArchive({canon:f.canon,shell:f.shell});assert.equal(activeReads,2);api.createArchive(f);assert.equal(activeReads,2);
});
test('explicit archive keeps whitelist, size, source, shell failure and sender boundaries',async t=>{
  const f=fixture(t,'boundary'),archive=isolated().createArchive(f);
  for(const id of ['../note.md','C:\\Windows\\win.ini','__proto__',null,{}]){assert.ok((await archive.read('document',id)).error);assert.ok((await archive.open(id,'open')).error);}
  assert.ok((await archive.read('document','facts')).error);assert.ok((await archive.read('exec','note')).error);assert.ok((await archive.read('search','a'.repeat(101))).error);assert.ok((await archive.read('evidence','../note')).error);assert.ok((await archive.read('evidence','Message_999_0')).error);assert.ok((await archive.open('note','exec')).error);
  const big=createArchive({...f,io:{...fs,statSync:()=>({size:2*1024*1024+1})}});assert.match((await big.read('document','note')).error,/过大/);
  assert.ok((await createArchive({...f,shell:{openPath:async()=>'failed'}}).open('note','open')).error);
  assert.match((await createArchive({...f,pack:{...f.pack,file:()=>path.join(f.root,'app.asar','note.md')}}).open('note','open')).error,/归档/);
  const sender={},panel={webContents:sender,isDestroyed:()=>false};let calls=0;const guarded=panelOnly(()=>panel,()=>++calls);
  assert.ok(guarded({sender:{}}).error);assert.equal(calls,0);assert.equal(guarded({sender}),1);panel.isDestroyed=()=>true;assert.ok(guarded({sender}).error);assert.equal(calls,1);
  fs.unlinkSync(path.join(f.root,'note.md'));assert.match((await archive.read('document','note')).error,/不存在/);assert.match((await archive.open('note','open')).error,/不存在/);assert.equal((await archive.read('catalog')).files[0].available,false);
});

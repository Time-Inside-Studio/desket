// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const W=require('../dist/runtime/worldbook.cjs'),Backup=require('../dist/runtime/data-backup.cjs');
const {ProfileDatabase}=require('../dist/runtime/platform/profile-database.cjs');
const owner='example-work.bunji';
function fixture(){return {...W.empty(owner),entries:[{id:'festival',title:'祭典的鼓',keywords:['太鼓','DRUM'],content:'聊到太鼓时，可具体聊节奏和练习。',enabled:true,always:false,priority:5}]};}
function root(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-worldbook-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return dir;}
test('worldbook matches latest text with Unicode normalization and literal keywords, without mutating data',()=>{
  const book=fixture(),before=structuredClone(book);
  for(const text of ['一起打太鼓吧','Playing drum','ＤＲＵＭ']){const result=W.select(book,text);assert.equal(result.entries[0].included,true);assert.match(result.text,/节奏/);assert.ok(result.used<=book.budget);}
  assert.equal(W.select(book,'今天吃什么').text,'');assert.deepEqual(book,before);
  book.entries[0].keywords=['[a-z]+'];assert.equal(W.select(book,'abc').text,'');assert.ok(W.select(book,'[a-z]+').text);
});
test('disabled books and entries stay inactive; always-on, priority and exact-fit budgets are deterministic',()=>{
  const book=fixture();book.entries[0].always=true;
  book.entries.push({...book.entries[0],id:'second',title:'第二条',content:'另一条完整资料。',priority:10});
  const all=W.select(book,'');assert.deepEqual([...all.text.matchAll(/"title":"([^"]+)"/g)].map(x=>x[1]),['第二条','祭典的鼓']);
  const single={...book,entries:[book.entries[1]]},size=W.select(single,'').used;
  book.budget=Math.max(200,size);book.entries[0].content='长'.repeat(300);
  const limited=W.select(book,'');assert.equal(limited.entries[0].reason,'budget');assert.equal(limited.entries[1].included,true);assert.ok(limited.used<=book.budget);assert.doesNotMatch(limited.text,/长/);
  single.budget=Math.max(200,size);single.entries[0].content+='字'.repeat(single.budget-size);
  const exact=W.select(single,'');assert.equal(exact.used,single.budget);assert.equal(exact.entries[0].included,true);
  book.enabled=false;assert.ok(W.select(book,'太鼓').entries.every(row=>row.reason==='book-disabled'));assert.equal(W.select(book,'').text,'');
  book.enabled=true;book.entries[1].enabled=false;assert.equal(W.select(book,'').entries[1].reason,'disabled');
});
test('schema rejects malformed, oversized, duplicate and cross-character data and strips unrelated fields',()=>{
  const book=fixture();
  for(const mutate of [b=>b.format='other',b=>b.version=2,b=>b.budget=0,b=>b.budget=6001,b=>b.enabled='yes',b=>b.entries.push(b.entries[0]),b=>b.entries[0].keywords=[],b=>b.entries[0].keywords=[''],b=>b.entries[0].priority=1.5,b=>b.entries[0].content='x'.repeat(6001),b=>b.entries[0].title='',b=>b.entries[0].id='../escape',b=>b.entries=Array(201).fill(b.entries[0])]){
    const invalid=structuredClone(book);mutate(invalid);assert.throws(()=>W.validate(invalid));
  }
  assert.throws(()=>W.validate(book,'another.character'),/其他角色/);
  assert.equal(W.validate(book,'another.character',{rebind:true}).characterId,'another.character');
  assert.equal(W.validate({...book,extra:'not retained'}).extra,undefined);
  assert.equal(W.select(undefined,'太鼓').text,'');
});
test('store isolates characters, saves atomically and rejects stale saves or damaged files without overwriting',t=>{
  const folder=root(t),a=new W.WorldbookStore(path.join(folder,'a'),owner),b=new W.WorldbookStore(path.join(folder,'b'),'other.role');
  assert.equal(a.read().revision,'new');a.save(fixture(),'new');assert.deepEqual(b.read().book.entries,[]);
  assert.equal(fs.existsSync(a.file+'.tmp'),false);
  const old=a.read(),changed=structuredClone(old.book);changed.entries[0].content='修改后的完整内容';a.save(changed,old.revision);
  assert.throws(()=>a.save(old.book,old.revision),/重新载入/);
  assert.throws(()=>b.save(fixture(),'new'),/其他角色/);
  const damaged='{broken-json';fs.writeFileSync(a.file,damaged);assert.throws(()=>a.read(),/原文件未修改/);assert.equal(a.snapshot().enabled,false);assert.throws(()=>a.save(fixture(),old.revision));assert.equal(fs.readFileSync(a.file,'utf8'),damaged);
});
test('database-backed worldbook survives restart and rejects stale revisions',t=>{
  const folder=root(t),db=new ProfileDatabase(path.join(folder,'desket.db'));
  db.upsertCharacter({characterId:owner,name:'角色',manifest:{}});db.createProfile({profileId:'profile-1',characterId:owner,label:'默认档案'});
  const first=new W.WorldbookStore(folder,owner,{database:db,profileId:'profile-1'}),book=fixture();
  const saved=first.save(book,'new');assert.equal(fs.existsSync(first.file),false);assert.equal(first.read().book.entries.length,1);
  fs.writeFileSync(first.file,JSON.stringify({...W.empty(owner),entries:[{id:'stale',title:'文件旧资料',content:'文件内容',enabled:true,always:true,keywords:[],priority:0}]}));
  const second=new W.WorldbookStore(folder,owner,{database:db,profileId:'profile-1'});assert.deepEqual(second.read().book,saved.book);
  const changed=structuredClone(saved.book);changed.entries[0].content='数据库中的新资料';const next=second.save(changed,saved.revision);assert.match(next.book.entries[0].content,/数据库/);
  assert.throws(()=>first.save(saved.book,saved.revision),/重新载入/);db.close();
});
test('worldbook save preserves foreign temporary files and releases its lock on failure',t=>{
 const store=new W.WorldbookStore(root(t),owner);store.save(fixture(),'new');const before=fs.readFileSync(store.file),revision=store.read().revision,legacy=store.file+'.tmp',collision=store.file+'.tmp-collision',crypto=require('node:crypto'),random=crypto.randomUUID;
 fs.writeFileSync(legacy,'older writer');fs.writeFileSync(collision,'other writer');try{crypto.randomUUID=()=> 'collision';assert.throws(()=>store.save(fixture(),revision),/EEXIST/);}finally{crypto.randomUUID=random;}
 assert.equal(fs.readFileSync(legacy,'utf8'),'older writer');assert.equal(fs.readFileSync(collision,'utf8'),'other writer');assert.deepEqual(fs.readFileSync(store.file),before);assert.equal(fs.existsSync(store.file+'.lock'),false);
 fs.writeFileSync(store.file+'.lock','existing lock');assert.throws(()=>store.save(fixture(),revision),/遗留锁/);assert.equal(fs.readFileSync(store.file+'.lock','utf8'),'existing lock');fs.unlinkSync(store.file+'.lock');
 const open=fs.openSync,write=fs.writeFileSync;let temporaryFd;try{fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.startsWith(store.file+'.tmp-')&&file!==collision)temporaryFd=fd;return fd;};fs.writeFileSync=function(file,data,...args){if(file===temporaryFd){write.call(fs,file,'partial');throw Error('synthetic worldbook failure');}return write.call(fs,file,data,...args);};assert.throws(()=>store.save(fixture(),revision),/synthetic worldbook failure/);}finally{fs.openSync=open;fs.writeFileSync=write;}
 assert.deepEqual(fs.readFileSync(store.file),before);assert.equal(fs.existsSync(store.file+'.lock'),false);assert.deepEqual(fs.readdirSync(store.root).filter(n=>n.startsWith('worldbook.json.tmp-')),['worldbook.json.tmp-collision']);
 assert.deepEqual(Backup.inventory(store.root).files.map(f=>f.path),['worldbook.json']);store.save(fixture(),revision);assert.equal(fs.readFileSync(collision,'utf8'),'other writer');assert.equal(fs.readFileSync(legacy,'utf8'),'older writer');
});
test('IPC controller checks sender, imports only after preview and preserves data on cancel or concurrent edits',async t=>{
  const folder=root(t),store=new W.WorldbookStore(path.join(folder,'role'),owner),sender={},other={},source=path.join(folder,'input.json'),target=path.join(folder,'export.json');
  let cancel=false;const dialogs={showOpenDialog:async()=>({canceled:cancel,filePaths:[source]}),showSaveDialog:async()=>({canceled:cancel,filePath:target})};
  const command=require('../dist/runtime/worldbook-controller.cjs').create({store,dialog:dialogs,getPanel:()=>({webContents:sender}),documents:folder,characterName:'测试'}),event={sender};
  assert.ok((await command({sender:other},'get')).error);
  await command(event,'save',{book:fixture(),revision:'new'});const before=fs.readFileSync(store.file);
  const imported=fixture();imported.characterId='another.role';imported.entries[0].title='来自另一个角色';fs.writeFileSync(source,JSON.stringify(imported));
  const preview=await command(event,'import-preview');assert.equal(preview.sourceCharacterId,'another.role');assert.equal(preview.book.characterId,owner);assert.ok(fs.readFileSync(store.file).equals(before));
  assert.ok((await command(event,'import-apply',{token:'invalid'})).error);
  const applied=await command(event,'import-apply',{token:preview.token});assert.equal(applied.book.entries[0].title,'来自另一个角色');
  assert.ok((await command(event,'import-apply',{token:preview.token})).error);
  const pending=await command(event,'import-preview'),current=store.read();store.save(fixture(),current.revision);
  assert.match((await command(event,'import-apply',{token:pending.token})).error,/重新载入/);
  await command(event,'export');assert.deepEqual(JSON.parse(fs.readFileSync(target,'utf8')),store.read().book);
  cancel=true;assert.equal((await command(event,'import-preview')).cancelled,true);assert.equal((await command(event,'export')).cancelled,true);
  cancel=false;fs.writeFileSync(source,'{}');assert.ok((await command(event,'import-preview')).error);
});
test('worldbook joins explicit character backups and validates archive content before restore',t=>{
  const folder=root(t),store=new W.WorldbookStore(folder,owner);store.save(fixture(),'new');
  const files=Backup.inventory(folder).files;assert.equal(files.find(row=>row.path==='worldbook.json').group,'worldbook');
  const archive=Backup.inspect(Backup.create(folder,['worldbook'],{characterId:owner}));assert.equal(archive.files.length,1);
  const changed=store.read();changed.book.entries=[];store.save(changed.book,changed.revision);Backup.stage(folder,archive,['worldbook']);Backup.applyPending(folder);assert.equal(store.read().book.entries.length,1);
  assert.ok(fs.readdirSync(path.join(folder,'restore-backups')).length);
  assert.throws(()=>Backup.assertCharacter(archive,'another.role'),/其他角色/);
});
test('dialogue receives only triggered worldbook data and retains protocol, canon and one provider call',async t=>{
  const requests=[],server=http.createServer(async(req,res)=>{let body='';for await(const chunk of req)body+=chunk;requests.push(JSON.parse(body));res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({segments:[{text:'行，聊聊鼓的节奏。',emotion:'neutral'}]})},finish_reason:'stop'}]}));});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const {createFixtureAI,createFixtureState}=require('./fixtures/companion.cts'),AI=createFixtureAI(),book=fixture(),config={baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'worldbook-fixture',worldbook:book},stats=createFixtureState().defaults();
  await AI.replyTurn({config,text:'我想练太鼓',stats});assert.equal(requests.length,1);
  const systems=requests[0].messages.filter(row=>row.role==='system').map(row=>row.content).join('\n');
  assert.match(systems,/聊到太鼓时，可具体聊节奏和练习/);assert.match(systems,/不覆盖角色核心事实/);assert.match(systems,/只返回一个JSON对象/);
  await AI.replyTurn({config,text:'今天吃什么',history:[{role:'user',content:'太鼓'}],stats});assert.equal(requests.length,2);assert.doesNotMatch(requests[1].messages.filter(row=>row.role==='system').map(row=>row.content).join('\n'),/本轮世界书补充资料/);
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),zlib=require('node:zlib');
const B=require('../dist/runtime/data-backup.cjs'),S=require('../dist/runtime/state.cjs');const fixtureState=()=>({settings:{},hunger:76});
test('v4 restore rejects backups from the previous profile generation',t=>{
  const dir=root(t);
  fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify({settings:{},hunger:76}),'utf8');
  const current=B.inspect(B.create(dir,['state'],{characterId:'example.companion'}));
  assert.equal(current.version,4);
  current.version=1;
  assert.throws(()=>B.inspect(zlib.gzipSync(JSON.stringify(current))),/需要 v4 角色备份/);
});

function root(t){const r=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-backup-'));t.after(()=>fs.rmSync(r,{recursive:true,force:true}));return r;}
test('grouped backup omits credentials, previews overwrites and applies only selected groups at next startup',t=>{
  const r=root(t);S.save(path.join(r,'state.json'),fixtureState());fs.writeFileSync(path.join(r,'secrets.json'),'PRIVATE_KEY');fs.mkdirSync(path.join(r,'journal'));fs.writeFileSync(path.join(r,'journal','2026-11-02.jsonl'),JSON.stringify({text:'原来的聊天'})+'\n');

  const bytes=B.create(r,['state','journal']),archive=B.inspect(bytes);assert.equal(archive.files.length,2);assert.equal(zlib.gunzipSync(bytes).includes('PRIVATE_KEY'),false);assert.ok(B.preview(r,archive).files.every(x=>x.overwrite));
  const changed=fixtureState();changed.hunger=10;S.save(path.join(r,'state.json'),changed);fs.writeFileSync(path.join(r,'journal','2026-11-02.jsonl'),JSON.stringify({text:'新的聊天'})+'\n');

  B.stage(r,archive,['state']);assert.equal(JSON.parse(fs.readFileSync(path.join(r,'state.json'),'utf8')).hunger,10);assert.match(B.applyPending(r),/已恢复/);assert.equal(JSON.parse(fs.readFileSync(path.join(r,'state.json'),'utf8')).hunger,76);assert.match(fs.readFileSync(path.join(r,'journal','2026-11-02.jsonl'),'utf8'),/新的聊天/);assert.equal(fs.readFileSync(path.join(r,'secrets.json'),'utf8'),'PRIVATE_KEY');assert.ok(fs.readdirSync(path.join(r,'restore-backups')).length);
});
test('restore rejects path traversal, credential paths, duplicate entries and corrupt bytes before changing files',t=>{
  const r=root(t);S.save(path.join(r,'state.json'),fixtureState());const original=B.inspect(B.create(r,['state']));

  for(const name of ['../state.json','C:/state.json','secrets.json','workshop/../state.json']){const data=structuredClone(original);data.files[0].path=name;assert.throws(()=>B.inspect(zlib.gzipSync(Buffer.from(JSON.stringify(data)))));}
  const duplicate=structuredClone(original);duplicate.files.push(duplicate.files[0]);assert.throws(()=>B.inspect(zlib.gzipSync(Buffer.from(JSON.stringify(duplicate)))));
  original.files[0].sha256='bad';assert.throws(()=>B.inspect(zlib.gzipSync(Buffer.from(JSON.stringify(original)))));assert.equal(JSON.parse(fs.readFileSync(path.join(r,'state.json'),'utf8')).hunger,76);
});
const CompanionStore=require('../dist/runtime/companion-store.cjs');
test('backup identity prevents restoring one character into another and keeps legacy ExampleCharacter archives usable',t=>{
  const r=root(t);S.save(path.join(r,'state.json'),fixtureState());

  const legacy=B.inspect(B.create(r,['state']));
  assert.doesNotThrow(()=>B.assertCharacter(legacy,'example-work.bunji'));
  assert.throws(()=>B.assertCharacter(legacy,'test.companion'),/其他角色/);
  const own=B.inspect(B.create(r,['state'],{characterId:'test.companion'}));
  assert.equal(own.characterId,'test.companion');
  assert.doesNotThrow(()=>B.assertCharacter(own,'test.companion'));
  assert.throws(()=>B.assertCharacter(own,'example-work.bunji'),/其他角色/);
});
test('restored external queues become uncertain instead of replaying old sends or generations',t=>{
  const r=root(t),data=CompanionStore.defaults();data.outbox.push({id:'old',text:'旧备忘',status:'pending',expires:Date.now()+86400000});data.qqInbox.push({id:'old-input',text:'旧问题',status:'pending'});data.occurrences.old={delivered:false,delivery:'deferred',channels:{desktop:{status:'deferred'},qq:{status:'queued'}}};
  fs.writeFileSync(path.join(r,'companion.json'),JSON.stringify(data));const archive=B.inspect(B.create(r,['companion']));B.stage(r,archive,['companion']);B.applyPending(r);
  const restored=CompanionStore.validate(JSON.parse(fs.readFileSync(path.join(r,'companion.json'),'utf8')));assert.equal(restored.outbox[0].status,'uncertain');assert.equal(restored.qqInbox[0].status,'failed');assert.equal(restored.occurrences.old.channels.qq.status,'uncertain');
});

test('restoring proactive tasks preserves editable limits and converts queued delivery to uncertainty',t=>{
  const r=root(t),{Store}=require('../dist/runtime/companion-store.cjs'),store=new Store(path.join(r,'companion.json'));store.change(d=>{d.proactiveConfig.maxOutputTokens=123456;d.proactive.task={id:'synthetic-proactive',channel:'desktop',status:'queued',created:1,expires:100,text:'synthetic'};});
  const archive=B.inspect(B.create(r,['companion']));B.stage(r,archive,['companion']);assert.match(B.applyPending(r),/已恢复/);
  const restored=new Store(path.join(r,'companion.json'));assert.equal(restored.data.proactiveConfig.maxOutputTokens,123456);assert.equal(restored.data.proactive.task.status,'uncertain');
});

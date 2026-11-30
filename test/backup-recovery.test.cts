// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawnSync}=require('node:child_process');
const B=require('../dist/runtime/data-backup.cjs'),{fixture,rollbackCase}=require('../tools/verify-backup-contract.cts');
function root(t){const r=fs.mkdtempSync(path.join(os.tmpdir(),'b03-restore-'));t.after(()=>fs.rmSync(r,{recursive:true,force:true}));return r;}
test('restore staging preserves pending and another writer on collision, then retries',t=>{
 const r=root(t),{archive}=fixture(r),pending=path.join(r,'restore-pending.json'),collision=pending+'.tmp-collision',crypto=require('node:crypto');fs.writeFileSync(pending,'previous pending');fs.writeFileSync(collision,'other writer');const original=crypto.randomUUID;
 try{crypto.randomUUID=()=> 'collision';assert.throws(()=>B.stage(r,archive,['state']),{code:'EEXIST'});}finally{crypto.randomUUID=original;}
 assert.equal(fs.readFileSync(pending,'utf8'),'previous pending');assert.equal(fs.readFileSync(collision,'utf8'),'other writer');B.stage(r,archive,['state']);assert.equal(JSON.parse(fs.readFileSync(pending,'utf8')).files.every(row=>row.group==='state'),true);assert.equal(fs.readFileSync(collision,'utf8'),'other writer');
});
test('restore staging cleans its incomplete temp and preserves pending when write fails',t=>{
 const r=root(t),{archive}=fixture(r),pending=path.join(r,'restore-pending.json');fs.writeFileSync(pending,'previous pending');const open=fs.openSync,write=fs.writeFileSync;let fd,temp;
 try{fs.openSync=(name,...args)=>{const result=open(name,...args);if(typeof name==='string'&&name.startsWith(pending+'.tmp-')){fd=result;temp=name;}return result;};fs.writeFileSync=(target,data,...args)=>{if(target===fd){write(target,Buffer.from('partial'));throw Error('injected staging failure');}return write(target,data,...args);};assert.throws(()=>B.stage(r,archive,['state']),/injected staging failure/);}finally{fs.openSync=open;fs.writeFileSync=write;}
 assert.equal(fs.readFileSync(pending,'utf8'),'previous pending');assert.equal(fs.existsSync(temp),false);assert.throws(()=>fs.fstatSync(fd),{code:'EBADF'});B.stage(r,archive,['state']);assert.ok(JSON.parse(fs.readFileSync(pending,'utf8')).files.length);
});
test('all originals are copied before first target commit; abrupt termination retains pending and can replay',t=>{
  const r=root(t),f=rollbackCase(r),moduleFile=require.resolve('../dist/runtime/data-backup.cjs');
  const script=`const fs=require('node:fs'),B=require(${JSON.stringify(moduleFile)}),rename=fs.renameSync;fs.renameSync=function(a,b){const r=rename.call(this,a,b);if(String(a).includes('.restore-tmp-'))process.exit(79);return r;};B.applyPending(${JSON.stringify(r)});`;
  const child=spawnSync(process.execPath,['-e',script],{windowsHide:true});assert.equal(child.status,79);
  const copies=fs.readdirSync(path.join(r,'restore-backups')).map(n=>path.join(r,'restore-backups',n));
  for(const [file,bytes]of Object.entries(f.originals))assert.ok(copies.some(c=>fs.existsSync(path.join(c,file))&&fs.readFileSync(path.join(c,file)).equals(bytes)),file);
  assert.ok(fs.existsSync(path.join(r,'restore-pending.json')));assert.match(B.applyPending(r),/已恢复/);
  assert.ok(!fs.existsSync(path.join(r,'restore-pending.json')));for(const row of f.archive.files)assert.deepEqual(fs.readFileSync(path.join(r,row.path)),Buffer.from(row.data,'base64'));
});
test('rollback continues across a second fault and does not truncate a previously intact original',t=>{
  const r=root(t),f=rollbackCase(r),rename=fs.renameSync,write=fs.writeFileSync,open=fs.openSync;let failure,stateFd;
  try{fs.openSync=function(file,...args){const fd=open.call(this,file,...args);if(String(file).startsWith(path.join(r,'state.json.restore-tmp-')))stateFd=fd;return fd;};fs.renameSync=function(a,b){if(b===path.join(r,'worldbook.json'))throw Error('apply blocked');return rename.call(this,a,b);};fs.writeFileSync=function(file,...args){if(file===stateFd&&args[0].equals(f.originals['state.json']))throw Error('rollback blocked');return write.call(this,file,...args);};
    try{B.applyPending(r);}catch(e){failure=e;}
  }finally{fs.openSync=open;fs.renameSync=rename;fs.writeFileSync=write;}
  assert.equal(failure.code,'restore-rollback-failed');assert.ok(failure.files.includes('state.json'));assert.deepEqual(fs.readFileSync(path.join(r,'expression-labels.json')),f.originals['expression-labels.json']);assert.ok(fs.existsSync(path.join(r,'restore-pending.json')));
  assert.match(B.applyPending(r),/已恢复/);
});
test('failed apply removes newly created targets and restores zero-byte originals',t=>{
  const r=root(t),f=fixture(r),archive=f.archive;archive.files=archive.files.filter(x=>['expression-labels.json','state.json','worldbook.json'].includes(x.path));
  fs.writeFileSync(path.join(r,'expression-labels.json'),'');fs.unlinkSync(path.join(r,'state.json'));B.stage(r,archive,['art','state','worldbook']);const rename=fs.renameSync;let failed=false;
  try{fs.renameSync=function(a,b){if(!failed&&b===path.join(r,'worldbook.json')){failed=true;throw Error('owned fault');}return rename.call(this,a,b);};assert.throws(()=>B.applyPending(r));}finally{fs.renameSync=rename;}
  assert.equal(fs.readFileSync(path.join(r,'expression-labels.json')).length,0);assert.equal(fs.existsSync(path.join(r,'state.json')),false);
});
test('preparation failure leaves every target intact before any replacement',t=>{
  const r=root(t),f=rollbackCase(r),write=fs.writeFileSync;try{fs.writeFileSync=function(file,...args){if(String(file).includes('restore-backups')&&String(file).endsWith('worldbook.json'))throw Error('backup disk fault');return write.call(this,file,...args);};assert.throws(()=>B.applyPending(r));}finally{fs.writeFileSync=write;}
  for(const [file,bytes]of Object.entries(f.originals))assert.deepEqual(fs.readFileSync(path.join(r,file)),bytes);assert.ok(fs.existsSync(path.join(r,'restore-pending.json')));
});
test('restore backup directory collision preserves prior recovery copies and pending task',t=>{
  const r=root(t),f=rollbackCase(r),crypto=require('node:crypto'),now=Date.now,random=crypto.randomBytes;
  const existing=path.join(r,'restore-backups','1234-01020304');fs.mkdirSync(existing,{recursive:true});fs.writeFileSync(path.join(existing,'state.json'),'previous recovery copy');
  try{Date.now=()=>1234;crypto.randomBytes=size=>{assert.equal(size,4);return Buffer.from('01020304','hex');};assert.throws(()=>B.applyPending(r),{code:'EEXIST'});}finally{Date.now=now;crypto.randomBytes=random;}
  assert.equal(fs.readFileSync(path.join(existing,'state.json'),'utf8'),'previous recovery copy');
  for(const [file,bytes]of Object.entries(f.originals))assert.deepEqual(fs.readFileSync(path.join(r,file)),bytes);
  assert.ok(fs.existsSync(path.join(r,'restore-pending.json')));assert.match(B.applyPending(r),/已恢复/);
  assert.equal(fs.readFileSync(path.join(existing,'state.json'),'utf8'),'previous recovery copy');
});
test('restore rejects a linked backup directory without writing through it',t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'b03-restore-link-')),r=path.join(base,'profile'),outside=path.join(base,'outside'),link=path.join(r,'restore-backups');
  fs.mkdirSync(r);fs.mkdirSync(outside);const f=rollbackCase(r),pending=fs.readFileSync(path.join(r,'restore-pending.json'));
  fs.symlinkSync(outside,link,process.platform==='win32'?'junction':'dir');
  t.after(()=>{assert.equal(path.dirname(path.resolve(base)),path.resolve(os.tmpdir()));assert.ok(path.basename(base).startsWith('b03-restore-link-'));fs.unlinkSync(link);fs.rmSync(base,{recursive:true,force:true});});
  assert.throws(()=>B.applyPending(r),/恢复备份目录不能是链接/);
  assert.deepEqual(fs.readdirSync(outside),[]);assert.deepEqual(fs.readFileSync(path.join(r,'restore-pending.json')),pending);
  for(const [file,bytes]of Object.entries(f.originals))assert.deepEqual(fs.readFileSync(path.join(r,file)),bytes);
});
test('restore rejects a hard-linked pending task and preserves both names and originals',t=>{
  const r=root(t),f=rollbackCase(r),pending=path.join(r,'restore-pending.json'),other=path.join(r,'other-pending.json');
  fs.linkSync(pending,other);const bytes=fs.readFileSync(other);
  assert.throws(()=>B.applyPending(r),/待恢复任务不是独立普通文件/);
  assert.deepEqual(fs.readFileSync(pending),bytes);assert.deepEqual(fs.readFileSync(other),bytes);assert.equal(fs.existsSync(path.join(r,'restore-backups')),false);
  for(const [file,original]of Object.entries(f.originals))assert.deepEqual(fs.readFileSync(path.join(r,file)),original);
  fs.unlinkSync(other);assert.match(B.applyPending(r),/已恢复/);
});
test('restore target collision preserves other temporary files and rolls back only committed targets',t=>{
 const r=root(t),f=rollbackCase(r),crypto=require('node:crypto'),original=crypto.randomUUID;let calls=0;const occupied=path.join(r,'state.json.restore-tmp-collision');fs.writeFileSync(occupied,'other writer');
 try{crypto.randomUUID=()=>++calls===2?'collision':'owned-'+calls;assert.throws(()=>B.applyPending(r),{code:'EEXIST'});}finally{crypto.randomUUID=original;}
 assert.equal(fs.readFileSync(occupied,'utf8'),'other writer');for(const [file,bytes]of Object.entries(f.originals))assert.deepEqual(fs.readFileSync(path.join(r,file)),bytes);assert.ok(fs.existsSync(path.join(r,'restore-pending.json')));assert.match(B.applyPending(r),/已恢复/);assert.equal(fs.readFileSync(occupied,'utf8'),'other writer');
});

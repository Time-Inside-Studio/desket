// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createDiagnostics,checkEvidence}=require('../../dist/runtime/platform/diagnostics.cjs'),C=require('../../dist/runtime/platform/contracts.cjs');
function fixture(t,writerOptions={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'m0-diagnostics-')),logger=createDiagnostics({root,writerOptions});
  t.after(async()=>{await logger.close();assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true});});return {root,logger};
}
function rawFiles(root){return fs.readdirSync(root,{recursive:true,withFileTypes:true}).filter(e=>e.isFile()).map(e=>path.join(e.parentPath,e.name));}
function gate(){let resolve;return {promise:new Promise(done=>{resolve=done;}),open:()=>resolve()};}
test('JSONL files rotate on UTC day boundaries even below the size limit',async t=>{
  const {root}=fixture(t);
  const {JsonlWriter}=require('../../dist/runtime/platform/jsonl-writer.cjs');
  const writer=new JsonlWriter({root,runId:randomUUID(),processBootId:randomUUID()});
  for(const utcTime of ['2026-01-01T23:59:58Z','2026-01-01T23:59:59Z','2026-01-02T00:00:00Z']){
    assert.equal(await writer.enqueue({utcTime,eventId:randomUUID()}).persisted,true);
  }
  await writer.close();
  assert.deepEqual(rawFiles(root).map(file=>fs.readFileSync(file,'utf8').trim().split('\n').length).sort(),[1,2]);
});
test('A/B explicit scopes and asynchronous traces interleave without mixing persisted identities',async t=>{
  const {root,logger}=fixture(t),a={instanceId:randomUUID(),profileId:randomUUID()},b={instanceId:randomUUID(),profileId:randomUUID()},ta=randomUUID(),tb=randomUUID(),hold=gate();
  const one=logger.child(a).withScope({traceId:ta},async()=>{await hold.promise;return logger.emit('task.completed',{details:{count:1}}).persisted;});
  const two=logger.child(b).withScope({traceId:tb},async()=>{await Promise.resolve();assert.equal(await logger.emit('task.completed',{details:{count:2}}).persisted,true);});
  await two;hold.open();assert.equal(await one,true);
  const rows=rawFiles(root).flatMap(file=>fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse));assert.equal(rows.length,2);
  assert.deepEqual(rows.map(r=>[r.instanceId,r.profileId,r.traceId,r.details.count]),[[b.instanceId,b.profileId,tb,2],[a.instanceId,a.profileId,ta,1]]);
  assert.ok(rows.every(r=>C.is('logEvent',r)));assert.equal(rows[0].receiverSequence<rows[1].receiverSequence,true);
  assert.equal((await logger.query({instanceId:a.instanceId,traceId:ta})).events.length,1);
});
test('default logs discard text, secrets, paths, accounts and nested attachments before hitting disk or export',async t=>{
  const {root,logger}=fixture(t),marker='private-content-marker';
  const receipt=logger.emit('storage.saved',{details:{count:3,saved:true,text:marker,password:marker,account:marker,path:marker,attachments:[marker],error:{message:marker},bytes:Infinity,revision:-1}});
  assert.equal(await receipt.persisted,true);const q=await logger.query();
  assert.deepEqual(q.events[0].details,{count:3,saved:true});assert.equal(q.events[0].redactedFields,8);
  assert.equal(JSON.stringify(q).includes(marker),false);assert.equal(rawFiles(root).some(file=>fs.readFileSync(file,'utf8').includes(marker)),false);
  assert.equal(logger.emit(marker).status,'rejected');assert.throws(()=>logger.child({instanceId:marker}));
  assert.equal(logger.emit('task.started',{reasonCode:marker}).status,'rejected');
});
test('bounded queue reports dropped writes and a queued receipt is not a persisted receipt',async t=>{
  const held=gate(),started=gate();const io={...fs.promises,open:async(...args)=>{started.open();await held.promise;return fs.promises.open(...args);}};
  const {logger}=fixture(t,{io,maxQueue:1});const first=logger.emit('task.started');await started.promise;
  try{assert.equal(first.status,'queued');assert.equal(logger.health().persisted,0);assert.equal(logger.emit('task.completed').status,'dropped');assert.equal(logger.health().dropped,1);}finally{held.open();}
  assert.equal(await first.persisted,true);const q=await logger.query();assert.ok(q.gaps.includes('dropped'));assert.equal(checkEvidence(q,{requiredCodes:['task.started']}).status,'inconclusive');
});
test('disk errors are observable without exporting the IO error message or private destination',async t=>{
  const io={...fs.promises,open:async()=>{throw Object.assign(Error('private-io-message'),{code:'ENOSPC'});}};
  const {logger}=fixture(t,{io});assert.equal(await logger.emit('storage.saved').persisted,false);
  const q=await logger.query();assert.equal(q.health.writeFailures,1);assert.equal(q.health.lastErrorCode,'ENOSPC');assert.ok(q.gaps.includes('writeFailures'));assert.equal(JSON.stringify(q).includes('private-io-message'),false);
  assert.equal(checkEvidence(q,{requiredCodes:['storage.saved']}).status,'inconclusive');
});
test('partial writes are isolated from later records and corrupt fragments become missing evidence',async t=>{
  let first=true;
  const io={...fs.promises,open:async(...args)=>{
    const handle=await fs.promises.open(...args);return {close:()=>handle.close(),writeFile:async line=>{
      if(first){first=false;await handle.writeFile('{partial');throw Object.assign(Error('private-write-message'),{code:'EIO'});}await handle.writeFile(line);
    }};
  }};
  const {logger}=fixture(t,{io});assert.equal(await logger.emit('task.started').persisted,false);assert.equal(await logger.emit('task.completed').persisted,true);
  const q=await logger.query();assert.deepEqual(q.events.map(row=>row.code),['task.completed']);assert.ok(q.gaps.includes('corrupt'));assert.ok(q.gaps.includes('writeFailures'));
  assert.equal(JSON.stringify(q).includes('private-write-message'),false);
});
test('failed retention deletion stops new writes at the quota',async t=>{
  const io={...fs.promises,unlink:async()=>{throw Object.assign(Error('private-quota-message'),{code:'EACCES'});}};
  const {root,logger}=fixture(t,{io,maxLineBytes:1024,maxFileBytes:1024,maxFiles:1});
  for(let i=0;i<6;i++)await logger.emit('task.completed').persisted;
  assert.ok(logger.health().writeFailures>0);assert.equal(rawFiles(root).filter(file=>file.endsWith('.jsonl')).length,1);
});
test('query read failures are visible and do not produce a passing result',async t=>{
  const io={...fs.promises,readFile:async()=>{throw Object.assign(Error('private-read-message'),{code:'EACCES'});}};
  const {logger}=fixture(t,{io});await logger.emit('task.started').persisted;
  const q=await logger.query();assert.ok(q.gaps.includes('queryFailures'));assert.equal(checkEvidence(q,{requiredCodes:['task.started']}).status,'inconclusive');assert.equal(JSON.stringify(q).includes('private-read-message'),false);
});
test('plugin, world, severity and UTC query filters select persisted evidence with bounded output',async t=>{
  const {logger}=fixture(t),scope={worldId:randomUUID(),pluginId:'sample.timer'};
  await logger.child(scope).emit('plugin.started').persisted;await logger.child(scope).emit('plugin.failed',{reasonCode:'exception'}).persisted;
  await logger.emit('platform.started').persisted;
  const q=await logger.query({...scope,module:'plugin',level:'error',from:'2026-01-01',to:'2099-01-01'});assert.deepEqual(q.events.map(row=>row.code),['plugin.failed']);
  await assert.rejects(logger.query({limit:1001}),/Invalid diagnostic query/);await assert.rejects(logger.query({profileId:'not-an-id'}),/Invalid platform contract/);
});
test('rotation has bounded file retention and cannot remove another boot or an unknown file',async t=>{
  const {root,logger}=fixture(t,{maxLineBytes:1024,maxFileBytes:1024,maxFiles:2});
  const foreign=path.join(root,'platform-diagnostics','foreign');fs.mkdirSync(foreign,{recursive:true});fs.writeFileSync(path.join(foreign,'keep.txt'),'keep');
  for(let i=0;i<8;i++)assert.equal(await logger.emit('task.completed',{details:{count:i}}).persisted,true);
  const q=await logger.query();assert.ok(q.health.evicted>0);assert.ok(q.events.length<8);assert.ok(q.gaps.includes('evicted'));
  const files=rawFiles(root),logs=files.filter(f=>f.endsWith('.jsonl'));assert.equal(logs.length,2);assert.ok(logs.every(f=>fs.statSync(f).size<=1024));assert.equal(fs.readFileSync(path.join(foreign,'keep.txt'),'utf8'),'keep');
});
test('clear removes old records, invalidates captured scopes and suppresses late asynchronous results',async t=>{
  const {root,logger}=fixture(t),child=logger.child({instanceId:randomUUID()}),held=gate();
  await child.emit('task.started').persisted;
  const late=child.withScope({traceId:randomUUID()},async()=>{await held.promise;return logger.emit('task.completed');});
  assert.deepEqual(await logger.clear(),{ok:true});held.open();assert.equal((await late).status,'stale');assert.equal(child.emit('task.completed').status,'stale');
  assert.equal(await logger.child({instanceId:randomUUID()}).emit('instance.ready').persisted,true);
  const q=await logger.query();assert.deepEqual(q.events.map(e=>e.code),['log.cleared','instance.ready']);assert.ok(q.gaps.includes('cleared'));assert.ok(q.gaps.includes('stale'));
  assert.equal(rawFiles(root).some(file=>fs.readFileSync(file,'utf8').includes('task.started')),false);
});
test('failed clear preserves evidence and explicitly reports inability to clear',async t=>{
  let fail=true;const io={...fs.promises,unlink:async(...args)=>{if(fail)throw Object.assign(Error('private-unlink-message'),{code:'EACCES'});return fs.promises.unlink(...args);}};
  const {logger}=fixture(t,{io});await logger.emit('task.started').persisted;
  assert.deepEqual(await logger.clear(),{ok:false,reasonCode:'io'});assert.equal(logger.health().clearFailures,1);
  const q=await logger.query();assert.equal(q.events[0].code,'task.started');assert.ok(q.gaps.includes('clearFailures'));fail=false;
});
test('close is idempotent, drains pending work, writes closure and rejects later events',async t=>{
  const {logger}=fixture(t);const receipt=logger.emit('task.completed');const one=logger.close(),two=logger.close();assert.equal(one,two);
  assert.equal(logger.emit('task.started').status,'closed');const h=await one;assert.equal(h.state,'closed');assert.equal(await receipt.persisted,true);
  const q=await logger.query();assert.deepEqual(q.events.map(e=>e.code),['task.completed','log.closed']);assert.equal(q.health.pending,0);
  assert.equal(q.health.afterCloseRejected,1);assert.equal(q.events[1].details.persistedCount,1);
});
test('clear and close share a barrier and cannot reopen a closed logger',async t=>{
  const held=gate(),started=gate();const io={...fs.promises,unlink:async(...args)=>{started.open();await held.promise;return fs.promises.unlink(...args);}};
  const {logger}=fixture(t,{io});await logger.emit('task.started').persisted;const clearing=logger.clear();await started.promise;
  const closing=logger.close();assert.equal(logger.emit('task.completed').status,'closed');held.open();assert.equal((await clearing).ok,true);assert.equal((await closing).state,'closed');
  assert.equal(logger.emit('task.completed').status,'closed');
});
test('missing, truncated, corrupted or unreadable evidence never becomes pass',async t=>{
  const {root,logger}=fixture(t);assert.equal(checkEvidence(await logger.query(),{requiredCodes:['task.started','task.completed']}).status,'inconclusive');
  await logger.emit('task.started').persisted;await logger.emit('task.completed').persisted;
  const complete=await logger.query();assert.equal(checkEvidence(complete,{requiredCodes:['task.started','task.completed']}).status,'pass');
  assert.equal(checkEvidence(complete,{requiredCodes:['task.started'],applicable:false}).status,'not_applicable');
  assert.equal(checkEvidence(await logger.query({limit:1}),{requiredCodes:['task.completed']}).status,'inconclusive');
  fs.appendFileSync(rawFiles(root)[0],'{broken\n');assert.ok((await logger.query()).gaps.includes('corrupt'));
  await logger.emit('storage.failed',{reasonCode:'io'}).persisted;assert.equal(checkEvidence(await logger.query(),{requiredCodes:['storage.saved']}).status,'fail');
});
test('link roots are rejected and write failures cannot escape into another directory',async t=>{
  const {root}=fixture(t),external=fs.mkdtempSync(path.join(os.tmpdir(),'m0-log-external-'));t.after(()=>fs.rmSync(external,{recursive:true,force:true}));
  const linked=path.join(root,'linked');fs.symlinkSync(external,linked,process.platform==='win32'?'junction':'dir');
  const logger=createDiagnostics({root:linked});t.after(()=>logger.close());
  assert.equal(await logger.emit('task.started').persisted,false);assert.equal(logger.health().lastErrorCode,'EPERM');
  assert.equal(fs.readdirSync(external,{recursive:true}).some(f=>f.endsWith('.jsonl')),false);
  assert.deepEqual(fs.readdirSync(external),[]);
});

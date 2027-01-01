// @ts-nocheck — Runtime tests exercise the built CommonJS module.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{randomUUID}=require('node:crypto');
const {createSystemLogger}=require('../../dist/runtime/platform/system-logger.cjs');

function fixture(t,options={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-system-log-'));
  const log=createSystemLogger({root,...options});
  t.after(async()=>{await log.close();fs.rmSync(root,{recursive:true,force:true});});
  return {root,log};
}
test('concurrent operations retain their trace and never persist private input',async t=>{
  const {root,log}=fixture(t),first=randomUUID(),second=randomUUID();
  await Promise.all([first,second].map(instanceId=>log.operation('instance','start',async()=>{
    await Promise.resolve();
    log.event('instance.phase',{module:'instance',category:'state',details:{phase:'starting',password:'private-secret',resource:'payload/images/body.png'}});
  },{instanceId})));
  const result=await log.query({limit:20});
  for(const instanceId of [first,second]){
    const events=result.events.filter(row=>row.instanceId===instanceId);
    assert.equal(events.length,3);assert.equal(new Set(events.map(row=>row.traceId)).size,1);
    assert.equal(events.find(row=>row.code==='instance.phase').details.resource,'payload/images/body.png');
  }
  assert.equal(JSON.stringify(result).includes('private-secret'),false);
  const files=fs.readdirSync(root,{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile());
  assert.equal(files.some(entry=>fs.readFileSync(path.join(entry.parentPath,entry.name),'utf8').includes('private-secret')),false);
});
test('a new trace never inherits a parent span from another operation',async t=>{
  const {log}=fixture(t),independent=randomUUID();
  await log.operation('instance','outer',()=>log.operation('interaction','click',async()=>{}, {traceId:independent}));
  const events=(await log.query({traceId:independent})).events;
  assert.equal(events.length,2);assert.equal(events.some(row=>row.parentSpanId),false);
});
test('events use only the build identity configured by the runtime',async context=>{
  const {log}=fixture(context),spoofed=randomUUID();
  await log.event('task.started',{module:'task',scope:{buildId:spoofed}}).persisted;
  assert.equal((await log.query({code:'task.started'})).events[0].buildId,undefined);
});
test('callbacks and scoped loggers stop inheriting an operation after it completes',async t=>{
  const {log}=fixture(t),instanceId=randomUUID();let child,startTrace,resolveLate;
  const late=new Promise(resolve=>{resolveLate=resolve;});
  await log.operation('instance','start',async()=>{
    startTrace=log.context().traceId;child=log.child({instanceId});
    setTimeout(()=>{log.event('task.late',{module:'task'});resolveLate();},1);
  },{instanceId});
  await late;
  let stopTrace;await log.operation('instance','stop',async()=>{stopTrace=log.context().traceId;child.event('instance.stop.checked',{module:'instance'});},{instanceId});
  const delayed=(await log.query({code:'task.late'})).events[0],stopped=(await log.query({code:'instance.stop.checked'})).events[0];
  assert.equal(delayed.traceId,undefined);assert.notEqual(stopTrace,startTrace);assert.equal(stopped.traceId,stopTrace);
});
test('debug events are opt-in and can be returned to the normal level',async t=>{
  const {log}=fixture(t);
  assert.equal(log.event('package.dependencies.candidates',{module:'package',level:'debug'}).status,'disabled');
  assert.ok(log.setLevel('debug').debugUntil);
  assert.equal(await log.event('package.dependencies.candidates',{module:'package',level:'debug'}).persisted,true);
  log.setLevel('info');assert.equal(log.event('package.dependencies.candidates',{module:'package',level:'debug'}).status,'disabled');
});
test('history is readable after restart and failed operations carry an incident',async t=>{
  const {root,log}=fixture(t),runId=log.runId;
  const failed=await log.operation('package','preview',async()=>({error:'private error text'}));
  assert.match(failed.incidentId,/^DSK-[A-Z0-9]{8}$/);await log.close();
  const next=createSystemLogger({root});t.after(()=>next.close());
  const result=await next.query({runId,incidentId:failed.incidentId});
  assert.equal(result.events.length,1);assert.equal(result.events[0].status,'failed');
  assert.equal(JSON.stringify(result).includes('private error text'),false);
  assert.equal((await next.runs()).some(row=>row.runId===runId&&row.stopped),true);
});
test('session summaries distinguish failed exits from completed sessions',async t=>{
  const {root,log}=fixture(t),runId=log.runId;await log.close({exitCode:1});
  const next=createSystemLogger({root});t.after(()=>next.close());
  const run=(await next.runs()).find(row=>row.runId===runId);assert.equal(run.outcome,'failed');assert.equal(run.stopped,true);
});
test('pagination returns a stable history and reports corrupt records',async t=>{
  const {root,log}=fixture(t);
  for(let count=0;count<5;count++)await log.event('task.completed',{module:'task',details:{count}}).persisted;
  const first=await log.query({limit:2}),second=await log.query({limit:2,before:first.next});
  assert.equal(first.events.length,2);assert.equal(second.events.length,2);
  assert.equal(new Set([...first.events,...second.events].map(row=>row.eventId)).size,4);
  const dir=path.join(root,'platform-diagnostics',log.runId+'-'+log.processBootId);
  fs.appendFileSync(path.join(dir,'0.jsonl'),'{broken\n');
  assert.ok((await log.query()).gaps.includes('corrupt'));
});
test('bounded pagination retains every event in timestamp and producer sequence order',async t=>{
  const {log}=fixture(t);for(let count=0;count<40;count++)await log.event('task.progress',{module:'task',details:{count}}).persisted;
  const seen=[];let before;
  do{const page=await log.query({limit:7,...(before?{before}:{})},{overview:true});seen.push(...page.events);before=page.next;assert.equal(page.overview.runs.length,1);}while(before);
  assert.equal(seen.length,40);assert.equal(new Set(seen.map(row=>row.eventId)).size,40);
  for(let index=1;index<seen.length;index++)assert.ok(require('../../dist/runtime/platform/system-logger.cjs').compareEvents(seen[index-1],seen[index])>=0);
});
test('same-millisecond events retain producer order across pagination and exports',async context=>{
  const {root,log}=fixture(context),runId=randomUUID(),processBootId=randomUUID();
  const ids=Array.from({length:4},()=>randomUUID()).sort().reverse();
  const rows=ids.map((eventId,index)=>({format:'desket-diagnostics',schemaVersion:2,eventId,utcTime:'2026-12-14T12:29:44.726Z',runId,processBootId,process:'runtime',sequence:index+1,module:'instance',code:'instance.phase.changed',level:'info',status:'succeeded',category:'state',details:{count:index+1}}));
  const directory=path.join(root,'platform-diagnostics',runId+'-'+processBootId);
  fs.mkdirSync(directory,{recursive:true});fs.writeFileSync(path.join(directory,'0.jsonl'),rows.map(row=>JSON.stringify(row)).join('\n')+'\n','utf8');
  const first=await log.query({runId,limit:2}),second=await log.query({runId,limit:2,before:first.next});
  assert.deepEqual(first.events.map(row=>row.sequence),[4,3]);assert.deepEqual(second.events.map(row=>row.sequence),[2,1]);
  const report=await require('../../dist/runtime/platform/diagnostic-export.cjs').prepareExport(log,{runId});
  assert.deepEqual(report.events.map(row=>row.sequence),[1,2,3,4]);
});
test('write failure preserves bounded in-memory evidence and exposes its health',async t=>{
  const io={...fs.promises,open:async()=>{throw Object.assign(Error('private disk path'),{code:'EACCES'});}};
  const {log}=fixture(t,{writerOptions:{io}});
  assert.equal(await log.event('storage.failed',{module:'storage',level:'error',status:'failed'}).persisted,false);
  const result=await log.query();
  assert.equal(result.events.length,1);assert.ok(result.gaps.includes('writeFailures'));
  assert.equal(JSON.stringify(result).includes('private disk path'),false);
});
test('a later session reports losses recorded by an earlier writer',async t=>{
  let fail=true;const io={...fs.promises,open:async(...args)=>{if(fail){fail=false;throw Object.assign(Error('private disk path'),{code:'EIO'});}return fs.promises.open(...args);}};
  const {root,log}=fixture(t,{writerOptions:{io}}),runId=log.runId;
  assert.equal(await log.event('task.started',{module:'task'}).persisted,false);await log.close();
  const next=createSystemLogger({root});t.after(()=>next.close());
  const result=await next.query({runId});assert.ok(result.gaps.includes('previous-write-failures'));
});
test('a queued error takes priority over ordinary events when the writer is saturated',async t=>{
  let release,opened;const held=new Promise(resolve=>{release=resolve;}),started=new Promise(resolve=>{opened=resolve;});
  const io={...fs.promises,open:async(...args)=>{opened();await held;return fs.promises.open(...args);}};
  const {log}=fixture(t,{writerOptions:{io,maxQueue:2}});
  const first=log.event('task.started',{module:'task'});await started;
  const ordinary=log.event('task.progress',{module:'task'}),failure=log.event('task.failed',{module:'task',level:'error',status:'failed'});
  assert.equal(await ordinary.persisted,false);release();assert.equal(await first.persisted,true);assert.equal(await failure.persisted,true);
  assert.equal(log.health().dropped,1);
});
test('host history is associated with the matching profile without exposing other profiles',async t=>{
  const {createHash}=require('node:crypto'),root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-host-log-'));
  const profileRoot=path.join(root,'profile'),hostRoot=path.join(root,'host'),data=path.join(root,'data');
  const reference=createHash('sha256').update(process.platform==='win32'?path.normalize(profileRoot).replace(/[A-Z]/g,char=>char.toLowerCase()):path.normalize(profileRoot)).digest('hex');
  function hostEvent(profileRef){
    const runId=randomUUID(),processBootId=randomUUID(),dir=path.join(hostRoot,runId+'-'+processBootId);
    fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'0.jsonl'),JSON.stringify({format:'desket-diagnostics',schemaVersion:2,eventId:randomUUID(),utcTime:new Date().toISOString(),runId,processBootId,process:'host',sequence:1,module:'host',code:'host.profile.resolved',level:'info',status:'succeeded',category:'system',details:{},profileRef})+'\n');
    return runId;
  }
  const owned=hostEvent(reference),foreign=hostEvent('another-profile');
  const log=createSystemLogger({root:data,profileRoot,hostRoot});
  t.after(async()=>{await log.close();fs.rmSync(root,{recursive:true,force:true});});
  const events=(await log.query()).events;
  assert.equal(events.some(row=>row.runId===owned),true);assert.equal(events.some(row=>row.runId===foreign),false);
});
test('incident export includes the causal trace, anonymizes identities and never overwrites a file',async t=>{
  const {prepareExport,writeExport}=require('../../dist/runtime/platform/diagnostic-export.cjs');
  const {root,log}=fixture(t),instanceId=randomUUID(),profileId=randomUUID();
  const failure=await log.operation('instance','start',async()=>{
    log.event('instance.start.failed',{module:'instance',category:'error',level:'error',status:'failed',details:{resource:'payload/body.png',password:'private-secret'}});
    return {error:'private message'};
  },{instanceId,profileId});
  const report=await prepareExport(log,{incidentId:failure.incidentId});
  assert.equal(report.events.some(row=>row.code==='instance.start.failed'),true);
  assert.equal(report.events.some(row=>row.instanceId==='instance-1'&&row.profileId==='profile-1'),true);
  assert.equal(JSON.stringify(report).includes(instanceId),false);
  assert.equal(JSON.stringify(report).includes('private'),false);
  const file=path.join(root,'diagnostics.zip');
  assert.equal((await writeExport(file,report,{version:'test'})).ok,true);
  await assert.rejects(writeExport(file,report,{version:'test'}),error=>error.code==='EEXIST');
  const yauzl=require('yauzl');
  const names=await new Promise((resolve,reject)=>yauzl.open(file,{lazyEntries:true},(error,zip)=>{
    if(error)return reject(error);const result=[];
    zip.on('entry',entry=>{result.push(entry.fileName);zip.readEntry();});zip.on('end',()=>resolve(result));zip.on('error',reject);zip.readEntry();
  }));
  assert.deepEqual(names.sort(),['environment.json','events.jsonl','health.json','manifest.json','summary.txt']);
});
test('export strips unrecognized fields even from altered local events',()=>{
  const {exportedEvents}=require('../../dist/runtime/platform/diagnostic-export.cjs');
  const row={format:'desket-diagnostics',schemaVersion:2,eventId:randomUUID(),runId:randomUUID(),processBootId:randomUUID(),utcTime:new Date().toISOString(),module:'instance',code:'instance.start.failed',level:'error',status:'failed',category:'error',process:'runtime',sequence:1,monotonicMs:{secret:'private-value'},reasonCode:'private-value',details:{password:'private-value'},error:{message:'private-value'}};
  assert.equal(JSON.stringify(exportedEvents([row])).includes('private-value'),false);
});
test('model log rows and system events share the operation trace without sharing conversation text',async t=>{
  const {root,log}=fixture(t),ModelLog=require('../../dist/runtime/model-log.cjs'),instanceId=randomUUID();
  const store=new ModelLog.Store(path.join(root,'model-logs.json'),{diagnostics:log,diagnosticScope:{instanceId}});
  t.after(()=>store.dispose());
  const model=ModelLog.createLogger({store});
  await log.operation('chat','send',()=>model.scope(()=>model.track('dialogue',{},[],async trace=>{trace.request('private conversation');return 'ok';})),{instanceId});
  const row=store.view().rows[0],events=(await log.query({traceId:row.traceId})).events;
  assert.equal(events.some(event=>event.code==='model.request.started'&&event.details.requestId===row.id),true);
  assert.equal(events.some(event=>event.code==='model.request.finished'),true);
  assert.equal(JSON.stringify(events).includes('private conversation'),false);
});
test('failed instance startup preserves the underlying error and lifecycle transitions',async t=>{
  const {log}=fixture(t),{ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs'),{createInstanceRuntime}=require('../../dist/runtime/platform/instance-runtime.cjs');
  const characterId='test.character',profileId=randomUUID(),instanceId=randomUUID(),worldId=randomUUID();
  const pack={schemaVersion:1,characterId,packageVersion:'1.0.0'},profile={schemaVersion:1,characterId,profileId};
  const instance={schemaVersion:1,characterId,packageVersion:'1.0.0',profileId,instanceId,worldId};
  await log.operation('instance','start',async()=>{
    const runtime=createInstanceRuntime({binding:{pack,profile,instance},leases:new ProfileLeases(),diagnostics:log,create:()=>({start:async()=>{throw Object.assign(Error('private path'),{code:'ENOENT'});}})});
    const status=await runtime.ready;assert.equal(status.phase,'failed');
  },{instanceId,profileId,characterId});
  const result=await log.query({instanceId}),failure=result.events.find(row=>row.code==='instance.start.failed');
  assert.equal(failure.error.code,'ENOENT');assert.ok(result.events.some(row=>row.code==='instance.phase.changed'&&row.details.toPhase==='failed'));
  assert.equal(JSON.stringify(result).includes('private path'),false);
});
test('reference errors retain a verified code symbol and file fingerprint in incident exports',async context=>{
  const appRoot=fs.mkdtempSync(path.join(os.tmpdir(),'desket-log-app-'));
  context.after(()=>fs.rmSync(appRoot,{recursive:true,force:true}));
  const buildId=randomUUID(),{log}=fixture(context,{appRoot,buildId}),file=path.join(appRoot,'dist','runtime','main.cjs');
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'missingDiagnosticReference();\n','utf8');
  let cause;try{require(file);}catch(error){cause=error;}
  assert.equal(cause.name,'ReferenceError');
  const expected=require('node:crypto').createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  await log.event('runtime.started',{module:'runtime',details:{version:'0.1.0-dev',runtimeHash:expected}}).persisted;
  const result=await log.operation('instance','start',async()=>{
    log.event('instance.start.failed',{module:'instance',category:'error',level:'error',status:'failed',scope:{buildId:randomUUID()},error:cause});
    return {error:'private failure'};
  });
  const failure=(await log.query({code:'instance.start.failed'})).events[0];
  assert.equal(failure.error.reference,'missingDiagnosticReference');assert.equal(failure.error.fileHash,expected);assert.equal(failure.buildId,buildId);
  assert.equal(failure.redactedFields,1);assert.ok(log.health().redactedFields>=1);
  const {prepareExport,writeExport}=require('../../dist/runtime/platform/diagnostic-export.cjs');
  const report=await prepareExport(log,{incidentId:result.incidentId}),exported=report.events.find(row=>row.code==='instance.start.failed');
  assert.equal(exported.error.reference,'missingDiagnosticReference');assert.equal(exported.error.fileHash,expected);assert.equal(exported.buildId,buildId);
  assert.equal(report.events.find(row=>row.code==='runtime.started').details.runtimeHash,expected);
  assert.equal(JSON.stringify(report).includes(appRoot),false);assert.equal(JSON.stringify(report).includes('private failure'),false);
  const archiveFile=path.join(appRoot,'diagnostics.zip');await writeExport(archiveFile,report,{version:'test'});
  const archiveEvents=await new Promise((resolve,reject)=>require('yauzl').open(archiveFile,{lazyEntries:true},(error,archive)=>{
    if(error)return reject(error);archive.on('error',reject);archive.on('entry',entry=>{
      if(entry.fileName!=='events.jsonl'){archive.readEntry();return;}
      archive.openReadStream(entry,(streamError,stream)=>{if(streamError)return reject(streamError);const chunks=[];stream.on('data',chunk=>chunks.push(chunk));stream.on('error',reject);stream.on('end',()=>{resolve(Buffer.concat(chunks).toString('utf8'));archive.close();});});
    });archive.readEntry();
  }));
  assert.ok(archiveEvents.includes('"reference":"missingDiagnosticReference"'));assert.ok(archiveEvents.includes('"fileHash":"'+expected+'"'));
  assert.equal(archiveEvents.includes(appRoot),false);
  const logger=require('../../dist/runtime/platform/system-logger.cjs');
  assert.equal(logger.fileHash(appRoot,'dist/runtime/main.cjs'),expected);
  assert.equal(logger.fileHash(appRoot,'dist/runtime/../../private.cjs'),undefined);
  const forged=new ReferenceError('privateSecret is not defined');forged.stack=cause.stack;
  assert.equal(logger.safeError(forged,appRoot).reference,undefined);
  const foreign=new ReferenceError('missingDiagnosticReference is not defined');foreign.stack=cause.stack.replace(appRoot,appRoot+'-foreign');
  assert.notEqual(foreign.stack,cause.stack);assert.equal(logger.safeError(foreign,appRoot).fileHash,undefined);
});
test('native touch requests carry one trace through role routing and interaction decisions',async t=>{
  const {EventEmitter}=require('node:events'),{createRuntimeServices}=require('../../dist/runtime/platform/runtime-services.cjs');
  const {log}=fixture(t),instanceId=randomUUID(),handlers=new Map();
  const ipcMain=Object.assign(new EventEmitter(),{handle:(name,handler)=>handlers.set(name,handler),removeHandler:name=>handlers.delete(name)});
  const services=createRuntimeServices({ipcMain,globalShortcut:{unregister(){}},diagnostics:log}),role=services.register(instanceId,{scope:{characterId:'test.character'}});
  t.after(()=>role.release());
  const contents=Object.assign(new EventEmitter(),{id:1,mainFrame:{},isDestroyed:()=>false}),window=Object.assign(new EventEmitter(),{webContents:contents});
  role.window(window);role.ipc.handle('pet:touch',()=>{log.event('interaction.touch.selected',{module:'interaction',details:{part:'head'}});return {ok:true};});
  await handlers.get('pet:touch')({sender:contents,senderFrame:contents.mainFrame},'head');
  const events=(await log.query({instanceId})).events,decision=events.find(row=>row.code==='interaction.touch.selected');
  assert.ok(decision.traceId);assert.ok(events.some(row=>row.code==='operation.started'&&row.traceId===decision.traceId));
});
test('CAP-01 root logger exposes capture status/attempt reads while child remains write-only and logs stay clean',async t=>{
  const {root,log}=fixture(t);
  assert.equal(typeof log.captureStatus,'function');
  assert.equal(typeof log.readCaptureAttempt,'function');
  const child=log.child({characterId:'test.character'});
  assert.equal(typeof child.captureModel,'function');
  assert.equal(child.readCapture,undefined);
  assert.equal(child.readCaptureAttempt,undefined);
  assert.equal(child.setCapture,undefined);
  assert.equal(child.captureStatus,undefined);
  const started=log.setCapture(true);
  assert.equal(started.active,true);
  assert.ok(started.batchId);
  const handle=child.captureModel('req-child',1,'POST','/v1/messages','{"msg":"private-body-secret"}','k-secret',{operation:'dialogue',characterId:'test.character',routeCategory:'messages'});
  handle.chunk(Buffer.from('private-response-secret'));
  handle.finish(200,true);
  const st=log.captureStatus();
  assert.equal(st.active,true);
  assert.equal(st.batchId,started.batchId);
  assert.equal(st.count,1);
  assert.equal(JSON.stringify(st).includes('private-body-secret'),false);
  assert.equal(JSON.stringify(st).includes('private-response-secret'),false);
  assert.equal(log.health().captureUntil,started.until);
  assert.equal(JSON.stringify(log.health()).includes(started.batchId),false);
  const attempt=log.readCaptureAttempt({batchId:started.batchId,requestId:'req-child',entryId:st.items[0].id});
  assert.equal(attempt.found,true);
  assert.equal(attempt.attempt.request,'{"msg":"private-body-secret"}');
  assert.equal(JSON.stringify(await log.query()).includes('private-body-secret'),false);
  const files=fs.readdirSync(root,{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile());
  assert.equal(files.some(entry=>fs.readFileSync(path.join(entry.parentPath,entry.name),'utf8').includes('private-body-secret')),false);
  assert.equal(files.some(entry=>fs.readFileSync(path.join(entry.parentPath,entry.name),'utf8').includes(started.batchId)),false);
  await log.close();
  assert.deepEqual(log.setCapture(true),{until:0,batchId:null,active:false});
  assert.equal(log.captureStatus().active,false);
  assert.equal(log.readCaptureAttempt({batchId:started.batchId,requestId:'req-child',entryId:st.items[0].id}).reason,'inactive');
});
test('CAP-04 ordinary JSONL and diagnostic ZIP exclude model bodies even when capture is active and export-model-bodies writes selected JSONL',async t=>{
  const {EventEmitter}=require('node:events');
  const {registerDiagnosticsController}=require('../../dist/runtime/platform/diagnostics-controller.cjs');
  const {prepareExport,writeExport}=require('../../dist/runtime/platform/diagnostic-export.cjs');
  const Native=require('../../dist/runtime/platform/native-dialog-i18n.cjs');
  const {root,log}=fixture(t);
  const started=log.setCapture(true);
  assert.equal(started.active,true);
  const reqSentinel='CAP04_JOINT_REQ_SENTINEL_9911';
  const respSentinel='CAP04_JOINT_RESP_SENTINEL_8822';
  const keySentinel='CAP04_JOINT_KEY_SENTINEL_7733';
  const child=log.child({characterId:'test.character'});
  const handle=child.captureModel('req-joint',1,'POST','/v1/chat/completions',JSON.stringify({msg:reqSentinel,api_key:keySentinel}),keySentinel,{operation:'dialogue',characterId:'test.character',routeCategory:'chat/completions'});
  handle.chunk(Buffer.from('data: '+respSentinel+'\r\ndata: [DONE]\n\n'));
  handle.finish(200,true);
  const st=log.captureStatus();
  assert.equal(st.count,1);
  const handlers=new Map();
  const ipcMain=Object.assign(new EventEmitter(),{handle:(name,fn)=>handlers.set(name,fn),removeHandler:name=>handlers.delete(name)});
  const app=Object.assign(new EventEmitter(),{getVersion:()=>'test'});
  const bodiesFile=path.join(root,'model-bodies.jsonl');
  const ordinaryLogFile=path.join(root,'runtime-export.jsonl');
  let nextSavePath=bodiesFile;
  registerDiagnosticsController({
    app,ipcMain,diagnostics:log,trusted:e=>e.trusted===true,window:()=>'main',
    native:selector=>Native.text('zh-CN',selector),writeClipboard(){},
    dialog:{showMessageBox:async()=>({response:1}),showSaveDialog:async()=>({canceled:false,filePath:nextSavePath})},
  });
  t.after(()=>app.emit('will-quit'));
  const invoke=handlers.get('platform:diagnostics'),trusted={trusted:true,sender:{id:1}};
  const exportedBodies=await invoke(trusted,'export-model-bodies',{
    batchId:started.batchId,
    items:[{entryId:st.items[0].id,requestId:'req-joint',sides:['request','response']}],
  });
  assert.deepEqual(exportedBodies,{ok:true,count:1});
  const bodiesText=fs.readFileSync(bodiesFile,'utf8');
  assert.equal(bodiesText.includes(reqSentinel),true);
  assert.equal(bodiesText.includes(respSentinel),true);
  assert.equal(bodiesText.includes(keySentinel),false);
  nextSavePath=ordinaryLogFile;
  const ordinaryExport=await invoke(trusted,'export-log',{});
  assert.equal(ordinaryExport.count>0,true);
  const ordinaryText=fs.readFileSync(ordinaryLogFile,'utf8');
  for(const secret of [reqSentinel,respSentinel,keySentinel,bodiesFile]){
    assert.equal(ordinaryText.includes(secret),false);
  }
  const report=await prepareExport(log,{});
  const zipFile=path.join(root,'joint-diagnostics.zip');
  assert.equal((await writeExport(zipFile,report,{version:'test'})).ok,true);
  const zipContents=await new Promise((resolve,reject)=>require('yauzl').open(zipFile,{lazyEntries:true},(error,zip)=>{
    if(error)return reject(error);
    const chunks=[];
    zip.on('error',reject);
    zip.on('end',()=>resolve(chunks.join('\n')));
    zip.on('entry',entry=>{
      zip.openReadStream(entry,(streamErr,stream)=>{
        if(streamErr)return reject(streamErr);
        const buf=[];
        stream.on('data',c=>buf.push(c));
        stream.on('error',reject);
        stream.on('end',()=>{chunks.push(Buffer.concat(buf).toString('utf8'));zip.readEntry();});
      });
    });
    zip.readEntry();
  }));
  const logDirFiles=fs.readdirSync(path.join(root,'platform-diagnostics'),{recursive:true,withFileTypes:true}).filter(entry=>entry.isFile());
  const diskLogs=logDirFiles.map(entry=>fs.readFileSync(path.join(entry.parentPath,entry.name),'utf8')).join('\n');
  for(const secret of [reqSentinel,respSentinel,keySentinel,bodiesFile]){
    assert.equal(zipContents.includes(secret),false);
    assert.equal(diskLogs.includes(secret),false);
  }
});

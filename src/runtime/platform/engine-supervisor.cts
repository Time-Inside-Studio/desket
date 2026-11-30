// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Runs in the immutable trusted initial engine, supervised by the independent
// C# updater. It never enters ordinary app startup or opens business writers.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs,L=require('./update-layout.cjs'),S=require('./update-selection.cjs');
async function run({app,root}){
  // Electron path and rendering configuration must precede its ready event;
  // waiting for a private pipe first can initialize the default session early.
  require('../development-paths.cjs').configure(app,root);const ownRoot=process.argv.find(a=>a.startsWith('--profile-root='))?.slice(15);C.need(ownRoot,'update-supervisor-arguments');app.setPath('userData',ownRoot);
  const io=await require('./supervisor-channel.cjs').connect(),bootEvent=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(C.fault('update-supervisor-handshake')),15000);const off=io.on(v=>{if(v.event==='bootstrap'){clearTimeout(timer);off();resolve(v);}});});
  const installRoot=F.safe(bootEvent.installRoot,{directory:true}),profileRoot=F.safe(bootEvent.profileRoot,{directory:true}),runtimeRoot=F.safe(bootEvent.runtimeRoot,{directory:true}),boot=L.bootstrap(installRoot);
  C.need(boot.profileRoot.toLowerCase()===profileRoot.toLowerCase()&&!F.overlap(profileRoot,runtimeRoot),'update-install-identity');
  C.need(F.absolute(ownRoot).toLowerCase()===runtimeRoot.toLowerCase(),'update-supervisor-arguments');await app.whenReady();
  const dataRoot=path.join(profileRoot,'appdata',require('../development-paths.cjs').APP_NAME),selectionFile=path.join(installRoot,'update-state/selection.json');
  const initialSelection=L.snapshot(selectionFile);let current=initialSelection.value,selectionHash=initialSelection.sha256,host=null,staged=null,busy=false,phase='starting',lastError='',childSequence=0,writer,transition=null;
  const children=new Map();
  function state(){const s=S.selection(current);return {available:true,phase,error:lastError,version:L.build(installRoot,s.buildId).source.version,buildId:s.buildId,hasPrevious:!!s.previousBuildId,target:staged?{kind:staged.kind||'update',transactionId:staged.receipt.transactionId,version:staged.verified.engine.targetVersion,buildId:staged.verified.engine.targetBuildId,files:staged.verified.index.length,bytes:staged.verified.bytes}:null};}
  function fail(error){lastError=/^update-[a-z-]+$/.test(error.code||'')?error.code:'update-operation-failed';phase='blocked';}
  async function send(child,value,closeInput=false){return io.request('send',{childId:child.id,line:JSON.stringify(value),closeInput});}
  async function spawn(buildId,purpose,args){
    const id=++childSequence;let finish;const child={id,purpose,lines:[],done:new Promise(resolve=>{finish=resolve;}),finish};children.set(id,child);
    try{const result=await io.request('spawn',{childId:id,buildId,purpose,args});child.pid=result.pid;return child;}catch(error){children.delete(id);throw error;}
  }
  io.on(event=>{
    const child=children.get(event.childId);if(!child)return;
    if(event.event==='exit'){child.exit=event;child.finish(event);return;}
    if(event.event!=='output')return;let value;try{value=C.strictJSON(Buffer.from(event.line));}catch{return;}
    if(child.purpose==='health'){child.lines.push(value);return;}
    if(child!==host||value.kind!=='host-request'||!(/^[a-f0-9-]{36}$/.test(value.id||'')))return;
    void handleHost(value).then(result=>send(child,{event:'host-reply',id:value.id,result}),error=>send(child,{event:'host-reply',id:value.id,error:error.message||'更新未完成，已有资料保留。'})).catch(()=>{});
  });
  async function launchHost(){
    const s=S.selection(current);L.ordinaryGuard(path.join(L.build(installRoot,s.buildId).root,L.build(installRoot,s.buildId).entrypoint),profileRoot);
    host=await spawn(s.buildId,'host',['--supervised-engine','--profile-root='+profileRoot]);await send(host,{event:'host-bootstrap',context:{installRoot,profileRoot,buildId:s.buildId,recovering:bootEvent.recovering===true}});phase='running';transition=null;
  }
  function abort(directory,last,reason){const v=S.record(last),file=path.join(directory,'aborted.json');if(fs.existsSync(file))throw C.fault('update-transaction');F.writeNew(file,Buffer.from(JSON.stringify({format:'pet-platform-update-aborted',schemaVersion:1,installId:boot.installId,transactionId:v.transactionId,reason})+'\n'));}
  async function recover(){
    writer=require('./profile-writer.cjs').acquire(profileRoot);const txRoot=path.join(installRoot,'update-transactions');
    if(fs.existsSync(txRoot)){
      const transactions=[];for(const item of fs.readdirSync(txRoot)){const dir=F.safe(path.join(txRoot,item),{directory:true}),records=S.history(dir);if(records.length&&!fs.existsSync(path.join(dir,'aborted.json')))transactions.push({dir,records,last:S.record(records.at(-1))});}
      transactions.sort((a,b)=>a.last.sourceGeneration-b.last.sourceGeneration);
      const selected=S.selection(current);for(const tx of transactions){
        if(tx.last.sourceGeneration+1<selected.generation){C.need(tx.last.phase==='WRITE_GRANTED','update-transaction');continue;}
        const snapshot=await L.profileSnapshot(dataRoot),decision=S.recovery({current,records:tx.records,profileRevision:snapshot.revision,writerInactive:true});
        C.need(decision.action!=='stop','update-recovery-ambiguous');
        if(decision.action==='keep-source-selection')abort(tx.dir,tx.records.at(-1),'interrupted-before-selection');
        else if(tx.last.phase==='COMMITTED')S.append(tx.dir,tx.records.at(-1),'WRITE_GRANTED',identityOf(tx.last));
      }
    }
    writer.close();writer=null;
  }
  function identityOf(v){const {installId,transactionId,sourceBuildId,targetBuildId,sourceGeneration,profileRevision}=v;return {installId,transactionId,sourceBuildId,targetBuildId,sourceGeneration,profileRevision};}
  async function stage(archive){
    C.need(await F.hashFile(selectionFile)===selectionHash,'update-selection-changed');phase='verifying';lastError='';const s=S.selection(current),source=L.build(installRoot,s.buildId).source;
    const result=await require('./update-staging.cjs').stageUpdate({archive,installRoot,profileRoot,source});
    const verified=await require('./update-verifier.cjs').verifyArchive(path.join(result.stage,'package.zip'),{source});
    C.need(verified.engine.targetBuildId!==s.buildId,'update-same-build');staged={...result,verified};phase='staged';return state();
  }
  async function stagePrevious(){
    C.need(await F.hashFile(selectionFile)===selectionHash,'update-selection-changed');phase='verifying';lastError='';const selected=S.selection(current),result=await require('./update-switch.cjs').verifyPrevious(installRoot,current),id=crypto.randomUUID();
    const stage=path.join(installRoot,'update-staging',id),directory=path.join(installRoot,'update-transactions',id);F.mkdir(stage);F.mkdir(directory);
    const receipt={format:'pet-platform-update-program-switch',schemaVersion:1,installId:boot.installId,transactionId:id,sourceBuildId:selected.buildId,targetBuildId:result.verified.engine.targetBuildId,activationAllowed:false};
    F.writeNew(path.join(stage,'receipt.json'),Buffer.from(JSON.stringify({...receipt,proof:result.proof})+'\n'));
    staged={kind:'switch',stage,receipt,...result};phase='staged';return state();
  }
  async function activate(oldHost){
    let last=null,directory,identity;
    try{
      phase='waiting-for-exit';const exit=await Promise.race([oldHost.done,new Promise((_,reject)=>setTimeout(()=>reject(C.fault('update-old-exit-timeout')),25000))]);
      C.need(exit.code===0&&exit.treeExited===true,'update-old-tree-active');writer=require('./profile-writer.cjs').acquire(profileRoot);
      C.need(JSON.stringify(L.bootstrap(installRoot))===JSON.stringify(boot),'update-install-identity');
      C.need(await F.hashFile(selectionFile)===selectionHash,'update-selection-changed');
      const selected=S.selection(current),source=L.build(installRoot,selected.buildId).source;
      const switched=staged.kind==='switch'?await require('./update-switch.cjs').verifyPrevious(installRoot,current):null;
      const verified=switched?switched.verified:await require('./update-verifier.cjs').verifyArchive(path.join(staged.stage,'package.zip'),{source});
      C.need(verified.engine.targetBuildId===staged.receipt.targetBuildId,'update-stage-hash');if(!switched)await require('./update-verifier.cjs').verifyStaged(path.join(staged.stage,'payload'),verified.index);
      const snapshot=await L.profileSnapshot(dataRoot);directory=path.join(installRoot,'update-transactions',staged.receipt.transactionId);
      identity={installId:boot.installId,transactionId:staged.receipt.transactionId,sourceBuildId:selected.buildId,targetBuildId:verified.engine.targetBuildId,sourceGeneration:selected.generation,profileRevision:snapshot.revision};
      last=S.append(directory,last,'QUIESCING',identity);
      last=S.append(directory,last,'SAVED',identity);
      last=S.append(directory,last,'OLD_EXITED',identity);
      const targetRoot=path.join(installRoot,'versions',identity.targetBuildId);F.safe(targetRoot,{missing:true,directory:true});F.mkdir(path.dirname(targetRoot));if(!fs.existsSync(targetRoot))fs.renameSync(path.join(staged.stage,'payload'),targetRoot);F.safe(targetRoot,{directory:true});
      await require('./update-verifier.cjs').verifyStaged(targetRoot,verified.index);
      const targetSource=switched?switched.targetSource:{...source,version:verified.engine.targetVersion,buildId:identity.targetBuildId};
      const receiptFile=path.join(installRoot,'update-state/builds',identity.targetBuildId+'.json'),buildReceipt={format:'pet-platform-update-build',schemaVersion:1,source:targetSource,entrypoint:verified.engine.entrypoint.slice(8),indexBase64:verified.raw['files.json'].toString('base64')};
      if(fs.existsSync(receiptFile)){const existing=L.build(installRoot,identity.targetBuildId);C.need(existing.indexBase64===buildReceipt.indexBase64&&existing.entrypoint===buildReceipt.entrypoint&&JSON.stringify(existing.source)===JSON.stringify(targetSource),'update-target');}else F.writeNew(receiptFile,Buffer.from(JSON.stringify(buildReceipt)+'\n'));
      last=S.append(directory,last,'CANDIDATE_READY',identity);
      last=S.append(directory,last,'HEALTH_PENDING',identity);
      phase='checking-health';
      const healthRoot=path.join(runtimeRoot,'health-'+crypto.randomUUID());F.mkdir(healthRoot);require('./engine-health.cjs').prepareCredentialContext(profileRoot,healthRoot);const nonce=crypto.randomBytes(32).toString('hex'),health=await spawn(identity.targetBuildId,'health',['--update-health','--profile-root='+healthRoot]);
      await send(health,{installRoot,profileRoot,targetBuildId:identity.targetBuildId,profileRevision:identity.profileRevision,transactionId:identity.transactionId,nonce},true);
      let timer;const outcome=await Promise.race([health.done,new Promise((_,reject)=>{timer=setTimeout(()=>reject(C.fault('update-health-timeout')),60000);})]).finally(()=>clearTimeout(timer));
      C.need(outcome.code===0&&outcome.treeExited===true&&health.lines.length===1,'update-health-failed');const receipt=health.lines[0];
      C.exact(receipt,['format','schemaVersion','ok','installId','transactionId','targetBuildId','profileRootHash','profileRevision','nonce','profiles','credentials','activationAllowed']);
      C.need(receipt.format==='pet-platform-update-health'&&receipt.schemaVersion===1&&receipt.ok===true&&receipt.nonce===nonce&&receipt.installId===boot.installId&&receipt.transactionId===identity.transactionId&&receipt.targetBuildId===identity.targetBuildId&&receipt.profileRevision===identity.profileRevision&&receipt.profileRootHash===C.digest(Buffer.from(profileRoot.toLowerCase()))&&receipt.activationAllowed===false,'update-health-identity');
      C.need((await L.profileSnapshot(dataRoot)).revision===identity.profileRevision,'update-profile-changed');
      last=S.append(directory,last,'HEALTH_OK',identity);
      F.writeNew(path.join(directory,'health-receipt.json'),Buffer.from(JSON.stringify(receipt)+'\n'));
      last=S.append(directory,last,'COMMIT_INTENT',identity);
      const next=S.nextSelection(current,{transactionId:identity.transactionId,targetBuildId:identity.targetBuildId});
      await io.request('replace-selection',{expectedSha256:selectionHash,bytesBase64:Buffer.from(JSON.stringify(next)+'\n').toString('base64')});
      const replaced=L.snapshot(selectionFile);current=replaced.value;selectionHash=replaced.sha256;C.need(S.selection(current).buildId===identity.targetBuildId,'update-selection');
      last=S.append(directory,last,'SELECTED',identity);
      last=S.append(directory,last,'COMMITTED',identity);
      last=S.append(directory,last,'WRITE_GRANTED',identity);
      writer.close();writer=null;staged=null;await launchHost();
    }catch(error){
      fail(error);
      // Before selection, this live supervisor knows it has not granted a new
      // ordinary writer. Stop any owned health process before releasing locks.
      for(const child of children.values())if(child.purpose==='health'&&!child.exit){await io.request('stop-owned',{childId:child.id}).catch(()=>{});await child.done;}
      const selected=S.selection(L.read(selectionFile));if(last&&selected.buildId===identity.sourceBuildId&&(await L.profileSnapshot(dataRoot)).revision===identity.profileRevision){abort(directory,last,lastError);if(writer){writer.close();writer=null;}await launchHost();phase='blocked';}
      else throw error;
    }
  }
  async function handleHost(message){
    if(message.action==='startup-ready'){
      C.need(host&&!host.exit&&!transition,'update-start-state');
      await io.request('startup-result',{state:'ready',reason:''});return {ok:true};
    }
    if(message.action==='startup-failed'){
      const reason=/^update-[a-z-]+$/.test(message.input?.reasonCode||'')?message.input.reasonCode:'update-start-window-failed';
      await io.request('startup-result',{state:'failed',reason});return {ok:true};
    }
    if(message.action==='status')return state();
    if(transition){if(transition.kind==='update'&&message.action==='activate'&&message.input.transactionId===transition.transactionId)return {accepted:true};throw C.fault('update-busy');}
    C.need(!busy,'update-busy');busy=true;
    try{
      if(message.action==='restart'){
        transition={kind:'restart'};phase='restarting-host';const old=host;setImmediate(()=>{old.done.then(async exit=>{C.need(exit.code===0&&exit.treeExited===true,'update-old-tree-active');await launchHost();}).catch(fatal);});return {accepted:true};
      }
      if(message.action==='stage')return await stage(message.input.archive);
      if(message.action==='previous')return await stagePrevious();
      if(message.action==='cancel'){
        C.need(staged&&message.input.transactionId===staged.receipt.transactionId,'update-transaction');
        const file=path.join(installRoot,'update-transactions',staged.receipt.transactionId,'cancelled.json');
        if(!fs.existsSync(file))F.writeNew(file,Buffer.from(JSON.stringify({format:'pet-platform-update-cancelled',schemaVersion:1,transactionId:staged.receipt.transactionId})+'\n'));
        staged=null;lastError='';phase='running';return state();
      }
      if(message.action==='activate'){
        C.need(staged&&message.input.transactionId===staged.receipt.transactionId,'update-transaction');const old=host;
        // Persist intention before asking a saved/quiescent host to exit. The
        // activation journal is bound to the post-exit revision, not a moving
        // profile or a pre-save hash.
        F.writeNew(path.join(installRoot,'update-transactions',staged.receipt.transactionId,'prepared.json'),Buffer.from(JSON.stringify({format:'pet-platform-update-prepared',schemaVersion:1,installId:boot.installId,transactionId:staged.receipt.transactionId,sourceBuildId:S.selection(current).buildId})+'\n'));
        transition={kind:'update',transactionId:staged.receipt.transactionId};phase='waiting-for-exit';setImmediate(()=>activate(old).catch(error=>fatal(error)));return {accepted:true};
      }
      throw C.fault('update-operation');
    }catch(error){fail(error);throw Error('更新未完成：'+lastError+'。当前程序和资料保留。');}
    finally{busy=false;}
  }
  async function fatal(error){fail(error);try{F.writeNew(path.join(runtimeRoot,'failure.json'),Buffer.from(JSON.stringify({format:'pet-platform-update-failure',schemaVersion:1,reasonCode:lastError})+'\n'));}catch{}if(writer){writer.close();writer=null;}await io.request('startup-result',{state:'failed',reason:lastError},3000).catch(()=>{});app.exit(1);}
  try{await recover();await launchHost();
    // A normal host exit ends this independent executor. During an accepted
    // update, activate() replaces host and owns the transition instead.
    while(true){const observed=host;await observed.done;if(host!==observed||transition){await new Promise(r=>setTimeout(r,100));continue;}break;}
    const code=host.exit?.code===0&&host.exit?.treeExited===true?0:1;
    await io.request('startup-result',{state:'failed',reason:'update-start-exited'},3000).catch(()=>{});io.close();app.exit(code);
  }catch(error){await fatal(error);}
}
module.exports={run};

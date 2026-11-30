// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path'),crypto=require('node:crypto');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs,V=require('./update-verifier.cjs');
async function stageUpdate({archive,installRoot,profileRoot,source,signal},hooks={}){
  C.sourceReceipt(source);archive=F.safe(archive);installRoot=F.safe(installRoot,{missing:true,directory:true});profileRoot=F.safe(profileRoot,{missing:true,directory:true});
  C.need(!F.overlap(archive,installRoot)&&!F.overlap(archive,profileRoot)&&!F.overlap(installRoot,profileRoot),'update-root-overlap');
  (hooks.volume||F.volume)(installRoot);F.cancelled(signal);
  const original=F.openRead(archive);let sourceClosed=false,lock,txn,stage,snapshot,bytes,install;
  function state(phase,extra={}){F.writeNew(path.join(txn,phase+'.json'),Buffer.from(JSON.stringify({format:'pet-platform-update-transaction',schemaVersion:1,transactionId:path.basename(txn),phase,installId:install.installId,sourceBuildId:source.buildId,...extra})+'\n'));}
  try{
    bytes=original.stat.size;C.need(bytes>0&&bytes<=C.LIMITS.archive,'update-archive-size');
    F.mkdir(installRoot);
    // Exclusive lock precedes install metadata and all transaction writes. An
    // orphan lock is intentionally not cleared based on PID or directory age.
    const lockPath=path.join(installRoot,'update-staging.lock');F.safe(lockPath,{missing:true});
    try{lock=fs.openSync(lockPath,'wx');}catch(e){if(e.code==='EEXIST')throw C.fault('update-busy');throw e;}
    const marker=path.join(installRoot,'update-install.json');
    if(fs.existsSync(marker)){
      F.safe(marker);install=C.strictJSON(fs.readFileSync(marker));C.exact(install,['format','schemaVersion','installId','profileRootHash']);C.need(install.format==='pet-platform-update-install'&&install.schemaVersion===1&&/^[a-f0-9-]{36}$/.test(install.installId)&&install.profileRootHash===C.digest(Buffer.from(profileRoot.toLowerCase())),'update-install-identity');
    }else{
      C.need(fs.readdirSync(installRoot).every(n=>n==='update-staging.lock'),'update-install-not-empty');
      install={format:'pet-platform-update-install',schemaVersion:1,installId:crypto.randomUUID(),profileRootHash:C.digest(Buffer.from(profileRoot.toLowerCase()))};F.writeNew(marker,Buffer.from(JSON.stringify(install)+'\n'));
    }
    const id=crypto.randomUUID();txn=path.join(installRoot,'update-transactions',id);stage=path.join(installRoot,'update-staging',id);F.mkdir(txn);F.mkdir(stage);state('VERIFY');
    const available=hooks.freeBytes||F.freeBytes;C.need(available(installRoot)>=bytes+256*1024**2,'update-space');snapshot=path.join(stage,'package.zip');
    const dest=fs.openSync(snapshot,'wx'),hash=crypto.createHash('sha256');let copied=0;
    try{for await(const b of F.readChunks(original.fd)){F.cancelled(signal);copied+=b.length;C.need(copied<=bytes,'update-source-changed');hash.update(b);let offset=0;while(offset<b.length){const n=(hooks.write||fs.writeSync)(dest,b,offset,b.length-offset);C.need(n>0&&n<=b.length-offset,'update-write');offset+=n;}await hooks.copyChunk?.();}fs.fsyncSync(dest);}finally{fs.closeSync(dest);}
    C.need(copied===bytes&&F.identity(original.stat)===F.identity(fs.fstatSync(original.fd))&&F.identity(original.stat)===F.identity(fs.lstatSync(archive)),'update-source-changed');
    fs.closeSync(original.fd);sourceClosed=true;
    const snapshotHash=hash.digest('hex');
    const result=await V.verifyArchive(snapshot,{source,signal,...(hooks.trust?{trust:hooks.trust}:{}),validated:async result=>{
      C.need(available(installRoot)>=result.bytes+Math.max(256*1024**2,Math.ceil(result.bytes*.1)),'update-space');state('EXTRACTING',{targetBuildId:result.engine.targetBuildId});await hooks.validated?.(result);
    },onFile:async(row,chunks)=>{
      const file=path.join(stage,...row.path.split('/'));F.mkdir(path.dirname(file));F.safe(file,{missing:true});const fd=fs.openSync(file,'wx');
      try{for await(const b of chunks){F.cancelled(signal);let offset=0;while(offset<b.length){const n=(hooks.write||fs.writeSync)(fd,b,offset,b.length-offset);C.need(n>0&&n<=b.length-offset,'update-write');offset+=n;}}fs.fsyncSync(fd);}finally{fs.closeSync(fd);}await hooks.fileWritten?.(file);
    }});
    await hooks.beforeRecheck?.(stage);F.cancelled(signal);await V.verifyStaged(path.join(stage,'payload'),result.index);C.need(await F.hashFile(snapshot)===snapshotHash,'update-source-changed');
    // Receipt is the last durable file. It is evidence of staging, never a grant
    // to activate; B must reverify the source archive and staged bytes again.
    const receipt={format:'pet-platform-update-staged',schemaVersion:1,transactionId:id,installId:install.installId,sourceBuildId:source.buildId,targetBuildId:result.engine.targetBuildId,targetVersion:result.engine.targetVersion,archiveSha256:snapshotHash,files:result.index.length,bytes:result.bytes,signatureKeyId:result.signatureKeyId,activationAllowed:false};
    // Do not spread the receipt over the transaction format/phase marker.
    state('STAGED',{targetBuildId:receipt.targetBuildId,archiveSha256:snapshotHash});F.writeNew(path.join(stage,'receipt.json'),Buffer.from(JSON.stringify(receipt,null,2)+'\n'));return {ok:true,stage,receipt};
  }catch(error){const code=String(error.code||'');const safeCode=/^update-[a-z-]+$/.test(code)?code:['ENOSPC','EACCES','EPERM'].includes(code)?'update-io-'+code.toLowerCase():'update-io';if(txn)try{state('FAILED',{reasonCode:safeCode});}catch{/* Preserve partial material even when failure recording is impossible. */}throw C.fault(safeCode,error);}
  finally{if(!sourceClosed)fs.closeSync(original.fd);if(lock!==undefined){fs.closeSync(lock);try{fs.unlinkSync(path.join(installRoot,'update-staging.lock'));}catch{/* Retain a lock that cannot be safely released. */}}}
}
module.exports={stageUpdate};

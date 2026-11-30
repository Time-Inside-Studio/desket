// Explicit program-only switching for an exact, signed, no-migration build
// pair. This does not read a historical profile backup or restore any data.
const path=require('node:path');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs,L=require('./update-layout.cjs'),S=require('./update-selection.cjs'),V=require('./update-verifier.cjs');
async function verifyPrevious(installRoot,current){
  const selected=S.selection(current),previous=selected.previousBuildId;C.need(previous,'update-switch-incompatible');
  const from=L.build(installRoot,selected.buildId),to=L.build(installRoot,previous);
  C.need(from.source.dataReadVersion===to.source.dataWriteVersion&&to.source.dataReadVersion===from.source.dataWriteVersion,'update-switch-incompatible');
  const txRoot=F.safe(path.join(installRoot,'update-transactions'),{directory:true});let proof=null;
  for(const id of fs.readdirSync(txRoot)){
    const records=S.history(path.join(txRoot,id));if(!records.length)continue;const record=S.record(records.at(-1));
    if(record.phase!=='WRITE_GRANTED'||!([record.sourceBuildId,record.targetBuildId].includes(selected.buildId)&&[record.sourceBuildId,record.targetBuildId].includes(previous)))continue;
    const archive=path.join(installRoot,'update-staging',id,'package.zip');if(!fs.existsSync(archive))continue;
    const source=L.build(installRoot,record.sourceBuildId).source,verified=await V.verifyArchive(archive,{source});
    C.need(verified.engine.targetBuildId===record.targetBuildId&&verified.engine.requiresMigration===false,'update-switch-incompatible');
    proof={transactionId:id,sourceBuildId:record.sourceBuildId,targetBuildId:record.targetBuildId,archiveSha256:await F.hashFile(archive)};break;
  }
  C.need(proof,'update-switch-incompatible');await V.verifyStaged(to.root,to.index);
  return {proof,targetSource:to.source,verified:{index:to.index,raw:{'files.json':Buffer.from(to.indexBase64,'base64')},engine:{targetBuildId:previous,targetVersion:to.source.version,entrypoint:'payload/'+to.entrypoint,requiresMigration:false,dataReadVersion:to.source.dataReadVersion,dataWriteVersion:to.source.dataWriteVersion}}};
}
module.exports={verifyPrevious};

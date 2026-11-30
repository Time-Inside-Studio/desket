const path=require('node:path');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs,S=require('./update-selection.cjs');
const HEX=/^[a-f0-9]{64}$/;
function snapshot(file){const {fd,stat}=F.openRead(file);try{C.need(stat.size<=C.LIMITS.metadata,'update-metadata-size');const bytes=fs.readFileSync(fd);C.need(F.identity(stat)===F.identity(fs.fstatSync(fd))&&F.identity(stat)===F.identity(fs.lstatSync(file)),'update-source-changed');return {value:C.strictJSON(bytes),sha256:C.digest(bytes)};}finally{fs.closeSync(fd);}}
function read(file){return snapshot(file).value;}
function bootstrap(installRoot){
  installRoot=F.safe(installRoot,{directory:true});const b=read(path.join(installRoot,'update-state/bootstrap.json'));
  C.exact(b,['format','schemaVersion','installId','profileRoot','sourceBuildId','launcherSha256','updaterSha256']);
  C.need(b.format==='pet-platform-update-bootstrap'&&b.schemaVersion===1&&HEX.test(b.sourceBuildId)&&HEX.test(b.launcherSha256)&&HEX.test(b.updaterSha256),'update-install-identity');
  const marker=read(path.join(installRoot,'update-install.json'));C.need(marker.installId===b.installId&&marker.profileRootHash===C.digest(Buffer.from(F.absolute(b.profileRoot).toLowerCase()))&&!F.overlap(installRoot,b.profileRoot),'update-install-identity');return b;
}
function build(installRoot,buildId){
  C.need(HEX.test(buildId),'update-target');const b=read(path.join(installRoot,'update-state/builds',buildId+'.json'));
  C.exact(b,['format','schemaVersion','source','entrypoint','indexBase64']);
  C.need(b.format==='pet-platform-update-build'&&b.schemaVersion===1&&typeof b.indexBase64==='string','update-target');C.sourceReceipt(b.source);
  const raw=Buffer.from(b.indexBase64,'base64');C.need(raw.toString('base64')===b.indexBase64&&C.digest(raw)===buildId&&b.source.buildId===buildId,'update-target');
  const index=C.strictJSON(raw),checked=require('./contracts.cjs').validateIndex(index,{maxBytes:C.LIMITS.payload});
  C.need(checked.status==='accepted'&&index.length>0&&index.every(r=>r.path.startsWith('payload/'))&&index.some(r=>r.path==='payload/'+b.entrypoint)&&b.entrypoint.endsWith('.exe'),'update-index-path');
  return {...b,index,root:F.safe(path.join(installRoot,'versions',buildId),{directory:true})};
}
function detect(executable){
  const folder=path.dirname(executable),id=path.basename(folder);if(!HEX.test(id)||path.basename(path.dirname(folder))!=='versions')return null;
  const root=path.dirname(path.dirname(folder));return {root,buildId:id};
}
function ordinaryGuard(executable,profileRoot){
  const location=detect(executable);if(!location)return null;
  const boot=bootstrap(location.root),selected=S.selection(read(path.join(location.root,'update-state/selection.json')));
  C.need(boot.installId===selected.installId&&selected.buildId===location.buildId&&F.absolute(boot.profileRoot).toLowerCase()===F.absolute(profileRoot).toLowerCase(),'update-launch-selection');
  // An unresolved transaction blocks direct version-EXE launch too. The
  // supervisor is responsible for resolving it before ordinary initialization.
  let selectedCommit=selected.transactionId===null;const txRoot=path.join(location.root,'update-transactions');if(fs.existsSync(txRoot))for(const item of fs.readdirSync(txRoot)){
    const dir=path.join(txRoot,item);F.safe(dir,{directory:true});const records=S.history(dir);if(!records.length)continue;
    const last=S.record(records.at(-1));
    const aborted=path.join(dir,'aborted.json');if(fs.existsSync(aborted)){const a=read(aborted);C.need(a.format==='pet-platform-update-aborted'&&a.transactionId===last.transactionId&&a.installId===selected.installId&&last.sourceGeneration<=selected.generation,'update-launch-pending');continue;}
    C.need(last.phase==='WRITE_GRANTED'&&last.sourceGeneration+1<=selected.generation&&(last.sourceGeneration+1<selected.generation||selected.transactionId===last.transactionId&&selected.buildId===last.targetBuildId),'update-launch-pending');
    if(selected.transactionId===last.transactionId&&last.targetBuildId===selected.buildId&&last.sourceGeneration+1===selected.generation)selectedCommit=true;
  }
  C.need(selectedCommit,'update-launch-pending');
  const b=build(location.root,location.buildId);C.need(path.resolve(executable).toLowerCase()===path.join(b.root,b.entrypoint).toLowerCase(),'update-launch-selection');return {bootstrap:boot,selected,build:b,installRoot:location.root};
}
async function profileSnapshot(root){
  root=F.safe(root,{missing:true,directory:true});const files=[];if(!fs.existsSync(root))return {revision:C.digest(Buffer.from('[]')),files};
  async function walk(dir){for(const item of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){const file=F.safe(path.join(dir,item.name));if(item.isDirectory())await walk(file);else{C.need(item.isFile(),'update-profile-format');files.push({path:path.relative(root,file).replaceAll('\\','/'),bytes:fs.statSync(file).size,sha256:await F.hashFile(file)});}}}
  await walk(root);return {revision:C.digest(Buffer.from(JSON.stringify(files))),files};
}
module.exports={read,snapshot,bootstrap,build,detect,ordinaryGuard,profileSnapshot};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
// The updater deliberately refuses archives inside its installation or profile.
// Hand it a checked, short-lived copy without changing that boundary or trust.
const path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),F=require('./update-files.cjs');
async function transfer({archive,archiveHash,installRoot,profileRoot,signal},consume,{temporaryRoot=os.tmpdir(),copied}={}){
 C.need(/^[a-f0-9]{64}$/.test(archiveHash||''),'pkg-object-changed');
 temporaryRoot=P.safe(path.resolve(temporaryRoot),{directory:true});
 const directory=path.join(temporaryRoot,'package-manager-transfer-'+crypto.randomUUID());
 C.need([installRoot,profileRoot].every(root=>typeof root==='string'&&!F.overlap(directory,root)),'pkg-update-transfer-root');
 const original=F.openRead(archive);let out;
 try{
  C.need(original.stat.size>0&&original.stat.size<=require('./update-contract.cjs').LIMITS.archive,'pkg-payload-size');
  const stat=P.fs.statfsSync(temporaryRoot);C.need(Number(stat.bavail)*Number(stat.bsize)>=original.stat.size+64*1024**2,'pkg-disk-space');
  P.directory(directory);const target=path.join(directory,'archive.zip'),hash=crypto.createHash('sha256');let size=0;
  out=P.fs.openSync(target,'wx');
  for await(const chunk of F.readChunks(original.fd)){
   P.cancelled(signal);size+=chunk.length;C.need(size<=original.stat.size,'pkg-source-changed');hash.update(chunk);
   let offset=0;while(offset<chunk.length){const n=P.fs.writeSync(out,chunk,offset,chunk.length-offset);C.need(n>0,'pkg-update-transfer-write');offset+=n;}
   await copied?.();
  }
  C.need(size===original.stat.size&&hash.digest('hex')===archiveHash&&F.identity(original.stat)===F.identity(P.fs.fstatSync(original.fd))&&F.identity(original.stat)===F.identity(P.fs.lstatSync(archive)),'pkg-object-changed');
  P.fs.fsyncSync(out);P.fs.closeSync(out);out=undefined;P.cancelled(signal);
  C.need(await P.hash(target)===archiveHash,'pkg-object-changed');
  return await consume(target);
 }finally{
  if(out!==undefined)P.fs.closeSync(out);P.fs.closeSync(original.fd);
  P.removeOwned(temporaryRoot,directory);
 }
}
module.exports={transfer};

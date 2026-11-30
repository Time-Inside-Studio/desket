const path=require('node:path'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),P=require('./package-files.cjs'),F=require('./update-files.cjs'),A=require('./package-archive.cjs');
const HASH=/^[a-f0-9]{64}$/;
const UUID=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
function validate(value){C.need(value?.format==='pet-package-manager-delivery'&&value.version===1&&UUID.test(value.id)&&HASH.test(value.archiveHash)&&HASH.test(value.contentHash)&&value.file===value.archiveHash+'.petpkg','pkg-delivery-invalid');return value;}
function ready(file){return validate(C.parse(P.read(file,16384)));}
async function deliver({archive,directory,signal,...options}){
 archive=path.resolve(archive);directory=path.resolve(directory);P.safe(directory,{missing:true,directory:true});
 C.need(archive!==directory&&!P.contained(archive,directory),'pkg-delivery-target');
 const checked=await A.verify(archive,{...options,signal}),name=checked.archiveHash+'.petpkg',target=path.join(directory,name),marker=target+'.ready.json';P.directory(directory);
 if(P.fs.existsSync(marker)){
  const existing=ready(marker);C.need(existing.archiveHash===checked.archiveHash&&existing.contentHash===checked.contentHash&&await P.hash(target)===checked.archiveHash,'pkg-delivery-conflict');
  return {...existing,duplicate:true};
 }
 const id=crypto.randomUUID(),stage=path.join(directory,'.delivery-'+id),partial=path.join(stage,'archive.partial');P.directory(stage);
 try{
  const input=F.openRead(archive),out=P.fs.openSync(partial,'wx'),hash=crypto.createHash('sha256');
  try{for await(const part of F.readChunks(input.fd)){P.cancelled(signal);hash.update(part);P.fs.writeSync(out,part);}P.fs.fsyncSync(out);
   C.need(hash.digest('hex')===checked.archiveHash&&F.identity(input.stat)===F.identity(P.fs.fstatSync(input.fd))&&F.identity(input.stat)===F.identity(P.fs.lstatSync(archive)),'pkg-source-changed');
  }finally{P.fs.closeSync(input.fd);P.fs.closeSync(out);}
  P.cancelled(signal);P.safe(target,{missing:true});
  try{P.fs.linkSync(partial,target);}catch(error){if(error.code!=='EEXIST')throw error;}P.fs.unlinkSync(partial);
  C.need(await P.hash(target)===checked.archiveHash,'pkg-delivery-conflict');
  // Independent receiver validator reads the copied target before ready exists.
  const reread=await A.verify(target,{...options,signal});C.need(reread.contentHash===checked.contentHash,'pkg-delivery-conflict');
  const checksum=Buffer.from(checked.archiveHash+'  '+name+'\n');
  if(P.fs.existsSync(target+'.sha256'))C.need(P.read(target+'.sha256').equals(checksum),'pkg-delivery-conflict');else P.writeNew(target+'.sha256',checksum);
  const receipt={format:'pet-package-manager-delivery',version:1,id,file:name,archiveHash:checked.archiveHash,contentHash:checked.contentHash,packageType:checked.manifest.packageType,packageId:checked.manifest.packageId,packageVersion:checked.manifest.version};
  try{P.writeNew(marker,C.bytes(receipt));}catch(error){if(error.code!=='EEXIST')throw error;const existing=ready(marker);C.need(existing.archiveHash===receipt.archiveHash&&existing.contentHash===receipt.contentHash,'pkg-delivery-conflict');return {...existing,duplicate:true};}
  return {...receipt,duplicate:false};
 }finally{P.removeOwned(directory,stage);}
}
async function scan(directory,options={}){
 directory=path.resolve(directory);P.safe(directory,{directory:true});const items=[],rejected=[];
 for(const file of P.fs.readdirSync(directory).sort()){
  if(!/^[a-f0-9]{64}\.petpkg\.ready\.json$/.test(file))continue;
  try{const value=ready(path.join(directory,file));C.need(file===value.file+'.ready.json','pkg-delivery-invalid');
   const checked=await A.verify(path.join(directory,value.file),options);C.need(checked.archiveHash===value.archiveHash&&checked.contentHash===value.contentHash,'pkg-delivery-conflict');items.push({...value,manifest:checked.manifest});
  }catch(error){rejected.push({file,reason:error.code||'pkg-delivery-io'});}
 }
 return {items,rejected};
}
async function preview(registry,directory,id){
 P.safe(directory,{directory:true});C.need(UUID.test(id),'pkg-delivery-invalid');
 const listed=await scan(directory,registry.options),item=listed.items.find(row=>row.id===id);C.need(item,'pkg-delivery-not-ready');
 const previous=registry.state.deliveries.find(row=>row.id===id);C.need(!previous||previous.archiveHash===item.archiveHash&&previous.contentHash===item.contentHash,'pkg-delivery-id-conflict');
 const result=await registry.preview([path.join(directory,item.file)]),plan=registry.previews.get(result.token);plan.delivery={id:item.id,archiveHash:item.archiveHash,contentHash:item.contentHash};
 return {...result,delivery:plan.delivery,received:!!previous};
}
module.exports={deliver,scan,preview,validate};

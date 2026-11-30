// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path'),crypto=require('node:crypto'),yauzl=require('yauzl');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs,TRUST=require('./update-trust.cjs');
// Each pass owns its ZIP reader but not the source descriptor. yauzl.fromFd
// owns/closes its descriptor asynchronously, which is unsuitable for two passes.
class Reader extends yauzl.RandomAccessReader{
  constructor(fd){super();this.fd=fd;}
  _readStreamForRange(start,end){return require('node:stream').Readable.from(F.readChunks(this.fd,start,end));}
  close(callback){callback();}
}
function open(fd){return new Promise((resolve,reject)=>yauzl.fromRandomAccessReader(new Reader(fd),fs.fstatSync(fd).size,{lazyEntries:true,autoClose:false,strictFileNames:true,validateEntrySizes:true},(e,z)=>e?reject(C.fault('update-archive')):resolve(z)));}
function walk(zip,fn){return new Promise((resolve,reject)=>{let failed=false;const fail=()=>{if(!failed){failed=true;reject(C.fault('update-archive'));}};zip.on('error',fail);zip.on('end',()=>{if(!failed)resolve();});zip.on('entry',entry=>{Promise.resolve().then(()=>fn(entry)).then(()=>{if(!failed)zip.readEntry();}).catch(e=>{if(!failed){failed=true;reject(e);}});});zip.readEntry();});}
function stream(zip,entry){return new Promise((resolve,reject)=>zip.openReadStream(entry,(e,s)=>e?reject(C.fault('update-archive')):resolve(s)));}
function entryType(entry){
  C.need(!(entry.generalPurposeBitFlag&1)&&[0,8].includes(entry.compressionMethod),'update-archive-type');
  const mode=(entry.externalFileAttributes>>>16)&0xf000,dir=entry.fileName.endsWith('/');
  C.need(mode===0||mode===(dir?0x4000:0x8000),'update-archive-link');
  C.need(!(entry.externalFileAttributes&0x400),'update-archive-link');return dir;
}
async function verifyArchive(file,{source,trust=TRUST,signal,onFile,validated}={}){
  const {fd,stat}=F.openRead(file);let zip;
  try{
    C.need(stat.size>0&&stat.size<=C.LIMITS.archive,'update-archive-size');zip=await open(fd);
    C.need(zip.entryCount<=C.LIMITS.files+4+C.LIMITS.files*8,'update-archive-count');
    const raw={},seen=new Set(),entries=[];let total=0,metadataTotal=0;
    await walk(zip,async entry=>{
      F.cancelled(signal);const name=entry.fileName,key=name.toLowerCase();C.need(!seen.has(key),'update-archive-duplicate');seen.add(key);
      const dir=entryType(entry);C.need(name.length<=C.LIMITS.path&&name===name.normalize('NFC'),'update-archive-path');
      if(dir){C.need(entry.uncompressedSize===0&&name.startsWith('payload/'),'update-archive-path');entries.push({name,dir});return;}
      if(C.METADATA.includes(name)){
        C.need(entry.uncompressedSize<=C.LIMITS.metadata,'update-metadata-size');const chunks=[];let n=0;const s=await stream(zip,entry);
        for await(const b of s){F.cancelled(signal);n+=b.length;C.need(n<=C.LIMITS.metadata,'update-metadata-size');chunks.push(b);}C.need(n===entry.uncompressedSize,'update-archive-size');metadataTotal+=n;raw[name]=Buffer.concat(chunks);return;
      }
      C.need(name.startsWith('payload/')&&entry.uncompressedSize<=C.LIMITS.file,'update-archive-path');
      entries.push({name,dir:false,bytes:entry.uncompressedSize});total+=entry.uncompressedSize;C.need(total<=C.LIMITS.payload&&entries.filter(e=>!e.dir).length<=C.LIMITS.files,'update-archive-size');
    });
    C.need(C.METADATA.every(n=>raw[n]),'update-metadata-missing');const result=C.validate(raw,source,trust),indexed=new Map(result.index.map(r=>[r.path,r]));
    C.need(total===result.bytes,'update-payload-size');
    const dirs=new Set();for(const row of result.index){const parts=row.path.split('/');while(parts.length>1){parts.pop();dirs.add(parts.join('/')+'/');}}
    for(const entry of entries)C.need(entry.dir?dirs.has(entry.name):indexed.has(entry.name)&&indexed.get(entry.name).bytes===entry.bytes,'update-archive-extra');
    C.need(entries.filter(e=>!e.dir).length===result.index.length,'update-payload-missing');
    await validated?.(result);
    // Re-open on the SAME descriptor. No untrusted source pathname is reread.
    zip.removeAllListeners();zip.on('error',()=>{});zip.close();zip=await open(fd);let actualTotal=0;
    await walk(zip,async entry=>{
      F.cancelled(signal);if(entry.fileName.endsWith('/')||C.METADATA.includes(entry.fileName))return;
      const row=indexed.get(entry.fileName);C.need(row,'update-archive-extra');const s=await stream(zip,entry),h=crypto.createHash('sha256');let n=0;
      const chunks=async function*(){for await(const b of s){F.cancelled(signal);n+=b.length;actualTotal+=b.length;C.need(n<=row.bytes&&actualTotal<=C.LIMITS.payload,'update-payload-size');h.update(b);yield b;}};
      try{if(onFile)await onFile(row,chunks());else for await(const ignored of chunks()){void ignored;}}finally{s.destroy();}
      C.need(n===row.bytes&&h.digest('hex')===row.sha256,'update-payload-hash');
    });
    C.need(actualTotal===result.bytes&&F.identity(stat)===F.identity(fs.fstatSync(fd))&&F.identity(stat)===F.identity(fs.lstatSync(file)),'update-source-changed');
    return {...result,raw,metadataBytes:metadataTotal};
  }catch(e){if(typeof e.code==='string'&&e.code.startsWith('update-'))throw e;if(['ENOSPC','EACCES','EPERM'].includes(e.code))throw C.fault('update-io-'+e.code.toLowerCase(),e);throw C.fault('update-archive',e);}
  finally{if(zip){zip.removeAllListeners();zip.on('error',()=>{});zip.close();}fs.closeSync(fd);}
}
async function verifyStaged(payload,index){
  F.safe(payload,{directory:true});const expected=new Map(index.map(row=>[row.path.slice(8),row]));let count=0;
  async function scan(dir,prefix=''){for(const item of fs.readdirSync(dir,{withFileTypes:true})){const name=prefix+item.name,file=path.join(dir,item.name);F.safe(file);if(item.isDirectory())await scan(file,name+'/');else{const row=expected.get(name);C.need(row&&fs.statSync(file).size===row.bytes&&await F.hashFile(file)===row.sha256,'update-stage-hash');count++;}}}
  await scan(payload);C.need(count===index.length,'update-stage-hash');return true;
}
module.exports={verifyArchive,verifyStaged};

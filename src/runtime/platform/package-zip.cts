// @ts-nocheck — Existing JavaScript contracts need explicit types.
// ZIP libraries use Electron's virtual ASAR filesystem by default. Supply our
// checked native streams so a program's app.asar remains one opaque file.
const path=require('node:path'),{Readable}=require('node:stream'),crypto=require('node:crypto');
const C=require('./package-contract.cjs'),F=require('./update-files.cjs');
function attach(zip){
 const streams=new Set();let closed=false;
 zip.on('error',error=>zip.outputStream.destroy(error));
 zip.outputStream.once('close',()=>{closed=true;for(const stream of streams)stream.destroy();});
 return function add(root,row,options){
  zip.addReadStreamLazy(row.path,{...options,size:row.bytes},callback=>{
   if(closed)return callback(C.fault('pkg-cancelled'));
   async function* chunks(){let original;const hash=crypto.createHash('sha256');try{
    original=F.openRead(path.join(root,row.path.slice(8)));C.need(original.stat.size===row.bytes,'pkg-source-changed');
    for await(const chunk of F.readChunks(original.fd)){hash.update(chunk);yield chunk;}
    C.need(hash.digest('hex')===row.sha256&&F.identity(original.stat)===F.identity(F.fs.fstatSync(original.fd))&&F.identity(original.stat)===F.identity(F.fs.lstatSync(path.join(root,row.path.slice(8)))),'pkg-source-changed');
   }finally{if(original)F.fs.closeSync(original.fd);}}
   const stream=Readable.from(chunks());streams.add(stream);stream.once('close',()=>streams.delete(stream));stream.once('error',error=>zip.outputStream.destroy(error));callback(null,stream);
  });
 };
}
module.exports={attach};

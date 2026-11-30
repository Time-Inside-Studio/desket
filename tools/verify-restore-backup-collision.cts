// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out}){
 const root=path.join(out,'restore-backup-collision-fixture');fs.mkdirSync(root);
 const result=await main.js(`(()=>{
  const req=process.mainModule.require.bind(process.mainModule),p=req('node:path'),fs=req('node:fs'),crypto=req('node:crypto'),electron=req('electron');
  const B=req(p.join(electron.app.getAppPath(),'dist/runtime/data-backup.cjs')),root=${JSON.stringify(root)},source=p.join(root,'source'),dest=p.join(root,'destination');
  fs.mkdirSync(source);fs.mkdirSync(dest);
  const file='state.json',old=JSON.stringify({hunger:35,settings:{height:310}}),restored=JSON.stringify({hunger:75,settings:{height:420}});
  fs.writeFileSync(p.join(source,file),restored);fs.writeFileSync(p.join(dest,file),old);
  B.stage(dest,B.inspect(B.create(source,['state'])),['state']);const pending=p.join(dest,'restore-pending.json'),pendingBytes=fs.readFileSync(pending);
  const dir=p.join(dest,'restore-backups','1234-01020304');fs.mkdirSync(dir,{recursive:true});const copy=p.join(dir,file);fs.writeFileSync(copy,'prior backup');
  const now=Date.now,random=crypto.randomBytes;let code;try{Date.now=()=>1234;crypto.randomBytes=size=>{if(size!==4)throw Error('unexpected random size');return Buffer.from('01020304','hex');};try{B.applyPending(dest);}catch(error){code=error.code;}}finally{Date.now=now;crypto.randomBytes=random;}
  const intact=fs.readFileSync(copy,'utf8')==='prior backup'&&fs.readFileSync(p.join(dest,file),'utf8')===old&&fs.readFileSync(pending).equals(pendingBytes);
  const retried=B.applyPending(dest),retrySucceeded=retried.includes('已恢复')&&fs.readFileSync(p.join(dest,file),'utf8')===restored&&!fs.existsSync(pending),priorBackupIntact=fs.readFileSync(copy,'utf8')==='prior backup';
  const linked=p.join(root,'linked'),outside=p.join(root,'outside');fs.mkdirSync(linked);fs.mkdirSync(outside);fs.writeFileSync(p.join(linked,file),old);B.stage(linked,B.inspect(B.create(source,['state'])),['state']);const link=p.join(linked,'restore-backups');fs.symlinkSync(outside,link,process.platform==='win32'?'junction':'dir');let linkRejected=false,linkOwned=true;
  try{try{B.applyPending(linked);}catch(error){linkRejected=error.message.includes('恢复备份目录不能是链接');}const linkedIntact=fs.readdirSync(outside).length===0&&fs.readFileSync(p.join(linked,file),'utf8')===old&&fs.existsSync(p.join(linked,'restore-pending.json'));
   const pendingFile=p.join(linked,'restore-pending.json'),hardlink=p.join(root,'other-pending.json'),prior=fs.readFileSync(pendingFile);fs.unlinkSync(link);linkOwned=false;fs.linkSync(pendingFile,hardlink);let pendingLinkRejected=false;
   try{try{B.applyPending(linked);}catch(error){pendingLinkRejected=error.message.includes('待恢复任务不是独立普通文件');}const pendingLinkIntact=fs.readFileSync(pendingFile).equals(prior)&&fs.readFileSync(hardlink).equals(prior)&&fs.readFileSync(p.join(linked,file),'utf8')===old;fs.unlinkSync(hardlink);const pendingRetry=B.applyPending(linked).includes('已恢复');return {collisionRejected:code==='EEXIST',priorAndPendingIntact:intact,retrySucceeded,priorBackupIntact,linkRejected,linkedIntact,pendingLinkRejected,pendingLinkIntact,pendingRetry};}finally{if(fs.existsSync(hardlink))fs.unlinkSync(hardlink);}
  }finally{if(linkOwned)fs.unlinkSync(link);}
 })()`);
 fs.writeFileSync(path.join(out,'restore-backup-collision-observation.json'),JSON.stringify(result,null,2));
 for(const [name,value]of Object.entries(result))check('restore backup collision '+name,value===true);
};

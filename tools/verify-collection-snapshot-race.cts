// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out}){
 const root=path.join(out,'collection-snapshot-fixture');fs.mkdirSync(root);
 const result=await main.js(`(()=>{const req=process.mainModule.require.bind(process.mainModule),path=req('node:path'),fs=req('node:fs'),Book=req(path.join(path.dirname(process.mainModule.filename),'collection-worldbook.cjs')),s=new Book.Store(${JSON.stringify(root)});const initial=s.read(),first=s.save(initial.workspace,initial.revision,Book.BASE.version),next={...first.workspace,displayName:'并发更新后的集合'},raw=JSON.stringify(next,null,2)+'\\n',read=fs.readFileSync;let changed=false,snapshot;
 try{fs.readFileSync=function(file,...args){const result=read.call(fs,file,...args);if(file===s.file&&!changed){changed=true;fs.writeFileSync(s.file,raw);}return result;};snapshot=s.snapshot(Book.Model.GROUP);}finally{fs.readFileSync=read;}
 const after=s.read();return {changed,snapshotOldContent:snapshot.workspace.displayName===first.workspace.displayName,snapshotOldRevision:snapshot.revision===first.revision,nextContent:after.workspace.displayName===next.displayName,nextRevision:after.revision===Book.Model.hash(raw)};})()`);
 fs.writeFileSync(path.join(out,'collection-snapshot-observation.json'),JSON.stringify(result,null,2));for(const key of ['changed','snapshotOldContent','snapshotOldRevision','nextContent','nextRevision'])check('collection snapshot '+key,result[key]===true);
};

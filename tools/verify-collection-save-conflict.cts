// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out}){
 const root=path.join(out,'collection-conflict-fixture');fs.mkdirSync(root);
 const result=await main.js(`(()=>{
  const req=process.mainModule.require.bind(process.mainModule),path=req('node:path'),fs=req('node:fs'),Book=req(path.join(path.dirname(process.mainModule.filename),'collection-worldbook.cjs')),M=Book.Model,results={};
  for(const phase of ['backup','temporary','deleted','new','lock']){
   const folder=path.join(${JSON.stringify(root)},phase);fs.mkdirSync(folder);const s=new Book.Store(folder);
   if(phase!=='new'){const first=s.read();s.save(first.workspace,first.revision,Book.BASE.version);}
   const current=s.read(),next=M.mutate(Book.BASE,current.workspace,'settings',{displayName:'待保存',enabled:true,spoilers:false}),foreign=JSON.stringify(M.mutate(Book.BASE,current.workspace,'settings',{displayName:'外部修改',enabled:true,spoilers:false}),null,2)+'\\n';
   const original=fs.existsSync(s.file)?fs.readFileSync(s.file,'utf8'):null,read=fs.readFileSync,sync=fs.fsyncSync,open=fs.openSync;let reads=0,tempFd,fired=false,rejected=false;
   try{
    fs.openSync=function(file,...args){const fd=open.call(fs,file,...args);if(typeof file==='string'&&file.startsWith(s.file+'.')&&file.endsWith('.tmp'))tempFd=fd;return fd;};
    fs.readFileSync=function(file,...args){if(phase==='backup'&&file===s.file&&++reads===3){fired=true;fs.writeFileSync(s.file,foreign);}return read.call(fs,file,...args);};
    fs.fsyncSync=function(fd){const value=sync.call(fs,fd);if(fd===tempFd&&!fired&&phase!=='backup'){fired=true;if(phase==='deleted')fs.unlinkSync(s.file);else if(phase==='lock'){fs.renameSync(s.file+'.lock',s.file+'.lock.old');fs.writeFileSync(s.file+'.lock','other writer');}else fs.writeFileSync(s.file,foreign);}return value;};
    try{s.save(next,current.revision,Book.BASE.version);}catch{rejected=true;}
   }finally{fs.readFileSync=read;fs.fsyncSync=sync;fs.openSync=open;}
   const preserved=phase==='deleted'?!fs.existsSync(s.file):fs.existsSync(s.file)&&fs.readFileSync(s.file,'utf8')===(phase==='lock'?original:foreign);
   const clean=(phase==='lock'?fs.readFileSync(s.file+'.lock','utf8')==='other writer'&&fs.existsSync(s.file+'.lock.old'):!fs.existsSync(s.file+'.lock'))&&!fs.readdirSync(folder).some(name=>name.endsWith('.tmp'))&&(phase!=='backup'||!fs.existsSync(s.file+'.before-save.'+current.revision+'.bak'));
   if(phase==='lock'){fs.unlinkSync(s.file+'.lock');fs.unlinkSync(s.file+'.lock.old');}
   let retried=true;try{s.save(next,s.revision(),Book.BASE.version);}catch{retried=false;}
   results[phase]={fired,rejected,preserved,clean,retried};
  }return results;
 })()`);
 fs.writeFileSync(path.join(out,'collection-save-observation.json'),JSON.stringify(result,null,2));
 for(const [phase,values] of Object.entries(result))check('collection save '+phase,Object.values(values).every(Boolean));
};

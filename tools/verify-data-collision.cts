// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path');
module.exports=async function({main,check,out}){
 const root=path.join(out,'collision-fixture');fs.mkdirSync(root);
 const observation=await main.js(`(()=>{const requireApp=process.mainModule.require.bind(process.mainModule),path=requireApp('node:path'),fs=requireApp('node:fs'),crypto=requireApp('node:crypto'),base=path.dirname(process.mainModule.filename),root=${JSON.stringify(root)};
 const Chat=requireApp(path.join(base,'shared-chat/store.cjs')),Book=requireApp(path.join(base,'collection-worldbook.cjs')),Toolbar=requireApp(path.join(base,'toolbar-layout.cjs'));
 const chat=new Chat.Store(path.join(root,'chat')),book=new Book.Store(path.join(root,'book')),toolbar=new Toolbar.Store(path.join(root,'toolbar'),'test.role');chat.change(v=>v.settings.intervalMinutes=21);let b=book.read();book.save(b.workspace,b.revision,Book.BASE.version);toolbar.save('inside',{side:'left',offsetX:1,offsetY:2});
 const cases=[{name:'chat',file:chat.file,temp:chat.file+'.collision.tmp',save:()=>chat.change(v=>v.settings.intervalMinutes=22)},{name:'book',file:book.file,temp:book.file+'.collision.tmp',save:()=>{const v=book.read();book.save(v.workspace,v.revision,Book.BASE.version);}},{name:'toolbar',file:toolbar.file,temp:toolbar.file+'.tmp-collision',save:()=>toolbar.save('inside',{side:'right',offsetX:3,offsetY:4})}];const rows=[];
 for(const c of cases){const before=fs.readFileSync(c.file).toString('base64');fs.writeFileSync(c.temp,'other writer',{flag:'wx'});const original=crypto.randomUUID;let failed=false;try{crypto.randomUUID=()=> 'collision';c.save();}catch{failed=true;}finally{crypto.randomUUID=original;}const unchanged=fs.readFileSync(c.file).toString('base64')===before,preserved=fs.existsSync(c.temp)&&fs.readFileSync(c.temp,'utf8')==='other writer',lockReleased=!fs.existsSync(c.file+'.lock');let retried=true;try{c.save();}catch{retried=false;}rows.push({name:c.name,failed,unchanged,preserved,lockReleased,retried});}
 return rows;})()`);
 fs.writeFileSync(path.join(out,'data-collision-observation.json'),JSON.stringify(observation,null,2));for(const row of observation)for(const name of ['failed','unchanged','preserved','lockReleased','retried'])check('data collision '+row.name+': '+name,row[name]===true);
};

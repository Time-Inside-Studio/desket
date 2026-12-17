// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const Chat=require('../../dist/runtime/shared-chat/store.cjs'),Toolbar=require('../../dist/runtime/toolbar-layout.cjs');
const vm=require('node:vm'),{createRequire}=require('node:module');
function syntheticBook(){
 const file=require.resolve('../../dist/runtime/collection-worldbook.cjs'),local=createRequire(file),module={exports:{}};
 const Model=local('./collection-worldbook-model.cjs'),entry=Model.entry({id:'fixture',title:'Fixture',content:'Synthetic lore',scope:'all',tier:'core',keywords:[],spoiler:false,priority:0});
 const reviewed={...entry,eligibility:'reviewed',sourceIds:['fixture-source'],sourceCount:1};
 const approved={format:'pet-series-worldbook-approved',version:1,groupId:'example-work',entries:[{...reviewed,baseHash:Model.hash(reviewed)}],sources:{'fixture-source':{}}};
 const mockFs={...fs,readFileSync:(target,...args)=>String(target).endsWith('approved-background-lore.json')?JSON.stringify(approved):fs.readFileSync(target,...args)};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,__dirname:path.dirname(file),process,structuredClone,Buffer,require:id=>id==='node:fs'?mockFs:local(id)});
 return module.exports;
}
test('chat, collection and toolbar preserve another temporary file on collision and retry',t=>{
 const Book=syntheticBook();
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-temp-collision-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const chat=new Chat.Store(path.join(root,'chat')),book=new Book.Store(path.join(root,'book')),toolbar=new Toolbar.Store(path.join(root,'toolbar'),'test.role');
 chat.change(v=>v.settings.intervalMinutes=21);let b=book.read();book.save(b.workspace,b.revision,Book.BASE.version);toolbar.save('inside',{side:'left',offsetX:1,offsetY:2});
 const cases=[{file:chat.file,temp:chat.file+'.collision.tmp',save:()=>chat.change(v=>v.settings.intervalMinutes=22)}, {file:book.file,temp:book.file+'.collision.tmp',save:()=>{const v=book.read();return book.save(v.workspace,v.revision,Book.BASE.version);}}, {file:toolbar.file,temp:toolbar.file+'.tmp-collision',save:()=>toolbar.save('inside',{side:'right',offsetX:3,offsetY:4})}];
 for(const c of cases){const before=fs.readFileSync(c.file);fs.writeFileSync(c.temp,'other writer');const original=crypto.randomUUID;try{crypto.randomUUID=()=> 'collision';assert.throws(c.save);}finally{crypto.randomUUID=original;}assert.equal(fs.readFileSync(c.temp,'utf8'),'other writer');assert.deepEqual(fs.readFileSync(c.file),before);assert.equal(fs.existsSync(c.file+'.lock'),false);c.save();assert.equal(fs.readFileSync(c.temp,'utf8'),'other writer');}
 assert.equal(new Chat.Store(path.join(root,'chat')).data.settings.intervalMinutes,22);assert.equal(new Toolbar.Store(path.join(root,'toolbar'),'test.role').value.layouts.inside.side,'right');assert.ok(book.read().workspace);
});

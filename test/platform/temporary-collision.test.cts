// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const Chat=require('../../dist/runtime/shared-chat/store.cjs'),Book=require('../../dist/runtime/collection-worldbook.cjs'),Toolbar=require('../../dist/runtime/toolbar-layout.cjs');
test('chat, collection and toolbar preserve another temporary file on collision and retry',t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-temp-collision-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const chat=new Chat.Store(path.join(root,'chat')),book=new Book.Store(path.join(root,'book')),toolbar=new Toolbar.Store(path.join(root,'toolbar'),'test.role');
 chat.change(v=>v.settings.intervalMinutes=21);let b=book.read();book.save(b.workspace,b.revision,Book.BASE.version);toolbar.save('inside',{side:'left',offsetX:1,offsetY:2});
 const cases=[{file:chat.file,temp:chat.file+'.collision.tmp',save:()=>chat.change(v=>v.settings.intervalMinutes=22)}, {file:book.file,temp:book.file+'.collision.tmp',save:()=>{const v=book.read();return book.save(v.workspace,v.revision,Book.BASE.version);}}, {file:toolbar.file,temp:toolbar.file+'.tmp-collision',save:()=>toolbar.save('inside',{side:'right',offsetX:3,offsetY:4})}];
 for(const c of cases){const before=fs.readFileSync(c.file);fs.writeFileSync(c.temp,'other writer');const original=crypto.randomUUID;try{crypto.randomUUID=()=> 'collision';assert.throws(c.save);}finally{crypto.randomUUID=original;}assert.equal(fs.readFileSync(c.temp,'utf8'),'other writer');assert.deepEqual(fs.readFileSync(c.file),before);assert.equal(fs.existsSync(c.file+'.lock'),false);c.save();assert.equal(fs.readFileSync(c.temp,'utf8'),'other writer');}
 assert.equal(new Chat.Store(path.join(root,'chat')).data.settings.intervalMinutes,22);assert.equal(new Toolbar.Store(path.join(root,'toolbar'),'test.role').value.layouts.inside.side,'right');assert.ok(book.read().workspace);
});

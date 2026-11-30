// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
test('package exports preserve colliding temporary files and retry',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-export-collision-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const author=require('../../dist/runtime/platform/package-author.cjs');
 const source=path.join(root,'source');fs.mkdirSync(source);fs.writeFileSync(path.join(source,'character-pack.json'),'{}');const manifest={packageType:'character',packageId:'test.role',publisherId:'test.author',version:'1.0.0',name:'Test',license:'MIT',host:'*',contentKind:'character',contentManifest:'payload/character-pack.json',dependencies:[]};
 const cases=[{file:path.join(root,'role.petpkg'),suffix:'.partial-collision',save:file=>author.pack({source,manifest,output:file})}];
 for(const c of cases){const temporary=c.file+c.suffix;fs.writeFileSync(temporary,'other writer');const random=crypto.randomUUID;try{crypto.randomUUID=()=> 'collision';await assert.rejects(async()=>c.save(c.file));}finally{crypto.randomUUID=random;}assert.equal(fs.readFileSync(temporary,'utf8'),'other writer');assert.equal(fs.existsSync(c.file),false);await c.save(c.file);assert.ok(fs.existsSync(c.file));assert.equal(fs.readFileSync(temporary,'utf8'),'other writer');}
});
test('export stream initialization failure closes and removes only the new temporary file',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-export-stream-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));const author=require('../../dist/runtime/platform/package-author.cjs');
 const source=path.join(root,'source');fs.mkdirSync(source);fs.writeFileSync(path.join(source,'character-pack.json'),'{}');const manifest={packageType:'character',packageId:'test.role',publisherId:'test.author',version:'1.0.0',name:'Test',license:'MIT',host:'*',contentKind:'character',contentManifest:'payload/character-pack.json',dependencies:[]};
 const cases=[{file:path.join(root,'role.petpkg'),existing:false,io:require('../../dist/runtime/platform/package-files.cjs').fs,save:file=>author.pack({source,manifest,output:file})}];
 for(const c of cases){if(c.existing)fs.writeFileSync(c.file,'existing');let fd,temp;const original=c.io.createWriteStream;try{c.io.createWriteStream=(file,options)=>{temp=file;fd=options.fd;throw Error('injected stream setup failure');};await assert.rejects(c.save(c.file),/injected stream setup failure/);}finally{c.io.createWriteStream=original;}
  assert.equal(typeof fd,'number');assert.throws(()=>fs.fstatSync(fd),{code:'EBADF'});assert.equal(fs.existsSync(temp),false);if(c.existing)assert.equal(fs.readFileSync(c.file,'utf8'),'existing');else assert.equal(fs.existsSync(c.file),false);await c.save(c.file);assert.ok(fs.existsSync(c.file));}
});

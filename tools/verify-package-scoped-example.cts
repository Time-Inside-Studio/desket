// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 const folder=path.join(__dirname,'../docs/package-examples/scoped-storage'),manifest=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json'))),archive=path.join(path.dirname(fixture.project),'public-scoped-example.petpkg');
 await require('../dist/runtime/platform/package-author.cjs').pack({source:path.join(folder,'payload'),manifest,output:archive,signing:fixture.signing});
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId),world=view.storageScopes.find(s=>s.target.startsWith('world:'));assert.ok(record&&world);
 const permissions=manifest.permissions.map(p=>p.id),run=()=>call('plugin-command',{hash:record.contentHash,command:'example.scoped.count'});
 await call('grant',{hash:record.contentHash,permissions,targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});check('public scoped example sees no targets without storage grant',(await run()).length===0);
 await call('grant',{hash:record.contentHash,permissions,targets:[],storageTargets:['platform',world.target]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 let first=await run(),second=await run();check('public scoped example counts independently in granted scopes',first.length===2&&first.every(r=>r.count===1)&&second.length===2&&second.every(r=>r.count===2));
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});
 const after=await run();check('public scoped example retains platform count but clears world on restart',after.find(r=>r.kind==='platform')?.count===3&&after.find(r=>r.kind==='world')?.count===1);
 await call('revoke',{hash:record.contentHash});let denied=false;try{await run();}catch{denied=true;}check('public scoped example stops after revocation',denied);
};

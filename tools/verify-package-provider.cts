// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Build public SDK examples outside the project and exercise their dependency.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,check}){
 const parent=path.dirname(fixture.project),built=[];
 for(const name of ['provider','provider-client']){
  const example=path.resolve('docs/package-examples',name),source=path.join(parent,'independent-'+name);fs.mkdirSync(source);fs.copyFileSync(path.join(example,'payload/main.js'),path.join(source,'main.js'));
  const manifest=JSON.parse(fs.readFileSync(path.join(example,'manifest.json'),'utf8')),archive=path.join(parent,name+'.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing:fixture.signing});
  await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view');const record=view.records.find(r=>r.manifest.packageId===manifest.packageId);assert.ok(record);
  await call('grant',{hash:record.contentHash,permissions:manifest.permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});built.push(record);
 }
 const [provider,consumer]=built,result=await call('plugin-command',{hash:consumer.contentHash,command:'example.transform-client.run'});
 check('independently built signed plugin calls its locked provider',result.text==='HELLO');
 await call('revoke',{hash:provider.contentHash});let denied=false;try{await call('plugin-command',{hash:consumer.contentHash,command:'example.transform-client.run'});}catch{denied=true;}check('revoked provider no longer serves dependent plugin',denied);
 const view=await call('view');await call('deactivate',{hash:consumer.contentHash,generation:view.generation});
};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),Author=require('../dist/runtime/platform/package-author.cjs');
module.exports=async({fixture,call,check,page,dialog})=>{
 const root=path.dirname(fixture.pub),source=path.join(root,'owner-probe');fs.mkdirSync(source);
 const example=path.join(__dirname,'../docs/package-examples/counter'),manifest=JSON.parse(fs.readFileSync(path.join(example,'manifest.json'),'utf8'));
 manifest.packageId='qa.owner';for(const item of manifest.contributions)item.id=item.id.replace('example.counter','qa.owner');
 fs.writeFileSync(path.join(source,'main.js'),fs.readFileSync(path.join(example,'payload/main.js'),'utf8').replaceAll('example.counter','qa.owner'));
 const owner=path.join(root,'owner.petpkg');await Author.pack({source,manifest,output:owner,signing:fixture.signing});
 const pair=crypto.generateKeyPairSync('ed25519'),otherKey={keyId:'qa.other.key',publisherId:'qa.other',publicKey:pair.publicKey.export({format:'pem',type:'spki'})},keyFile=path.join(root,'other-publisher.json');fs.writeFileSync(keyFile,JSON.stringify(otherKey));
 const other=path.join(root,'owner-other.petpkg');await Author.pack({source,manifest:{...manifest,publisherId:otherKey.publisherId,version:'2.0.0'},output:other,signing:{keyId:otherKey.keyId,privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})}});
 await dialog('open',keyFile);const key=await call('publisher-preview');await call('publisher-trust',{token:key.token});
 await call('install',{token:(await call('preview',{paths:[owner]})).token});let view=await call('view'),record=view.records.find(r=>r.manifest.packageId==='qa.owner');
 await call('grant',{hash:record.contentHash,permissions:manifest.permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});const one=await call('plugin-command',{hash:record.contentHash,command:'qa.owner.next'});check('owner fixture writes data',one.count===1);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});view=await call('view');await call('uninstall',{hash:record.contentHash,generation:view.generation});
 const denied=await page.js(`window.platform.packages('preview',{paths:[${JSON.stringify(other)}]})`);check('different publisher cannot acquire retained plugin data after last version is removed',denied.code==='pkg-publisher-conflict');
 await call('install',{token:(await call('preview',{paths:[owner]})).token});view=await call('view');record=view.records.find(r=>r.manifest.packageId==='qa.owner');await call('grant',{hash:record.contentHash,permissions:manifest.permissions.map(p=>p.id),targets:[]});view=await call('view');await call('activate',{hash:record.contentHash,generation:view.generation});const two=await call('plugin-command',{hash:record.contentHash,command:'qa.owner.next'});check('same publisher reinstall retains original private data',two.count===2);
 view=await call('view');await call('deactivate',{hash:record.contentHash,generation:view.generation});
};

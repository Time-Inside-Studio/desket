// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-dupe-keys */
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixture}=require('../fixtures/offline-update.cts'),F=require('../../dist/runtime/platform/update-files.cjs'),C=require('../../dist/runtime/platform/update-contract.cjs');
const {stageUpdate}=require('../../dist/runtime/platform/update-staging.cjs'),{transfer}=require('../../dist/runtime/platform/package-engine-transfer.cjs');
test('managed profile archive crosses the updater boundary through a checked copy, then is independently verified',async t=>{
 const f=fixture(t),pkg=f.write(),options=f.paths(pkg.archive),objects=path.join(options.profileRoot,'package-manager/objects/test');fs.mkdirSync(objects,{recursive:true});const archive=path.join(objects,'archive.zip');fs.renameSync(pkg.archive,archive);
 const hooks={volume(){},freeBytes:()=>32*1024**3,trust:f.trust};await assert.rejects(stageUpdate({...options,archive},hooks),/update-root-overlap/);
 let copy;const result=await transfer({archive,archiveHash:C.digest(pkg.bytes),...options,archive},async file=>{copy=file;assert.equal(F.overlap(file,options.profileRoot),false);assert.equal(F.overlap(file,options.installRoot),false);return stageUpdate({...options,archive:file},hooks);},{temporaryRoot:f.base});
 assert.equal(result.receipt.activationAllowed,false);assert.equal(fs.existsSync(copy),false);assert.equal(await F.hashFile(archive),C.digest(pkg.bytes));assert.equal(await F.hashFile(path.join(result.stage,'package.zip')),C.digest(pkg.bytes));
});
test('handoff refuses changed bytes, aborts, unsafe temporary roots, and cleans copies on receiver failure',async t=>{
 const f=fixture(t),pkg=f.write(),options=f.paths(pkg.archive),input={...options,archiveHash:C.digest(pkg.bytes)};let consumed=0;
 const reject=()=>{consumed++;throw Error('owned receiver failure');};await assert.rejects(transfer(input,reject,{temporaryRoot:f.base}),/owned receiver failure/);assert.equal(consumed,1);
 await assert.rejects(transfer({...input,archiveHash:'0'.repeat(64)},reject,{temporaryRoot:f.base}),/pkg-object-changed/);assert.equal(consumed,1);
 const controller=new AbortController();controller.abort();await assert.rejects(transfer({...input,signal:controller.signal},reject,{temporaryRoot:f.base}),/pkg-cancelled/);
 fs.mkdirSync(options.profileRoot);await assert.rejects(transfer(input,reject,{temporaryRoot:options.profileRoot}),/pkg-update-transfer-root/);
 await assert.rejects(transfer(input,reject,{temporaryRoot:f.base,copied:()=>fs.appendFileSync(pkg.archive,'changed')}),/pkg-object-changed/);
 assert.equal(fs.readdirSync(f.base).some(name=>name.startsWith('package-manager-transfer-')),false);assert.equal(consumed,1);
});

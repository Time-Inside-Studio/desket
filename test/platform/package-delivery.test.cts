// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const Author=require('../../dist/runtime/platform/package-author.cjs'),Delivery=require('../../dist/runtime/platform/package-delivery.cjs'),{PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs');
async function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-delivery-'));t.after(()=>{assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true,maxRetries:5,retryDelay:100});});const source=path.join(root,'source');fs.mkdirSync(source);fs.writeFileSync(path.join(source,'character-pack.json'),'{}');const archive=path.join(root,'role.petpkg');await Author.pack({source,output:archive,manifest:{packageType:'character',packageId:'test.role',publisherId:'test.author',version:'1.0.0',name:'测试',license:'MIT',host:'*',contentKind:'character',contentManifest:'payload/character-pack.json',dependencies:[]}});return {root,archive,directory:path.join(root,'drop')};}
test('delivery publishes verified ready last and repeated delivery reuses its identity',async t=>{
 const f=await fixture(t),first=await Delivery.deliver(f);assert.equal(first.duplicate,false);const second=await Delivery.deliver(f);assert.equal(second.duplicate,true);assert.equal(second.id,first.id);
 const listed=await Delivery.scan(f.directory);assert.equal(listed.items.length,1);assert.deepEqual(listed.rejected,[]);assert.equal(fs.readdirSync(f.directory).some(n=>n.startsWith('.delivery-')),false);
});
test('partial copies and forged ready metadata never become installable',async t=>{
 const f=await fixture(t);fs.mkdirSync(f.directory);fs.copyFileSync(f.archive,path.join(f.directory,'incomplete.petpkg'));assert.equal((await Delivery.scan(f.directory)).items.length,0);
 const receipt=await Delivery.deliver(f),marker=path.join(f.directory,receipt.file+'.ready.json'),data=JSON.parse(fs.readFileSync(marker));data.file='../outside.petpkg';fs.writeFileSync(marker,JSON.stringify(data));const listed=await Delivery.scan(f.directory);assert.equal(listed.items.length,0);assert.equal(listed.rejected.length,1);
});
test('receiver owns install receipts and restart/replay does not reinstall packages',async t=>{
 const f=await fixture(t),sent=await Delivery.deliver(f),data=path.join(f.root,'receiver'),registry=new PackageRegistry(data,{hostVersion:'0.3.0-preview.8'});
 const p=await Delivery.preview(registry,f.directory,sent.id);assert.equal(p.received,false);assert.equal(registry.state.deliveries.length,0);await registry.install(p.token);assert.equal(registry.state.deliveries.length,1);
 const reopened=new PackageRegistry(data,{hostVersion:'0.3.0-preview.8'}),again=await Delivery.preview(reopened,f.directory,sent.id);assert.equal(again.received,true);const generation=reopened.state.generation;assert.equal((await reopened.install(again.token)).duplicate,true);assert.equal(reopened.state.generation,generation);assert.equal(reopened.state.records.length,1);
});
test('target modification and cancellation never publish a false ready result',async t=>{
 const f=await fixture(t),sent=await Delivery.deliver(f);fs.appendFileSync(path.join(f.directory,sent.file),'changed');await assert.rejects(Delivery.deliver(f),/pkg-delivery-conflict/);assert.equal((await Delivery.scan(f.directory)).items.length,0);
 const other=path.join(f.root,'cancelled');await assert.rejects(Delivery.deliver({...f,directory:other,signal:AbortSignal.abort()}),/pkg-cancelled/);assert.equal(fs.existsSync(other)&&fs.readdirSync(other).some(n=>n.endsWith('.ready.json')),false);
});

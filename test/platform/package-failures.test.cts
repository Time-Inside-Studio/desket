// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const Author=require('../../dist/runtime/platform/package-author.cjs'),Delivery=require('../../dist/runtime/platform/package-delivery.cjs'),{PackageRegistry}=require('../../dist/runtime/platform/package-registry.cjs'),P=require('../../dist/runtime/platform/package-files.cjs');
async function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-package-failure-'));t.after(()=>{assert.ok(path.resolve(root).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(root,{recursive:true,force:true});});const source=path.join(root,'source');fs.mkdirSync(source);fs.writeFileSync(path.join(source,'character-pack.json'),'{}');const archive=path.join(root,'sample.petpkg');await Author.pack({source,output:archive,manifest:{packageType:'character',packageId:'test.sample',publisherId:'test.author',name:'失败恢复夹具',version:'1.0.0',license:'MIT',host:'*',dependencies:[],contentKind:'character',contentManifest:'payload/character-pack.json'}});return {root,archive};}
for(const code of ['ENOSPC','EACCES'])test('install '+code+' leaves no visible package and the original archive can be retried after recovery',async t=>{
 const f=await fixture(t),profile=path.join(f.root,'profile'),registry=new PackageRegistry(profile,{hostVersion:'0.3.0-preview.8'}),preview=await registry.preview([f.archive]),original=P.fs.openSync;let injected=false;
 P.fs.openSync=function(file,...args){if(typeof file==='string'&&file.startsWith(registry.root+path.sep)&&file.includes(path.sep+'staging'+path.sep)&&args[0]==='wx'){injected=true;throw Object.assign(Error('synthetic-storage-refusal'),{code});}return original.call(this,file,...args);};
 // Archive extraction currently maps native write failures to its public
 // archive error. The safety contract here is absence of visible half-state.
 try{await assert.rejects(registry.install(preview.token),e=>e.code==='pkg-archive');}finally{P.fs.openSync=original;}assert.ok(injected);assert.equal(registry.view().records.length,0);assert.ok(fs.existsSync(f.archive));
 const reopened=new PackageRegistry(profile,{hostVersion:'0.3.0-preview.8'});assert.equal(reopened.error,null);assert.equal(reopened.state.records.length,0);await reopened.install((await reopened.preview([f.archive])).token);assert.equal(reopened.state.records.length,1);
});
test('failure writing ready retains no installable delivery and retry reuses the independently checked target',async t=>{
 const f=await fixture(t),directory=path.join(f.root,'drop'),original=P.fs.openSync;
 P.fs.openSync=function(file,...args){if(typeof file==='string'&&file.startsWith(directory+path.sep)&&file.endsWith('.ready.json'))throw Object.assign(Error('synthetic-readonly-marker'),{code:'EACCES'});return original.call(this,file,...args);};
 try{await assert.rejects(Delivery.deliver({...f,directory}),e=>e.code==='EACCES');}finally{P.fs.openSync=original;}
 assert.equal((await Delivery.scan(directory)).items.length,0);assert.ok(!fs.readdirSync(directory).some(n=>n.startsWith('.delivery-')));await Delivery.deliver({...f,directory});assert.equal((await Delivery.scan(directory)).items.length,1);
});
test('source mutation during delivery cannot publish ready and owned partial data is removed',async t=>{
 const f=await fixture(t),directory=path.join(f.root,'drop'),original=P.fs.writeSync;let changed=false;
 P.fs.writeSync=function(...args){if(!changed){changed=true;fs.appendFileSync(f.archive,'owned mutation after initial validation');}return original.apply(this,args);};
 try{await assert.rejects(Delivery.deliver({...f,directory}),/pkg-source-changed/);}finally{P.fs.writeSync=original;}
 assert.ok(changed);assert.equal((await Delivery.scan(directory)).items.length,0);assert.ok(!fs.readdirSync(directory).some(n=>n.startsWith('.delivery-')));
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Run under real Electron as well as Node: no windows or business profile.
const path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{pipeline}=require('node:stream/promises');
const F=require('../dist/runtime/platform/update-files.cjs'),fs=F.fs,yazl=require('yazl'),yauzl=require('yauzl');
const base=fs.mkdtempSync(path.join(os.tmpdir(),'pet-native-zip-')),data=Buffer.from('opaque ASAR bytes; must never be opened as a directory');fs.writeFileSync(path.join(base,'app.asar'),data);
const row={path:'payload/app.asar',bytes:data.length,sha256:crypto.createHash('sha256').update(data).digest('hex')};
async function create(name,record){const zip=new yazl.ZipFile(),add=require('../dist/runtime/platform/package-zip.cjs').attach(zip),file=path.join(base,name),done=pipeline(zip.outputStream,fs.createWriteStream(file,{flags:'wx'}));done.catch(()=>{});add(base,record,{mtime:new Date('2000-01-01Z'),mode:0o100644,forceDosTimestamp:true});zip.end();await done;return file;}
async function read(file){return new Promise((resolve,reject)=>yauzl.fromBuffer(fs.readFileSync(file),{lazyEntries:true},(error,zip)=>{if(error)return reject(error);zip.on('error',reject);zip.on('entry',entry=>zip.openReadStream(entry,(error,stream)=>{if(error)return reject(error);const chunks=[];stream.on('error',reject);stream.on('data',b=>chunks.push(b));stream.on('end',()=>{zip.close();resolve(Buffer.concat(chunks));});}));zip.readEntry();}));}
(async()=>{const one=await create('one.zip',row),two=await create('two.zip',row);assert.deepEqual(await read(one),data);assert.deepEqual(fs.readFileSync(one),fs.readFileSync(two));await assert.rejects(create('bad-hash.zip',{...row,sha256:'0'.repeat(64)}),/pkg-source-changed/);await assert.rejects(create('bad-size.zip',{...row,bytes:row.bytes+1}),/pkg-source-changed/);
 let bundledRole=false;if(process.versions.electron){
  const source=path.join(base,'bundled-role'),image=path.resolve(__dirname,'../assets/icon.png');require('./create-character-pack.cts').createStaticPack({root:source,image,characterId:'qa.bundled',name:'内置角色测试'});
  const asar=path.join(base,'bundle.asar');await require('@electron/asar').createPackage(source,asar);const {PackageService}=require('../dist/runtime/platform/package-service.cjs'),service=new PackageService({root:path.join(base,'profile'),hostVersion:'0.3.0-preview.8',builtinRoot:asar});
  try{const candidates=await service.library.externalCandidates();assert.equal(candidates.length,1);assert.equal(candidates[0].manifest.packageId,'qa.bundled');bundledRole=true;
   const fixture=require('../test/fixtures/offline-update.cts'),pkg=fixture.packageBytes(),archive=path.join(base,'engine.zip');fs.writeFileSync(archive,pkg.bytes);service.registry.options.source=fixture.source;service.registry.options.updateTrust=fixture.trust;
   await service.install((await service.preview([archive])).token);const record=service.registry.state.records[0];assert.equal(record.manifest.packageType,'engine-update');await service.registry.verifyObject(record);
  }finally{await service.close();}
 }
 console.log(JSON.stringify({ok:true,runtime:process.versions.electron?'electron':'node',opaqueAsar:true,reproducible:true,readErrorsRejected:true,bundledRole}));})().catch(error=>{console.error(error.stack);process.exitCode=1;}).finally(()=>{
 try{require('../dist/runtime/platform/package-files.cjs').removeOwned(os.tmpdir(),base);}catch(error){if(process.versions.electron&&['EPERM','EBUSY','EACCES'].includes(error.code))console.log(JSON.stringify({fixtureRetainedUntilAsarReaderExit:base}));else{console.error(error.stack);process.exitCode=1;}}
 finally{if(process.versions.electron)require('electron').app.exit(process.exitCode||0);}
});

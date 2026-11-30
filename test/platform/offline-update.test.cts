// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixture,packageBytes,trust}=require('../fixtures/offline-update.cts'),C=require('../../dist/runtime/platform/update-contract.cjs'),F=require('../../dist/runtime/platform/update-files.cjs'),V=require('../../dist/runtime/platform/update-verifier.cjs'),{stageUpdate}=require('../../dist/runtime/platform/update-staging.cjs');
const hooks={volume(){},freeBytes:()=>32*1024**3,trust};
const rejected=(fn,code)=>assert.rejects(fn,error=>typeof error.code==='string'&&(code?error.code===code:error.code.startsWith('update-')));
function receipts(root){if(!fs.existsSync(root))return [];return fs.readdirSync(root,{recursive:true}).filter(n=>path.basename(n)==='receipt.json');}
test('A01/A02 valid signed bytes stage in Chinese/space roots with exact source, no profile write or launch grant',async t=>{
  const f=fixture(t),p=f.write(),options=f.paths(p.archive),r=await stageUpdate(options,hooks);assert.equal(r.ok,true);assert.equal(r.receipt.activationAllowed,false);assert.equal(fs.existsSync(options.profileRoot),false);assert.equal(await V.verifyStaged(path.join(r.stage,'payload'),p.index),true);
  const transaction=JSON.parse(fs.readFileSync(path.join(options.installRoot,'update-transactions',r.receipt.transactionId,'STAGED.json')));assert.equal(transaction.format,'pet-platform-update-transaction');assert.equal(transaction.phase,'STAGED');assert.equal(fs.existsSync(path.join(options.installRoot,'update-staging.lock')),false);
});
test('A03 source build identity is independent of a repeated product version',async t=>{
  const f=fixture(t),p=f.write({manifest:{version:f.source.version}});assert.equal((await V.verifyArchive(p.archive,{source:f.source,trust})).engine.targetVersion,f.source.version);await rejected(()=>V.verifyArchive(p.archive,{source:{...f.source,buildId:'0'.repeat(64)},trust}),'update-source-build');
});
test('A04 cancelled extraction never produces a receipt and a new transaction can retry the same install',async t=>{
  const f=fixture(t),p=f.write(),options=f.paths(p.archive),abort=new AbortController();await rejected(()=>stageUpdate({...options,signal:abort.signal},{...hooks,validated:()=>abort.abort()}),'update-cancelled');assert.equal(receipts(options.installRoot).length,0);assert.equal((await stageUpdate(options,hooks)).ok,true);
});
test('A05/A06 wrong signature, unknown key and noncanonical signature are refused',async t=>{
  const f=fixture(t);for(const change of [s=>({...s,signature:Buffer.alloc(64).toString('base64')}),s=>({...s,keyId:'unknown.key'}),s=>({...s,signature:'a'.repeat(86)+'=='})]){
    const p=f.write({afterSign:raw=>{raw['signature.json']=Buffer.from(JSON.stringify(change(JSON.parse(raw['signature.json']))));}});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}));
  }
});
test('A07 every signed metadata byte sequence is protected, including added whitespace',async t=>{
  const f=fixture(t);for(const name of C.METADATA.slice(0,3)){const p=f.write({afterSign:raw=>{raw[name]=Buffer.concat([raw[name],Buffer.from('\n')]);}});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}),'update-signature');}
});
test('A08 payload tamper, missing rows and extra files are refused',async t=>{
  const f=fixture(t);for(const change of [rows=>rows.map(r=>r.name==='payload/pet.exe'?{...r,bytes:Buffer.from('tampered fixture')}:r),rows=>rows.filter(r=>r.name!=='payload/pet.exe'),rows=>[...rows,{name:'payload/extra.txt',bytes:Buffer.from('extra')}]] ){
    const p=f.write({entries:change});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}));
  }
});
test('A09 strict JSON rejects duplicate escaped keys, BOM, invalid UTF8, overdepth and unknown fields',async t=>{
  const f=fixture(t);for(const bytes of [Buffer.from('{"formatVersion":1,"format\\u0056ersion":1}'),Buffer.from([239,187,191,123,125]),Buffer.from([0xff]),Buffer.from('['.repeat(66)+'0'+']'.repeat(66))])assert.throws(()=>C.strictJSON(bytes));
  const p=f.write({engine:{unexpected:true}});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}));
});
test('A10 index and ZIP names reject duplicates and case collisions',async t=>{
  const f=fixture(t),base=packageBytes();for(const index of [[...base.index,base.index[0]],[...base.index,{...base.index[0],path:'payload/PET.exe'}]]){
    const p=f.write({index});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}));
  }
  const p=f.write({entries:rows=>[...rows,rows.at(-1)]});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}),'update-archive-duplicate');
});
test('A11 signed traversal, ADS, device names, backslash and file/ancestor conflicts are refused',async t=>{
  const f=fixture(t),base=packageBytes();for(const name of ['payload/../evil.exe','payload/CON.txt','payload/pet.exe:stream','payload/a\\evil','payload/end.','payload/a/../b']){
    const p=f.write({index:[...base.index,{...base.index[0],path:name}]});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}));
  }
  const p=f.write({index:[...base.index,{...base.index[0],path:'payload/resources'}]});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}),'update-index-conflict');
  if(process.platform==='win32')for(const name of ['D:\\owned\\file:stream','D:\\owned\\CON','\\\\server\\share\\pkg.zip','D:\\owned\\..\\profile'])assert.throws(()=>F.absolute(name));
});
test('A12 ZIP symlinks/reparse attributes and local hardlinks/junctions are refused',async t=>{
  const f=fixture(t);for(const attributes of [0xa1ff0000,0x81a40400]){const p=f.write({entries:rows=>rows.map(r=>r.name==='payload/pet.exe'?{...r,attributes}:r)});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}),'update-archive-link');}
  const p=f.write(),hard=path.join(f.base,'hard.zip');fs.linkSync(p.archive,hard);await rejected(()=>V.verifyArchive(hard,{source:f.source,trust}),'update-link');
  if(process.platform==='win32'){const directory=path.join(f.base,'directory'),link=path.join(f.base,'junction');fs.mkdirSync(directory);fs.symlinkSync(directory,link,'junction');assert.throws(()=>F.safe(path.join(link,'child'),{missing:true}),/update-link/);}
});
test('A13 source platform/channel/build/version and signed target platform/channel are checked',async t=>{
  const f=fixture(t),p=f.write();for(const patch of [{platform:'linux'},{arch:'arm64'},{channel:'release'},{buildId:'1'.repeat(64)},{version:'0.2.0'}])await rejected(()=>V.verifyArchive(p.archive,{source:{...f.source,...patch},trust}));
  for(const engine of [{channel:'release'},{platform:'linux'},{arch:'arm64'}]){const bad=f.write({engine});await rejected(()=>V.verifyArchive(bad.archive,{source:f.source,trust}));}
});
test('A14 migration and incompatible data versions are refused',async t=>{
  const f=fixture(t);for(const engine of [{requiresMigration:true},{dataReadVersion:2},{dataWriteVersion:2}]){const p=f.write({engine});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}),'update-data-incompatible');}
});
test('A15 excessive files, large declarations, metadata and actual-vs-declared expansion are refused',async t=>{
  const f=fixture(t),base=packageBytes();for(const index of [Array.from({length:10001},(_,i)=>({...base.index[0],path:'payload/'+i+'.exe'})),[{...base.index[0],bytes:C.LIMITS.file+1}]]){const p=f.write({index});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}));}
  const p=f.write({entries:rows=>rows.map(r=>r.name==='payload/pet.exe'?{...r,declaredBytes:1}:r)});await rejected(()=>V.verifyArchive(p.archive,{source:f.source,trust}));assert.throws(()=>C.strictJSON(Buffer.alloc(C.LIMITS.metadata+1)));
});
test('A16 both space preflights and ENOSPC during copy leave no success receipt',async t=>{
  const f=fixture(t),p=f.write();let n=0;for(const injected of [{freeBytes:()=>0},{freeBytes:()=>++n===1?32*1024**3:0},{write(){throw Object.assign(Error('fixture full'),{code:'ENOSPC'});}}]){
    const options=f.paths(p.archive);await rejected(()=>stageUpdate(options,{...hooks,...injected}));assert.equal(receipts(options.installRoot).length,0);
  }
});
test('A17 changing the source path during snapshot copy is detected before accepting its contents',async t=>{
  const f=fixture(t),p=f.write(),options=f.paths(p.archive);let changed=false;await rejected(()=>stageUpdate(options,{...hooks,copyChunk(){if(!changed){changed=true;fs.appendFileSync(p.archive,'changed');}}}),'update-source-changed');assert.equal(receipts(options.installRoot).length,0);
});
test('A18 short writes are completed; zero writes and denied writes are failures without receipts',async t=>{
  const f=fixture(t),p=f.write();const short=f.paths(p.archive),r=await stageUpdate(short,{...hooks,write:(fd,bytes,offset,length)=>fs.writeSync(fd,bytes,offset,Math.min(3,length))});assert.equal(r.ok,true);
  for(const write of [()=>0,()=>{throw Object.assign(Error('denied fixture'),{code:'EACCES'});}]){const options=f.paths(p.archive);await rejected(()=>stageUpdate(options,{...hooks,write}));assert.equal(receipts(options.installRoot).length,0);}
});
test('A19 interrupted extraction retains failure evidence without completing a receipt',async t=>{
  const f=fixture(t),p=f.write(),options=f.paths(p.archive);await rejected(()=>stageUpdate(options,{...hooks,fileWritten(){throw Error('owned interruption');}}));assert.equal(receipts(options.installRoot).length,0);assert.ok(fs.readdirSync(path.join(options.installRoot,'update-transactions'),{recursive:true}).some(n=>n.endsWith('FAILED.json')));
});
test('A20 the second check detects tampered staged payload and modified snapshot',async t=>{
  const f=fixture(t),p=f.write();for(const target of ['payload/pet.exe','package.zip']){
    const options=f.paths(p.archive);await rejected(()=>stageUpdate(options,{...hooks,beforeRecheck:stage=>fs.appendFileSync(path.join(stage,target),'tampered')}));assert.equal(receipts(options.installRoot).length,0);
  }
});
test('A21 the exclusive install lock rejects a concurrent writer; orphan locks are retained',async t=>{
  const f=fixture(t),p=f.write(),options=f.paths(p.archive);let release,started;const held=new Promise(r=>{started=r;}),first=stageUpdate(options,{...hooks,validated:()=>{started();return new Promise(r=>{release=r;});}});await held;await rejected(()=>stageUpdate(options,hooks),'update-busy');release();assert.equal((await first).ok,true);
  fs.writeFileSync(path.join(options.installRoot,'update-staging.lock'),'owned orphan');await rejected(()=>stageUpdate(options,hooks),'update-busy');assert.equal(fs.readFileSync(path.join(options.installRoot,'update-staging.lock'),'utf8'),'owned orphan');
});
test('A22 archive/install/profile overlaps and a changed install profile identity are refused',async t=>{
  const f=fixture(t),p=f.write(),options=f.paths(p.archive);for(const patch of [{installRoot:f.base},{profileRoot:f.base},{profileRoot:options.installRoot}])await rejected(()=>stageUpdate({...options,...patch},hooks),'update-root-overlap');
  await stageUpdate(options,hooks);await rejected(()=>stageUpdate({...options,profileRoot:path.join(f.base,'other-profile')},hooks),'update-install-identity');
});

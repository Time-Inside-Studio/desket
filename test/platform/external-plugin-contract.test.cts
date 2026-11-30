// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const C=require('../../dist/runtime/platform/external-plugin-contract.cjs'),legacy=require('../../dist/runtime/platform/contracts.cjs');
function manifest(){return {packageFormatVersion:2,packageType:'function-plugin',packageId:'example.clock',publisherId:'example.author',version:'1.0.0',
  displayName:'Clock',description:'Offline example',license:'MIT',noticeFile:'payload/NOTICE.txt',platform:'win32',arch:'any',
  sdkApi:{minVersion:'0.1.0',maxExclusiveVersion:'0.2.0'},host:{minVersion:'0.3.0-preview.8',maxExclusiveVersion:'0.4.0'},entrypoint:'payload/main.js',fileIndex:{path:'files.json',sha256:'a'.repeat(64)},
  dependencies:[],permissions:[],contributions:[],data:{readMin:1,readMax:1,write:1,migration:'none'}};}
test('v2 external contract does not relax or reinterpret legacy manifests',()=>{
  const m=manifest();assert.equal(C.validateManifest(m).packageId,m.packageId);assert.equal(legacy.is('manifest',m),false);
  for(const patch of [{packageFormatVersion:1},{packageType:'engine-update'},{entrypoint:'../run.cjs'},{installScript:'npm install'},{nodeIntegration:true},{sdkApi:'^0.1.0'}])assert.throws(()=>C.validateManifest({...m,...patch}));
  assert.equal(Object.isFrozen(C.schemas.manifest),true);assert.equal(Object.isFrozen(C.validateManifest(m).data),true);
});
test('host, SDK and plugin versions are independently validated',()=>{
  const m=manifest();assert.equal(C.compatibility(m,{hostVersion:'0.3.0-preview.8'}),true);
  assert.throws(()=>C.compatibility(m,{hostVersion:'0.4.0'}),{code:'HOST_INCOMPATIBLE'});
  assert.throws(()=>C.compatibility(m,{hostVersion:'0.3.0-preview.8',sdkVersion:'1.0.0'}),{code:'SDK_INCOMPATIBLE'});
  assert.throws(()=>C.validateManifest({...m,sdkApi:{minVersion:'0.2.0',maxExclusiveVersion:'0.1.0'}}),{code:'INVALID_RANGE'});
  assert.equal(C.compatibility({...m,version:'8.0.0'},{hostVersion:'0.3.0-preview.8'}),true);
  assert.throws(()=>C.compatibility(m,{hostVersion:'0.3.0-preview.8',platform:'linux'}),{code:'PLATFORM_INCOMPATIBLE'});
  assert.throws(()=>C.compatibility({...m,arch:'arm64'},{hostVersion:'0.3.0-preview.8',arch:'x64'}),{code:'ARCH_INCOMPATIBLE'});
});
test('dependency identity, bounded graph inputs and data compatibility are checked before execution',()=>{
  const m=manifest(),d={id:'example.lib',range:{minVersion:'1.0.0',maxExclusiveVersion:'2.0.0'},optional:false};
  assert.equal(C.validateManifest({...m,dependencies:[d]}).dependencies.length,1);
  for(const dependencies of [[d,d],[{...d,id:m.packageId}],Array.from({length:33},(_,i)=>({...d,id:'example.lib'+i}))])assert.throws(()=>C.validateManifest({...m,dependencies}));
  for(const data of [{readMin:2,readMax:2,write:1,migration:'none'},{readMin:1,readMax:2,write:2,migration:'irreversible'}])assert.throws(()=>C.validateManifest({...m,data}));
});
test('network origins are declarations, never inferred authorization; UI references are owned',()=>{
  const m=manifest(),p={id:'network.request',required:false,purpose:'Fetch public status',scope:'plugin',origins:['https://api.example.com']};
  assert.equal(C.validateManifest({...m,permissions:[p]}).permissions.length,1);
  for(const origins of [['https://api.example.com/path'],['http://localhost'],['https://*.example.com'],['https://user:pass@example.com'],[]])assert.throws(()=>C.validateManifest({...m,permissions:[{...p,origins}]}));
  const ui={id:'ui.contribute',required:true,purpose:'Show command',scope:'plugin'},command={id:'example.clock.show',kind:'command',title:'Clock'};
  assert.equal(C.validateManifest({...m,permissions:[ui],contributions:[command,{id:'example.clock.menu',kind:'menu',title:'Open',command:command.id}]}).contributions.length,2);
  for(const contributions of [[command],[{...command,id:'other.plugin.command'}],[{...command,kind:'menu',command:'example.clock.missing'}]])assert.throws(()=>C.validateManifest({...m,contributions}));
});
test('raw metadata rejects duplicate keys, excessive nesting and malformed UTF-8',()=>{
  for(const text of ['{"a":1,"a":2}','{"a":1,"\\u0061":2}','['.repeat(66)+'0'+']'.repeat(66)])assert.throws(()=>C.parse(Buffer.from(text)),{code:'INVALID_JSON'});
  assert.throws(()=>C.parse(Buffer.from([0xff])),{code:'INVALID_JSON'});assert.throws(()=>C.parse(Buffer.alloc(65537)),{code:'LIMIT_EXCEEDED'});
});
test('publisher signature covers exact bytes under an independent domain',()=>{
  const raw={'manifest.json':Buffer.from(JSON.stringify(manifest())),'files.json':Buffer.from('[]')},keys=crypto.generateKeyPairSync('ed25519');
  const signature=crypto.sign(null,C.signedBytes(raw),keys.privateKey);assert.equal(crypto.verify(null,C.signedBytes(raw),keys.publicKey,signature),true);
  assert.equal(crypto.verify(null,C.signedBytes({...raw,'manifest.json':Buffer.concat([raw['manifest.json'],Buffer.from(' ')])}),keys.publicKey,signature),false);
  assert.equal(crypto.verify(null,Buffer.concat([raw['manifest.json'],raw['files.json']]),keys.publicKey,signature),false);
});
test('trusted publisher, revocation and signed index identity are enforced',()=>{
  const keys=crypto.generateKeyPairSync('ed25519');
  const trustedKeys=new Map([['example.key',{publisherId:'example.author',publicKey:keys.publicKey}]]);
  function rawPackage(patch={},rows=[{path:'payload/main.js',bytes:4,sha256:'b'.repeat(64)},{path:'payload/NOTICE.txt',bytes:0,sha256:crypto.createHash('sha256').update('').digest('hex')}]){
    const files=Buffer.from(JSON.stringify(rows)),m={...manifest(),fileIndex:{path:'files.json',sha256:crypto.createHash('sha256').update(files).digest('hex')},...patch};
    const raw={'manifest.json':Buffer.from(JSON.stringify(m)),'files.json':files};
    raw['signature.json']=Buffer.from(JSON.stringify({schemaVersion:1,algorithm:'ed25519',keyId:'example.key',signature:crypto.sign(null,C.signedBytes(raw),keys.privateKey).toString('base64')}));return raw;
  }
  const raw=rawPackage();assert.equal(C.verifyMetadata(raw,{trustedKeys}).payloadBytes,4);
  assert.throws(()=>C.verifyMetadata(raw,{trustedKeys:new Map()}),{code:'UNTRUSTED_PUBLISHER'});
  assert.throws(()=>C.verifyMetadata(raw,{trustedKeys,revokedKeyIds:new Set(['example.key'])}),{code:'REVOKED_PUBLISHER'});
  assert.throws(()=>C.verifyMetadata(rawPackage({publisherId:'other.author'}),{trustedKeys}),{code:'UNTRUSTED_PUBLISHER'});
  assert.throws(()=>C.verifyMetadata({...raw,'manifest.json':Buffer.concat([raw['manifest.json'],Buffer.from(' ')])},{trustedKeys}),{code:'INVALID_SIGNATURE'});
  assert.throws(()=>C.verifyMetadata(rawPackage({fileIndex:{path:'files.json',sha256:'0'.repeat(64)}}),{trustedKeys}),{code:'INDEX_DIGEST_MISMATCH'});
  for(const rows of [[{path:'payload/Main.js',bytes:0,sha256:'b'.repeat(64)}],[{path:'payload/main.js',bytes:0,sha256:'b'.repeat(64)},{path:'payload/MAIN.js',bytes:0,sha256:'b'.repeat(64)}],[{path:'payload/../main.js',bytes:0,sha256:'b'.repeat(64)}],[{path:'payload/main.js',bytes:0,sha256:'b'.repeat(64)},{path:'payload/main.js/child',bytes:0,sha256:'b'.repeat(64)}]])assert.throws(()=>C.verifyMetadata(rawPackage({},rows),{trustedKeys}));
});

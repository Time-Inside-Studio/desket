// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
const C=require('../../dist/runtime/platform/contracts.cjs'),{ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs');
const pack={schemaVersion:1,characterId:'sample.bunji',packageVersion:'1.0.0'};
function binding(profileId=randomUUID()){
  return {pack:{...pack},profile:{schemaVersion:1,profileId,characterId:pack.characterId},instance:{...pack,instanceId:randomUUID(),profileId,worldId:randomUUID()}};
}
function manifest(packageType='character'){return {packageFormatVersion:1,packageType,packageId:'sample.content',version:'1.0.0',compatibility:{engine:{minVersion:'0.3.0-preview.6',maxExclusiveVersion:'1.0.0'}},fileIndex:{path:'files.json',sha256:'0'.repeat(64)}};}
test('four identity contracts reject paths, unknown fields, wrong versions and implicit window IDs',()=>{
  const b=binding();for(const key of ['pack','profile','instance'])assert.equal(C.is(key,b[key]),true);
  assert.equal(C.is('world',{schemaVersion:1,worldId:b.instance.worldId}),true);
  for(const value of [{...b.instance,instanceId:1},{...b.instance,schemaVersion:2},{...b.instance,profileId:'../private'},{...b.instance,windowId:42}])assert.equal(C.is('instance',value),false);
  assert.throws(()=>C.assert('profile',{...b.profile,profileId:'sensitive-input'}),e=>e.code==='INVALID_CONTRACT'&&!e.message.includes('sensitive-input'));
  assert.equal(C.is('name','x.'+'a'.repeat(98)),true);assert.equal(C.is('name','x.'+'a'.repeat(99)),false);
});
test('package types, digest and independent compatibility versions are checked without executing code',()=>{
  for(const kind of ['character','asset-extension','function-plugin','engine-update'])assert.equal(C.is('manifest',manifest(kind)),true);
  for(const value of [{...manifest(),packageType:'arbitrary'},{...manifest(),packageFormatVersion:2},{...manifest(),installScript:'run'},{...manifest(),fileIndex:{path:'../files.json',sha256:'x'}}])assert.equal(C.is('manifest',value),false);
  const check=(m,v='0.3.0-preview.6',extra={})=>C.compatibility(m,{engineVersion:v,platform:'win32',arch:'x64',...extra});
  assert.equal(check(manifest()).status,'accepted');assert.equal(check(manifest(),'1.0.0').reasonCode,'engine-version');assert.equal(check(manifest(),'0.3.0-preview.5').reasonCode,'engine-version');
  assert.equal(check({...manifest(),platform:'win32'},undefined,{platform:'linux'}).reasonCode,'platform');
  const plugin=manifest('function-plugin');plugin.compatibility.pluginApiVersion=1;assert.equal(check(plugin,undefined,{pluginApiVersion:2}).reasonCode,'plugin-api');
  const wrong=manifest();wrong.compatibility.engine.maxExclusiveVersion='0.1.0';assert.equal(check(wrong).reasonCode,'invalid-version-range');
  for(const [a,b] of [['1.0.0-alpha','1.0.0-alpha.1'],['1.0.0-alpha.2','1.0.0-alpha.10'],['1.0.0-alpha.10','1.0.0-beta'],['1.0.0-beta','1.0.0'],['1.0.0','2.0.0']])assert.equal(C.compare(a,b),-1);
  assert.equal(C.compare('1.0.0+build.1','1.0.0+build.2'),0);assert.equal(C.compare('1.0.0-a-b','1.0.0-a-c'),-1);
  assert.equal(C.is('version','01.0.0'),false);assert.equal(C.is('version','1.0.0-01'),false);
});
test('command/result/event carry explicit identity, revision and bounded UTF-16 fields',()=>{
  const command={schemaVersion:1,commandId:randomUUID(),code:'task.cancel',target:{instanceId:randomUUID()},requester:{kind:'core',runId:randomUUID()},expectedRevision:0};
  assert.equal(C.is('command',command),true);
  for(const value of [{...command,target:{}},{...command,requester:{}},{...command,expectedRevision:-1},{...command,code:'a'.repeat(65)},{...command,target:{...command.target,worldId:randomUUID()}}])assert.equal(C.is('command',value),false);
  for(const status of ['accepted','rejected','failed','cancelled'])assert.equal(C.is('result',{schemaVersion:1,commandId:command.commandId,status,reasonCode:'scope-stopped',revision:0}),true);
  assert.equal(C.is('event',{schemaVersion:1,eventId:randomUUID(),code:'task.cancelled',target:command.target,revision:1}),true);
  const Ajv=require('ajv'),ajv=new Ajv();ajv.addKeyword({keyword:'maxCodeUnits',type:'string',schemaType:'number',validate:(n,s)=>s.length<=n});
  // Explicitly distinguish legacy UTF-16 units from JSON Schema code points.
  const validate=ajv.compile({type:'string',maxCodeUnits:2});assert.equal(validate('😀'),true);assert.equal(validate('😀a'),false);
});
test('file index rejects duplicate Windows targets, traversal and oversized payloads',()=>{
  const row={path:'payload/art/body.png',bytes:12,sha256:'1'.repeat(64)};
  assert.equal(C.validateIndex([row]).status,'accepted');
  for(const path of ['payload/../a','payload/a\\b','payload/C:ads','payload/con.txt','payload/a.','/payload/a','files.json','payload//a'])assert.equal(C.validateIndex([{...row,path}]).reasonCode,'index-path');
  assert.equal(C.validateIndex([row,{...row,path:'payload/ART/body.png'}]).reasonCode,'index-path');
  assert.equal(C.validateIndex([row],{maxBytes:11}).reasonCode,'index-size');
  assert.throws(()=>C.validateIndex([row],{maxBytes:NaN}),/Invalid index byte limit/);
  assert.equal(C.is('signature',{schemaVersion:1,algorithm:'ed25519',keyId:'dev.test',signature:'A'.repeat(86)+'=='}),true);
});
test('profile single-writer lease, immutable snapshots and stale releases remain isolated',()=>{
  const registry=new ProfileLeases(),a=binding(),b=binding();const one=registry.acquire(a),two=registry.acquire(b);
  assert.equal(one.canWrite(),true);assert.equal(two.canWrite(),true);assert.equal(Object.isFrozen(one.context.instance),true);
  assert.equal(registry.acquire({...a,instance:{...a.instance,instanceId:randomUUID()}}).reasonCode,'profile-busy');
  assert.equal(registry.acquire(a).reasonCode,'instance-active');
  const read=registry.acquire({...a,instance:{...a.instance,instanceId:randomUUID()},writable:false});assert.equal(read.isActive(),true);assert.equal(read.canWrite(),false);
  a.profile.profileId=randomUUID();a.instance.instanceId=randomUUID();
  assert.equal(one.canWrite(),true);
  assert.equal(one.release(),true);assert.equal(one.canWrite(),false);assert.equal(two.canWrite(),true);
  const rebound=binding(one.context.profile.profileId),next=registry.acquire(rebound);assert.equal(next.canWrite(),true);assert.equal(one.release(),false);assert.equal(next.canWrite(),true);
  assert.equal(registry.acquire({...binding(),profile:{...b.profile,characterId:'other.role'}}).reasonCode,'identity-mismatch');
  next.release();read.release();two.release();
});

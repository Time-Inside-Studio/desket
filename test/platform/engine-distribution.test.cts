// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),C=require('../../dist/runtime/platform/update-contract.cjs'),D=require('../../dist/runtime/platform/engine-distribution.cjs'),privacy=require('../../tools/package-privacy.cts');
function fixture(files=[{path:'payload/App.exe',bytes:1,sha256:'a'.repeat(64)}]){const raw=Buffer.from(JSON.stringify(files));return {format:'pet-platform-engine-distribution',schemaVersion:1,platform:'win32-x64',build:{source:{productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',version:'0.3.0-preview.8',buildId:C.digest(raw),dataReadVersion:1,dataWriteVersion:1},entrypoint:'App.exe',indexBase64:raw.toString('base64')},launcherSha256:'b'.repeat(64),updaterSha256:'c'.repeat(64)};}
test('public distribution includes only checked program identity and a complete immutable index',()=>{
  const v=fixture();assert.equal(D.validate(v).index.length,1);assert.deepEqual(privacy.findings('engine/engine-distribution.json',Buffer.from(JSON.stringify(v))),[]);
  for(const change of [x=>x.profileRoot='D:/synthetic/private',x=>x.build.source.installId='private',x=>x.build.indexBase64+='AA',x=>x.build.source.buildId='d'.repeat(64)]){const bad=structuredClone(v);change(bad);assert.throws(()=>D.validate(bad));assert.ok(privacy.findings('assets/renamed.txt',Buffer.from(JSON.stringify(bad))).includes('invalid-engine-distribution'));}
});
test('an encoded public index cannot hide runtime data or a private key',()=>{
  const v=fixture([{path:'payload/App.exe',bytes:1,sha256:'a'.repeat(64)},{path:'payload/Local State',bytes:4,sha256:'a'.repeat(64)}]);assert.ok(privacy.findings('engine/engine-distribution.json',Buffer.from(JSON.stringify(v))).includes('private-distribution-index'));
});

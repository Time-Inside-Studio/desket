// @ts-nocheck — Build metadata is consumed by the runtime entry point.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {buildMetadata}=require('../tools/build-version.cts');

test('each build carries a distinct identifier while preserving its source version',context=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-build-metadata-'));
  context.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  fs.writeFileSync(path.join(root,'SOURCE-MANIFEST.json'),JSON.stringify({version:'0.1.0-dev-1234abc'}),'utf8');
  const source={name:'desket',version:'0.1.0-dev'},first=buildMetadata(root,source),second=buildMetadata(root,source);
  assert.equal(first.version,'0.1.0-dev-1234abc');assert.equal(second.version,first.version);
  assert.match(first.desketBuildId,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.notEqual(first.desketBuildId,second.desketBuildId);assert.equal(source.desketBuildId,undefined);
});

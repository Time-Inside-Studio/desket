// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Public source samples -> deterministic archives -> actual receiver and role.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({fixture,call,page,check}){
 const base=path.dirname(fixture.project),Author=require('../dist/runtime/platform/package-author.cjs'),artifacts=[];
 for(const kind of ['character','media','animation','theme']){
  const folder=path.join(__dirname,'../docs/package-examples',kind),source=path.join(folder,'payload'),manifest=JSON.parse(fs.readFileSync(path.join(folder,'manifest.json'))),output=path.join(base,kind+'.petpkg'),repeat=path.join(base,kind+'-repeat.petpkg');
  const packed=await Author.pack({source,manifest,output});await Author.pack({source,manifest,output:repeat});assert.deepEqual(fs.readFileSync(output),fs.readFileSync(repeat));artifacts.push({kind,output,sha256:packed.archiveHash});
  await call('install',{token:(await call('preview',{paths:[output]})).token});const view=await call('view'),record=view.records.find(r=>r.manifest.packageId===manifest.packageId);await call('activate',{hash:record.contentHash,generation:view.generation});
 }
 check('public character media animation and theme samples build reproducibly and install through the actual receiver',artifacts.length===4);
 const role=await page.js('window.platform.settings("role",{characterId:"example.companion",version:"1.0.0"})');assert.ok(!role.error,JSON.stringify(role));assert.equal(role.schema.appearance.outfit.options.blink,'双色循环');
 const saved=await page.js(`window.platform.settings('role-save',{characterId:'example.companion',version:'1.0.0',profileId:${JSON.stringify(role.profileId)},revision:${JSON.stringify(role.revision)},platformRevision:${JSON.stringify(role.platformRevision)},section:'character',patch:{appearance:{outfit:'blink'}}})`);assert.ok(!saved.error,JSON.stringify(saved));
 const theme=await page.js('window.platform.command("theme",{characterId:"example.companion",version:"1.0.0"})');check('public independent theme mounts under its own target and animation outfit is selectable',theme.theme?.id==='example.theme');
 const launched=await page.js('window.platform.command("start",{characterId:"example.companion",version:"1.0.0"})');assert.ok(!launched.error,JSON.stringify(launched));const runtime=(await page.js('window.platform.command("view")')).instances.find(r=>r.characterId==='example.companion'&&r.leaseHeld);check('public sample role starts with its enabled external animation extension',runtime?.phase==='running');
 const stopped=await page.js(`window.platform.command('stop',{instanceId:${JSON.stringify(runtime.instanceId)}})`);assert.ok(stopped.closed&&!stopped.error,JSON.stringify(stopped));
 fs.writeFileSync(path.join(base,'public-sample-artifacts.json'),JSON.stringify(artifacts,null,2));
};

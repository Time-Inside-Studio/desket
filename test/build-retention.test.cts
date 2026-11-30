// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {prune,managed}=require('../tools/build-retention.cts');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-retention-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const apps=[];
  for(let i=0;i<5;i++){
    const app=path.join(root,'output','candidate-'+i,'ExampleCharacterPet-win32-x64');
    fs.mkdirSync(path.join(app,'resources'),{recursive:true});fs.writeFileSync(path.join(app,'ExampleCharacterPet.exe'),'exe-'+i);
    fs.utimesSync(path.join(app,'ExampleCharacterPet.exe'),100+i,100+i);
    fs.writeFileSync(path.join(app,'..','profile.json'),'user-data');apps.push(app);
  }
  return {root,apps};
}
test('audit does not delete; cleanup keeps current plus two predecessors and preserves parent profiles',t=>{
  const {root,apps}=fixture(t);
  assert.equal(prune({workspace:root}).planned,2);assert.ok(apps.every(fs.existsSync));
  const report=prune({workspace:root,latest:apps[4],apply:true});
  assert.equal(report.removed.length,2);assert.equal(report.retained.length,3);assert.equal(report.failed.length,0);
  assert.ok(!fs.existsSync(apps[0]));assert.ok(fs.existsSync(path.join(apps[0],'..','profile.json')));
  const next=path.join(root,'output','next','ExampleCharacterPet-win32-x64');fs.mkdirSync(path.join(next,'resources'),{recursive:true});fs.writeFileSync(path.join(next,'ExampleCharacterPet.exe'),'new');
  const rotated=prune({workspace:root,latest:next,apply:true});assert.equal(rotated.removed.length,1);assert.ok(fs.existsSync(apps[4]));assert.ok(!fs.existsSync(apps[2]));
});
test('external paths and linked artifact trees are refused before deleting anything',t=>{
  const {root,apps}=fixture(t);assert.throws(()=>managed(root,path.join(root,'src','ExampleCharacterPet-win32-x64')),/outside/);
  const outside=path.join(root,'outside');fs.mkdirSync(outside);fs.writeFileSync(path.join(outside,'precious'),'keep');
  fs.symlinkSync(outside,path.join(apps[0],'resources','linked'),'junction');
  assert.throws(()=>prune({workspace:root,latest:apps[4],apply:true}),/Linked/);assert.ok(apps.every(fs.existsSync));assert.ok(fs.existsSync(path.join(outside,'precious')));
});
test('explicit bootstrap preserves selected delivered builds and ZIP publication shares the limit',t=>{
  const {root,apps}=fixture(t);
  prune({workspace:root,keep:[apps[4],apps[1],apps[0]],apply:true});
  assert.ok(fs.existsSync(apps[0]));assert.ok(!fs.existsSync(apps[3]));
  const zip=path.join(root,'output','portable.zip');fs.writeFileSync(zip,'verified zip');
  const report=prune({workspace:root,latest:zip,apply:true});assert.equal(report.retained.length,3);assert.ok(!fs.existsSync(apps[0]));
});
test('an unregistered build in progress survives later cleanup and a concurrent publisher is refused',t=>{
  const {root,apps}=fixture(t);prune({workspace:root,latest:apps[4],apply:true});
  const working=path.join(root,'output','in-progress','ExampleCharacterPet-win32-x64');
  fs.mkdirSync(path.join(working,'resources'),{recursive:true});fs.writeFileSync(path.join(working,'ExampleCharacterPet.exe'),'unfinished');
  assert.equal(prune({workspace:root,latest:apps[4],apply:true}).removed.length,0);assert.ok(fs.existsSync(working));
  fs.writeFileSync(path.join(root,'output','build-retention.lock'),'busy');
  assert.throws(()=>prune({workspace:root,latest:apps[4],apply:true}),{code:'EEXIST'});
  assert.ok(fs.existsSync(apps[4]));
});

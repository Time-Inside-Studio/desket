// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const V=require('../../dist/runtime/platform/graph-views.cjs');

const entry=groupId=>({groupId,positions:{one:{point:[21,-9],fixed:true}},viewport:{zoom:1.25,position:[80,90]},selected:null,flat:false,spoilers:false,spatial:null});
function settings(){let data={graphProfiles:{private:'retained'},unrelated:42};return {core:()=>({data:structuredClone(data),revision:'fresh'}),writeCore(next,revision){assert.equal(revision,'fresh');data=next;}};}
test('dedicated view file migrates legacy values without invalidating platform settings revision',t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),root=fs.mkdtempSync(path.join(os.tmpdir(),'graphview-test-'));
 t.after(()=>{const target=path.resolve(root);assert.equal(path.dirname(target),path.resolve(os.tmpdir()));assert.ok(path.basename(target).startsWith('graphview-test-'));fs.rmSync(target,{recursive:true,force:true});});
 const s={root,core:()=>({revision:'unchanged-platform',data:{graphViews:{format:V.FORMAT,version:1,entries:[entry('legacy')]}}}),writeCore(){throw Error('view writes must not modify platform settings');}};
 assert.equal(V.read(s,'legacy').groupId,'legacy');V.save(s,'new',entry('new'));assert.equal(V.read(s,'legacy').groupId,'legacy');assert.deepEqual(V.read(s,'new'),entry('new'));assert.equal(s.core().revision,'unchanged-platform');
 const file=path.join(root,V.FILE);fs.writeFileSync(file,'broken original');assert.throws(()=>V.save(s,'new',entry('new')));assert.equal(fs.readFileSync(file,'utf8'),'broken original');
});
test('view writes preserve current profiles and settings; groups and reset are isolated',()=>{const s=settings();V.save(s,'a',entry('a'));V.save(s,'b',entry('b'));assert.deepEqual(V.read(s,'a'),entry('a'));assert.equal(s.core().data.unrelated,42);assert.deepEqual(s.core().data.graphProfiles,{private:'retained'});V.save(s,'a',null);assert.equal(V.read(s,'a'),null);assert.deepEqual(V.read(s,'b'),entry('b'));});
test('failed view replacement preserves committed bytes and other groups, cleans temporary files, and can retry',t=>{
 const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),root=fs.mkdtempSync(path.join(os.tmpdir(),'graphview-fault-'));
 t.after(()=>{assert.equal(path.dirname(path.resolve(root)),path.resolve(os.tmpdir()));assert.ok(path.basename(root).startsWith('graphview-fault-'));fs.rmSync(root,{recursive:true,force:true});});
 const s={root,core:()=>({data:{},revision:'unchanged'}),writeCore(){throw Error('unexpected core write');}},file=path.join(root,V.FILE);
 V.save(s,'a',entry('a'));V.save(s,'b',entry('b'));const before=fs.readFileSync(file,'utf8'),updated=entry('a');updated.positions.one.point=[7,8];
 const original=fs.renameSync;fs.renameSync=function(from,to){if(to===file)throw Object.assign(Error('injected replacement failure'),{code:'EIO'});return original.apply(this,arguments);};
 try{assert.throws(()=>V.save(s,'a',updated),/injected replacement failure/);}finally{fs.renameSync=original;}
 assert.equal(fs.readFileSync(file,'utf8'),before);assert.equal(fs.readFileSync(file+'.bak','utf8'),before);assert.deepEqual(V.read(s,'a'),entry('a'));assert.deepEqual(V.read(s,'b'),entry('b'));
 assert.deepEqual(fs.readdirSync(root).sort(),[V.FILE,V.FILE+'.bak'].sort());V.save(s,'a',updated);assert.deepEqual(V.read(s,'a'),updated);assert.deepEqual(V.read(s,'b'),entry('b'));
});
test('view schema rejects malformed, unbounded and non-finite payloads without writing',()=>{for(const change of [e=>e.positions.one.point=[Infinity,0],e=>e.positions.one.fixed='yes',e=>e.positions.one.point=[0],e=>e.viewport.zoom=0,e=>e.spatial={camera:[0,0,0],target:[0,0,0],positions:{one:[NaN,0,0]}},e=>e.groupId='',e=>e.foreign=true]){const e=entry('a');change(e);assert.throws(()=>V.entry(e));}assert.throws(()=>V.save(settings(),'b',entry('a')));const e=entry('a');assert.throws(()=>V.validate({format:V.FORMAT,version:1,entries:[e,e]}));});
test('view backups are excluded from role data; renamed view payloads are detected',()=>{const privacy=require('../../tools/package-privacy.cts'),backup=require('../../dist/runtime/data-backup.cjs');for(const value of [{format:V.FORMAT,version:1,entries:[entry('a')]},{graphViews:{format:V.FORMAT,version:1,entries:[]}}])assert.ok(privacy.findings('assets/renamed-layout.json',Buffer.from(JSON.stringify(value))).includes('private-graph-views'));assert.equal(backup.group('platform-settings.json'),null);});


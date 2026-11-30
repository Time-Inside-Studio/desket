// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const C=require('../dist/runtime/composition.js'),M=require('../dist/runtime/workshop-model.js'),S=require('../dist/runtime/state.cjs');
const {Workshop}=require('../tools/legacy-workshop.cts'),manifest=require('../assets/manifest.json');
function storeFor(t){const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-appearance-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));return new Workshop(dir,manifest);}
const state=(store,outfit='towel',pose='standing',patch={})=>({settings:{...S.defaults().settings,outfit,pose,...patch},appearanceEdits:store.appearanceEdits,sleeping:false});
const loader=async file=>({file,width:502,height:760});
test('every supported original outfit and pose has a valid directly editable template',t=>{
  const store=storeFor(t);
  for(const outfit of Object.keys(C.outfitNames))for(const pose of Object.keys(C.poseNames)){
    if(!manifest.composition.poses[pose].bodies[outfit]){assert.throws(()=>store.presetTemplate(outfit,pose));continue;}
    const p=store.presetTemplate(outfit,pose);assert.deepEqual(store.validatePreset(outfit,pose,p),p);
    assert.ok(p.states[0].layers.every(l=>l.slot&&l.follow));
    if(pose.startsWith('back'))assert.ok(p.states[0].layers.every(l=>!['eyes','mouth','blush'].includes(l.slot)));
  }
});
test('saving and restoring is isolated per outfit and pose, persists, and leaves original PNGs intact',t=>{
  const store=storeFor(t),file=path.join(__dirname,'../assets',manifest.composition.assets[manifest.composition.poses.standing.bodies.towel.default].file),original=fs.readFileSync(file);
  for(const [outfit,pose,x] of [['towel','standing',13],['towel','sitting',24],['matsuri','sitting',35]]){const p=store.presetTemplate(outfit,pose);p.states[0].layers[0].x=x;store.savePreset(outfit,pose,p);}
  const loaded=new Workshop(path.dirname(store.root),manifest);assert.equal(loaded.loadPreset('towel','standing').project.states[0].layers[0].x,13);
  loaded.restorePreset('towel','standing');assert.equal(loaded.loadPreset('towel','standing').modified,false);assert.equal(loaded.loadPreset('towel','sitting').project.states[0].layers[0].x,24);assert.equal(loaded.loadPreset('matsuri','sitting').project.states[0].layers[0].x,35);
  assert.deepEqual(fs.readFileSync(file),original);
});
test('direct edits reject incompatible roles, dimensions, states and image budgets',t=>{
  const store=storeFor(t),p=store.presetTemplate('towel','standing');
  const bad=mutate=>{const copy=M.clone(p);mutate(copy);assert.throws(()=>store.validatePreset('towel','standing',copy));};
  bad(p=>p.width++);bad(p=>p.states.push(M.state()));bad(p=>p.states[0].layers.push({...M.duplicate(p.states[0].layers[0])}));
  bad(p=>p.states[0].layers[0].frames=Array(64).fill(p.states[0].layers[0].frames[0]));bad(p=>p.states[0].layers.forEach(l=>l.visible=false));bad(p=>p.states[0].layers[0].slot='unknown');bad(p=>p.states[0].layers[0].frames=['missing']);
  assert.equal(store.validatePreset('zenra','standing',store.presetTemplate('zenra','standing')).restricted,true);
});
test('damaged entries are preserved when another target is saved; corrupt files cannot be overwritten',t=>{
  const store=storeFor(t);fs.writeFileSync(store.presetFile,JSON.stringify({version:1,entries:{'standing:matsuri':{bad:true}}}));
  const loaded=new Workshop(path.dirname(store.root),manifest);assert.match(loaded.presetError,/原文件/);assert.throws(()=>loaded.loadPreset('matsuri','standing'));
  loaded.savePreset('towel','standing',loaded.presetTemplate('towel','standing'));assert.deepEqual(JSON.parse(fs.readFileSync(store.presetFile)).entries['standing:matsuri'],{bad:true});loaded.restorePreset('matsuri','standing');
  fs.writeFileSync(store.presetFile,'{broken');const broken=new Workshop(path.dirname(store.root),manifest);assert.throws(()=>broken.restorePreset('towel','standing'));assert.equal(fs.readFileSync(store.presetFile,'utf8'),'{broken');
});
test('original dynamic expressions and accessories keep working with transformed edited layers',async t=>{
  const store=storeFor(t),p=store.presetTemplate('towel','standing');p.states[0].layers.find(l=>l.slot==='body').x=19;store.savePreset('towel','standing',p);
  const rig=new C.Rig(manifest,loader);await rig.update(state(store));assert.ok(rig.bundle.edit);
  const face={eyes:'eyes-happy',mouth:'mouth-neutral-2',blush:true};Object.assign(rig.bundle.images,await rig.loadIds(C.faceFamily(rig.bundle,face)));
  const calls=[],ctx={globalAlpha:1,save(){},restore(){},translate(...v){calls.push(v);},scale(){},rotate(){},drawImage(im){calls.push(im.file);}};
  rig.draw(ctx,0,0,502,760,face);const layers=C.editLayers(p,rig.bundle,face);
  assert.equal(layers.find(l=>l.slot==='eyes').frames[0],C.faceIds(rig.bundle,face)[0]);assert.equal(layers.find(l=>l.slot==='mouth').frames[0],C.faceIds(rig.bundle,face)[1]);assert.ok(calls.some(v=>Array.isArray(v)&&v[0]===270));
  const original=rig.bundle;store.savePreset('matsuri','standing',store.presetTemplate('matsuri','standing'));await rig.update(state(store));assert.equal(rig.bundle,original);
  store.restorePreset('towel','standing');await rig.update(state(store));assert.equal(rig.bundle.edit,null);assert.equal(rig.bundle.settings.outfit,'towel');
});
test('custom replacement fixes only that layer; missing image falls back to same original costume',async t=>{
  const store=storeFor(t),p=store.presetTemplate('matsuri','sitting'),id='user-'+'a'.repeat(32);fs.writeFileSync(store.file(id),'fixture');
  const body=p.states[0].layers.find(l=>l.slot==='body');body.frames=[id];body.follow=false;store.savePreset('matsuri','sitting',p);
  const rig=new C.Rig(manifest,loader);await rig.update(state(store,'matsuri','sitting'));assert.equal(C.editLayers(p,rig.bundle).find(l=>l.slot==='body').frames[0],id);assert.ok(p.states[0].layers.find(l=>l.slot==='eyes').follow);
  const warnings=[],broken=new C.Rig(manifest,async file=>{if(file.startsWith('desket-asset:'))throw Error('missing');return loader(file);},m=>warnings.push(m));
  await broken.update(state(store,'matsuri','sitting'));assert.equal(broken.bundle.edit,null);assert.equal(broken.bundle.settings.outfit,'matsuri');assert.equal(broken.bundle.pose,'sitting');assert.equal(warnings.length,1);
});
test('turning privacy off immediately clears a restricted override on ordinary clothing',async t=>{
  const store=storeFor(t),p=store.presetTemplate('towel','standing');p.restricted=true;store.savePreset('towel','standing',p);
  const rig=new C.Rig(manifest,loader);await rig.update(state(store,'towel','standing',{adultMode:true}));assert.ok(rig.bundle.edit);
  const pending=rig.update(state(store));assert.equal(rig.bundle,null);await pending;assert.equal(rig.bundle.edit,null);assert.equal(rig.bundle.settings.outfit,'towel');
});

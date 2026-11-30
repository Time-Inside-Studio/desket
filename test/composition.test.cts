// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const C=require('../dist/runtime/composition.js'),S=require('../dist/runtime/state.cjs');
const {Orientation,Behavior}=require('../dist/runtime/motion.cjs'),I=require('../dist/runtime/interaction.js');
const manifest=require('../assets/manifest.json'),catalog=require('../assets/layered/catalog.json');
const root=path.resolve(__dirname,'..'),library=manifest.composition;
const settings=patch=>({...S.defaults().settings,...patch});
const state=patch=>({settings:settings(patch),sleeping:false});
test('all 403 sources are indexed, unchanged and every enabled source is traceable',()=>{
  assert.equal(catalog.count,403);assert.equal(catalog.assets.length,403);
  assert.equal(new Set(catalog.assets.map(a=>a.id)).size,403);
  for(const row of catalog.assets){
    const file=path.join(root,'示例角色图包',row.source),data=fs.readFileSync(file);
    assert.equal(crypto.createHash('sha256').update(data).digest('hex'),row.sha256,row.source);
    assert.equal(data.readUInt32BE(16),row.width);assert.equal(data.readUInt32BE(20),row.height);
    if(row.enabled)assert.ok(library.assets[row.id]);
  }
  for(const asset of Object.values(library.assets))assert.ok(fs.existsSync(path.join(root,'assets',asset.file)));
});
test('four poses have valid bodies; all front runtime expression families exist',()=>{
  assert.deepEqual(Object.keys(library.poses),Object.keys(C.poseNames));
  for(const [pose,info] of Object.entries(library.poses)){
    for(const variants of Object.values(info.bodies))for(const id of Object.values(variants))assert.ok(library.assets[id]);
    for(const s of ['work','casual','matsuri','shirt','swim','yukata','towel'])assert.ok(info.bodies[s],pose+':'+s);
    const bundle=C.resolve(manifest,settings(),pose);
    if(info.back){assert.deepEqual(C.faceIds(bundle,{blush:true}),[]);assert.equal(Object.keys(info.eyes).length,0);}
    else for(const p of Object.values(require('../dist/runtime/expression.js').profiles)){
      assert.ok(info.runtimeEyes[p.eyes]);assert.equal(info.runtimeMouths[p.mouth].length,3);
      for(const id of C.faceFamily(bundle,{eyes:'eyes-'+p.eyes,mouth:'mouth-'+p.mouth+'-2',blush:p.blush}))assert.ok(library.assets[id]);
    }
  }
});
test('compatibility preserves requested clothes and hides incompatible accessories',()=>{
  const suit=C.resolve(manifest,settings({pose:'back-sitting',outfit:'suit',shoes:true,waist:'backpack'}));
  assert.equal(suit.pose,'sitting');assert.equal(suit.settings.outfit,'suit');assert.deepEqual(suit.ids,[suit.body]);
  const work=C.resolve(manifest,settings({waist:'backpack',shoes:true}));
  assert.equal(work.body,library.poses.standing.bodies.work.shoes);assert.equal(work.ids.length,3);
  const swim=C.resolve(manifest,settings({outfit:'swim',waist:'backpack'}));assert.equal(swim.ids.length,1);
  assert.equal(swim.settings.waist,'backpack');
  assert.equal(C.resolve(manifest,settings({outfit:'zenra',adultMode:false})).settings.outfit,'work');
});
test('old saves migrate helmet, new selectors validate, unsupported back suits turn forward',()=>{
  const old=S.normalize({version:3,settings:{helmet:false,outfit:'casual'}});assert.equal(old.settings.headwear,'none');
  assert.equal(S.validateSettings({helmet:true},old.settings).headwear,'helmet');
  const next=S.validateSettings({pose:'back-standing',outfit:'suit',headwear:'towel',waist:'toolbag',shoes:true});
  assert.equal(next.pose,'standing');assert.equal(next.headwear,'towel');assert.equal(next.helmet,false);assert.equal(next.waist,'toolbag');
  const invalid=S.validateSettings({pose:'missing',outfit:'missing',headwear:'missing',waist:'missing',shoes:'true'});
  assert.deepEqual(invalid,S.defaults().settings);
  for(const outfit of ['shirt','swim','yukata','towel']){const s=S.defaults();s.settings=S.validateSettings({outfit},s.settings);assert.equal(require('../dist/runtime/dialogue.cjs').sceneFor(s),'home');assert.ok(S.partInteract(s,'crown').text);}
});
test('alpha-region anatomy for backs cannot report facial or front torso parts, including mirrors',()=>{
  const bad=new Set(['nose','chin','chest','nipples','abdomen','groin']);
  for(const pose of ['back-standing','back-sitting'])for(const mirrored of [false,true])for(let x=1;x<100;x+=3)for(let y=1;y<100;y+=3){
    const part=I.partAt(x,y,{x:0,y:0,width:100,height:100},0,mirrored,pose);assert.ok(!bad.has(part),part);
  }
  assert.equal(I.partAt(45,40,{x:0,y:0,width:100,height:100},0,false,'back-standing'),'back');
});
test('orientation is sampled per phase, stable while paused, and attention expires after two seconds',()=>{
  let calls=0;const o=new Orientation(()=>{calls++;return .1;}),options={free:true,phase:'idle',phaseId:1,available:library.poses};
  assert.equal(o.choose(0,options),'back-standing');for(let i=1;i<100;i++)o.choose(i,options);assert.equal(calls,1);
  assert.equal(o.choose(100,{...options,speaking:true}),'standing');assert.equal(o.choose(2099,options),'standing');assert.equal(o.choose(2100,options),'back-standing');
  assert.equal(o.choose(2200,{...options,outfit:'suit'}),'standing');assert.equal(o.choose(2300,{...options,walking:true}),'standing');
  assert.equal(o.choose(2400,{...options,phase:'sit',phaseId:2}),'back-sitting');
  assert.equal(o.choose(2500,{...options,free:false,pose:'back-standing'}),'back-standing');assert.equal(o.choose(2500,{...options,sleeping:true}),'sitting');
  const b=new Behavior(()=>.9);b.reset(0);const id=b.phaseId;for(let i=1;i<50;i++)b.step(i,{free:true,paused:true});assert.equal(b.phaseId,id);
  assert.equal(new Orientation(()=>.25).choose(0,options),'standing');
});
test('image cache coalesces requests, evicts and retries rejected files',async()=>{
  let n=0;const store=new C.ImageStore(async file=>{n++;if(n===1)throw new Error('offline');return file;},2);
  await assert.rejects(store.get('a'));assert.equal(await store.get('a'),'a');await Promise.all([store.get('b'),store.get('b')]);assert.equal(n,3);
  await store.get('c');assert.equal(store.cache.size,2);
});
test('atomic load ignores stale outfits, clears restricted art, and draws ordered layers',async()=>{
  let release;const wait=new Promise(r=>release=r),first=library.assets[library.poses.standing.bodies.casual.default].file;
  const rig=new C.Rig(manifest,async file=>{if(file===first)await wait;return {file};});
  const slow=rig.update(state({outfit:'casual'}));await rig.update(state({outfit:'swim'}));release();await slow;assert.equal(rig.bundle.settings.outfit,'swim');
  await rig.update(state({outfit:'zenra',adultMode:true}));const back=rig.update(state({outfit:'work'}));assert.equal(rig.bundle,null);await back;
  const drawn=[];rig.draw({drawImage:im=>drawn.push(im.file)},0,0,502,760,{});
  const orders=drawn.map(file=>Object.values(library.assets).find(a=>a.file===file).order);assert.deepEqual(orders,[...orders].sort((a,b)=>a-b));
  assert.ok(Object.keys(rig.bundle.images).length<15);rig.dispose();assert.equal(rig.bundle,null);
});
test('missing body falls back safely, optional failure omits part and can retry',async()=>{
  let broken=true;const warnings=[],file=library.assets[library.poses.standing.headwear.helmet].file;
  const rig=new C.Rig(manifest,async f=>{if(broken&&f===file)throw new Error('missing');return {file:f};},m=>warnings.push(m));
  await rig.update(state());assert.equal(rig.bundle.failed.length,1);broken=false;await rig.update(state());assert.equal(rig.bundle.failed.length,0);
  const bad=library.assets[library.poses.standing.bodies.swim.default].file;
  const fallback=new C.Rig(manifest,async f=>{if(f===bad)throw new Error('missing');return {};});await fallback.update(state({outfit:'swim'}));assert.equal(fallback.bundle.settings.outfit,'work');assert.equal(fallback.bundle.settings.headwear,'none');
});

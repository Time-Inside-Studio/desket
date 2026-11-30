// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const E=require('../dist/runtime/expression.js'),C=require('../dist/runtime/composition.js'),S=require('../dist/runtime/state.cjs');
const manifest=require('../assets/manifest.json'),catalog=require('../assets/layered/catalog.json');
const bank=require('../assets/interaction-dialogue.json');
const state=(patch={},extra={})=>({...S.defaults(),sleeping:false,settings:{...S.defaults().settings,...patch},...extra});
const loader=async file=>({file});
const bundle=(pose='standing',outfit='work',adultMode=false)=>C.resolve(manifest,{pose,outfit,adultMode});
const layers=(b,e,now=1000)=>C.effectLayers(manifest,b,e,now);
const settle=()=>new Promise(resolve=>setImmediate(resolve));

test('new authored reactions use original eyes and three-frame mouths, then settle to ordinary emotions',()=>{
  const source={wry:'苦笑',awkward:'皱眉',comic:'搞笑眼',comicCry:'搞笑哭眼'};
  for(const [name,variant] of Object.entries(source)){
    for(const pose of ['standing','sitting']){
      const b=bundle(pose),p=E.profiles[name];
      const row=catalog.assets.find(a=>a.id===b.info.runtimeEyes[p.eyes]);
      assert.equal(row.variant,variant);assert.equal(row.pose,pose);
      assert.equal(b.info.runtimeMouths[p.mouth].length,3);
    }
    const p=new E.Player();p.start({text:'这是一句用于测试的本地互动。',face:{reaction:name,settle:'neutral'}},1000);
    assert.equal(p.sample(1250).emotion,name);assert.equal(p.sample(1800).emotion,'neutral');
    assert.ok(new Set([1200,1300,1400].map(t=>p.sample(t).mouth)).size>1);
    assert.equal(p.sample(1250,true).emotion,'sleep');
    p.start({text:'……',face:{reaction:name,settle:name}},2000);
    assert.equal(p.sample(2250).speaking,false);assert.ok(!Object.keys(source).includes(p.sample(2800).emotion));
  }
  const found=new Set();function walk(x){if(Array.isArray(x))x.forEach(walk);else if(x&&typeof x==='object'){if(x.face){if(source[x.face.reaction])found.add(x.face.reaction);assert.ok(!source[x.face.settle]);}else Object.values(x).forEach(walk);}}
  walk(bank);assert.deepEqual([...found].sort(),Object.keys(source).sort());
  for(const key of ['cooldown','hungry','sleep','tired'])for(const line of bank.actions[key])assert.ok(!source[line.face.reaction]);
});

test('idle glances alternate every twelve idle seconds for 600 ms and are interrupted by speech, fatigue and sleep',()=>{
  const p=new E.Player();assert.equal(p.sample(0).eyes,'eyes-neutral');
  assert.equal(p.sample(11999).eyes,'eyes-neutral');assert.equal(p.sample(12000).eyes,'eyes-look-left');
  assert.equal(p.sample(12599).eyes,'eyes-look-left');assert.equal(p.sample(12600).eyes,'eyes-neutral');
  assert.equal(p.sample(24000).eyes,'eyes-look-right');
  p.start({text:'好。',emotion:'amused'},24200);assert.equal(p.sample(24450).eyes,'eyes-happy');
  p.sample(30000);assert.equal(p.sample(41999).eyes,'eyes-neutral');assert.equal(p.sample(42000).eyes,'eyes-look-left');
  assert.equal(p.sample(42100,true).eyes,'eyes-sleep');p.sample(43000);assert.equal(p.sample(54999).eyes,'eyes-neutral');
  assert.equal(p.sample(55000,false,10).emotion,'tired');assert.ok(!p.sample(55000,false,10).eyes.includes('look-'));
  for(const text of ['搞笑哭眼','好委屈，哭了','热得出汗了']){p.start({text},60000);assert.ok(!['comic','comicCry','awkward'].includes(p.sample(60250).emotion));}
});

test('effect deadlines are independent of speech replay, pages and opening windows, and ordinary speech only clears reaction sweat',()=>{
  const effects=new E.Effects(),player=new E.Player();
  effects.speak({face:{reaction:'awkward'}},1000);assert.deepEqual(effects.snapshot(1001),{faceUntil:4000,activityUntil:0});
  const before=effects.snapshot(2000);player.page({phase:'start',text:'翻页',duration:20000},2000);player.start({text:'重播'},2100);
  assert.deepEqual(effects.snapshot(2200),before);assert.deepEqual(effects.snapshot(4000),{faceUntil:0,activityUntil:0});
  effects.speak({effects:{activitySweat:true}},5000);assert.equal(effects.snapshot(5100).activityUntil,17000);
  effects.speak({face:{reaction:'awkward'}},6000);assert.deepEqual(effects.snapshot(6100),{faceUntil:9000,activityUntil:17000});
  effects.speak({text:'新对话'},7000);assert.deepEqual(effects.snapshot(7001),{faceUntil:0,activityUntil:17000});
  assert.deepEqual(effects.snapshot(17000),{faceUntil:0,activityUntil:0});
  for(const flags of [{sleeping:true},{bathing:true}]){
    effects.speak({effects:{activitySweat:true}},20000);effects.snapshot(20001,flags);
    assert.deepEqual(effects.snapshot(20002),{faceUntil:0,activityUntil:0});
    effects.speak({face:{reaction:'awkward'},effects:{activitySweat:true}},21000,flags);
    assert.deepEqual(effects.snapshot(21001),{faceUntil:0,activityUntil:0});
  }
});

test('only successful play emits an activity cue and no transient state is written to the pet state',()=>{
  const s=state();s.settings.autoSleep=false;const now=100000;
  s.energy=80;const first=S.interact(s,'play',now);assert.equal(first.effects.activitySweat,true);
  assert.equal(S.interact(s,'play',now+1000).effects,undefined);
  s.interactions.play=0;s.energy=10;assert.equal(S.interact(s,'play',now+61000).effects,undefined);
  s.energy=80;s.sleepOverride={value:true,until:now+1000000};assert.equal(S.interact(s,'play',now+62000).effects,undefined);
  assert.ok(!JSON.stringify(s).includes('activitySweat'));assert.ok(!Object.hasOwn(s,'visualEffects'));
});

test('all four poses select only compatible sweat, with a two-second fade and no duplicate face drop',()=>{
  const full={faceUntil:4000,activityUntil:13000};
  for(const pose of Object.keys(C.poseNames)){
    for(const outfit of ['work','casual','suit','matsuri','shirt','swim','yukata','towel','hanra','zenra']){
      const b=bundle(pose,outfit,true),rows=layers(b,full);
      assert.equal(rows.length,1,pose+outfit);assert.equal(rows[0].opacity,1);
      const row=catalog.assets.find(a=>a.id===rows[0].id);
      assert.equal(row.pose,b.pose);assert.equal(row.variant,({shirt:'衬衫',hanra:'半裸',zenra:'全裸'})[outfit]||'脸');
      assert.equal(layers(b,full,11000)[0].opacity,1);assert.equal(layers(b,full,12000)[0].opacity,.5);
      assert.deepEqual(layers(b,full,13000),[]);
    }
    const b=bundle(pose,'shirt');assert.equal(layers(b,{faceUntil:4000})[0].id,b.info.runtimeEffects.face);
    b.blocked={[b.info.runtimeEffects.face]:true};assert.deepEqual(layers(b,{faceUntil:4000}),[]);
    assert.deepEqual(layers({...b,edit:{}},full),[]);assert.deepEqual(layers({...b,suppressEffects:true},full),[]);
    const naked=bundle(pose,'zenra',true);naked.settings.adultMode=false;
    assert.deepEqual(layers(naked,{activityUntil:13000}),[]);
  }
});

test('effects load independently, never trigger body fallback, and retry only after a delay',async()=>{
  let broken=true,attempts=0;const warnings=[],b=bundle(),id=b.info.runtimeEffects.face,file=manifest.composition.assets[id].file;
  const rig=new C.Rig(manifest,async f=>{if(f===file){attempts++;if(broken)throw Error('missing');}return loader(f);},m=>warnings.push(m));
  await rig.update(state());const selected=rig.bundle;
  await rig.ensureEffects(selected,layers(selected,{faceUntil:4000}),1000);
  assert.equal(rig.bundle,selected);assert.equal(selected.settings.outfit,'work');assert.equal(attempts,1);assert.equal(warnings.length,1);
  await rig.ensureEffects(selected,layers(selected,{faceUntil:4000}),2000);assert.equal(attempts,1);
  broken=false;await rig.ensureEffects(selected,layers(selected,{faceUntil:4000}),3000);assert.equal(attempts,2);assert.ok(selected.effectImages[id]);
});

test('late async effects cannot revive expired sweat or commit to an obsolete outfit',async()=>{
  let release;const pending=new Promise(r=>release=r),id=bundle().info.runtimeEffects.face,file=manifest.composition.assets[id].file;
  const rig=new C.Rig(manifest,async f=>{if(f===file)await pending;return loader(f);});
  await rig.update(state());const selected=rig.bundle,load=rig.ensureEffects(selected,layers(selected,{faceUntil:2000}),1000);
  release();await load;
  const drawn=[],ctx={drawImage:im=>drawn.push(im.file)};
  rig.draw(ctx,0,0,502,760,{},null,selected,{faceUntil:2000},2000);assert.ok(!drawn.includes(file));
  let unlock;const slow=new Promise(r=>unlock=r);const other=new C.Rig(manifest,async f=>{if(f===file)await slow;return loader(f);});
  await other.update(state());const old=other.bundle,request=other.ensureEffects(old,layers(old,{faceUntil:4000}),1000);
  await other.update(state({outfit:'casual'}));unlock();await request;assert.deepEqual(other.bundle.effectImages,{});assert.deepEqual(old.effectImages,{});
});

test('privacy changes suppress even pending sweat immediately and custom, sleeping and bath views never add automatic sweat',async()=>{
  let release;const wait=new Promise(r=>release=r),id=bundle().info.runtimeEffects.face,file=manifest.composition.assets[id].file;
  const rig=new C.Rig(manifest,async f=>{if(f===file)await wait;return loader(f);});
  await rig.update(state({adultMode:true}));const old=rig.bundle;
  const loading=rig.ensureEffects(old,layers(old,{faceUntil:4000}),1000);
  const updating=rig.update(state({adultMode:false},{appearanceEdits:{revision:1,entries:{},assetPrivacy:{[id]:true}}}));
  assert.deepEqual(layers(old,{faceUntil:4000}),[]);release();await loading;await updating;
  assert.deepEqual(layers(rig.bundle,{faceUntil:4000}),[]);
  for(const [patch,extra] of [[{mode:'custom'},{}],[{},{sleeping:true}],[{},{bathSession:{id:'test'}}]]){
    await rig.update(state(patch,extra));assert.deepEqual(layers(rig.bundle,{activityUntil:13000}),[]);
  }
});

test('fixed workshop slots survive new reactions while followed slots change and manual sweat is not duplicated',async()=>{
  const s=state(),rig=new C.Rig(manifest,loader);await rig.update(s);const b=rig.bundle;
  const fixedEye=b.info.runtimeEyes.neutral,fixedMouth=b.info.runtimeMouths.neutral[0],sweat=b.info.runtimeEffects.face;
  const project={states:[{layers:[{slot:'eyes',follow:false,frames:[fixedEye]},{slot:'mouth',follow:true,frames:[fixedMouth]},{follow:false,frames:[sweat]}]}]};
  const face={eyes:'eyes-comic',mouth:'mouth-happy-2'};
  const edited=C.editLayers(project,b,face);assert.deepEqual(edited[0].frames,[fixedEye]);assert.deepEqual(edited[1].frames,[b.info.runtimeMouths.happy[2]]);
  assert.deepEqual(edited[2].frames,[sweat]);b.edit=project;assert.deepEqual(layers(b,{faceUntil:4000}),[]);
  await settle();
});

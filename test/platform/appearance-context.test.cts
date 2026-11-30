// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const C=require('../../dist/runtime/composition.js'),I=require('../../dist/runtime/interaction.js'),E=require('../../dist/runtime/expression.js');
const pack=require('../../dist/runtime/character-pack.cjs').active(),manifest=pack.read('appearance');
const appearance=()=>structuredClone(pack.read('appearanceRules'));
const box={x:0,y:0,width:100,height:100};
function touch(part){return {labels:{[part]:part},regions:{standing:[[part,[[0,0],[1,0],[1,1],[0,1]]]]},fallbackParts:{standing:part},backOnly:[]};}
function composition(rules=appearance()){return C.createComposition({rules,expression:E});}
function state(outfit='work'){return {settings:{outfit,pose:'standing',headwear:'none',waist:'none',adultMode:true},sleeping:false};}

test('CJS import and explicit factories never resolve the active character',()=>{
  for(const [name,key,options] of [['composition','createComposition',{rules:appearance(),expression:E}],['interaction','createInteraction',{rules:touch('a')}]]){
    const module={exports:{}};
    vm.runInNewContext(fs.readFileSync(require.resolve('../../src/'+name+'.js'),'utf8'),{module,require:id=>{
      assert.equal(id,'./expression.js','explicit factory imported the character pack');return E;
    }});
    const context=module.exports[key](options);
    assert.ok(context);context.dispose();
  }
});

test('appearance A/B rules, nested inputs and exported tables stay independent',()=>{
  const rules=appearance(),a=composition(rules),b=composition(rules);
  rules.defaults.outfit='casual';rules.restrictedOutfits.push('work');rules.poseNames.standing='mutated';
  rules.headwearOutfits.helmet.length=0;
  assert.equal(a.defaults.outfit,'work');assert.equal(b.defaults.outfit,'work');
  assert.equal(a.restricted({outfit:'work'}),false);assert.notEqual(a.poseNames.standing,'mutated');
  assert.ok(a.resolve(manifest,{...state().settings,headwear:'helmet'}).ids.includes(manifest.composition.poses.standing.headwear.helmet));
  a.poseNames.standing='only A';assert.notEqual(b.poseNames.standing,'only A');
  assert.ok(Object.isFrozen(a.defaults));assert.notEqual(a.defaults,b.defaults);
  const next=appearance();next.defaults.outfit='casual';next.restrictedOutfits=['suit'];
  a.configure(next);assert.equal(a.appearance({}).outfit,'casual');assert.equal(b.appearance({}).outfit,'work');
  assert.equal(a.restricted({outfit:'suit'}),true);assert.equal(b.restricted({outfit:'suit'}),false);
  b.configure({...appearance(),restrictedOutfits:['work']});assert.equal(a.restricted({outfit:'work'}),false);
  a.dispose();a.dispose();assert.throws(()=>a.configure(next),/已释放/);
  assert.equal(b.resolve(manifest,state('casual').settings).settings.outfit,'casual');b.dispose();
});

test('touch A/B polygon inputs, nested outputs, reconfiguration and release do not leak',()=>{
  const rules=touch('a'),a=I.createInteraction({rules}),b=I.createInteraction({rules});
  rules.regions.standing[0][1].length=0;rules.labels.a='mutated';rules.backOnly.push('a');
  assert.equal(a.partAt(50,50,box),'a');assert.equal(b.partAt(50,50,box),'a');assert.equal(a.labels.a,'a');
  b.regions.standing[0][1].length=0;
  assert.equal(a.partAt(50,50,box),'a');
  a.configure(touch('left'));b.configure(touch('right'));
  assert.equal(a.partAt(50,50,box),'left');assert.equal(b.partAt(50,50,box),'right');
  a.dispose();a.dispose();assert.equal(a.partAt(50,50,box),null);assert.deepEqual(a.availableParts('standing'),[]);
  assert.throws(()=>a.configure(touch('again')),/已释放/);assert.equal(b.partAt(50,50,box),'right');b.dispose();
});

test('manifest configuration never writes a global interaction context in browser mode',()=>{
  const browser={DesketExpression:E};vm.createContext(browser);
  for(const file of ['interaction','composition'])vm.runInContext(fs.readFileSync(require.resolve('../../src/'+file+'.js'),'utf8'),browser);
  const b=browser.DesketInteraction.createInteraction({rules:touch('b')});
  browser.DesketInteraction.configure(touch('legacy'));
  browser.DesketComposition.configureManifest({characterRules:{appearance:appearance(),interactions:touch('wrong')}});
  assert.equal(browser.DesketInteraction.partAt(50,50,box),'legacy');assert.equal(b.partAt(50,50,box),'b');
  // The host explicitly initializes the intended touch context.
  browser.DesketInteraction.configure(touch('host'));assert.equal(browser.DesketInteraction.partAt(50,50,box),'host');
  const a=browser.DesketComposition.createComposition({rules:appearance(),expression:E});
  a.dispose();assert.equal(browser.DesketComposition.appearance({}).outfit,'work');b.dispose();
});

test('CJS compatibility can initialize explicitly or resolve legacy rules lazily',()=>{
  let reads=0;
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../../dist/runtime/interaction.js'),'utf8'),{module,require:id=>{
    assert.equal(id,'./character-pack.cjs');return {active:()=>({read:()=>{reads++;return touch('legacy');}})};
  }});
  const a=module.exports.createInteraction({rules:touch('explicit')});assert.equal(reads,0);
  assert.equal(module.exports.partAt(50,50,box),'legacy');assert.equal(reads,1);
  module.exports.initializeLegacy({rules:touch('host')});assert.equal(module.exports.partAt(50,50,box),'host');assert.equal(reads,1);
  assert.equal(a.partAt(50,50,box),'explicit');a.dispose();
});

test('rig caches and asynchronous disposal belong to their own appearance context',async()=>{
  const a=composition(),b=composition();let release,loads=0;
  const wait=new Promise(resolve=>release=resolve),warnings=[];
  const ar=new a.Rig(manifest,async()=>{await wait;return {};},message=>warnings.push(message));
  const br=new b.Rig(manifest,async file=>{loads++;return {file};});
  const pending=ar.update(state());await br.update(state('casual'));
  const count=loads,bundle=br.bundle;assert.ok(bundle);assert.notEqual(ar.store.cache,br.store.cache);
  a.dispose();release();await pending;assert.equal(ar.bundle,null);assert.equal(ar.store.cache.size,0);assert.deepEqual(warnings,[]);
  assert.equal(br.bundle,bundle);await br.update(state('casual'));assert.equal(loads,count);
  assert.throws(()=>new a.Rig(manifest,async()=>({})),/已释放/);await ar.update(state());assert.equal(ar.bundle,null);b.dispose();
});

test('reconfiguring A invalidates its pending rigs and leaves B rendered and usable',async()=>{
  const a=composition(),b=composition();let reject;
  const wait=new Promise((resolve,no)=>reject=no),warnings=[];
  const ar=new a.Rig(manifest,()=>wait,message=>warnings.push(message)),br=new b.Rig(manifest,async()=>({}));
  const pending=ar.update(state());await br.update(state('casual'));const bundle=br.bundle;
  const next=appearance();next.defaults.outfit='casual';a.configure(next);
  reject(Error('cancelled fixture'));await pending;
  assert.equal(ar.disposed,true);assert.equal(ar.bundle,null);assert.deepEqual(warnings,[]);assert.equal(br.bundle,bundle);
  const replacement=new a.Rig(manifest,async()=>({}));await replacement.update(state('casual'));assert.ok(replacement.bundle);
  b.configure(appearance());assert.equal(br.disposed,false,'identical configuration should preserve live rigs');
  a.dispose();assert.equal(br.bundle,bundle);b.dispose();
});

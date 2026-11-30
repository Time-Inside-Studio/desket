// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const Packs=require('../../dist/runtime/character-pack.cjs'),C=require('../../dist/runtime/composition.js'),{Workshop}=require('../../tools/legacy-workshop.cts'),{ExpressionLabelStore}=require('../../dist/runtime/expression-label-store.cjs');
const body='user-'+'1'.repeat(32);
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'appearance-resources-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const image=path.join(root,'image.png');fs.copyFileSync(path.resolve(__dirname,'../../assets/icon.png'),image);
  function pack(id,outfit){
    const folder=path.join(root,id);require('../../tools/create-character-pack.cts').createStaticPack({root:folder,image,name:id,characterId:'test.'+id});
    const appearance=JSON.parse(fs.readFileSync(path.join(folder,'appearance.json'),'utf8')),rules=JSON.parse(fs.readFileSync(path.join(folder,'appearance-rules.json'),'utf8'));
    const asset=appearance.composition.assets.body;asset.outfit=outfit;appearance.composition.assets={[body]:asset};appearance.composition.poses.standing.bodies={[outfit]:{default:body}};appearance.composition.poses.standing.expressionEyes={[id+'-eye']:body};
    rules.outfitNames={[outfit]:id+'服装'};rules.defaults.outfit=outfit;
    fs.writeFileSync(path.join(folder,'appearance.json'),JSON.stringify(appearance));fs.writeFileSync(path.join(folder,'appearance-rules.json'),JSON.stringify(rules));
    return new Packs.CharacterPack(folder);
  }
  return {root,a:pack('alpha','day'),b:pack('beta','night')};
}
test('explicit preset factory imports and reads supplied packs without resolving the active character',t=>{
  const {a,b}=fixture(t);t.mock.method(Packs,'active',()=>{throw Error('implicit active lookup');});
  const {createPresets}=require('../../dist/runtime/resource-presets-factory.cjs');
  for(const pack of [a,b]){const presets=createPresets(pack);assert.deepEqual(presets.entries,{});assert.deepEqual(presets.substates,{});}
});
test('preset assembly owns nested copies and never mutates the package cache or another result',t=>{
  const {a}=fixture(t),raw=a.read('presets'),extra=a.read('wardrobe'),clothing=a.read('clothing');
  raw.entries.base={states:[{layers:[{frames:['original']}]}]};raw.substates.scope=[{id:'base',name:'原名称'}];extra.images={sample:{file:'body.png'}};clothing.annotations={'scope:base':{displayName:'合并名称',traits:{source:'package'}}};
  const {createPresets}=require('../../dist/runtime/resource-presets-factory.cjs'),before=structuredClone({raw,extra,clothing}),first=createPresets(a),second=createPresets(a);
  first.entries.base.states[0].layers[0].frames[0]='changed';first.substates.scope[0].traits.source='changed';first.images.sample.file='changed';
  assert.deepEqual({raw,extra,clothing},before);assert.equal(second.entries.base.states[0].layers[0].frames[0],'original');assert.equal(second.substates.scope[0].name,'合并名称');assert.equal(second.substates.scope[0].traits.source,'package');
});
test('two explicit workshops keep different rule sets and resolve the same builtin image id in their own packs',t=>{
  const {root,a,b}=fixture(t),{createPresets}=require('../../dist/runtime/resource-presets-factory.cjs');t.mock.method(Packs,'active',()=>{throw Error('implicit active lookup');});
  const contexts=[a,b].map(pack=>C.createComposition({expression:require('../../dist/runtime/expression.js'),rules:pack.read('appearanceRules')}));t.after(()=>contexts.forEach(c=>c.dispose()));
  const stores=[a,b].map((pack,i)=>new Workshop(path.join(root,'data'+i),pack.read('appearance'),null,createPresets(pack),{composition:contexts[i],file:relative=>pack.file(relative)}));
  assert.equal(stores[0].presetTemplate('day','standing').name,'alpha服装 · 站立');assert.equal(stores[1].presetTemplate('night','standing').name,'beta服装 · 站立');
  assert.throws(()=>stores[0].presetTemplate('night','standing'));assert.throws(()=>stores[1].presetTemplate('day','standing'));
  assert.equal(stores[0].file(body),a.file('body.png'));assert.equal(stores[1].file(body),b.file('body.png'));assert.notEqual(stores[0].file(body),stores[1].file(body));
  const p=stores[0].presetTemplate('day','standing');stores[0].validatePreset('day','standing',p);assert.throws(()=>stores[1].validatePreset('day','standing',p));
});
test('expression label stores validate against their supplied appearances after global selection becomes unavailable',t=>{
  const {root,a,b}=fixture(t);t.mock.method(Packs,'active',()=>{throw Error('implicit active lookup');});
  const stores=[a,b].map((pack,i)=>new ExpressionLabelStore(path.join(root,'labels'+i),pack.read('appearance')));
  stores[0].save({kind:'eyes',id:'alpha-eye',name:'甲的眼睛'});stores[1].save({kind:'eyes',id:'beta-eye',name:'乙的眼睛'});
  assert.throws(()=>stores[0].save({kind:'eyes',id:'beta-eye',name:'错误角色'}));assert.equal(stores[1].data.eyes['beta-eye'],'乙的眼睛');
});

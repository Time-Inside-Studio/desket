// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createDialogue}=require('../../dist/runtime/dialogue-factory.cjs');
const C=require('../../dist/runtime/composition.js'),I=require('../../dist/runtime/interaction.js');
function fixture(id,adapter='bunji-v1'){
  const part=id==='a'?'crown':'torso',outfit=id+'-coat';
  const lines=[1,2,3].map(n=>({text:id+' line '+n,sourceIds:[id+'-source'],face:{reaction:id}}));
  const data={interactionDialogue:{outfits:{[outfit]:{[part]:lines},casual:{[part]:lines}},actions:{hello:lines},defaults:{torso:lines},evidence:{home:[id+'-home'],work:[id+'-work']}},
    layeredDialogue:{outfits:{},back:{}},
    behavior:{actions:{hello:lines},touch:{[part]:lines},contexts:{familiar:lines}},persona:{fallbackText:id+' fallback'},canonRules:{outfitScene:{[outfit]:id+'-home'}}};
  const pack={manifest:{characterId:'test.'+id,runtime:{adapter}},read:key=>data[key]};
  const composition=C.createComposition({rules:{defaults:{outfit,pose:'standing'},outfitNames:{[outfit]:outfit},poseNames:{standing:'standing'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]}});
  const interaction=I.createInteraction({rules:{labels:{[part]:part,tail:'tail'},regions:{standing:[[part,[[0,0],[1,0],[1,1]]]],sitting:[['tail',[[0,0],[1,0],[1,1]]]]},fallbackParts:{standing:part,sitting:'tail'},backOnly:[]}});
  const canon={annotateLocal:(line,context)=>({...line,canon:{role:id,scene:context?.scene,sourceIds:structuredClone(line.sourceIds||[])}})};
  const options={pack,canon,composition,interaction};
  return {options,data,part,outfit,state:()=>({settings:{outfit,pose:'standing',adultMode:false},dialogueCursor:{},dialogueRecent:[]}),dispose(){composition.dispose();interaction.dispose();}};
}
test('cold imports and explicit factories never load active or legacy composition/interaction',()=>{
  const forbidden=new Set(['./character-pack.cjs','./canon.cjs','./composition.js','./interaction.js']);
  function isolated(name){
    const full=path.resolve(__dirname,'../../dist/runtime',name),localRequire=createRequire(full),module={exports:{}};
    vm.runInNewContext(fs.readFileSync(full,'utf8'),{module,structuredClone,require:id=>{
      assert.equal(forbidden.has(id),false,'implicit import '+id);
      return id==='./generic-dialogue.cjs'?isolated('generic-dialogue.cjs'):localRequire(id);
    }});return module.exports;
  }
  assert.equal(typeof isolated('dialogue.cjs').createDialogue,'function');
  const factory=isolated('dialogue-factory.cjs').createDialogue;
  for(const adapter of ['bunji-v1','layered-v1']){
    const f=fixture('a',adapter);
    try{const d=factory(f.options);assert.equal(d.part(f.state(),'head').text,'a line 1');assert.equal(d.action(f.state(),'hello').canon.role,'a');}
    finally{f.dispose();}
  }
});
for(const adapter of ['bunji-v1','layered-v1'])test(`${adapter}: A/B touch rules, scenes, replies and canon sources remain independent`,()=>{
  const a=fixture('a',adapter),b=fixture('b',adapter),da=createDialogue(a.options),db=createDialogue(b.options);
  try{
    const sa=a.state(),sb=b.state();assert.equal(da.part(sa,'head').part,'crown');assert.equal(db.part(sb,'torso').part,'torso');
    assert.throws(()=>da.part(sa,'torso'));assert.throws(()=>db.part(sb,'crown'));
    assert.throws(()=>da.part(sa,'crown','sitting'));assert.throws(()=>db.part(sb,'torso','sitting'));
    assert.equal(da.action(a.state(),'hello').text,'a line 1');assert.equal(db.action(b.state(),'hello').text,'b line 1');
    const ra=da.part(sa,'crown'),rb=db.part(sb,'torso');assert.equal(ra.canon.role,'a');assert.equal(rb.canon.role,'b');
    assert.deepEqual(ra.sourceIds,['a-source']);assert.deepEqual(rb.sourceIds,['b-source']);
    assert.equal(da.sceneFor(sa),adapter==='layered-v1'?'a-home':'home');assert.equal(db.sceneFor(sb),adapter==='layered-v1'?'b-home':'home');
    a.dispose();assert.equal(db.part(b.state(),'torso').text,'b line 1');
  }finally{a.dispose();b.dispose();}
});
for(const adapter of ['bunji-v1','layered-v1'])test(`${adapter}: package snapshots and returned nested lines do not contaminate later selections`,()=>{
  const f=fixture('a',adapter),d=createDialogue(f.options),other=createDialogue(f.options);
  try{
    const source=adapter==='bunji-v1'?f.data.interactionDialogue.actions.hello:f.data.behavior.actions.hello;
    source[0].text='changed';source[0].sourceIds.push('changed');
    f.options.pack.read=()=>{throw Error('late package read');};
    const raw=d.partBank(f.state(),'crown');raw.lines[0].text='changed result';raw.lines[0].sourceIds.push('changed result');
    const line=d.action(f.state(),'hello');assert.equal(line.text,'a line 1');assert.deepEqual(line.sourceIds,['a-source']);line.sourceIds.push('changed');line.face.reaction='changed';
    assert.deepEqual(d.action(f.state(),'hello').sourceIds,['a-source']);assert.equal(d.action(f.state(),'hello').face.reaction,'a');
    assert.equal(other.part(f.state(),'crown').text,'a line 1');assert.equal(d.sceneFor(f.state()),adapter==='layered-v1'?'a-home':'home');
    if(adapter==='layered-v1')assert.equal(d.part(f.state(),'tail','sitting').text,'a fallback');
  }finally{f.dispose();}
});
test('ExampleCharacter rotation and recent-line avoidance survive serialization and layered/back replies retain provenance',()=>{
  const f=fixture('a');
  try{
    const d=createDialogue(f.options),s=f.state(),first=d.action(s,'hello');
    assert.equal(first.text,'a line 1');s.dialogueCursor['action:hello']=0;
    assert.equal(d.action(s,'hello').text,'a line 2');
    const saved=JSON.parse(JSON.stringify(s));assert.equal(d.action(saved,'hello').text,'a line 3');assert.equal(d.action(saved,'hello').text,'a line 1');
    f.data.layeredDialogue={provenance:'a authored',outfits:{[f.outfit]:{crown:[{text:'a authored line',emotion:'amused',sourceIds:['a-authored']}]}},back:{occiput:[{text:'a back line',emotion:'neutral',sourceIds:['a-back']}]}};
    const layered=createDialogue(f.options);assert.equal(layered.part(f.state(),'head').provenance,'a authored');
    f.options.interaction.configure({labels:{occiput:'back head'},regions:{'back-standing':[['occiput',[[0,0],[1,0],[1,1]]]]},fallbackParts:{'back-standing':'occiput'},backOnly:[]});
    const back=layered.part(f.state(),'crown','back-standing');assert.equal(back.text,'a back line');assert.deepEqual(back.sourceIds,['a-back']);
  }finally{f.dispose();}
});
test('generic two-argument create remains compatible and explicit invalid services fail',()=>{
  const f=fixture('a','layered-v1');
  try{
    const file=require.resolve('../../dist/runtime/generic-dialogue.cjs'),module={exports:{}},localRequire=createRequire(file);
    vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,structuredClone,require:id=>id==='./interaction.js'?f.options.interaction:localRequire(id)});
    const legacy=module.exports.create(f.options.pack,f.options.canon);
    assert.equal(legacy.action(f.state(),'hello').text,'a line 1');
    for(const key of ['canon','composition','interaction'])assert.throws(()=>createDialogue({...f.options,[key]:null}),/对白上下文缺少/);
  }finally{f.dispose();}
});

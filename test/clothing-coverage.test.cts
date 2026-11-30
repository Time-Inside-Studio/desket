// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs'),C=require('../dist/runtime/composition.js'),P=require('../dist/runtime/resource-presets.cjs'),T=require('../dist/runtime/substate-catalog.cjs');
const {CharacterSession}=require('../dist/runtime/character-state.cjs'),manifest=require('../assets/manifest.json');
function run(s,text,plan=null){const p=s.prepareTurn('coverage-'+s.revision,plan,{...s.versions},P,s.epoch,text);assert.ok(p,s.settings.outfit+' '+s.settings.pose+' '+text+' '+s.lastPreparation.reason);assert.ok(s.validatePlan(p.events,P));for(const e of p.events){assert.ok(s.commit(e.id,e.revision));assert.ok(T.preflight(T.current(P,s.settings)));}return p;}
for(const surface of ['desktop','scene'])test(surface+': every supported clothing family opens, changes reaction and closes without changing trousers',()=>{
  for(const outfit of ['work','casual','shirt','suit','matsuri','swim','underwear'])for(const pose of ['standing','sitting'])for(const shoes of [false,true]){
    if(shoes&&!manifest.composition.poses[pose].bodies[outfit]?.shoes)continue;
    const s=new CharacterSession({...S.defaults().settings,outfit,pose,shoes,adultMode:true,outfitSubstates:{[outfit]:{[pose]:'original'}}},'home',pose,surface);
    if(C.separatesWear(outfit))run(s,'脱下上衣');
    const initial=T.current(P,s.settings).traits;
    for(const [action,opening,arousal] of [['拉下裤链','open','normal'],['让他勃起','open','aroused'],['拉上裤链','closed','aroused'],['让他恢复常态','closed','normal'],['拉下裤链','open','normal'],['拉上裤链','closed','normal']]){
      run(s,action);const current=T.current(P,s.settings);
      assert.equal(current.traits.opening,opening);assert.equal(current.traits.arousal,arousal);assert.equal(current.traits.wear,initial.wear);assert.equal(current.traits.shoes,shoes);assert.equal(s.settings.outfit,outfit);assert.equal(s.settings.pose,pose);assert.equal(s.location,'home');
    }
  }
});
test('workwear and shirts reuse the same bare body and trouser artwork',()=>{
  for(const pose of Object.keys(C.poseNames))for(const shoes of [false,true]){
    const bodies=[];
    for(const outfit of ['work','shirt']){
      const s=new CharacterSession({...S.defaults().settings,outfit,pose,shoes,adultMode:true,outfitSubstates:{[outfit]:{[pose]:'original'}}},'home',pose);
      run(s,'脱下上衣');const row=T.current(P,s.settings);bodies.push(row.project.states[0].layers.find(l=>l.slot==='body').frames);
    }
    assert.deepEqual(bodies[0],bodies[1]);
  }
});
test('explicit current zipper changes take precedence over a stale semantic substate',()=>{
  for(const surface of ['desktop','scene']){
    const s=new CharacterSession({...S.defaults().settings,adultMode:true},'home','standing',surface);run(s,'拉下裤链');
    const stale={signal:'neutral',basis:'action',substate:'张开（正常）',meaning:{actor:'character',mode:'action',operation:'change'}};
    run(s,'拉上裤链',stale);assert.equal(T.current(P,s.settings).traits.opening,'closed');
    run(s,'拉下裤链');run(s,'拉上裤链',{signal:'neutral',basis:'action',steps:[stale]});assert.equal(T.current(P,s.settings).traits.opening,'closed');
    run(s,'拉下裤链');run(s,'让他勃起');run(s,'拉上裤链',{...stale,arousal:'normal',wear:'full',outfit:'casual',location:'work'});assert.equal(T.current(P,s.settings).traits.opening,'closed');assert.equal(s.body.arousal,'aroused');assert.equal(s.settings.outfit,'work');assert.equal(s.location,'home');
  }
});
test('changing front pose preserves shirtless opening and reaction where both poses have compatible art',()=>{
  for(const outfit of ['work','casual','shirt']){
    const s=new CharacterSession({...S.defaults().settings,outfit,adultMode:true},'home');run(s,'脱下上衣');run(s,'拉下裤链');run(s,'让他勃起');
    s.manual({pose:'sitting'},P);const row=T.current(P,s.settings);assert.equal(row.traits.wear,'shirtless');assert.equal(row.traits.opening,'open');assert.equal(row.traits.arousal,'aroused');
  }
});
test('short body-state names and ordered action chains preserve the current shirtless group',()=>{
 for(const outfit of ['work','casual','shirt'])for(const shoes of [false,true]){
  const s=new CharacterSession({...S.defaults().settings,outfit,shoes,adultMode:true},'home');run(s,'脱下上衣；切换到张开（正常）');assert.equal(T.current(P,s.settings).traits.wear,'shirtless');assert.equal(T.current(P,s.settings).traits.opening,'open');
  run(s,'切换到张开（勃起）');assert.equal(T.current(P,s.settings).traits.wear,'shirtless');assert.equal(s.body.arousal,'aroused');run(s,'拉上裤链');assert.equal(T.current(P,s.settings).traits.opening,'closed');
 }
});
test('both planner protocols receive the shared-family rules and new shirtless body-state candidates',()=>{
 const Models=require('../dist/runtime/model-routes.cjs'),s=new CharacterSession({...S.defaults().settings,outfit:'shirt',adultMode:true},'home'),context=s.context(P);
 assert.ok(context.substateCandidates.some(r=>r.traits.wear==='shirtless'&&r.traits.opening==='open'&&r.traits.arousal==='aroused'));
 for(const provider of ['chat','jev']){const body=JSON.stringify(Models.moodBody({provider,model:'fixture'},{text:'脱上衣后拉开裤链',appearanceContext:context}));assert.ok(body.includes('衬衫shirt'));assert.ok(body.includes('拉上裤链只令opening=closed'));assert.ok(body.includes('不得按重复次数把拒绝或暂缓改为接受'));}
});

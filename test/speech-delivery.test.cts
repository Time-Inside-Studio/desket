// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {chatDelivery,resolveDelivery}=require('../dist/runtime/speech-delivery.cjs');
const {readySpeech}=require('../dist/runtime/speech-delivery.cjs');
function windowFixture(){return {isDestroyed:()=>false,webContents:{isDestroyed:()=>false}};}

test('speech readiness resends the newest state and complete appearance events after asynchronous initialization',()=>{
  const packets=[],line={id:'latest',text:'换好了。',appearanceEvents:[{id:'approved',offset:0}]},state={lastSpeech:line};
  const window={__activityKey:'old',webContents:{send:(channel,value)=>packets.push({channel,value})}};
  readySpeech(window,{state,line,wanted:true,sendState:(target,value)=>{assert.equal(target,window);packets.push({channel:'state',value});},setRenderActivity:()=>packets.push({channel:'activity'})});
  assert.equal(window.__activityKey,null);assert.deepEqual(packets.map(p=>p.channel),['state','pet:speech','activity']);
  assert.equal(packets[0].value,state);assert.equal(packets[1].value,line);assert.equal(packets[1].value.appearanceEvents[0].id,'approved');
});

test('speech readiness never replays a dismissed reply',()=>{
  const window={webContents:{send(){assert.fail('dismissed speech must not replay');}}};let states=0,activity=0;
  readySpeech(window,{state:{lastSpeech:{id:'dismissed'}},line:{id:'dismissed'},wanted:false,sendState:()=>states++,setRenderActivity:()=>activity++});
  assert.equal(states,1);assert.equal(activity,1);
});
test('QQ never has a local delivery target, with or without a scene',()=>{
  for(const scene of [null,windowFixture()]){
    const delivery=chatDelivery('qq',scene);
    assert.equal(delivery.surface,'none');
    assert.equal(resolveDelivery(delivery,scene),'none');
    assert.equal(resolveDelivery(delivery,null),'none');
  }
});
test('desktop chat retains its card outside scenes without leaking into a scene',()=>{
  const delivery=chatDelivery('desktop');
  assert.equal(resolveDelivery(delivery,null),'desktop');
  assert.equal(resolveDelivery(delivery,windowFixture()),'none');
});
test('scene delivery is bound to the original window, not a later scene',()=>{
  const original=windowFixture(),delivery=chatDelivery('desktop',original);
  assert.equal(resolveDelivery(delivery,original),'scene');
  assert.equal(resolveDelivery(delivery,null),'none');
  assert.equal(resolveDelivery(delivery,windowFixture()),'none');
  original.isDestroyed=()=>true;
  assert.equal(resolveDelivery(delivery,original),'none');
});
test('a destroyed scene renderer cannot receive a late reply',()=>{
  const original=windowFixture(),delivery=chatDelivery('desktop',original);
  original.webContents.isDestroyed=()=>true;
  assert.equal(resolveDelivery(delivery,original),'none');
});

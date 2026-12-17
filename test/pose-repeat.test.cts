// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {PoseRepeat,WINDOW,COOLDOWN}=require('../dist/runtime/pose-repeat.cjs');

function flip(detector,index,time=index*1000,enabled=true){
  return detector.record(index%2?'sitting':'standing',index%2?'standing':'sitting',time,enabled);
}
test('four actual switches qualify; failed random rolls retry on the next switch',()=>{
  const rolls=[.9,.1,0,0],detector=new PoseRepeat(()=>rolls.shift());
  for(let i=0;i<3;i++)assert.equal(flip(detector,i),null);
  assert.equal(flip(detector,3),null);
  assert.equal(flip(detector,4).emotion,'displeased');
});
test('unchanged posture, facing changes and expired switches do not qualify',()=>{
  const detector=new PoseRepeat(()=>0);
  for(let i=0;i<8;i++)assert.equal(detector.record('standing',i%2?'standing':'back-standing',i*100),null);
  for(let i=0;i<3;i++)assert.equal(flip(detector,i),null);
  assert.equal(flip(detector,3,WINDOW+1),null);
  assert.equal(flip(detector,4,WINDOW+2000),null);
});
test('cooldown and disabled interactions prevent spam and clear the pending streak',()=>{
  const detector=new PoseRepeat(()=>0);
  for(let i=0;i<4;i++)flip(detector,i);
  for(let i=4;i<20;i++)assert.equal(flip(detector,i),null);
  assert.ok(flip(detector,20,3000+COOLDOWN));
  for(let i=21;i<24;i++)flip(detector,i,40000+i*1000);
  assert.equal(flip(detector,24,65000,false),null);
  for(let i=25;i<28;i++)assert.equal(flip(detector,i,65000+i*100),null);
  assert.ok(flip(detector,28,67800));
});
test('back views wait for a front view, and automatic intervening posture changes break the streak',()=>{
  const detector=new PoseRepeat(()=>0);
  for(let i=0;i<4;i++)assert.equal(detector.record(i%2?'back-sitting':'back-standing',i%2?'back-standing':'back-sitting',i*1000),null);
  assert.ok(detector.record('back-standing','sitting',4000));
  detector.reset();
  for(let i=0;i<3;i++)flip(detector,i);
  assert.equal(detector.record('standing','sitting',3000),null);
});


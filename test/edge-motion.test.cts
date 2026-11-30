// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),M=require('../dist/runtime/edge-motion.js');
test('entry speed increases instead of decelerating before impact',()=>{
  for(const id of ['kumade','bunji','tojiro','unknown.role']){
    const duration=M.profile(id).duration,values=[0,.2,.4,.6,.8,1].map(t=>M.sample(id,'left',t*duration).progress),speeds=values.slice(1).map((v,i)=>v-values[i]);
    assert.equal(values[0],0);assert.equal(values.at(-1),1);for(let i=1;i<speeds.length;i++)assert.ok(speeds[i]>speeds[i-1],id);
  }
});
test('ExampleCharacterC is slowest and ExampleCharacterB remains fastest including the two rebounds',()=>{
  assert.ok(M.profile('kumade').duration>M.profile('bunji').duration);assert.ok(M.profile('bunji').duration>M.profile('tojiro').duration+360);
  assert.equal(M.sample('tojiro','bottom',840).phase,'held');
});
test('only ExampleCharacterB bottom impact has exactly two dissipating inward rebounds',()=>{
  const phases=[];let peaks=0,previous=0,rising=false,max=0;
  for(let ms=480;ms<=1000;ms+=2){const s=M.sample('tojiro','bottom',ms);assert.equal(s.progress,1);assert.ok(s.inward>=0);if(s.inward>previous)rising=true;else if(s.inward<previous&&rising){peaks++;rising=false;max=Math.max(max,previous);}previous=s.inward;phases.push(s.bounce);}
  assert.equal(peaks,2);assert.ok(max>12);assert.deepEqual([...new Set(phases)],[1,2,0]);
  for(const [id,side] of [['tojiro','left'],['tojiro','right'],['bunji','bottom'],['kumade','bottom'],['other','bottom']])assert.equal(M.sample(id,side,M.profile(id).duration+90).inward,0);
});
test('unknown characters use the generic policy and intent threshold follows body size',()=>{
  assert.equal(M.profile('new-character'),M.profile('generic'));assert.equal(M.intentDistance(20),32);assert.equal(M.intentDistance(100),45);assert.equal(M.intentDistance(800),80);
  assert.equal(M.sample('bunji','left',0,.06).progress,.06);
});

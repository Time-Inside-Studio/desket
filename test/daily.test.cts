// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),S=require('../dist/runtime/state.cjs'),D=require('../dist/runtime/daily.cjs');
const hour=3600000,t=new Date(2026,9,28,12).getTime();
test('daily, bath and home dialogue share traceable adaptation metadata',()=>{
 const s=S.defaults(t);s.settings.autoSleep=false;
 for(const key of Object.keys(D.actions))for(let i=0;i<3;i++){
  const line=D.reaction(s,key);assert.ok(line.canon);assert.ok(line.canon.sourceIds.length);assert.equal(line.kind,'adaptation');
 }
 for(let step=0;step<4;step++){const line=D.bathLine(s,step);assert.ok(line.canon);assert.equal(line.kind,'adaptation');assert.equal(line.text,D.bathSteps[step]);}
 assert.ok(D.chooseHome(s,'',()=>0,t).canon.sourceIds.length);
});
test('cleanliness migrates, decays with care mode and retains light offline limits',()=>{
 const old=S.defaults(t);delete old.cleanliness;const s=S.normalize(old,t);assert.equal(s.cleanliness,85);s.settings.autoSleep=false;S.advance(s,t+hour);assert.equal(s.cleanliness,84);s.cleanliness=40;S.advance(s,t+hour*100,true);assert.equal(s.cleanliness,40);s.cleanliness=20;S.advance(s,t+hour*101);assert.equal(s.cleanliness,20);
 const standard=S.defaults(t);standard.settings.careMode='standard';S.advance(standard,t+hour);assert.equal(standard.cleanliness,83);
 const offline=S.defaults(t);S.advance(offline,t+hour*90,true);assert.equal(offline.cleanliness,83);
});
test('new daily actions have bounded independent rewards and survive normalization',()=>{
 for(const [action,key,amount] of [['wine','energy',-2],['drink','energy',2],['groom','cleanliness',8],['massage','energy',4],['bath','cleanliness',35]]){
  const s=S.defaults(t);s.settings.autoSleep=false;s.energy=50;s.cleanliness=50;const before=s[key],affection=s.affection;
  assert.equal(S.interact(s,action,t).applied,true);assert.equal(s[key],before+amount);assert.equal(s.affection,affection);
  assert.equal(S.interact(s,action,t).applied,false);assert.equal(s[key],before+amount);
  const restart=S.normalize(s,t);assert.equal(S.interact(restart,action,t+1).applied,false);
  assert.equal(S.interact(restart,action,t+D.cooldowns[action]).applied,true);
 }
 const sleeping=S.defaults(t);sleeping.sleepOverride={value:true,until:t+hour};assert.equal(S.interact(sleeping,'bath',t).applied,false);assert.equal(sleeping.cleanliness,85);
});
test('home pairs and daily responses have verified references and non-repeating selection',()=>{
 const ids=new Set(require('../assets/dialogue-bunji.json').lines.map(r=>r.id));assert.equal(D.pairs.length,24);
 for(const pair of D.pairs){assert.ok(pair.text&&pair.note&&pair.sourceIds.length);assert.ok(pair.sourceIds.every(x=>ids.has(x)));}
 for(const action of Object.keys(D.actions)){assert.ok(D.actions[action].length>=3);const s=S.defaults(t);for(let i=0;i<3;i++){const r=D.reaction(s,action);assert.ok(r.sourceIds.every(x=>ids.has(x)));assert.ok(r.emotion);}}
 const s=S.defaults(t);const a=D.chooseHome(s,'',()=>0,t),b=D.chooseHome(s,a.id,()=>0,t);assert.notEqual(a.id,b.id);s.cleanliness=25;assert.equal(D.chooseHome(s,'',()=>0,t).tag,'dirty');
});
test('bath pack contains aligned safe front, independent back and real Ogg audio',()=>{
 const m=require('../assets/manifest.json');assert.equal(m.bath.pose,'sitting');assert.equal(m.poses.sitting.layers['bath-safe'],m.bath.safe);
 for(const file of [m.bath.safe,m.bath.head,m.bath.foamFront,m.bath.foamBackSource])assert.ok(fs.existsSync('assets/'+file));
 for(const file of Object.values(m.bath.audio))assert.equal(fs.readFileSync('assets/'+file).subarray(0,4).toString(),'OggS');
});

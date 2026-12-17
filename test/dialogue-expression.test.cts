// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const E=require('../dist/runtime/expression.js'),{appearance,rules}=require('./fixtures/touch-library.cts'),manifest=structuredClone(appearance);
const C=require('../dist/runtime/composition.js').createComposition({rules,expression:E});
Object.assign(manifest.composition.poses.standing,{runtimeEyes:{neutral:'eyes-neutral',sad:'eyes-sad'},runtimeMouths:{neutral:['mouth-neutral','mouth-1','mouth-2']},expressionEyes:{customEye:'eyes-custom'},expressionMouths:{customMouth:'mouth-custom'}});
const line={id:'care',source:'chat',text:'你伤到哪里了？先确认现在是否安全。',presentation:[{start:0,end:21,emotion:'concern',sweat:'none',tail:'concern'}]};
line.presentation[0].end=line.text.length;
test('dialogue owns preset and custom faces temporarily, including composition-level selection',()=>{
  for(const expression of ['lookingRight','custom']){
    const settings={outfit:'work',pose:'standing',expression,expressionEyes:Object.keys(manifest.composition.poses.standing.expressionEyes)[0],expressionMouth:Object.keys(manifest.composition.poses.standing.expressionMouths)[0]};
    const bundle=C.resolve(manifest,settings),player=new E.Player();player.start(line,0);
    const face=E.selected(player.sample(250),settings);assert.equal(face.emotion,'concern');assert.equal(face.dialogueActive,true);
    const ids=C.faceIds(bundle,face);assert.equal(ids[0],bundle.info.runtimeEyes.sad);assert.ok(bundle.info.runtimeMouths.neutral.includes(ids[1]));
    assert.deepEqual(C.faceIds(bundle,face),C.faceIds(C.resolve(manifest,{...settings,expression:'auto'}),face));
    player.stop();const idle=E.selected(player.sample(300),settings);assert.equal(idle.dialogueActive,false);
    if(expression==='lookingRight')assert.equal(idle.emotion,'lookingRight');else assert.equal(C.faceIds(bundle,idle)[0],bundle.info.expressionEyes[settings.expressionEyes]);
    assert.equal(settings.expression,expression);
  }
});
test('scene ownership holds through pauses, resumes its timeline, and explicitly releases at sequence end',()=>{
  const p=new E.Player();p.start({...line,holdUntilEnd:true},0);p.pause(250);
  assert.deepEqual(p.sample(100000),p.sample(250));assert.equal(p.sample(100000).dialogueActive,true);
  p.resume(100000);assert.equal(p.sample(100000).emotion,'concern');
  assert.equal(p.sample(200000).dialogueActive,true);assert.equal(p.sample(200000).speaking,false);
  p.stop();assert.equal(E.selected(p.sample(200001),{expression:'lookingRight'}).emotion,'lookingRight');
});
test('sleep overrides dialogue and desktop releases after the existing 1.4 second closeout',()=>{
  const p=new E.Player();p.page({...line,phase:'start',duration:1000},0);
  assert.equal(E.selected(p.sample(250,true),{expression:'lookingRight'}).emotion,'sleep');
  assert.equal(p.sample(250,true).dialogueActive,false);
  p.page({...line,phase:'complete'},1000);assert.equal(p.sample(1500).dialogueActive,true);
  assert.equal(E.selected(p.sample(2401),{expression:'lookingRight'}).emotion,'lookingRight');
  p.start({...line,source:'interaction'},2500);assert.equal(p.sample(2750).dialogueActive,false);
});

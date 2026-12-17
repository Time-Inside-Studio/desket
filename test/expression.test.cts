// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const E=require('../dist/runtime/expression.js'),{pack,canon}=require('./fixtures/companion.cts');
test('public example dialogue has valid emotion metadata and pack-authored provenance',()=>{
 let count=0;for(const group of [pack.read('behavior').actions,pack.read('behavior').touch])for(const lines of Object.values(group))for(const line of lines){assert.ok(line.text);assert.ok(E.profiles[line.emotion]);const annotated=canon.annotateLocal(line);assert.equal(annotated.canon.evidenceKind,'pack-authored');count++;}assert.ok(count>0);
});
test('reaction settles, speech animates, sleep and silence stop mouth motion, then idle returns',()=>{
 const p=new E.Player();p.start({text:'……别拉尾巴。正干着活。',emotion:'displeased',face:{reaction:'surprised',settle:'displeased'}},1000);
 assert.equal(p.sample(1000).eyes,'eyes-blink');assert.equal(p.sample(1250).emotion,'surprised');assert.equal(p.sample(1800).emotion,'displeased');
 assert.ok(new Set([1200,1300,1400,1500,1600,1700].map(t=>p.sample(t).mouth)).size>=2);
 assert.equal(p.sample(1800,true).mouth,'mouth-neutral');assert.equal(p.sample(1800,true).emotion,'sleep');assert.equal(p.sample(10000).emotion,'neutral');assert.equal(p.sample(10000,false,10).emotion,'tired');
 p.start({text:'……。',emotion:'puzzled'},11000);assert.equal(p.sample(11500).speaking,false);
 p.start({text:'谢了。',emotion:'amused'},12000);assert.equal(p.sample(12650).emotion,'amused');
 p.start({text:'好。',expression:'happy'},13000);assert.equal(p.sample(13200).emotion,'amused');
});
test('rapid replacement cancels older face schedule and plain AI text conservatively infers expression',()=>{
 const p=new E.Player();p.start({text:'……怎么了？'},0);assert.equal(p.sample(300).emotion,'puzzled');p.start({text:'……小心脚下。'},400);assert.equal(p.sample(1100).emotion,'concern');p.start({text:'今天的事说完了。'},1200);assert.equal(p.sample(1900).emotion,'neutral');
});
test('static character artwork handles every expression without inventing face layers',()=>{
 const composition=require('../dist/runtime/composition.js').createComposition({rules:pack.read('appearanceRules'),expression:E}),manifest=pack.read('appearance');
 try{const bundle=composition.resolve(manifest,{...pack.read('appearanceRules').defaults,adultMode:false});for(const profile of Object.values(E.profiles))assert.deepEqual(composition.faceIds(bundle,{...profile,blush:true}),[]);}finally{composition.dispose();}
});
test('sentence presentation patches follow the current page and reject other messages',()=>{
 const p=new E.Player(),text='小心。为难。',items=[{start:0,end:3,emotion:'concern',sweat:'none'},{start:3,end:6,emotion:'awkward',sweat:'face'}];
 p.start({id:'a',text,presentation:items},0);assert.equal(p.sample(150).emotion,'concern');assert.equal(p.sample(450).emotion,'awkward');assert.ok(p.sample(500).faceUntil>Date.now());
 assert.equal(p.patch('b',items,2),false);assert.equal(p.patch('a',[{...items[0],emotion:'invented'},items[1]],2),false);
 p.page({id:'a',text:'为难。',fullText:text,offset:3,presentation:items,phase:'start',duration:900},1000);assert.equal(p.sample(1200).emotion,'awkward');p.page({phase:'complete'},1300);assert.equal(p.sample(1400).speaking,false);
 p.start({id:'b',text:'哦。'},2000);assert.equal(p.patch('a',items,3),false);assert.equal(p.sample(2200).emotion,'neutral');
});

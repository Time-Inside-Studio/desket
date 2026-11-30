// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const E=require('../dist/runtime/expression.js'),bank=require('../assets/interaction-dialogue.json'),manifest=require('../assets/manifest.json');
test('all curated dialogue has explicit emotional metadata and traceable sources',()=>{
 let count=0;for(const [outfit,root] of Object.entries(bank.outfits))for(const group of outfit==='work'?Object.values(root):[root])for(const lines of Object.values(group))for(const line of lines){assert.ok(line.text);assert.ok(E.profiles[line.emotion]);assert.ok(E.profiles[line.face.reaction]);assert.ok(E.profiles[line.face.settle]);assert.ok(line.sourceIds.length);count++;}assert.equal(count,162);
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
test('every expression and speaking frame has original-art layers in both poses',()=>{
 for(const info of Object.values(manifest.poses).filter(p=>!p.back)){for(const profile of Object.values(E.profiles)){assert.ok(info.layers['eyes-'+profile.eyes],profile.eyes);for(const suffix of ['', '-1','-2'])assert.ok(info.layers['mouth-'+profile.mouth+suffix],profile.mouth+suffix);}assert.ok(info.layers.blush);assert.ok(info.layers['eyes-blink']);}
});
test('sentence presentation patches follow the current page and reject other messages',()=>{
 const p=new E.Player(),text='小心。为难。',items=[{start:0,end:3,emotion:'concern',sweat:'none'},{start:3,end:6,emotion:'awkward',sweat:'face'}];
 p.start({id:'a',text,presentation:items},0);assert.equal(p.sample(150).emotion,'concern');assert.equal(p.sample(450).emotion,'awkward');assert.ok(p.sample(500).faceUntil>Date.now());
 assert.equal(p.patch('b',items,2),false);assert.equal(p.patch('a',[{...items[0],emotion:'invented'},items[1]],2),false);
 p.page({id:'a',text:'为难。',fullText:text,offset:3,presentation:items,phase:'start',duration:900},1000);assert.equal(p.sample(1200).emotion,'awkward');p.page({phase:'complete'},1300);assert.equal(p.sample(1400).speaking,false);
 p.start({id:'b',text:'哦。'},2000);assert.equal(p.patch('a',items,3),false);assert.equal(p.sample(2200).emotion,'neutral');
});

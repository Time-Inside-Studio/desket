// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const P=require('../dist/runtime/presentation.js');
test('presentation covers the exact source text and never invents display text',()=>{
 const text='小心脚下。\n这可难办！谢了。';const items=P.segments(text);assert.deepEqual(P.validate(text,items),items);assert.equal(items.map(s=>text.slice(s.start,s.end)).join(''),text);assert.equal(items.find(s=>s.emotion==='awkward').sweat,'face');
 assert.throws(()=>P.validate(text,[{...items[0],emotion:'invented'}]));assert.throws(()=>P.validate(text,[{...items[0],end:text.length+1}]));
});
test('late labels are scoped to a message, revision and original sentence spans',()=>{
 const p=new P.Player();p.start({id:'a',text:'谢了。小心脚下。'},0);const a=P.segments(p.line.text);
 assert.equal(p.patch('wrong',a),false);assert.equal(p.patch('a',a),true);assert.equal(p.patch('a',a),false);
 assert.equal(p.patch('a',[{...a[0],end:2},...a.slice(1)],2),false);
 p.start({id:'b',text:'好。'},0);assert.equal(p.patch('a',a,3),false);
});
test('hidden and offscreen playback pauses without consuming the sentence',()=>{
 const p=new P.Player();p.start({id:'a',text:'谢了，这顿饭做得真不错。小心脚下。'},0);for(let now=0;now<10000;now+=100)p.sample(now,false);assert.equal(p.elapsed,0);
 let mouths=new Set();for(let now=10000;now<23000;now+=30)mouths.add(p.sample(now,true).mouth);assert.ok(mouths.size>1);assert.equal(p.done,true);assert.equal(p.sample(24000).speaking,false);
});

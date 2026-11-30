// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const B=require('../dist/runtime/scene-bubble.js');
test('scene replies split into individual sentences, retaining punctuation and quoted endings',()=>{
  assert.deepEqual(B.sentences('刚吃过。你也吃好了？\n他说：“先坐。”\n没有句号'),['刚吃过。','你也吃好了？','他说：“先坐。”','没有句号']);
  assert.deepEqual(B.sentences('  \n '),[]);
  assert.deepEqual(B.sentences('Wait. Really? 好！'),['Wait.','Really?','好！']);
});
test('one sentence stays for its full reading time and the final sentence disappears',()=>{
  const s=new B.Sequence();assert.equal(s.done,true);s.replace('坐。喝口水。');
  assert.equal(s.text,'坐。');assert.equal(s.advance(B.readingTime(s.text)-1),false);assert.equal(s.text,'坐。');
  assert.equal(s.advance(1),true);assert.equal(s.text,'喝口水。');
  assert.equal(s.advance(B.readingTime(s.text)),true);assert.equal(s.done,true);assert.equal(s.text,'');assert.equal(s.advance(10000),false);
  s.replace('新的回应。');assert.equal(s.index,0);assert.equal(s.elapsed,0);assert.equal(s.done,false);
  assert.ok(B.readingTime('长'.repeat(200))>B.readingTime('短句。'));assert.ok(B.readingTime('嗯。')>=4200);
});
test('manual advance skips exactly one sentence and resets the automatic reading timer',()=>{
  const s=new B.Sequence();
  assert.equal(s.next(),false);
  s.replace('坐。喝口水。慢慢说。');
  assert.equal(s.advance(B.readingTime(s.text)-1),false);
  assert.equal(s.next(),true);assert.equal(s.text,'喝口水。');assert.equal(s.elapsed,0);
  assert.equal(s.advance(1),false);assert.equal(s.text,'喝口水。');
  assert.equal(s.advance(B.readingTime(s.text)-1),true);assert.equal(s.text,'慢慢说。');
  assert.equal(s.next(),true);assert.equal(s.done,true);assert.equal(s.text,'');
  assert.equal(s.next(),false);assert.equal(s.advance(10000),false);
});
test('random placement supports both sides and remains within narrow and wide stages',()=>{
  for(const width of [320,520,660,860,1200])for(const random of [()=>0,()=>.99]){
    const box={x:width*.28,width:width*.44},p=B.placement(width,500,box,random);
    assert.equal(p.side,random()<.5?'left':'right');assert.ok(p.x>=12);assert.ok(p.x+p.width<=width-12);assert.ok(p.y>=12);
    assert.ok(p.x+p.width+14<box.x||p.x-14>box.x+box.width,'bubble including tail never intersects portrait');
  }
});
test('original-style frame has a continuous pointer aimed at the current head on either side',()=>{
  for(const pose of ['standing','sitting','back-standing','back-sitting'])for(const side of ['left','right']){
    const box={x:300,y:10,width:400,height:600},head=B.headAnchor(box,pose,pose.includes('sitting')?.28:0);
    const origin={x:side==='left'?30:724,y:100},local={x:head.x-origin.x,y:head.y-origin.y};
    for(const height of [65,150,300]){
      const f=B.frame(240,height,side,local),dx=f.tip.x-f.base.x,dy=f.tip.y-f.base.y;
      const hx=local.x-f.base.x,hy=local.y-f.base.y;
      assert.ok(Math.abs(dx*hy-dy*hx)<1e-7,'tail ray passes through head');
      assert.ok(dx*hx+dy*hy>0,'tail points toward, not away from head');
      assert.ok(f.outline.endsWith('Z'));assert.ok(!/NaN|Infinity/.test(f.outline));
      assert.equal(Math.abs(dx),9);
      assert.ok(f.stripes.includes(`H ${240-9}`),'stripe band spans the top border');
    }
  }
  const b={x:0,y:0,width:400,height:600};assert.ok(B.headAnchor(b,'sitting',.28).y>B.headAnchor(b,'standing').y);
});
test('short lines shrink without changing the character-side anchor',()=>{
  const box={x:400,width:300},short=B.placement(1100,600,box,()=>0,130),long=B.placement(1100,600,box,()=>0,400);
  assert.equal(short.width,130);assert.equal(long.width,240);assert.equal(short.x+short.width,long.x+long.width);
  assert.equal(box.x-short.x-short.width,16);
});
test('silhouette band ignores transparent margins and faint pixels',()=>{
  const pixels=new Uint8ClampedArray(10*3*4);pixels[(1*10+4)*4+3]=255;pixels[(2*10+6)*4+3]=255;pixels[3]=10;
  assert.deepEqual(B.bandBounds(pixels,10),{x:4,width:3});assert.equal(B.bandBounds(new Uint8ClampedArray(40),10),null);
});

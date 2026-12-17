// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),E=require('../dist/runtime/edge-emerge.cjs'),Motion=require('../dist/runtime/edge-emerge-motion.js'),G=require('../dist/runtime/geometry.cjs');

const area={x:-1400,y:40,width:1400,height:900},bounds={x:-1100,y:220,width:360,height:440},shape={x:55,y:64,width:210,height:320};
function options(id='bunji',side='left',mode='horizontal'){return {id:'example-work.'+id,pose:'standing',bounds,shape,area,side,mode,anchor:450,now:0};}
test('motion profiles preserve their hidden, transition and held checkpoints',()=>{
  for(const id of ['bunji','tojiro','kumade']){
    assert.deepEqual(Motion.sample(id,0),{phase:'hidden',reveal:0,inward:0,done:false});
    const held=Motion.sample(id,180+Motion.durations[id]);assert.equal(held.phase,'held');assert.equal(held.reveal,1);assert.equal(held.done,true);
    for(let ms=0;ms<=1800;ms+=5){const point=Motion.sample(id,ms);assert.ok(point.reveal>=0&&point.reveal<=1);assert.ok(Number.isFinite(point.inward));}
  }
  assert.equal(Motion.sample('bunji',505).reveal,.5);
  assert.deepEqual(Motion.sample('tojiro',530),{phase:'bounce',reveal:1,inward:8,done:false});
  assert.deepEqual(Motion.sample('kumade',810),{phase:'hesitate',reveal:.25,inward:0,done:false});
  assert.throws(()=>Motion.sample('unknown',0));
});

for(const id of ['bunji','tojiro','kumade'])for(const side of ['left','right','bottom'])for(const mode of side==='bottom'?['horizontal']:['horizontal','upward'])test(id+' '+side+' '+mode+' hides before relocation, reveals along normal and supports dragging',()=>{
  const p=new E.Emerge(options(id,side,mode)),original={...p.origin};p.tick(10000);assert.equal(p.pending,true);assert.deepEqual(p.window(),original);assert.equal(p.view(original).hidden,true);assert.equal(p.visible().width,0);assert.deepEqual(p.restored(),original);
  assert.equal(p.confirmHide(10000),true);assert.equal(p.confirmHide(20000),false);p.tick(10179);assert.equal(p.hidden,true);const first={...p.current};p.tick(10180);assert.equal(p.current.angle,first.angle);p.tick(10630);
  assert.equal(side==='bottom'?p.current.tx:p.current.ty,side==='bottom'?first.tx:first.ty);assert.deepEqual(p.restored(),original);
  p.tick(13000);assert.equal(p.emerging,false);assert.equal(p.hidden,false);assert.equal(p.visible().width>0,true);assert.ok(Math.abs(p.current.angle-(side==='bottom'?0:(side==='left'?1:-1)*(mode==='horizontal'?Math.PI/2:Math.PI/12)))<1e-9);
  const start={x:p.current.tx,y:p.current.ty};p.grab(start,13000);p.drag({x:start.x+(side==='bottom'?24:0),y:start.y+(side==='bottom'?0:24)});assert.equal(side==='bottom'?p.current.tx-start.x:p.current.ty-start.y,24);p.release();
  const at={x:p.current.tx,y:p.current.ty};p.grab(at,13000);assert.equal(p.drag({x:at.x+(side==='left'?500:side==='right'?-500:0),y:at.y+(side==='bottom'?-500:0)}),true);assert.equal(p.progress,0);
});
test('grabbing a partially revealed head freezes pose and cancels late samples',()=>{const p=new E.Emerge(options('kumade'));p.confirmHide(0);p.tick(1200);const current={...p.current};p.grab({x:current.tx,y:current.ty},1200);p.tick(4000);assert.equal(p.emerging,false);assert.deepEqual(p.current,current);});
test('hidden state rejects alpha and UI-region hit, including the 8 DIP halo',()=>{const p=new E.Emerge(options()),hit={width:1,height:1,mask:[255],canvas:shape,regions:[{x:0,y:0,width:360,height:440}]};assert.equal(G.hitTest({x:bounds.x+100,y:bounds.y+100},bounds,hit,p.view(bounds)),false);});
test('choose searches free positions, rejects a fully blocked area and excludes monitor seams',()=>{
  const o={...options(),bounds:{...bounds,x:area.x-shape.x+8}};
  const first=E.choose(o);assert.equal(first.side,'left');assert.deepEqual(first.origin,o.bounds);
  const shifted=E.choose(o,{blocked:b=>b.x<area.x+70&&b.y<560&&b.y+b.height>300});assert.ok(shifted);assert.ok(shifted.side!=='left'||shifted.targetPoint.ty<300||shifted.targetPoint.ty>560);
  assert.equal(E.choose(o,{blocked:()=>true}),null);
  const noLeft=E.choose(o,{allowed:side=>side!=='left'});assert.notEqual(noLeft.side,'left');
  assert.equal(E.choose({...o,id:'other.bunji'}),null);assert.equal(E.supported('other.tojiro'),false);assert.equal(E.supported('example-work.kumade'),true);
});

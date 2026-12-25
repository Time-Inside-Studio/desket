const test=require('node:test'),assert=require('node:assert/strict'),P=require('../dist/runtime/edge-peek.js'),G=require('../dist/runtime/geometry.cjs');
const area={x:-1200,y:20,width:1200,height:900},bounds={x:-1160,y:180,width:360,height:440},shape={x:55,y:64,width:210,height:320};
function peek(side,mode='horizontal',id='example-work.tojiro'){return new P.Peek({id,pose:side==='bottom'?'sitting':'standing',bounds,shape,area,side,mode,anchor:400,now:0});}

test('an edge-limited grip can slide on the first sample and finish entering', () => {
  const cursor = { x: area.x, y: 400 };
  const drag = { cursor, visible: shape, pose: 'standing', distance: 200, active: true };
  const live = {
    edgePeek: null as ReturnType<typeof peek> | null,
    drag, displays: [{ bounds: area }],
    pet: { getBounds: () => bounds, isDestroyed: () => false },
    state: { settings: { mode: 'original', displayId: 'auto', edgePeekMode: 'upward' } },
  };
  const edge = require('../dist/runtime/role-edge.cjs').createEdge({
    live, G, PeekGeometry: P, EdgeMotion: require('../dist/runtime/edge-motion.js'),
    S: { sleeping: () => false }, roleInteraction: { enabled: true },
    characterPack: { manifest: { characterId: 'example-work.bunji' } },
    authorLocal: () => ({}), motionView: value => value, publishMotion() {},
    movePetRaw() {}, positionFloats() {}, cancelDesktopInteraction() {},
  });
  const measured = { ...bounds, x: area.x - shape.x - 12 };
  assert.equal(edge.maybePeek(drag, measured, area, { ...cursor, x: area.x + 30 }, 0), false);
  assert.equal(edge.maybePeek(drag, measured, area, cursor, 0), true);
  const { updateDrag } = require('../dist/runtime/role-drag-update.cjs').createDragUpdate({ live, ...edge });
  const slide = { ...cursor, y: 460 };
  updateDrag(slide, 0);
  updateDrag(slide, 2000);
  assert.ok(live.edgePeek);
  assert.equal(live.edgePeek.progress, 1);
  assert.equal(live.edgePeek.current.ty, slide.y);
  assert.equal(live.edgePeek.release(), false);
});

test('bottom slides tolerate small upward drift and keep the latest drop', () => {
  const p = peek('bottom');
  p.tick(2000);
  const start = { x: p.current.tx, y: p.current.ty };
  p.grab(start, 2000);
  p.drag({ x: start.x + 200, y: start.y - 10 });
  assert.equal(p.release(), false);
  p.tick(3000);
  assert.equal(p.current.tx, start.x + 200);
  assert.equal(p.current.ty, start.y);
});

for(const side of ['left','right','bottom'])for(const mode of side==='bottom'?['horizontal']:['horizontal','upward'])test(side+' '+mode+' preserves a rigid source, tracks tangent and inward grabs, and restores legal geometry',()=>{
  const p=peek(side,mode);p.tick(2000);assert.equal(p.progress,1);assert.equal(p.autonomous,false);assert.equal(p.current.angle,side==='bottom'?0:(side==='left'?1:-1)*(mode==='horizontal'?Math.PI/2:Math.PI/12));
  const original={...p.current},at={x:p.current.tx,y:p.current.ty};p.grab(at,2000);p.drag({x:at.x+(side==='bottom'?40:0),y:at.y+(side==='bottom'?0:40)});assert.equal(p.progress,1);assert.equal(p.current.tx-original.tx,side==='bottom'?40:0);assert.equal(p.current.ty-original.ty,side==='bottom'?0:40);p.release();
  const start={x:p.current.tx,y:p.current.ty};p.grab(start,2100);p.drag({x:start.x+(side==='left'?25:side==='right'?-25:0),y:start.y+(side==='bottom'?-25:0)});assert.ok(p.progress>0&&p.progress<1);const cursor=P.forward(p.transform(),p.grabbed.local.x,p.grabbed.local.y);assert.ok(Math.hypot(cursor.x-start.x-(side==='left'?25:side==='right'?-25:0),cursor.y-start.y-(side==='bottom'?-25:0))<.001);
  assert.equal(p.drag({x:start.x+(side==='left'?400:side==='right'?-400:0),y:start.y+(side==='bottom'?-400:0)}),true);assert.equal(Math.abs(p.current.angle),0);assert.equal(p.source.width,shape.width);assert.equal(p.source.height,shape.height);assert.equal(p.visible().width,shape.width);
});
test('grabbing autonomous entry freezes its exact visible pose and cancels both rebounds',()=>{for(const side of ['left','bottom']){const p=peek(side);p.tick(side==='bottom'?550:240);const at={x:p.current.tx,y:p.current.ty};p.grab(at,side==='bottom'?550:240);const frozen={...p.current};p.tick(5000);assert.deepEqual(p.current,frozen);assert.equal(p.autonomous,false);}});
test('releasing a partial inward pull requests a full restore',()=>{
  const p=peek('right','upward');p.tick(2000);
  const start={x:p.current.tx,y:p.current.ty};
  p.grab(start,2000);
  assert.equal(p.drag({x:start.x-25,y:start.y}),false);
  assert.equal(p.release(),true);
});

test('bottom peeking keeps a readable head-sized exposed region for asymmetric artwork',()=>{
  const p=peek('bottom');p.tick(2000);
  const visible=p.visible();
  assert.ok(visible.height>=shape.height*.34-0.01);
});

test('switching a held side head uses symmetric 15-degree body tilt and no instantaneous angle jump',()=>{for(const side of ['left','right']){const p=peek(side);p.tick(2000);const previous=p.current.angle;p.setMode('upward',2000);assert.equal(p.current.angle,previous);p.tick(2240);assert.ok(Math.abs(Math.abs(p.current.angle)-Math.PI/12)<1e-9);}});
test('visible mask hit uses the same inverse transform and excludes hidden source pixels',()=>{const p=peek('left');p.tick(2000);const b=p.window(),t=p.view(b),hit={width:1,height:1,mask:[255],canvas:shape,regions:[]};const visible=p.visible();assert.equal(G.hitTest({x:visible.x+2,y:visible.y+visible.height/2},b,hit,t),true);assert.equal(G.hitTest({x:area.x-2,y:visible.y+10},b,hit,t),false);assert.equal(G.hitTest({x:area.x+250,y:visible.y+10},b,hit,t),false);});
test('adjoining monitor seams allow crossing while explicit display restriction permits peeking',()=>{const displays=[{bounds:{x:-1200,y:20,width:1200,height:900}},{bounds:{x:0,y:20,width:1000,height:900}}];assert.equal(P.external('right',area,displays),false);assert.equal(P.external('left',area,displays),true);assert.equal(P.external('right',area,displays,true),true);});
test('mixed-DPI monitor seams stay crossable despite the DIP gap',()=>{
 const left={bounds:{x:0,y:0,width:1920,height:1080},workArea:{x:0,y:0,width:1920,height:1040},scaleFactor:2};
 const right={bounds:{x:3840,y:0,width:1920,height:1080},workArea:{x:3840,y:0,width:1920,height:1040},scaleFactor:1};
 const displays=[left,right];
 assert.equal(P.external('right',left.workArea,displays),false);
 assert.equal(P.external('left',right.workArea,displays),false);
 assert.equal(P.external('right',right.workArea,displays),true);
 assert.equal(P.external('left',left.workArea,displays),true);
 assert.equal(P.external('right',left.workArea,displays,true),true);
});
test('fractional-DPI native width rounding preserves the right edge and source frame',()=>{
 const p=peek('right','upward');p.tick(2000);const b=p.window(),v=p.view(b),width=v.clip.x+v.clip.width-1;
 const fitted=P.fitView(v,width);assert.equal(fitted.clip.x+fitted.clip.width,width);assert.equal(fitted.tx,v.tx-1);assert.deepEqual(fitted.frame,{width:bounds.width,height:bounds.height});
 const source={x:p.px+19,y:p.py+8},point=P.forward(fitted,source.x,source.y);assert.ok(Math.hypot(P.inverse(fitted,point.x,point.y).x-source.x,P.inverse(fitted,point.x,point.y).y-source.y)<1e-8);
 assert.equal(P.fitView(v,width-10),v);assert.equal(P.fitView({...v,side:'left'},width).tx,v.tx);
});
test('asymmetric artwork points and native hits reflect exactly across the two edges',()=>{
 for(const pose of ['standing','sitting']){
  const options={id:'example-work.bunji',pose,bounds,shape,area,mode:'upward',anchor:400,now:0};
  const left=new P.Peek({...options,side:'left'}),right=new P.Peek({...options,side:'right'});left.tick(3000);right.tick(3000);
  for(const point of [{x:80,y:80},{x:190,y:170},{x:245,y:305}]){
   const a=P.forward(left.transform(),point.x,point.y),b=P.forward(right.transform(),point.x,point.y);
   assert.ok(Math.abs(a.x+b.x-(2*area.x+area.width))<1e-8);assert.ok(Math.abs(a.y-b.y)<1e-8);
   const restored=P.inverse(right.transform(),b.x,b.y);assert.ok(Math.hypot(restored.x-point.x,restored.y-point.y)<1e-8);
  }
  const target={x:right.px+15,y:right.py+8},cursor=P.forward(right.transform(),target.x,target.y),w=right.window();
  const hit={width:3,height:2,mask:[0,255,255,0,0,0],canvas:shape,regions:[]};
  assert.equal(G.hitTest(cursor,w,hit,right.view(w)),true);
  right.grab(cursor,3000);right.drag({x:cursor.x-25,y:cursor.y+18});
  const tracked=P.forward(right.transform(),right.grabbed.local.x,right.grabbed.local.y);
  assert.ok(Math.hypot(tracked.x-cursor.x+25,tracked.y-cursor.y-18)<1e-8);
 }
});

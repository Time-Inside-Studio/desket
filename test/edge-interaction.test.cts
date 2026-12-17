// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {EdgeInteraction,PoseHold}=require('../dist/runtime/edge-interaction.cjs');
const Events=require('../dist/runtime/edge-events.cjs');
const area={x:0,y:0,width:1000,height:800},visible={x:30,y:40,width:200,height:300};
function step(edge,x=100,y=460,cursor={x:200,y:400},extra={}){return edge.step({bounds:{x,y,width:300,height:400},area,visible,cursor,...extra});}
test('contact and 18 DIP overshoot do not trigger, continued downward pressure sits once',()=>{
  const e=new EdgeInteraction('standing',{x:200,y:400});
  assert.equal(step(e).pose,null);assert.equal(step(e,100,478).pose,null);
  const sit=step(e,100,479);assert.equal(sit.pose,'sitting');assert.equal(sit.bounds.y+visible.y+visible.height,800);
  assert.equal(step(e,100,550).pose,null);assert.equal(e.event,'edge-sit');
  assert.equal(step(e,100,460,{x:200,y:372}).pose,null);
  assert.equal(step(e,100,460,{x:200,y:371}).pose,'standing');
});
test('lift baseline follows additional downward pressure and preserves back orientation',()=>{
  const e=new EdgeInteraction('back-standing',{x:200,y:400});step(e,100,500);
  step(e,100,500,{x:200,y:450});assert.equal(step(e,100,460,{x:200,y:422}).pose,null);
  assert.equal(step(e,100,450,{x:200,y:421}).pose,'back-standing');assert.equal(e.event,'edge-lift');
});
test('awake seated pets can be lifted; sleep and unavailable targets never change pose',()=>{
  assert.equal(step(new EdgeInteraction('sitting',{x:200,y:400}),100,400,{x:200,y:370}).pose,'standing');
  for(const extra of [{sleeping:true},{canPose:()=>false}]){
    assert.equal(step(new EdgeInteraction('standing',{x:200,y:400}),100,500,undefined,extra).pose,null);
    assert.equal(step(new EdgeInteraction('sitting',{x:200,y:400}),100,400,{x:200,y:350},extra).pose,null);
  }
});
test('top and side squeeze uses hysteresis, bounded axes and bottom priority at corners',()=>{
  const e=new EdgeInteraction('standing',{x:200,y:400});
  let a=step(e,-100,-100);assert.equal(a.event,'edge-left');assert.ok(a.squash.x>0&&a.squash.y>0);assert.ok(a.squash.x<=.03&&a.squash.y<=.03);
  assert.equal(step(e,-100,-100).event,null);step(e,0,0);assert.equal(step(e,-100,-100).event,'edge-left');
  a=step(e,10000,10000);assert.equal(a.pose,'sitting');assert.equal(e.event,'edge-sit');assert.equal(a.squash.x,.03);assert.equal(a.squash.horizontal,'right');
});
test('three-edge pressure ramps to 3 percent over 120 DIP without changing bottom pressure',()=>{
  for(const [side,axis,position] of [['left','x',p=>[-30-p,100]],['right','x',p=>[770+p,100]],['top','y',p=>[100,-40-p]]]){
    const e=new EdgeInteraction('standing',{x:200,y:400});
    for(const pressure of [0,18,19,78,138,300]){
      const a=step(e,...position(pressure));
      assert.equal(a.squash[axis],Math.min(.03,Math.max(0,pressure-18)/120*.03),side+' '+pressure);
      assert.equal(a.pose,null);
    }
    assert.equal(step(e,...position(12)).event,null);
    assert.equal(step(e,...position(50)).event,null,'latched until pressure falls below 10');
    step(e,...position(9));assert.equal(step(e,...position(50)).event,'edge-'+side);
  }
  for(const pressure of [19,78,138,300]){
    const a=step(new EdgeInteraction('sitting',{x:200,y:400}),100,460+pressure);
    assert.equal(a.squash.y,Math.min(.06,(pressure-18)/600));assert.equal(a.squash.vertical,'bottom');
  }
});
test('negative-origin work areas use visible silhouette, not transparent frame',()=>{
  const e=new EdgeInteraction('standing',{x:-200,y:0});
  const a=step(e,-2100,1000,undefined,{area:{x:-1920,y:-100,width:1920,height:1000}});
  assert.equal(a.bounds.x+visible.x,-1920);assert.equal(a.bounds.y+visible.y+visible.height,900);assert.equal(a.pose,'sitting');
});
test('one continuous downward gesture keeps the sit response even after further pressure',()=>{
  const e=new EdgeInteraction('standing',{x:200,y:400});
  step(e,100,500);assert.equal(e.event,'edge-sit');
  assert.equal(step(e,100,520,{x:200,y:418}).event,null);
  const pushed=step(e,100,521,{x:200,y:419});assert.equal(pushed.event,null);assert.equal(e.event,'edge-sit');assert.equal(pushed.pose,null);assert.equal(pushed.squash.vertical,'bottom');assert.ok(pushed.squash.y>0);
  assert.equal(step(e,100,530,{x:200,y:430}).event,null);
  step(e,100,460,{x:200,y:430});assert.equal(step(e,100,500,{x:200,y:450}).event,null);assert.equal(e.event,'edge-sit');
});
test('seated pressure has its own response only on a new drag after sitting',()=>{
  for(const prefix of ['','back-']){
    const e=new EdgeInteraction(prefix+'standing',{x:200,y:400});
    step(e,100,500);step(e,100,600,{x:200,y:500});assert.equal(e.event,'edge-sit');
    const seated=new EdgeInteraction(e.pose,{x:200,y:500});
    const pushed=step(seated,100,510,{x:200,y:550});
    assert.equal(pushed.event,'edge-bottom');assert.equal(seated.event,'edge-bottom');assert.equal(pushed.pose,null);
    assert.equal(step(seated,100,530,{x:200,y:570}).event,null);
    step(seated,100,460,{x:200,y:570});assert.equal(step(seated,100,500,{x:200,y:580}).event,'edge-bottom');
  }
});
test('lifting and sitting again cannot replace the sit response with bottom pressure',()=>{
  const e=new EdgeInteraction('sitting',{x:200,y:400});
  step(e,100,420,{x:200,y:370});assert.equal(e.event,'edge-lift');assert.equal(e.pose,'standing');
  step(e,100,500,{x:200,y:450});assert.equal(e.event,'edge-sit');
  step(e,100,570,{x:200,y:520});assert.equal(e.event,'edge-sit');
});
test('later side and top events replace an earlier pose event in the same drag',()=>{
  const e=new EdgeInteraction('standing',{x:200,y:400});step(e,100,500);
  step(e,-100,460);assert.equal(e.event,'edge-left');
  step(e,100,-100);assert.equal(e.event,'edge-top');
  step(e,100,100,{x:200,y:370});assert.equal(e.event,'edge-lift');
  step(e,1000,100,{x:200,y:370});assert.equal(e.event,'edge-right');
});
test('free pose holds for one minute and explicit clear restores autonomous behavior',()=>{
  const hold=new PoseHold();hold.set('sitting',1000);assert.equal(hold.get(60999),'sitting');assert.equal(hold.get(61000),null);
  hold.set('back-standing',1000);hold.clear();assert.equal(hold.get(1001),null);
});
test('edge event targets describe resulting pose and are independent of anatomical parts',()=>{
  assert.ok(Events.targets('sitting').includes('edge-sit'));assert.ok(!Events.targets('sitting').includes('edge-lift'));
  assert.ok(Events.targets('back-standing').includes('edge-lift'));
  assert.ok(Events.targets('sitting').includes('edge-bottom'));assert.ok(!Events.targets('standing').includes('edge-bottom'));
  const {interaction:I}=require('./fixtures/touch-library.cts'),local=Events.createEdgeEvents({behavior:{}}).local;for(const id of Object.keys(Events.labels)){assert.ok(!I.availableParts('standing').includes(id));assert.equal(I.labels[id],undefined);assert.ok(local[id]);}
});

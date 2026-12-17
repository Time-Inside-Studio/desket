// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const FX=require('../dist/runtime/desktop-interaction.js'),Mood=require('./fixtures/companion.cts').createFixtureMood(),Models=require('../dist/runtime/model-routes.cjs').createMoodRoutes({mood:Mood}),G=require('../dist/runtime/geometry.cjs');

const base={expressions:['amused'],intent:'share',interest:'user',engagement:'normal'};
const line=(id='one',patch={})=>({id,playbackVersion:1,source:'chat',channel:'desktop',moodDiagnostic:{reason:'model',finalPlan:{...base,happiness:3,desktopAction:'none',...patch}}});
const frame=(id='one',emotion='amused')=>({id,version:1,emotion});

test('optional desktop fields tolerate old JSON and invalid values without dropping the reply plan',()=>{
  const decode=value=>Models.moodContent({choices:[{message:{content:JSON.stringify(value)}}]});
  assert.deepEqual(decode(base),{...base,happiness:0,desktopAction:'none'});
  for(const happiness of [-1,4,1.5,'3',null,{},true])assert.equal(decode({...base,happiness,desktopAction:'move(100)'}).happiness,0);
  assert.deepEqual(decode({...base,happiness:3,desktopAction:'hug'}),{...base,happiness:3,desktopAction:'hug'});
  assert.equal(decode({...base,desktopAction:{type:'hug'}}).desktopAction,'none');
});
test('happy jump waits for a rendered happy phase, requires intensity 3, and runs once per reply',()=>{
  const p=new FX.Player();p.prepare(line());
  assert.equal(p.active,null);assert.equal(p.frame(frame('one','concern'),1000),null);
  assert.equal(p.frame(frame('one','crying'),1100),null);
  assert.equal(p.frame({...frame(),version:2},1200),null);
  assert.equal(p.frame(frame('old'),1200),null);
  const event=p.frame(frame(),1300);assert.equal(event.type,'jump');
  assert.equal(p.frame(frame(),1400),null);assert.equal(p.tick(2199),false);assert.equal(p.tick(2200),true);
  assert.equal(p.frame(frame(),40000),null);
  for(const happiness of [0,1,2]){p.prepare(line('low',{happiness}));assert.equal(p.frame(frame('low'),50000),null);}
});
test('hug has priority, auto cooldown is independent, and manual hugs bypass it without stacking',()=>{
  const p=new FX.Player();p.prepare(line('auto',{desktopAction:'hug'}));
  assert.equal(p.frame(frame('auto','concern'),1000).type,'hug');assert.equal(p.frame(frame('auto'),1100),null);
  p.prepare(line('soon',{desktopAction:'hug'}));assert.equal(p.frame(frame('soon'),5000),null);assert.equal(p.pending,null);
  p.prepare({id:'manual',source:'desktop-hug'});assert.equal(p.frame(frame('manual'),6000).type,'hug');
  p.prepare(line('late',{desktopAction:'hug'}));assert.equal(p.frame(frame('late'),96000).type,'hug');
  p.prepare(line('jump'));assert.equal(p.frame(frame('jump'),97000).type,'jump');
  p.prepare(line('jump2'));assert.equal(p.frame(frame('jump2'),110000),null);
  p.prepare(line('jump3'));assert.equal(p.frame(frame('jump3'),127000).type,'jump');
});
test('replacement, cancellation and desktop exclusion discard cues without later replay',()=>{
  const p=new FX.Player();p.prepare(line('old'));p.prepare(line('new'));
  assert.equal(p.frame(frame('old'),1000),null);p.cancel();assert.equal(p.frame(frame('new'),2000),null);
  p.prepare(line('hidden'),false);assert.equal(p.frame(frame('hidden'),3000),null);
  for(const bad of [{...line(),channel:'qq'},{...line(),source:'local-fallback'},{...line(),canon:{status:'fallback'}},{...line(),moodDiagnostic:{reason:'planner-failed',finalPlan:{...base,happiness:3}}}]){
    p.prepare(bad);assert.equal(p.pending,null);
  }
  p.prepare(line());assert.ok(p.frame(frame(),5000));assert.equal(p.cancel(),true);assert.equal(p.active,null);
});
test('production IPC rejects stale cancellation and hidden or unrelated frames, and stops walking on start',()=>{
  const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),source=fs.readFileSync(path.resolve(__dirname,'../src/runtime/desktop.cts'),'utf8');

  const handlers=new Map(),sent=[],resets=[],p=new FX.Player(),reply=line('new');p.prepare(reply);
  const owner={},box={listen:(id,fn)=>handlers.set(id,fn),fromPet:e=>e.sender===owner,desktopUnavailable:()=>'',
    speechWindow:{isVisible:()=>true,__progress:{id:'new',offset:1}},speechWanted:true,lastSpeech:reply,Mood,
    pet:{getBounds:()=>({x:123})},desktopInteraction:p,mover:{reset:x=>resets.push(x)},publishDesktopInteraction:e=>sent.push(e),broadcast(){},
    cancelDesktopInteraction:()=>p.cancel(),Date:{now:()=>10000}};
  vm.runInNewContext(source.slice(source.indexOf("  listen('desktop:frame'"),source.indexOf("  listen('speech:page'")),box);
  handlers.get('desktop:cancel')({sender:owner},{id:'old',version:1});assert.equal(p.pending.id,'new');
  handlers.get('desktop:cancel')({sender:owner},{id:'new',version:2});assert.equal(p.pending.id,'new');
  const run=()=>handlers.get('desktop:frame')({sender:owner},frame('new'));
  handlers.get('desktop:frame')({sender:{}},frame('new'));assert.equal(p.active,null);
  box.speechWindow.__progress.offset=0;run();assert.equal(p.active,null);
  box.speechWindow.__progress.offset=1;box.speechWindow.isVisible=()=>false;run();assert.equal(p.active,null);
  box.speechWindow.isVisible=()=>true;run();assert.equal(p.active.type,'jump');assert.deepEqual(resets,[123]);assert.equal(sent.length,1);
  handlers.get('desktop:cancel')({sender:owner},frame('old'));assert.ok(p.active);
  handlers.get('desktop:cancel')({sender:owner},frame('new'));assert.equal(p.active,null);
});
test('care suppresses jump intensity while retaining an accepted comforting hug; refusals suppress hugs',()=>{
  const planned={...base,happiness:3,desktopAction:'hug'};
  const care=Mood.reconcile(planned,{text:'我被别人揍了'});
  assert.equal(care.plan.happiness,0);assert.equal(care.plan.desktopAction,'hug');
  const boundary=Mood.reconcile(planned,{text:'（用力扯示例伙伴的尾巴）'});assert.equal(boundary.plan.desktopAction,'none');

  const completed=Mood.complete('我不允许你抱我。',planned,{reason:'model'},{text:'抱抱我'});
  assert.equal(completed.plan.desktopAction,'none');
  const p=new FX.Player();p.prepare(line('decline',{intent:'decline',desktopAction:'hug',happiness:0}));assert.equal(p.pending,null);
});
test('motion has two jumps, a bounded hug and synchronized short contact shake, and returns exactly to rest',()=>{
  const jump={type:'jump',start:1000},hug={type:'hug',start:1000};
  for(const t of [225,675])assert.equal(FX.sample(jump,1000+t).y,-8);
  for(const t of [0,450,900])assert.ok(Math.abs(FX.sample(jump,1000+t).y)<1e-10);
  assert.equal(FX.sample(hug,1350).scale,1.08);assert.equal(FX.sample(hug,2450).scale,1.08);
  for(let t=0;t<=2000;t+=5){const v=FX.sample(hug,1000+t);assert.ok(v.scale>=1&&v.scale<=1.08);assert.ok(Math.abs(v.x)<=2&&Math.abs(v.y)<=2);assert.equal(v.x,FX.shake(hug,1000+t).x);}
  for(const t of [999,3000,10000])assert.deepEqual(FX.sample(hug,t),{x:0,y:0,scale:1});
});
test('edge fit and inverse hit coordinates preserve silhouettes and do not alter saved bounds',()=>{
  const box={x:10,y:30,width:80,height:100},limits={left:0,right:100,top:0,bottom:150};
  const transform=FX.fit({x:2,y:-8,scale:1.08},box,limits),pivot={x:50,y:130};
  const point={x:40,y:50},moved={x:pivot.x+(point.x-pivot.x)*transform.scale+transform.x,y:pivot.y+(point.y-pivot.y)*transform.scale+transform.y};
  assert.deepEqual(FX.inverse(moved.x,moved.y,transform,pivot),point);
  const edge=FX.fit({x:-2,y:-8,scale:1.08},{x:0,y:0,width:80,height:100},limits);assert.deepEqual(edge,{x:0,y:0,scale:1});
  const bounds={x:100,y:100,width:200,height:200},hit={width:10,height:10,mask:new Uint8Array(100),canvas:{x:0,y:0,width:200,height:200},frame:{width:200,height:200},regions:[]};hit.mask[52]=255;
  const before=G.silhouette(hit,bounds),t={x:20,y:-10,scale:1,pivot:{x:100,y:200}};
  assert.equal(G.hitTest({x:165,y:195},bounds,hit),false);assert.equal(G.hitTest({x:165,y:195},bounds,hit,t),true);
  assert.deepEqual(G.silhouette(hit,bounds),before);assert.deepEqual(bounds,{x:100,y:100,width:200,height:200});
});

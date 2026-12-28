const {test}=require('node:test'),assert=require('node:assert/strict');
const {Client}=require('../dist/runtime/appearance-playback.js');
test('appearance controls report state through the injected window adapter',()=>{
  const {controls}=require('../dist/runtime/appearance-playback.js'),calls=[];let model;
  const update=controls({finish:()=>calls.push('finish'),cancel:reason=>calls.push(reason)},value=>{model=value;});
  update(true);assert.equal(model.running,true);model.finish();model.cancel();
  assert.deepEqual(calls,['finish','user-cancel']);
});
function setup(){
  let state={sceneState:{id:'a',epoch:0,revision:0}},active=true,commits=0,fail=false;
  const event={sessionId:'a',id:'reply',epoch:0,revision:0,offset:5},line={appearanceEvent:event};
  const client=new Client({surface:'scene',getState:()=>state,isActive:()=>active,
    load:async()=>{if(fail)throw Error('missing image');return {image:true};},
    commit:async()=>{commits++;state={sceneState:{id:'a',epoch:0,revision:1}};return {ok:true};},discard:async()=>{}});
  client.update(state);
  return {client,event,line,get state(){return state;},get commits(){return commits;},set state(v){state=v;},set active(v){active=v;},set fail(v){fail=v;}};
}
test('preload never commits early; matching playback commits exactly once and installs prepared image',async()=>{
  const a=setup();a.client.receive(a.line);await a.client.tasks.get('reply');assert.equal(a.commits,0);
  await a.client.advance(a.line,4);assert.equal(a.commits,0);await a.client.advance(a.line,5);assert.equal(a.commits,1);
  assert.deepEqual(a.client.take(a.state),{image:true});await a.client.advance(a.line,50);assert.equal(a.commits,1);
});
test('hidden playback and stale/new sessions never execute prepared appearance',async()=>{
  const a=setup();a.client.receive(a.line);a.active=false;await a.client.advance(a.line,50);assert.equal(a.commits,0);
  a.active=true;a.state={sceneState:{id:'b',epoch:0,revision:0}};a.client.update(a.state);await a.client.advance(a.line,50);assert.equal(a.commits,0);assert.equal(a.client.tasks.size,0);
});
test('failed images and cancellation while loading preserve the prior state',async()=>{
  const a=setup();a.fail=true;a.client.receive(a.line);await a.client.advance(a.line,50);assert.equal(a.commits,0);
  const b=setup();let ready;b.client.load=()=>new Promise(r=>ready=r);b.client.receive(b.line);await Promise.resolve();const pending=b.client.advance(b.line,50);
  b.state={sceneState:{id:'a',epoch:1,revision:0}};b.client.update(b.state);ready({image:true});await pending;assert.equal(b.commits,0);
});

test('ordered events preload together but commit only at their own boundaries',async()=>{
  const a=setup(),second={...a.event,id:'second',revision:1,offset:12},line={appearanceEvents:[a.event,second]};
  a.client.commit=async()=>{a.state={sceneState:{id:'a',epoch:0,revision:a.state.sceneState.revision+1}};a.client.update(a.state);return {ok:true};};
  assert.ok(await a.client.preload(line.appearanceEvents));assert.equal(a.state.sceneState.revision,0);
  assert.ok(await a.client.advance(line,5));assert.equal(a.state.sceneState.revision,1);assert.ok(a.client.tasks.has(second.id));
  await a.client.advance(line,11);assert.equal(a.state.sceneState.revision,1);
  assert.ok(await a.client.advance(line,12));assert.equal(a.state.sceneState.revision,2);assert.equal(a.client.done.size,2);
});

test('a rejected event stays failed and cannot release later dialogue as successful',async()=>{
  const a=setup();a.client.commit=async()=>({ok:false});assert.ok(await a.client.preload([a.event]));
  assert.equal(await a.client.advance(a.line,5),false);assert.equal(a.client.done.has(a.event.id),false);
  assert.equal(a.client.advance(a.line,10),false);
});

test('portrait crossfade blends only complete frames and skips motion when disabled',()=>{
  const window:Record<string,{prototype:object}>={};
  const source=require('node:fs').readFileSync(require.resolve('../dist/runtime/portrait.js'),'utf8');
  const previous={getContext:()=>({drawImage:frame=>assert.equal(frame,canvas)})};
  const document={createElement:()=>previous};
  const getComputedStyle=()=>({getPropertyValue:()=> '.23s'});
  require('node:vm').runInNewContext(source,{window,document,getComputedStyle});
  const weights=[];
  const ctx={save(){},restore(){},fillRect(){assert.equal(this.globalCompositeOperation,'destination-out');},
    drawImage(frame){assert.equal(frame,previous);assert.equal(this.globalCompositeOperation,'lighter');weights.push(this.globalAlpha);}};
  const canvas={width:370,height:501,dataset:{transition:''}};
  const portrait=Object.assign(Object.create(window.DesketPortrait.prototype),{canvas,ctx,ready:true,box:{},rig:{serial:1}});
  const prepared={key:'next',bundle:{},dispose(){}};
  portrait.installAppearance(prepared,true);
  assert.equal(portrait.rig.bundle,prepared.bundle);
  portrait.blendAppearance(50);portrait.blendAppearance(165);
  assert.equal(canvas.dataset.transition,'crossfade');
  assert.deepEqual(weights,[1,.5]);assert.equal(portrait.containsPoint(1,1),false);
  portrait.blendAppearance(280);
  assert.equal(canvas.dataset.transition,'stable');assert.equal(portrait.crossfade,null);
  portrait.installAppearance(prepared,false);portrait.blendAppearance(300);
  assert.deepEqual(weights,[1,.5]);assert.equal(portrait.crossfade,null);
});

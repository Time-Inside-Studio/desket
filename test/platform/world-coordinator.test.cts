// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {createWorldCoordinator}=require('../../dist/runtime/platform/world-coordinator.cjs');
const drain=()=>new Promise(resolve=>setImmediate(resolve));
test('stationary repeated drag samples release stale squeeze visuals and do not trigger a delayed squeeze',()=>{
 let now=0;const starts=[],rows=['a','b'].map((id,i)=>({id,name:id,visible:true,enabled:true,bounds:{x:250+i*100,y:200,width:100,height:100},shape:{x:0,y:0,width:100,height:100},area:{x:0,y:0,width:450,height:500},displayId:'1'}));
 const world=createWorldCoordinator({autoTick:false,now:()=>now});world.start=options=>{if(now<450)throw Error('busy');starts.push(options);return {ok:true};};for(const row of rows)world.register(row.id,{read:()=>row,apply:b=>{row.bounds={...b};},pressure:v=>{row.pressure=v.amount;}});
 try{for(const x of [255,260,265,270]){world.move('a',{x,y:200},{source:'drag'});now+=50;}assert.ok(rows.every(row=>row.pressure>0));
  for(;now<=600;now+=40){world.move('a',{x:270,y:200},{source:'drag'});world.tick();}
  assert.ok(rows.every(row=>row.pressure===0),'stationary samples must not retain squeeze visuals');assert.equal(starts.length,0,'no stale contact response may dispatch after movement stops');
  world.move('a',{x:275,y:200},{source:'drag'});world.tick();assert.equal(starts.length,1,'new movement permits a response');
 }finally{world.close();}
});
test('stationary drag samples do not add blocked movement or bridge a long pause',()=>{
 let now=0;const rows=['a','b'].map((id,i)=>({id,name:id,visible:true,enabled:true,bounds:{x:250+i*100,y:200,width:100,height:100},shape:{x:0,y:0,width:100,height:100},area:{x:0,y:0,width:450,height:500},displayId:'1'}));
 const world=createWorldCoordinator({autoTick:false,now:()=>now});for(const row of rows)world.register(row.id,{read:()=>row,apply:b=>{row.bounds={...b};}});
 try{const move=x=>world.move('a',{x,y:200},{source:'drag'});move(255);for(now=8;now<=320;now+=8)move(255);let c=world.contacts.get('a|b');assert.equal(c.blockedDistance,5);assert.equal(c.event,'side-contact');
  now=330;move(260);c=world.contacts.get('a|b');assert.equal(c.blockedDistance,5,'old progress must expire despite stationary samples');assert.equal(c.event,'side-contact');
  for(const x of [265,270,275]){now+=60;move(x);}assert.equal(c.event,'edge-squeeze');assert.equal(c.blockedDistance,20);
 }finally{world.close();}
});
test('slow repeated blocked movement escalates to a squeeze but free movement and pauses do not',()=>{
 function setup(edge){let now=0;const events=[],rows=['a','b'].map((id,i)=>({id,name:id,visible:true,enabled:true,bounds:{x:250+i*100,y:200,width:100,height:100},shape:{x:0,y:0,width:100,height:100},area:{x:0,y:0,width:edge?450:900,height:500},displayId:'1'}));
  const world=createWorldCoordinator({autoTick:false,now:()=>now});world.start=options=>{events.push(options);return {ok:true};};for(const row of rows)world.register(row.id,{read:()=>row,apply:b=>{row.bounds={...b};}});
  let target=250;return {world,rows,events,time:t=>now=t,step:()=>world.move('a',{x:target+=5,y:200},{source:'drag'})};}
 for(const edge of [true,false]){const f=setup(edge);try{for(const t of [0,60,120,180]){f.time(t);f.step();f.world.tick();}assert.equal(f.events.length,1);assert.equal(f.events[0].event,edge?'edge-squeeze':'side-contact');assert.equal(f.rows[1].bounds.x,edge?350:370);}finally{f.world.close();}}
 const f=setup(true);try{for(const t of [0,300,600]){f.time(t);f.step();}assert.equal(f.world.contacts.get('a|b').event,'side-contact');f.world.contact({a:'b',b:'a',axis:'x',sign:1,pressure:5,pushed:false});assert.equal(f.world.contacts.get('a|b').blockedDistance,5);}finally{f.world.close();}
});
function fixture(count=2){
  let now=1000;const rows=[],receipts=[],spoken=[],audio=[];
  const world=createWorldCoordinator({now:()=>now,autoTick:false,audio:id=>{audio.push(['start',id]);return()=>audio.push(['end',id]);}});
  for(let i=0;i<count;i++){
    const row={id:'r'+i,name:'角色'+i,characterId:'role.'+i,bounds:{x:40+i*200,y:200,width:140,height:180},shape:{x:20,y:20,width:80,height:100},area:{x:0,y:0,width:1200,height:600},displayId:'1',visible:true,enabled:true,busy:false,locked:false,dragging:false,sleeping:false};rows.push(row);
    row.handle=world.register(row.id,{read:()=>row,apply:b=>{row.bounds={...b};},control:v=>{row.visual={...row.visual,...v};},restore:token=>{if(row.visual?.token===token)row.visual=null;},pressure:v=>{row.pressure=v.amount;},say:({text,signal,id})=>new Promise(resolve=>{spoken.push({role:row.id,text,id});const finish=status=>{signal.removeEventListener('abort',abort);resolve({status});};const abort=()=>finish('cancelled');signal.addEventListener('abort',abort,{once:true});receipts.push(()=>finish('presented'));})});
  }
  return {world,rows,spoken,receipts,audio,async step(n=1){for(let i=0;i<n;i++){now+=40;world.tick();await drain();}},advance:n=>{now+=n;},async complete(){for(let i=0;i<400&&world.sessions.size;i++){await this.step();receipts.shift()?.();await drain();}},close:()=>world.close()};
}
test('stale vertical pressure clears its visual and separated contact while dragging continues',()=>{
 const f=fixture();try{
  f.world.contactHandler=()=>null;f.world.contactHandler.sustainedPressure=true;
  f.rows[0].bounds={...f.rows[0].bounds,x:240,y:100};f.rows[1].bounds={...f.rows[1].bounds,x:240,y:200};f.rows[0].dragging=true;f.rows[0].canSit=true;
  f.world.contact({a:'r0',b:'r1',axis:'y',sign:1,pressure:30});assert.ok(f.rows.every(r=>r.pressure>0));
  f.advance(300);f.world.tick();assert.ok(f.rows.every(r=>r.pressure===0),'stale pressure must clear while roles remain in contact');
  f.rows[0].bounds={...f.rows[0].bounds,y:0};f.world.tick();assert.equal(f.world.contacts.size,0,'separation must clear even while dragging');
 }finally{f.close();}
});
test('a continuing light contact clears previous pressure visuals without ending contact',()=>{
 const f=fixture();try{
  const sample=pressure=>f.world.contact({a:'r0',b:'r1',axis:'y',sign:1,pressure});
  sample(24);assert.ok(f.rows.every(row=>row.pressure>0));
  for(let i=0;i<8;i++){f.advance(40);sample(5);}
  assert.equal(f.world.contacts.size,1);assert.ok(f.rows.every(row=>row.pressure===0));
 }finally{f.close();}
});
test('clearing one contact pressure preserves a different contact on the same role',()=>{
 const f=fixture(3),pressure=new Map();try{
  for(const row of f.rows){const values=new Map();pressure.set(row.id,values);f.world.roles.get(row.id).adapter.pressure=v=>v.amount?values.set(v.key,v.amount):values.delete(v.key);}
  const contact=(a,b,value)=>f.world.contact({a,b,axis:'y',sign:1,pressure:value});
  contact('r0','r1',24);contact('r1','r2',24);assert.equal(pressure.get('r1').size,2);
  contact('r0','r1',5);assert.equal(pressure.get('r0').size,0);assert.deepEqual([...pressure.get('r1').keys()],['r1|r2']);assert.equal(pressure.get('r2').size,1);
 }finally{f.close();}
});
test('reservation is atomic, overlapping requests reject, two disjoint groups complete',async()=>{
  const f=fixture(4),a=f.world.start({instanceIds:['r0','r1']}),b=f.world.start({instanceIds:['r2','r3'],kind:'together'});
  assert.throws(()=>f.world.start({instanceIds:['r0','r2']}),/忙碌/);assert.equal(f.world.locks.size,4);
  await f.complete();assert.equal(f.world.sessions.size,0);assert.equal(f.world.locks.size,0);assert.ok(f.rows.every(r=>!r.visual));assert.equal(f.world.history.length,2);assert.ok(f.world.history.every(s=>s.phase==='completed'));assert.equal(f.spoken.length,6);assert.notEqual(a.sessionId,b.sessionId);
  let active=0;for(const event of f.audio){active+=event[0]==='start'?1:-1;assert.ok(active>=0&&active<=1);}assert.equal(active,0);f.close();
});
test('display, hidden, sleep, drag, plugin and locked admission leave zero leases',()=>{
  for(const patch of [{displayId:'2'},{visible:false},{sleeping:true},{dragging:true},{enabled:false},{locked:true},{busy:true}]){const f=fixture();Object.assign(f.rows[1],patch);assert.throws(()=>f.world.start({instanceIds:['r0','r1']}));assert.equal(f.world.locks.size,0);f.close();}
});
test('invalid group and kind reject before role acquisition',()=>{
  const f=fixture(5);for(const ids of [[],['r0'],['r0','r0'],['r0','absent'],['r0','r1','r2','r3','r4']])assert.throws(()=>f.world.start({instanceIds:ids}));assert.throws(()=>f.world.start({instanceIds:['r0','r1'],kind:'arbitrary-code'}));assert.equal(f.world.locks.size,0);f.close();
});
test('world read exposes coordinator generation and revision rather than adapter-provided values',()=>{const f=fixture();const first=f.world.read('r0');assert.equal(first.revision,0);f.rows[0].revision=999;f.rows[0].generation='spoof';f.rows[0].handle.interrupt('变化');const next=f.world.read('r0');assert.equal(next.revision,1);assert.equal(next.generation,first.generation);f.close();});
test('external reservation is atomic, respects existing leases and detaches old abort handlers',()=>{
  const f=fixture(3),old=new AbortController(),opts={id:'external',instanceIds:['r0','r1'],deadline:100000,signal:old.signal,prepare:rows=>f.world.plan(rows)};
  assert.throws(()=>f.world.reserveExternal({...opts,prepare:()=>{throw Error('no space');}}),/no space/);assert.equal(f.world.locks.size,0);
  const aborted=new AbortController();aborted.abort();assert.throws(()=>f.world.reserveExternal({...opts,signal:aborted.signal}),/取消/);assert.equal(f.world.locks.size,0);
  const s=f.world.reserveExternal(opts);assert.equal(f.world.locks.size,2);assert.throws(()=>f.world.reserveExternal({...opts,instanceIds:['r1','r2']}),/已存在/);assert.throws(()=>f.world.start({instanceIds:['r1','r2']}),/忙碌/);
  f.world.finish(s,'completed','完成');assert.equal(f.world.locks.size,0);const current=new AbortController(),next=f.world.reserveExternal({...opts,signal:current.signal});old.abort();assert.equal(f.world.sessions.get('external'),next);
  current.abort();assert.equal(f.world.sessions.size,0);assert.equal(f.world.locks.size,0);assert.equal(next.controller.signal.aborted,true);f.close();
});
test('external reservation rechecks cancellation after preparing without acquiring leases',()=>{
  const f=fixture(),controller=new AbortController();assert.throws(()=>f.world.reserveExternal({id:'cancel',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,prepare:()=>{controller.abort();return new Map();}}),/取消/);assert.equal(f.world.locks.size,0);assert.equal(f.world.sessions.size,0);f.close();
});
test('external preparation cannot overwrite a reservation acquired during preparation',()=>{
  const f=fixture(3),controller=new AbortController();assert.throws(()=>f.world.reserveExternal({id:'outer',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,prepare:()=>{f.world.start({instanceIds:['r1','r2']});return new Map();}}),/忙碌/);
  assert.equal(f.world.locks.size,2);assert.equal(f.world.locks.has('r0'),false);assert.equal(f.world.sessions.size,1);assert.throws(()=>f.world.reserveExternal({id:'expired',instanceIds:['r0','r1'],signal:controller.signal,deadline:0}),/期限/);f.close();
});
test('external contact leases require the exact live pair and end when contact separates',()=>{
  const f=fixture(3),controller=new AbortController();f.rows[1].bounds.x=120;f.rows[0].dragging=true;
  f.world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:12});
  const opts={id:'contact',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,kind:'contact',contactKey:'r0|r1'};
  assert.throws(()=>f.world.reserveExternal({...opts,instanceIds:['r0','r2']}),/不属于/);assert.equal(f.world.locks.size,0);
  const s=f.world.reserveExternal(opts);assert.equal(f.world.locks.size,2);f.world.clearContact('r0|r1',f.world.contacts.get('r0|r1'));assert.equal(s.controller.signal.aborted,true);assert.equal(f.world.locks.size,0);assert.equal(f.world.sessions.size,0);
  assert.throws(()=>f.world.reserveExternal({...opts,id:'late'}),/接触已解除/);f.close();
});
test('external contact is rechecked after preparation and global pause cancels it',()=>{
  const f=fixture(),controller=new AbortController();f.rows[1].bounds.x=120;f.world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:12});
  const opts={id:'contact',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,kind:'contact',contactKey:'r0|r1'};
  assert.throws(()=>f.world.reserveExternal({...opts,prepare:()=>{f.rows[1].bounds.x=400;return new Map();}}),/接触已解除/);assert.equal(f.world.locks.size,0);
  f.rows[1].bounds.x=120;const s=f.world.reserveExternal(opts);f.world.pause();assert.equal(s.controller.signal.aborted,true);assert.equal(f.world.locks.size,0);f.close();
});
test('observer owns a separate lease and leaving does not cancel direct participants',()=>{
  const f=fixture(3),controller=new AbortController();f.rows[1].bounds.x=120;f.rows[2].bounds.x=300;f.world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:12});
  const parent=f.world.reserveExternal({id:'pair',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,kind:'contact',contactKey:'r0|r1'}),observer=f.world.reserveObserver(parent,'r2');
  assert.equal(f.world.locks.size,3);assert.throws(()=>f.world.reserveObserver(parent,'r2'),/不可用/);f.rows[2].handle.interrupt('离开');assert.equal(f.world.sessions.has(observer.id),false);assert.equal(f.world.sessions.get(parent.id),parent);assert.equal(parent.controller.signal.aborted,false);assert.equal(f.world.locks.size,2);
  controller.abort();assert.equal(f.world.locks.size,0);f.close();
});
test('parent ending releases observers and admission rejects busy, distant and wrong-screen roles',()=>{
  for(const patch of [{busy:true},{dragging:true},{displayId:'2'},{bounds:{x:3000,y:200,width:140,height:180}}]){const f=fixture(3),controller=new AbortController();f.rows[1].bounds.x=120;Object.assign(f.rows[2],patch);f.world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:12});const parent=f.world.reserveExternal({id:'pair',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,kind:'contact',contactKey:'r0|r1'});assert.throws(()=>f.world.reserveObserver(parent,'r2'),/不可用/);assert.equal(f.world.locks.size,2);f.close();}
  const f=fixture(3),controller=new AbortController();f.rows[1].bounds.x=120;f.world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:12});const parent=f.world.reserveExternal({id:'pair',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,kind:'contact',contactKey:'r0|r1'}),observer=f.world.reserveObserver(parent,'r2');f.world.finish(parent,'completed','完成');assert.equal(observer.controller.signal.aborted,true);assert.equal(f.world.locks.size,0);assert.equal(f.world.sessions.size,0);f.close();
});

test('explicit drag can cross a display seam while ordinary movement keeps its current area',()=>{
  const f=fixture();f.rows[0].bounds.x=1000;f.world.roles.get('r0').adapter.areaAt=()=>({x:1200,y:0,width:1200,height:600});
  const result=f.rows[0].handle.move({x:1350,y:200},{source:'drag'});assert.equal(result.bounds.x,1350);assert.equal(f.rows[0].bounds.x,1350);assert.equal(f.rows[0].area.x,0);f.close();
});
test('drag interrupts waiting speech and a late receipt cannot advance the cancelled session',async()=>{
  const f=fixture();f.world.start({instanceIds:['r0','r1']});await f.step(45);assert.ok(f.spoken.length);
  f.rows[0].handle.interrupt('用户拖动');const old=f.receipts.shift();old?.();await drain();assert.equal(f.world.sessions.size,0);assert.equal(f.world.locks.size,0);assert.equal(f.world.speaker,null);assert.ok(f.rows.every(r=>!r.visual));assert.equal(f.world.history[0].phase,'cancelled');f.close();
});
test('user changes are preserved rather than replaced with a start snapshot',async()=>{
  const f=fixture();f.rows[0].outfit='work';f.world.start({instanceIds:['r0','r1']});f.rows[0].outfit='suit';f.rows[0].handle.interrupt('换装');await drain();assert.equal(f.rows[0].outfit,'suit');assert.equal(f.rows[0].visual,null);f.close();
});
test('pause releases all leases, resume repositions and preserves confirmed turn count',async()=>{
  const f=fixture();f.world.start({instanceIds:['r0','r1']});await f.step(45);f.receipts.shift()();await drain();const s=[...f.world.sessions.values()][0];assert.equal(s.turn,1);
  f.world.pause();assert.equal(f.world.locks.size,0);assert.equal(s.phase,'paused');await drain();f.world.resume();assert.equal(s.turn,1);await f.complete();assert.equal(f.world.history[0].phase,'completed');assert.equal(f.spoken.filter(r=>r.role==='r0').length,1);f.close();
});
test('pause plus user revision change invalidates a checkpoint',()=>{
  const f=fixture();f.world.start({instanceIds:['r0','r1']});f.world.pause();f.rows[0].handle.interrupt('用户换装');f.world.resume();assert.equal(f.world.sessions.size,0);assert.equal(f.world.locks.size,0);f.close();
});
test('old pending receipt cannot commit into resumed session',async()=>{
  const f=fixture();f.world.start({instanceIds:['r0','r1']});await f.step(45);const old=f.receipts.shift();f.world.pause();await drain();f.world.resume();old();await drain();assert.equal([...f.world.sessions.values()][0].turn,0);await f.complete();assert.equal(f.world.history[0].phase,'completed');f.close();
});
test('expired pause ends explicitly, no automatic replay',()=>{
  const f=fixture();f.world.start({instanceIds:['r0','r1']});f.world.pause();f.advance(120001);f.world.resume();assert.equal(f.world.sessions.size,0);assert.match(f.world.history[0].reason,/超时/);f.close();
});
test('downward drag contact emits generic response and retains original riding gap',async()=>{
  const f=fixture();f.rows[0].bounds={...f.rows[0].bounds,x:240,y:0};f.rows[0].dragging=true;f.rows[0].handle.move({x:240,y:400},{source:'drag'});await f.step(6);
  assert.equal(f.world.view().contacts[0].event,'above-pressure');assert.ok(f.world.view().sessions[0].degraded.some(s=>s.includes('骑')));assert.equal(f.world.view().sessions[0].contentId,null);assert.equal(f.world.view().riding.animation,false);
  await f.step(5);assert.equal(f.spoken.length,1);f.rows[0].handle.move({x:20,y:0},{source:'drag'});await f.step();assert.equal(f.world.sessions.size,0);assert.equal(f.world.contacts.size,0);await drain();assert.equal(f.world.speaker,null);f.close();
});
test('held edge pressure does not start repeated conversations',async()=>{
  const f=fixture();f.rows[1].bounds.x=1100;f.rows[0].bounds.x=900;f.rows[0].dragging=true;f.rows[0].handle.move({x:1400,y:200},{source:'drag'});await f.step(6);await f.complete();assert.equal(f.world.history.length,1);await f.step(100);assert.equal(f.world.sessions.size,0);assert.equal(f.world.history.length,1);f.close();
});
test('a busy or stopped role still blocks motion; stop cancels peer reservation',async()=>{
  const f=fixture();f.world.start({instanceIds:['r0','r1']});f.rows[1].handle.release();await drain();assert.equal(f.world.sessions.size,0);assert.equal(f.world.roles.size,1);assert.equal(f.world.locks.size,0);f.close();assert.equal(f.world.timer,null);
});
test('geometry failure and global close leave no control leases',()=>{
  const f=fixture();f.rows[0].area.width=100;assert.throws(()=>f.world.start({instanceIds:['r0','r1']}),/空间不足/);assert.equal(f.world.locks.size,0);f.rows[0].area.width=1200;f.world.start({instanceIds:['r0','r1']});f.world.close();assert.equal(f.world.sessions.size,0);assert.equal(f.world.locks.size,0);assert.throws(()=>f.world.start({instanceIds:['r0','r1']}));
});
test('rapid separation and renewed pressure obey the pair event cooldown',async()=>{
  const f=fixture();f.rows[1].bounds.x=1100;f.rows[0].bounds.x=900;f.rows[0].dragging=true;f.rows[0].handle.move({x:1400,y:200},{source:'drag'});await f.step(6);await f.complete();
  f.rows[0].handle.move({x:800,y:200},{source:'drag'});await f.step();f.rows[0].handle.move({x:1400,y:200},{source:'drag'});await f.step(6);assert.equal(f.world.history.length,1);assert.equal(f.world.sessions.size,0);
  f.advance(6001);await f.step();assert.equal(f.world.sessions.size,0,'a stale squeeze must not replay when cooldown expires');
  f.rows[0].handle.move({x:1405,y:200},{source:'drag'});await f.step();assert.equal(f.world.sessions.size,1,'new blocked movement can trigger after cooldown');f.close();
});
test('vertical contact cooldown distinguishes swapped upper and lower roles',()=>{
 const f=fixture(),calls=[];f.world.start=value=>{calls.push(value);return {ok:true};};
 try{const touch=(upper,lower)=>{f.rows[upper].bounds={...f.rows[upper].bounds,x:240,y:100};f.rows[lower].bounds={...f.rows[lower].bounds,x:240,y:200};f.world.contact({a:'r'+upper,b:'r'+lower,axis:'y',sign:1,pressure:12});f.advance(200);f.world.tick();};
  touch(0,1);assert.equal(calls.length,1);assert.deepEqual(calls[0].instanceIds,['r0','r1']);f.world.clearContact('r0|r1',f.world.contacts.get('r0|r1'));
  touch(1,0);assert.equal(calls.length,2);assert.deepEqual(calls[1].instanceIds,['r1','r0']);f.world.clearContact('r0|r1',f.world.contacts.get('r0|r1'));
  touch(1,0);assert.equal(calls.length,2,'same orientation is still cooled down');f.advance(6001);f.world.tick();assert.equal(calls.length,3);
 }finally{f.close();}
});
test('original riding dialogue requires exact upper/lower identities and mutual binding',async()=>{
  const f=fixture();f.rows[0].characterId='example-work.tojiro';f.rows[1].characterId='example-work.bunji';
  for(const row of f.rows)f.world.roles.get(row.id).adapter.knows=()=>true;
  f.rows[0].bounds={...f.rows[0].bounds,x:240,y:0};f.rows[0].dragging=true;f.rows[0].handle.move({x:240,y:400},{source:'drag'});await f.step(6);
  assert.equal(f.world.view().sessions[0].contentId,'example-work.tojiro-over-bunji');await f.complete();assert.deepEqual(f.spoken.map(r=>r.role),['r1','r0']);assert.deepEqual(f.spoken.map(r=>r.text),['别乱骑。','嘿！被我骑过的人没资格说！']);f.close();
});
test('contact handler falls back when unavailable and cannot override attributed riding dialogue',async()=>{
  const f=fixture();let calls=0;f.world.contactHandler=()=>{calls++;return null;};f.rows[0].bounds={...f.rows[0].bounds,x:240,y:0};f.rows[0].dragging=true;f.rows[0].handle.move({x:240,y:400},{source:'drag'});await f.step(6);assert.equal(calls,1);assert.equal(f.world.sessions.size,1);await f.complete();f.close();
  const g=fixture();g.rows[0].characterId='example-work.tojiro';g.rows[1].characterId='example-work.bunji';for(const row of g.rows)g.world.roles.get(row.id).adapter.knows=()=>true;g.world.contactHandler=()=>{throw Error('canonical route must not be replaced');};g.rows[0].bounds={...g.rows[0].bounds,x:240,y:0};g.rows[0].dragging=true;g.rows[0].handle.move({x:240,y:400},{source:'drag'});await g.step(6);assert.equal(g.world.view().sessions[0].contentId,'example-work.tojiro-over-bunji');g.close();
});
test('reverse contact sampling preserves one contact pair and the real initiator',()=>{
  const f=fixture();f.rows[0].bounds.x=40;f.rows[1].bounds.x=120;
  f.world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:20});f.world.contact({a:'r1',b:'r0',axis:'x',sign:-1,pressure:22});assert.equal(f.world.contacts.size,1);assert.equal([...f.world.contacts.values()][0].a,'r0');f.close();
});
test('audio acquisition failure becomes a failed session without uncaught tick exception',async()=>{
  const f=fixture();f.world.audio=()=>{throw Error('synthetic audio unavailable');};f.world.start({instanceIds:['r0','r1']});await f.step(60);assert.equal(f.world.sessions.size,0);assert.equal(f.world.locks.size,0);assert.match(f.world.history[0].reason,/audio/);f.close();
});
test('audio release failure closes the interaction and frees speaker and role leases',async()=>{
 const f=fixture();try{f.world.audio=()=>()=>{throw Error('synthetic release failure');};f.world.start({instanceIds:['r0','r1']});for(let i=0;i<100&&!f.receipts.length;i++)await f.step();assert.ok(f.receipts.length);f.receipts.shift()();await drain();await drain();assert.equal(f.world.speaker,null);assert.equal(f.world.sessions.size,0);assert.equal(f.world.locks.size,0);assert.equal(f.world.history[0].phase,'failed');assert.match(f.world.history[0].reason,/音频未能完整恢复/);f.world.audio=()=>()=>{};f.world.start({instanceIds:['r0','r1']});await f.complete();assert.equal(f.world.history[0].phase,'completed');}finally{f.close();}
});
test('resize capacity check leaves real bounds and all participants unchanged',()=>{
  const f=fixture(),before=JSON.stringify(f.rows.map(r=>r.bounds));assert.equal(f.rows[0].handle.canResize({x:0,y:0,width:4000,height:4000}),false);assert.equal(JSON.stringify(f.rows.map(r=>r.bounds)),before);assert.equal(f.world.locks.size,0);f.close();
});

test('a dragged sitter requires sustained recent pressure before generic vertical handling',async()=>{const f=fixture();const calls=[];f.rows[0].bounds={...f.rows[0].bounds,x:240,y:100};f.rows[1].bounds={...f.rows[1].bounds,x:240,y:200};f.rows[0].dragging=true;f.rows[0].canSit=true;f.world.contactHandler=value=>{calls.push(value);return null;};f.world.contactHandler.sustainedPressure=true;try{const sample=pressure=>f.world.contact({a:'r0',b:'r1',axis:'y',sign:1,pressure});sample(40);f.advance(1000);f.world.tick();assert.equal(calls.length,0);sample(40);for(let i=0;i<5;i++){f.advance(100);sample(40);f.world.tick();assert.equal(calls.length,0);}f.advance(100);sample(40);f.world.tick();assert.equal(calls.length,1);assert.deepEqual(calls[0].instanceIds,['r0','r1']);assert.equal(calls[0].pressure,40);for(let i=0;i<15;i++){f.advance(100);sample(40);f.world.tick();}assert.equal(calls.length,1);}finally{f.close();}});
test('a light touch resets the sustained pressure window and a reverse push keeps upper first',()=>{const f=fixture();const calls=[];f.rows[0].bounds={...f.rows[0].bounds,x:240,y:100};f.rows[1].bounds={...f.rows[1].bounds,x:240,y:200};f.rows[0].dragging=true;f.rows[0].canSit=true;f.world.contactHandler=value=>{calls.push(value);return null;};f.world.contactHandler.sustainedPressure=true;try{const sample=p=>f.world.contact({a:'r0',b:'r1',axis:'y',sign:1,pressure:p});sample(30);for(let i=0;i<4;i++){f.advance(100);sample(30);f.world.tick();}sample(5);f.advance(300);sample(30);f.world.tick();assert.equal(calls.length,0);f.world.clearContact('r0|r1',f.world.contacts.get('r0|r1'));f.rows[0].dragging=false;f.rows[1].dragging=true;const reverse=()=>f.world.contact({a:'r1',b:'r0',axis:'y',sign:-1,pressure:30});reverse();for(let i=0;i<5;i++){f.advance(100);reverse();f.world.tick();assert.equal(calls.length,0);}f.advance(100);reverse();f.world.tick();assert.deepEqual(calls[0].instanceIds,['r0','r1']);assert.equal(calls[0].event,'below-pressure');}finally{f.close();}});

test('legacy handlers retain their original below-contact ordering',()=>{const f=fixture(),calls=[];f.rows[0].bounds={...f.rows[0].bounds,x:240,y:100};f.rows[1].bounds={...f.rows[1].bounds,x:240,y:200};f.rows[1].dragging=true;f.world.contactHandler=value=>{calls.push(value);return null;};try{f.world.contact({a:'r1',b:'r0',axis:'y',sign:-1,pressure:30});f.advance(200);f.world.tick();assert.deepEqual(calls[0].instanceIds,['r1','r0']);}finally{f.close();}});

test('generic contact does not resolve relationships for unused local greeting text',()=>{const f=fixture();let calls=0;for(const row of f.rows)f.world.roles.get(row.id).adapter.knows=()=>{calls++;return false;};try{f.world.contact({a:'r0',b:'r1',axis:'x',sign:1,pressure:12});f.world.start({instanceIds:['r0','r1'],kind:'contact',contactKey:'r0|r1',event:'side-contact'});assert.equal(calls,0);}finally{f.close();}});

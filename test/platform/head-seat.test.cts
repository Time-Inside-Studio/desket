// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),{createWorldCoordinator}=require('../../dist/runtime/platform/world-coordinator.cjs');
function fixture(){let time=1000;const world=createWorldCoordinator({autoTick:false,now:()=>time}),rows=[],adapters=[],handles=[];
  for(let i=0;i<3;i++){const r={name:'r'+i,characterId:['example-work.tojiro','example-work.bunji','example-work.kumade'][i],bounds:{x:200+(i===2?400:0),y:i===0?100:300,width:200,height:250},shape:{x:20,y:20,width:120,height:i===0?180:160},area:{x:0,y:0,width:1200,height:800},displayId:'1',visible:true,enabled:true,canSit:true,dragging:false};rows.push(r);const a={read:()=>r,apply:b=>{r.bounds={...b};},knows:()=>true,control(){},restore(){},say:()=>Promise.resolve({status:'presented'}),seatPrepare:async()=>{r.pose='sitting';r.shape.height=110;},seatClear:()=>{r.pose='standing';}};adapters.push(a);handles.push(world.register('r'+i,a));}
  return {world,rows,adapters,handles,advance:n=>time+=n,async seat(){this.handles[0].seatPreview();this.advance(180);const result=await this.handles[0].seatCommit();this.advance(241);this.world.tick();return result;}};
}
test('sitting commits only after pose receipt, holds both roles, and selects attributed dialogue once',async()=>{const f=fixture();assert.equal(await f.seat(),true);assert.equal(f.world.seats.seats.size,1);assert.equal(f.handles[0].busy(),true);assert.equal(f.handles[1].busy(),true);assert.equal(f.rows[0].bounds.y+20+110,f.rows[1].bounds.y+20);const s=[...f.world.sessions.values()][0];assert.equal(s.contentId,'example-work.tojiro-over-bunji');assert.equal(s.turns.length,2);assert.equal(await f.handles[0].seatCommit(),false);assert.throws(()=>f.world.start({instanceIds:['r0','r1']}));f.world.close();});
test('head support remains reachable when the silhouette stops above an inset head anchor',async()=>{
  const setup=fixture();
  try{
    setup.rows[1].anchors={head:{x:280,y:368}};
    assert.equal(setup.handles[0].seatPreview(),null);
    setup.handles[0].move({x:200,y:165},{source:'drag'});
    assert.equal(setup.rows[0].bounds.y,120);
    assert.equal(await setup.seat(),true);
    assert.equal(setup.rows[0].bounds.y+130,368);
  }finally{setup.world.close();}
});
test('fast pass and unavailable sitting capability never acquire support',async()=>{const f=fixture();f.handles[0].seatPreview();assert.equal(await f.handles[0].seatCommit(),false);f.rows[0].canSit=false;assert.equal(await f.seat(),false);assert.equal(f.world.seats.seats.size,0);f.world.close();});

test('alignment interpolates only after the pose receipt and dialogue waits for sitting completion',async()=>{const f=fixture();f.handles[0].seatPreview();f.advance(180);assert.equal(await f.handles[0].seatCommit(),true);const start=f.rows[0].bounds.y;assert.equal(f.world.seats.view('r0').seat.phase,'aligning');assert.equal(f.world.sessions.size,0);f.advance(120);f.world.tick();assert.ok(f.rows[0].bounds.y>start&&f.rows[0].bounds.y<190);assert.equal(f.world.sessions.size,0);f.advance(121);f.world.tick();assert.equal(f.rows[0].bounds.y,190);assert.equal(f.world.seats.view('r0').seat.phase,'seated');assert.equal(f.world.sessions.size,1);f.world.close();});
test('third party occupying the target and insufficient upper space reject the seat',async()=>{for(const occupied of [true,false]){const f=fixture();if(occupied)f.rows[2].bounds={...f.rows[2].bounds,x:200,y:150};else {f.rows[1].bounds.y=40;f.rows[0].bounds.y=-160;}assert.equal(await f.seat(),false);assert.equal(f.world.seats.seats.size,0);f.world.close();}});
test('dragging either role, hiding, sleep and global pause release support and speech',async()=>{for(const action of ['upper','lower','hide','sleep','pause']){const f=fixture();assert.equal(await f.seat(),true);if(action==='upper'||action==='lower')f.handles[action==='upper'?0:1].interrupt('用户拖动角色');else if(action==='pause')f.world.pause();else {f.rows[1][action==='hide'?'visible':'sleeping']=action!=='hide';f.world.tick();}assert.equal(f.world.seats.seats.size,0,action);assert.equal(f.world.sessions.size,0);f.world.close();}});
test('late pose completion cannot resurrect cancelled support or cancelled dialogue',async()=>{const f=fixture();let resolve;f.adapters[0].seatPrepare=()=>new Promise(r=>resolve=r);const pending=f.seat();await Promise.resolve();f.handles[1].interrupt('停止');resolve();assert.equal(await pending,false);assert.equal(f.world.seats.seats.size,0);assert.equal(f.world.sessions.size,0);f.world.close();});
function rideFixture(pose){const f=fixture();for(const [index,row] of f.rows.entries()){
  row.pose=index===0||index===2?pose:'standing';row.shape.height=row.pose==='sitting'?110:180;
  row.bounds={...row.bounds,x:100+index*300,y:index===1?490:600};
  f.adapters[index].seatHold=(_token,lockedPose)=>assert.equal(f.rows[index].pose,lockedPose);
  f.adapters[index].seatClear=(_token,restoredPose)=>{if(restoredPose){row.pose=restoredPose;row.shape.height=restoredPose==='sitting'?110:180;}};
}return f;}
test('menu ride sweeps above an obstacle in the starting pose, then seats and restores the rider',async()=>{
  for(const pose of ['standing','sitting']){
    const f=rideFixture(pose),[upper,obstacle,lower]=f.rows,original={...upper.bounds},fixed=f.rows.slice(1).map(row=>({...row.bounds}));
    try{
      assert.equal(f.handles[0].canRide('r2'),true);assert.equal(f.handles[0].ride('r2'),true);assert.equal(f.handles[1].canRide('r2'),false);
      let passed=false;
      for(let step=0;step<35&&f.handles[0].view().seat?.phase==='approaching';step++){
        assert.equal(upper.pose,pose);assert.equal(lower.pose,pose);
        if(upper.bounds.x+120>obstacle.bounds.x&&upper.bounds.x<obstacle.bounds.x+120){passed=true;assert.ok(upper.bounds.y+upper.shape.height<=obstacle.bounds.y);}
        f.advance(40);f.world.tick();
      }
      assert.ok(passed);assert.equal(upper.bounds.x,lower.bounds.x);await Promise.resolve();
      f.advance(241);f.world.tick();assert.equal(f.handles[2].view().seat?.phase,'seated');assert.equal(upper.pose,'sitting');assert.equal(lower.pose,pose);
      f.handles[2].interrupt('用户恢复位置');assert.equal(f.handles[0].view().seat,null);assert.equal(upper.pose,pose);assert.deepEqual(upper.bounds,original);assert.deepEqual(f.rows.slice(1).map(row=>row.bounds),fixed);
    }finally{f.world.close();}
  }
});
test('menu ride rechecks admission, rejects insufficient clearance and cancels when blocked or interrupted',()=>{
  for(const cause of ['blocked','closed','dragged','locked','cross-display','insufficient-space']){
    const f=rideFixture('standing');try{
      if(cause==='locked')f.rows[2].locked=true;
      if(cause==='cross-display')f.rows[2].displayId='2';
      if(cause==='insufficient-space')f.rows[0].area.y=340;
      const eligible=['blocked','closed','dragged'].includes(cause);
      assert.equal(f.handles[0].canRide('r2'),eligible,cause);assert.equal(f.handles[0].ride('r2'),eligible,cause);
      if(cause==='blocked'){f.rows[1].bounds.x=100;f.rows[1].bounds.y=410;}
      if(cause==='closed')f.handles[2].release();
      if(cause==='dragged')f.handles[0].interrupt('用户拖动角色');
      f.advance(1000);f.world.tick();assert.equal(f.handles[0].busy(),false,cause);assert.equal(f.world.sessions.size,0);
    }finally{f.world.close();}
  }
});
test('external seat interaction reserves only its ordered pair and ends with support',async()=>{const f=fixture();assert.equal(await f.seat(),true);const old=[...f.world.sessions.values()][0],seat=[...f.world.seats.seats.values()][0];f.world.finish(old,'completed','test');
 const controller=new AbortController(),opts={id:'external-seat',instanceIds:['r0','r1'],signal:controller.signal,deadline:100000,kind:'contact',contactKey:'seat:'+seat.token};
 assert.throws(()=>f.world.reserveExternal({...opts,instanceIds:['r1','r0']}),/接触已解除/);assert.throws(()=>f.world.reserveExternal({...opts,instanceIds:['r0','r2']}),/接触已解除/);assert.equal(f.world.locks.size,0);
 const session=f.world.reserveExternal(opts);assert.equal(f.world.locks.size,2);f.world.seats.release(seat);assert.equal(session.controller.signal.aborted,true);assert.equal(f.world.locks.size,0);assert.equal(f.world.sessions.size,0);f.world.close();});

test('generic seat host uses ordered upper and lower and releases on support interruption',async()=>{const f=fixture();const {createWorldHost}=require('../../dist/runtime/platform/generic-interaction/world-host.cjs');let pending;const lines=[];f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';for(const row of f.rows)row.capabilities={expressions:['neutral']};for(let i=0;i<2;i++)f.adapters[i].say=line=>{lines.push({role:i,line});return new Promise(resolve=>{pending=resolve;});};const host=createWorldHost({world:f.world,rows:()=>f.rows.map((r,i)=>({...f.world.read('r'+i),profile:{summary:r.name,relationships:[]}})),now:()=>1000});let task;f.world.contactHandler=({instanceIds,contactKey,deadline})=>(task=host.dispatch({kind:'seat',ids:instanceIds,key:contactKey},new AbortController().signal,deadline));try{assert.equal(await f.seat(),true);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(lines.map(l=>l.role),[0],JSON.stringify({view:host.reactions.view(),history:f.world.history,task:!!task}));pending({status:'presented'});await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(lines.map(l=>l.role),[0,1]);f.handles[1].interrupt('拖开');assert.equal((await task.done).status,'cancelled');assert.equal(f.world.locks.size,0);pending({status:'presented'});await new Promise(resolve=>setImmediate(resolve));assert.equal(lines.length,2);}finally{host.close();f.world.close();}});

test('generic seat completes upper, lower and nearby observer while support stays seated',async()=>{const f=fixture();const {createWorldHost}=require('../../dist/runtime/platform/generic-interaction/world-host.cjs');const lines=[];f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';for(let i=0;i<3;i++){f.rows[i].capabilities={expressions:['neutral']};f.adapters[i].say=async()=>{lines.push(i);return {status:'presented'};};}const host=createWorldHost({world:f.world,rows:()=>f.rows.map((r,i)=>({...f.world.read('r'+i),profile:{summary:r.name,relationships:[]}})),now:()=>1000,includeObservers:true});let task;f.world.contactHandler=({instanceIds,contactKey,deadline})=>(task=host.dispatch({kind:'seat',ids:instanceIds,key:contactKey},new AbortController().signal,deadline));try{assert.equal(await f.seat(),true);assert.equal((await task.done).status,'completed');assert.deepEqual(lines,[0,1,2]);assert.equal(f.world.locks.size,0);assert.equal(f.world.seats.view('r0').seat.phase,'seated');}finally{host.close();f.world.close();}});

test('generic stable hold emits once with hold roles and ends on release',async()=>{const f=fixture();const {createWorldHost}=require('../../dist/runtime/platform/generic-interaction/world-host.cjs');const lines=[],tasks=[];f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';for(let i=0;i<3;i++){f.rows[i].capabilities={expressions:['neutral']};f.adapters[i].say=async()=>{lines.push(i);return {status:'presented'};};}const host=createWorldHost({world:f.world,rows:()=>f.rows.map((r,i)=>({...f.world.read('r'+i),profile:{summary:r.name,relationships:[]}})),now:()=>1000});f.world.contactHandler=({instanceIds,contactKey,phase,deadline})=>{const task=host.dispatch({kind:'seat',phase,ids:instanceIds,key:contactKey},new AbortController().signal,deadline);if(task)tasks.push(task);return task;};try{assert.equal(await f.seat(),true);assert.equal((await tasks[0].done).status,'completed');f.advance(14999);f.world.tick();assert.equal(tasks.length,1);f.advance(1);f.world.tick();assert.equal(tasks.length,2);assert.equal((await tasks[1].done).status,'completed');assert.deepEqual(lines,[0,1,0,1]);const view=host.reactions.view();assert.equal(view.events.filter(e=>e.phase==='hold').length,1);assert.deepEqual(view.history.filter(e=>e.type==='dialogue'&&e.event===tasks[1].id).map(e=>e.part).reverse(),['holdUpper','holdLower']);f.advance(60000);f.world.tick();assert.equal(tasks.length,2);f.handles[0].interrupt('拖开');f.world.tick();assert.equal(f.world.locks.size,0);}finally{host.close();f.world.close();}});
test('original attributed seat never schedules a generic hold',async()=>{const f=fixture();let calls=0;f.world.contactHandler=()=>{calls++;return null;};try{assert.equal(await f.seat(),true);assert.equal(calls,0);f.advance(20000);f.world.tick();assert.equal(calls,0);}finally{f.world.close();}});

test('hold waits for shared speaker and drops late output after support interruption',async()=>{const f=fixture();const {createWorldHost}=require('../../dist/runtime/platform/generic-interaction/world-host.cjs');const lines=[],tasks=[];let pending;f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';for(let i=0;i<3;i++){f.rows[i].capabilities={expressions:['neutral']};f.adapters[i].say=()=>{lines.push(i);return tasks.length>1?new Promise(resolve=>{pending=resolve;}):Promise.resolve({status:'presented'});};}const host=createWorldHost({world:f.world,rows:()=>f.rows.map((r,i)=>({...f.world.read('r'+i),profile:{summary:r.name,relationships:[]}})),now:()=>1000});f.world.contactHandler=({instanceIds,contactKey,phase,deadline})=>{const task=host.dispatch({kind:'seat',phase,ids:instanceIds,key:contactKey},new AbortController().signal,deadline);if(task)tasks.push(task);return task;};try{assert.equal(await f.seat(),true);await tasks[0].done;f.advance(15000);f.world.speaker={id:'other'};f.world.tick();assert.equal(tasks.length,1);f.world.speaker=null;f.world.tick();assert.equal(tasks.length,2);await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(lines,[0,1,0]);f.handles[1].interrupt('拖开');assert.equal((await tasks[1].done).status,'cancelled');pending({status:'presented'});await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(lines,[0,1,0]);assert.equal(f.world.locks.size,0);}finally{host.close();f.world.close();}});

test('cancelled initial generic reaction never schedules a later hold',async()=>{const f=fixture();const {createWorldHost}=require('../../dist/runtime/platform/generic-interaction/world-host.cjs');let task,calls=0;f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';for(let i=0;i<3;i++){f.rows[i].capabilities={expressions:['neutral']};f.adapters[i].say=()=>new Promise(()=>{});}const host=createWorldHost({world:f.world,rows:()=>f.rows.map((r,i)=>({...f.world.read('r'+i),profile:{summary:r.name,relationships:[]}})),now:()=>1000});f.world.contactHandler=({instanceIds,contactKey,phase,deadline})=>{calls++;return task=host.dispatch({kind:'seat',phase,ids:instanceIds,key:contactKey},new AbortController().signal,deadline);};try{assert.equal(await f.seat(),true);await new Promise(resolve=>setImmediate(resolve));task.cancel();assert.equal((await task.done).status,'cancelled');f.advance(30000);f.world.tick();assert.equal(calls,1);assert.equal(f.world.seats.view('r0').seat.phase,'seated');assert.equal(f.world.locks.size,0);}finally{host.close();f.world.close();}});

test('a hold that waits too long for the shared speaker expires instead of appearing late',async()=>{const f=fixture();const {createWorldHost}=require('../../dist/runtime/platform/generic-interaction/world-host.cjs');let calls=0,task;f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';for(const row of f.rows)row.capabilities={expressions:['neutral']};const host=createWorldHost({world:f.world,rows:()=>f.rows.map((r,i)=>({...f.world.read('r'+i),profile:{summary:r.name,relationships:[]}})),now:()=>1000});f.world.contactHandler=({instanceIds,contactKey,phase,deadline})=>{calls++;return task=host.dispatch({kind:'seat',phase,ids:instanceIds,key:contactKey},new AbortController().signal,deadline);};try{assert.equal(await f.seat(),true);assert.equal((await task.done).status,'completed');f.advance(15000);f.world.speaker={id:'other'};f.world.tick();f.advance(30001);f.world.speaker=null;f.world.tick();assert.equal(calls,1);assert.equal(f.world.seats.view('r0').seat.phase,'seated');}finally{host.close();f.world.close();}});


async function releaseFixture({observer=true,initialPending=false}={}){
 const f=fixture(),{createWorldHost}=require('../../dist/runtime/platform/generic-interaction/world-host.cjs'),lines=[],tasks=[];let pending;
 f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';
 for(let i=0;i<3;i++){f.rows[i].capabilities={expressions:['neutral']};f.adapters[i].say=line=>{lines.push({id:i,line});if(initialPending||f.deferRelease&&line.source==='generic-interaction')return new Promise(resolve=>{pending=resolve;});return Promise.resolve({status:'presented'});};}
 const host=createWorldHost({world:f.world,rows:()=>f.rows.map((r,i)=>({...f.world.read('r'+i),profile:{summary:r.name,relationships:[]}})).filter(r=>r.id),now:()=>1000,includeObservers:observer});
 f.world.contactHandler=({instanceIds,contactKey,phase,deadline})=>{const task=host.dispatch({kind:'seat',phase,ids:instanceIds,key:contactKey},new AbortController().signal,deadline);if(task)tasks.push(task);return task;};
 f.world.releaseHandler=({instanceIds,releaseKey,deadline})=>{const task=host.dispatch({kind:'release',phase:'release',ids:instanceIds,key:releaseKey},new AbortController().signal,deadline);if(task)tasks.push(task);return task;};
 assert.equal(await f.seat(),true);if(!initialPending)assert.equal((await tasks[0].done).status,'completed');
 return {...f,host,lines,tasks,pending:()=>pending,close(){host.close();f.world.close();}};
}
const releaseDrain=()=>new Promise(resolve=>setTimeout(resolve,10));
test('generic release waits for observed drag and stability then presents pair and observer',async()=>{const f=await releaseFixture();try{
 f.handles[0].interrupt('用户拖动角色');f.world.tick();f.advance(400);f.world.tick();assert.equal(f.tasks.length,1);
 f.rows[0].dragging=true;f.world.tick();f.advance(1000);f.world.tick();assert.equal(f.tasks.length,1);
 f.rows[0].dragging=false;f.world.tick();f.advance(299);f.world.tick();assert.equal(f.tasks.length,1);f.advance(1);f.world.tick();assert.equal(f.tasks.length,2);
 assert.equal((await f.tasks[1].done).status,'completed');assert.deepEqual(f.lines.map(x=>x.id),[0,1,2,0,1,2]);assert.deepEqual(f.host.reactions.history.filter(e=>e.type==='dialogue'&&e.event===f.tasks[1].id).map(e=>e.part).reverse(),['releaseUpper','releaseLower','observer']);assert.equal(f.world.locks.size,0);assert.equal(f.world.releases.size,0);
 }finally{f.close();}});
test('release is discarded on invalid state, timeout, or intervening operation',async()=>{for(const action of ['hide','busy','display','distance','revision','removed','pause','timeout','unobserved','other']){const f=await releaseFixture({observer:false});try{
 f.handles[0].interrupt('用户拖动角色');f.rows[0].dragging=true;f.world.tick();f.rows[0].dragging=false;
 if(action==='hide')f.rows[1].visible=false;if(action==='busy')f.rows[1].busy=true;if(action==='display')f.rows[1].displayId='2';if(action==='distance')f.rows[1].bounds.x=1000;if(action==='revision')f.handles[1].interrupt('换装');if(action==='removed')f.handles[1].release();if(action==='pause')f.world.pause();if(action==='timeout')f.advance(8001);if(action==='other')f.handles[0].interrupt('再次操作');
 if(action==='unobserved'){f.world.releases.clear();f.world.releases.set('unused',{key:'unused',ids:['r0','r1'],versions:[f.world.read('r0'),f.world.read('r1')],deadline:100000,needsDrag:true,dragId:'r0',sawDrag:false,stableSince:null,position:null,state:'waiting'});}
 f.world.tick();f.advance(1000);f.world.tick();await releaseDrain();assert.equal(f.tasks.length,1,action);assert.equal(f.world.locks.size,0,action);
 }finally{f.close();}}});
test('cancelled or original initial seat and unrelated interruption do not schedule release',async()=>{
 const f=await releaseFixture({initialPending:true});try{await releaseDrain();f.tasks[0].cancel();await f.tasks[0].done;f.handles[0].interrupt('用户恢复位置');f.advance(1000);f.world.tick();assert.equal(f.tasks.length,1);}finally{f.close();}
 const original=fixture();let calls=0;original.world.releaseHandler=()=>{calls++;};try{await original.seat();original.handles[0].interrupt('用户恢复位置');original.advance(1000);original.world.tick();assert.equal(calls,0);}finally{original.world.close();}
 const g=await releaseFixture();try{g.handles[0].interrupt('隐藏角色');g.advance(1000);g.world.tick();assert.equal(g.tasks.length,1);}finally{g.close();}
});
test('interrupting an active release cancels it and ignores late speech receipt',async()=>{const f=await releaseFixture({observer:false});try{
 let resolve;f.adapters[0].say=()=>new Promise(r=>resolve=r);f.handles[0].interrupt('用户恢复位置');f.world.tick();f.advance(300);f.world.tick();await releaseDrain();assert.equal(f.tasks.length,2);assert.ok(resolve);f.handles[0].interrupt('用户拖动角色');assert.equal((await f.tasks[1].done).status,'cancelled');resolve({status:'presented'});await releaseDrain();assert.equal(f.world.locks.size,0);assert.equal(f.host.reactions.history.filter(e=>e.type==='dialogue'&&e.event===f.tasks[1].id).length,1);
 }finally{f.close();}});

test('release observer interruption does not cancel the direct pair',async()=>{const f=await releaseFixture();try{
 let direct,observer;f.adapters[0].say=()=>new Promise(r=>direct=r);f.adapters[2].say=()=>new Promise(r=>observer=r);
 f.handles[0].interrupt('用户恢复位置');f.world.tick();f.advance(300);f.world.tick();await releaseDrain();assert.ok(direct);direct({status:'presented'});await releaseDrain();assert.ok(observer);f.handles[2].interrupt('用户操作');assert.equal((await f.tasks[1].done).status,'completed');observer({status:'presented'});await releaseDrain();assert.equal(f.world.locks.size,0);
 }finally{f.close();}});

test('stable hold waits fifteen seconds after a slow initial response completes',async()=>{const f=await releaseFixture({observer:false,initialPending:true});try{
 await releaseDrain();f.advance(20000);f.world.tick();assert.equal(f.tasks.length,1);f.pending()({status:'presented'});await releaseDrain();f.pending()({status:'presented'});assert.equal((await f.tasks[0].done).status,'completed');f.world.tick();assert.equal(f.tasks.length,1);f.advance(14999);f.world.tick();assert.equal(f.tasks.length,1);f.advance(1);f.world.tick();assert.equal(f.tasks.length,2);f.tasks[1].cancel();await f.tasks[1].done;
 }finally{f.close();}});

test('local fallback after failed initial seat does not schedule generic hold or release',async()=>{const f=fixture(),{createProductionHost}=require('../../dist/runtime/platform/generic-interaction/production-host.cjs');let task,releases=0;
 f.rows[0].characterId='other.upper';f.rows[1].characterId='other.lower';for(const row of f.rows){row.version='1';row.capabilities={expressions:['neutral']};}
 const host=createProductionHost({world:f.world,settings:{root:'test',core:()=>({revision:'r',data:{}})},library:{},config:()=>null,chatConfig:()=>null,getPackageGeneration:()=>1,resolveProfiles:()=>Promise.reject(Error('failure'))});
 f.world.contactHandler=({instanceIds,contactKey,phase,deadline})=>(task=host.dispatch({kind:'seat',phase,ids:instanceIds,key:contactKey,localEvent:'above-pressure'},new AbortController().signal,deadline));f.world.releaseHandler=()=>{releases++;};
 try{assert.equal(await f.seat(),true);await releaseDrain();for(let i=0;i<4;i++){f.world.tick();await releaseDrain();}assert.equal((await task.done).status,'fallback-completed');assert.equal(f.world.seats.seats.get('r0').genericReady,undefined);f.advance(20000);f.world.tick();f.handles[0].interrupt('用户恢复位置');f.advance(1000);f.world.tick();assert.equal(releases,0);}finally{host.close();f.world.close();}
});

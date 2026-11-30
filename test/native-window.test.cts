// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test');
const assert=require('node:assert/strict');
const Native=require('../dist/runtime/native-window.cjs');

function fixture(){
  const hooks=new Map(),posts=[];let pressed=true,begins=0,ends=0;
  const window={getNativeWindowHandle:()=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(1n);return b;},hookWindowMessage:(id,fn)=>hooks.set(id,fn),isDestroyed:()=>false};
  const api={key:()=>pressed?0x8000:0,release:()=>1,post:(...args)=>{posts.push(args);return 1;},begin:()=>{begins++;return 0;},end:()=>{ends++;return 0;}};
  return {mover:Native.create(window,{dipToScreenPoint:p=>p},[],api),hooks,posts,release:()=>{pressed=false;},timers:()=>({begins,ends})};
}

test('native drag waits for Windows commit after mouse-up and completes once',async()=>{
  const f=fixture();let finished=0;
  f.mover.begin();assert.equal(f.mover.startSystemDrag(()=>finished++),true);
  assert.equal(f.posts[0][1],0x112);assert.equal(f.posts[0][2],0xF012);
  f.hooks.get(0x231)();f.release();
  assert.equal(f.mover.leftDown(),false);
  assert.equal(f.mover.systemDragging,true,'mouse-up must not cancel the native move loop');
  assert.equal(f.mover.systemEntered,true);assert.equal(finished,0);
  f.hooks.get(0x232)();f.hooks.get(0x232)();
  await new Promise(setImmediate);
  assert.equal(finished,1);assert.equal(f.mover.systemDragging,false);
  assert.deepEqual(f.mover.systemSessions,{started:1,finished:1});
  f.mover.end();f.mover.end();assert.deepEqual(f.timers(),{begins:1,ends:1});
});

test('explicit cancellation clears pending native callback and no pressed mouse uses fallback',async()=>{
  const f=fixture();let finished=0;
  assert.equal(f.mover.startSystemDrag(()=>finished++),true);
  f.hooks.get(0x231)();f.mover.cancelSystemDrag();
  assert.equal(f.posts.at(-1)[1],0x1f);
  f.hooks.get(0x232)();await new Promise(setImmediate);
  assert.equal(finished,0);assert.equal(f.mover.systemDragging,false);
  f.release();assert.equal(f.mover.startSystemDrag(()=>finished++),false);
  const unavailable=Native.create({}, {}, [], null);
  assert.equal(unavailable.available,false);assert.equal(unavailable.startSystemDrag(()=>{}),false);
});

test('WM_MOVING constrains the proposed origin while preserving physical size at fractional DPI',()=>{
 const hooks=new Map();let written,physical={left:-1880,top:100,right:-1379,bottom:701};
 const window={getNativeWindowHandle:()=>Buffer.from([1,0,0,0]),hookWindowMessage:(id,fn)=>hooks.set(id,fn),isDestroyed:()=>false};
 const api={key:()=>0x8000,release:()=>1,post:()=>1,readMoving:()=>physical,writeMoving:(_p,r)=>written=r};
 const screen={screenToDipRect:(_w,b)=>({x:b.x/1.25,y:b.y/1.25,width:b.width/1.25,height:b.height/1.25}),dipToScreenRect:(_w,r)=>({x:Math.round(r.x*1.25),y:Math.round(r.y*1.25)})};
 const mover=Native.create(window,screen,[],api);let proposal;
 mover.startSystemDrag(()=>{},b=>{proposal=b;return {...b,x:-1500,y:80};});hooks.get(0x216)(null,Buffer.alloc(8));
 assert.equal(proposal.x,-1504);assert.deepEqual(written,{left:-1875,top:100,right:-1374,bottom:701});
 assert.equal(written.right-written.left,physical.right-physical.left);assert.equal(written.bottom-written.top,physical.bottom-physical.top);
 mover.cancelSystemDrag();written=null;hooks.get(0x216)(null,Buffer.alloc(8));assert.equal(written,null);
});
test('native cancellation is delivered separately from successful commit',async()=>{
 const f=fixture();let status;f.mover.startSystemDrag(s=>status=s);f.hooks.get(0x231)();f.hooks.get(0x1f)();f.hooks.get(0x232)();
 await new Promise(setImmediate);assert.equal(status.cancelled,true);
});

test('native movement uses the whole destination window at mixed-DPI seams',()=>{
 const displays=[
  {bounds:{x:0,y:0,width:2048,height:1152},scaleFactor:1.25},
  {bounds:{x:2048,y:145,width:1920,height:1080},scaleFactor:1}
 ];
 let bounds={x:100,y:100,width:400,height:500},position;
 const window={getNativeWindowHandle:()=>Buffer.from([1,0,0,0]),hookWindowMessage:()=>{},isDestroyed:()=>false,getBounds:()=>bounds};
 const screen={dipToScreenPoint:p=>p.x<2048?{x:p.x*1.25,y:p.y*1.25}:{x:p.x+512,y:p.y+37}};
 const api={move:(_h,_z,x,y,_w,_height,flags)=>{position={x,y,flags};return 1;}};
 const mover=Native.create(window,screen,displays,api);
 assert.equal(mover.move(1948,245),true);
 assert.deepEqual(position,{x:2460,y:282,flags:0x15},'top-left is on primary but most of the window is on secondary');
 bounds={...bounds,x:1948,y:245};
 assert.equal(mover.move(1800,245),true);
 assert.deepEqual(position,{x:2250,y:306,flags:0x15},'return trip chooses the primary transform');
 assert.equal(mover.move(1948,1300),true);
 assert.deepEqual(position,{x:2460,y:1337,flags:0x15},'off-screen padding still uses the nearest window rectangle');
});

test('native movement handles negative-origin displays and refreshed scale factors',()=>{
 const window={getNativeWindowHandle:()=>Buffer.from([1,0,0,0]),hookWindowMessage:()=>{},isDestroyed:()=>false,getBounds:()=>({x:0,y:0,width:400,height:500})};
 let scale=1.5,position;
 const screen={dipToScreenPoint:p=>p.x<0?{x:p.x*scale,y:p.y*scale}:p};
 const displays=()=>[{bounds:{x:-1600,y:-200,width:1600,height:1000},scaleFactor:scale},{bounds:{x:0,y:0,width:1920,height:1080},scaleFactor:1}];
 const mover=Native.create(window,screen,displays(),{move:(_h,_z,x,y)=>{position={x,y};return 1;}});
 assert.equal(mover.move(-300,100),true);assert.deepEqual(position,{x:-450,y:150});
 scale=1.25;mover.refresh(displays());
 assert.equal(mover.move(-300,100),true);assert.deepEqual(position,{x:-375,y:125});
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const G=require('../../dist/runtime/platform/world-geometry.cjs');
const area={x:0,y:0,width:600,height:400};
const role=(id,x,y=200,options={})=>({id,bounds:{x,y,width:160,height:180},shape:{x:30,y:20,width:100,height:100},area,movable:true,...options});
function apply(rows,result){for(const move of result.moves)Object.assign(rows.find(r=>r.id===move.id).bounds,move.bounds);}
function safe(rows){for(const a of rows){assert.ok(G.inArea(G.bodyAt(a),a.area),a.id+' within work area');for(const b of rows)if(a!==b)assert.equal(G.overlaps(G.bodyAt(a),G.bodyAt(b)),false,a.id+' / '+b.id+' do not intersect');}}
test('fast drag sweeps into a locked body without tunnelling',()=>{
  const rows=[role('a',0),role('b',200,200,{movable:false})],r=G.solveMove(rows,'a',{x:500,y:200});
  assert.equal(r.bounds.x,100);assert.equal(r.contacts[0].b,'b');assert.ok(r.contacts[0].pressure>0);apply(rows,r);safe(rows);
});
test('transparent window padding may overlap while bodies meet',()=>{
  const rows=[role('a',0),role('b',150,200,{movable:false})],r=G.solveMove(rows,'a',{x:110,y:200});apply(rows,r);assert.equal(rows[0].bounds.x,50);assert.ok(rows[0].bounds.x+160>rows[1].bounds.x);safe(rows);
});
test('horizontal push propagates to the screen edge without partial excess movement',()=>{
  const rows=[role('a',0),role('b',150),role('c',300)],r=G.solveMove(rows,'a',{x:500,y:200});apply(rows,r);
  assert.deepEqual(rows.map(r=>r.bounds.x),[270,370,470]);assert.equal(r.blocked,true);safe(rows);
});
test('leftward chain respects a negative-coordinate monitor',()=>{
  const region={x:-900,y:-200,width:600,height:500},rows=[role('a',-460,0,{area:region}),role('b',-650,0,{area:region}),role('c',-820,0,{area:region})];
  apply(rows,G.solveMove(rows,'a',{x:-1200,y:0}));assert.deepEqual(rows.map(r=>r.bounds.x),[-730,-830,-930]);safe(rows);
});
test('downward pressure stops at the upper surface and keeps upper/lower identity',()=>{
  const rows=[role('upper',100,0),role('lower',100,200)],r=G.solveMove(rows,'upper',{x:100,y:350});apply(rows,r);assert.equal(r.bounds.y,100);assert.deepEqual(r.contacts.map(c=>[c.a,c.b,c.axis,c.sign]),[['upper','lower','y',1]]);safe(rows);
});
test('upward contact does not lift the lower edge of another role',()=>{
  const rows=[role('upper',100,0),role('lower',100,200)],r=G.solveMove(rows,'lower',{x:100,y:-100});apply(rows,r);assert.equal(r.bounds.y,100);assert.equal(r.contacts[0].sign,-1);safe(rows);
});
test('a locked member blocks a branching push without moving another branch',()=>{
  const rows=[role('a',0,100,{shape:{x:30,y:20,width:100,height:200}}),role('b',150,80),role('c',160,200,{movable:false})],r=G.solveMove(rows,'a',{x:400,y:100});apply(rows,r);assert.equal(rows[2].bounds.x,160);assert.ok(rows[1].bounds.x<=160);safe(rows);
});
test('nearest placement recovers overlapping spawn and respects bottom-only mode',()=>{
  const rows=[role('a',150,280,{bottomOnly:true}),role('b',150,280)],next=G.settle(rows,'a',rows[0].bounds);assert.ok(next);rows[0].bounds=next;assert.equal(next.y,280);safe(rows);
});
test('a full screen reports insufficient space and leaves inputs unchanged',()=>{
  const rows=[role('a',0,0,{shape:{x:0,y:0,width:600,height:400}}),role('b',0,0)],copy=JSON.stringify(rows);assert.equal(G.settle(rows,'b',rows[1].bounds),null);assert.equal(JSON.stringify(rows),copy);
});
test('shape/resize settlement never uses the window exterior as collision body',()=>{
  const rows=[role('a',100,100),role('b',150,100,{shape:{x:30,y:20,width:180,height:100}})],next=G.settle(rows,'b',rows[1].bounds);assert.ok(next);rows[1].bounds=next;safe(rows);
});
test('repeated deterministic eight-body drags preserve non-intersection and bounds',()=>{
  const region={x:-400,y:-200,width:1600,height:900},rows=Array.from({length:8},(_,i)=>role('r'+i,-350+(i%4)*330,-150+Math.floor(i/4)*400,{area:region,movable:i%3!==0}));
  let seed=7291;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/2**32);
  for(let n=0;n<1600;n++){const row=rows[Math.floor(random()*rows.length)],result=G.solveMove(rows,row.id,{x:-700+random()*2300,y:-400+random()*1300});apply(rows,result);safe(rows);}
});

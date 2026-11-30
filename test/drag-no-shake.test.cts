// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Native=require('../dist/runtime/native-window.cjs');

function fixture(){
  const moves=[],posts=[],hooks=new Map();
  const bounds={x:100,y:100,width:300,height:400};
  const window={isDestroyed:()=>false,getBounds:()=>bounds,getNativeWindowHandle:()=>Buffer.from([1,0,0,0]),hookWindowMessage:(id,fn)=>hooks.set(id,fn)};
  const mover=Native.create(window,{dipToScreenRect:(_w,r)=>r},[],{
    key:()=>0x8000,release:()=>1,post:(...args)=>{posts.push(args);return 1;},
    move:(...args)=>{moves.push(args);return 1;}
  });
  const box={edgePeek:null,headSeatVisual:null,headSeatWaiter:null,maybePeek:()=>false,worldRole:null,cancelDesktopInteraction(){},pet:window,windowMover:mover,state:{settings:{lockPosition:false}},replyInteraction:new (require('../dist/runtime/reply-interaction.cjs').ReplyInteractionGuard)(),
    G:require('../dist/runtime/geometry.cjs'),hit:null,
    drag:{cursor:{x:150,y:150},bounds,visible:bounds,pose:'standing',distance:0,revision:0,
      edge:{changed:false,step:({bounds})=>({bounds,pose:null})}},
    areaFor:()=>({x:0,y:0,width:1920,height:1080}),canEdgePose:()=>true,S:{sleeping:()=>false},
    movePet:(x,y)=>mover.move(x,y),dragMotion:()=>({}),publishMotion:()=>{},
    lastSpeech:null,speechWanted:false,speechHovered:false,composerWanted:false,desktopSession:null,
    visualEffects:{clear(){}},orientation:{attend(){}},broadcast(){}
  };
  // Exercise the production function without booting Electron or loading user data.
  const source=fs.readFileSync(path.join(__dirname,'../dist/runtime/main.cjs'),'utf8');
  const start=source.indexOf('function dismissChatForDrag('),end=source.indexOf('\nfunction endDrag(',start);
  assert.ok(start>=0&&end>start);
  vm.runInNewContext(source.slice(source.indexOf('function discardLineAppearance('),source.indexOf('function speak(')),box);
  vm.runInNewContext(source.slice(start,end),box);
  return {box,moves,posts};
}

test('rapid pet dragging only positions the window, never enters the Aero Shake move loop',()=>{
  const {box,moves,posts}=fixture();
  for(let i=0;i<100;i++)box.updateDrag({x:i%2?700:200,y:250},1000+i*8);
  assert.equal(moves.length,100);
  assert.equal(posts.length,0,'must not send WM_SYSCOMMAND / SC_MOVE');
  for(const [, , , ,width,height,flags] of moves){
    assert.equal(width,0);assert.equal(height,0);assert.equal(flags,0x15,'preserve size, focus and Z order');
  }
  assert.deepEqual(moves.at(-1).slice(2,4),[650,200]);
});

test('drag proposals use the current DIP size after a display scale transition',()=>{
  const {box}=fixture();let proposal;
  box.pet.getBounds=()=>({x:100,y:100,width:450,height:600});
  box.drag.edge.step=({bounds})=>{proposal=bounds;return {bounds,pose:null};};
  box.updateDrag({x:700,y:250});
  assert.equal(proposal.width,450);assert.equal(proposal.height,600);
  assert.equal(box.drag.visible.width,434);assert.equal(box.drag.visible.height,485);
});

test('safe pet dragging retains the click threshold, position lock and duplicate suppression',()=>{
  const {box,moves,posts}=fixture();
  box.updateDrag({x:153,y:152});assert.equal(moves.length,0);
  box.state.settings.lockPosition=true;
  box.updateDrag({x:700,y:250});assert.equal(moves.length,0);
  box.state.settings.lockPosition=false;
  box.updateDrag({x:700,y:250});box.updateDrag({x:700,y:250});
  assert.equal(moves.length,1);assert.equal(posts.length,0);
});
test('another body stops downward drag before the screen-bottom sit gesture',()=>{
  const {box}=fixture();let seen;
  box.worldRole={move:()=>({bounds:{x:100,y:400},contacts:[{axis:'y'}]})};
  box.drag.edge.step=({bounds})=>{seen=bounds;return {bounds,pose:null};};
  box.updateDrag({x:150,y:1500});assert.equal(seen.y,400);assert.equal(box.drag.pose,'standing');
});
test('horizontal collision does not suppress an independent real bottom-edge gesture',()=>{
  const {box}=fixture();let seen;
  box.worldRole={move:()=>({bounds:{x:400,y:680},contacts:[{axis:'x'}]})};
  box.drag.edge.step=({bounds})=>{seen=bounds;return {bounds,pose:null};};
  box.updateDrag({x:1500,y:1500});assert.equal(seen.x,400);assert.equal(seen.y,1450);
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {configureRendering,setTopmost,recoverWindow,createRecovery}=require('../dist/runtime/desktop-visibility.cjs');
const {foregroundFullscreen}=require('../dist/runtime/native-window.cjs');

test('software rendering requires an explicit startup flag; ordinary GPU policy is preserved',()=>{
  let disabled=0;const app={disableHardwareAcceleration(){disabled++;}};
  configureRendering(app,['app']);assert.equal(disabled,0);
  configureRendering(app,['app','--software-rendering']);assert.equal(disabled,1);
});
test('fullscreen exit recovers once without repeatedly raising over an active fullscreen app',()=>{
  let full=false,recovered=0;const r=createRecovery({readFullscreen:()=>full,shouldRecover:()=>true,recover:()=>recovered++});
  assert.equal(r.poll(),false);full=true;r.poll();r.poll();assert.equal(recovered,0);
  full=false;assert.equal(r.poll(),true);r.poll();assert.equal(recovered,1);
  full=true;r.poll();full=false;r.poll();assert.equal(recovered,2);
});
test('hidden, scene-owned or quiet runtime cannot be resurrected by a fullscreen transition',()=>{
  let full=true,allowed=false,recovered=0;
  const r=createRecovery({readFullscreen:()=>full,shouldRecover:()=>allowed,recover:()=>recovered++});
  r.poll();full=false;r.poll();allowed=true;r.poll();assert.equal(recovered,0);
});
test('failed foreground reads do not manufacture a fullscreen exit',()=>{
  let state=true,recovered=0;
  const r=createRecovery({readFullscreen:()=>{if(state==='throw')throw Error('unavailable');return state;},shouldRecover:()=>true,recover:()=>recovered++});
  r.poll();state='throw';r.poll();state=false;r.poll();assert.equal(recovered,0);
});
test('disposed recovery stops reading the desktop and cannot act on late ticks',()=>{
  let reads=0;const r=createRecovery({readFullscreen:()=>{reads++;return true;},shouldRecover:()=>true,recover:()=>assert.fail('late recovery')});
  r.poll();r.dispose();r.dispose();r.poll();assert.equal(reads,1);
});
function fakeWindow(){
  const calls=[];const w={isDestroyed:()=>false,isVisible:()=>true,isMinimized:()=>false,isAlwaysOnTop:()=>true,setAlwaysOnTop:(...args)=>calls.push(['top',...args]),moveTop:()=>calls.push(['raise']),webContents:{isDestroyed:()=>false,invalidate:()=>calls.push(['invalidate']),send:channel=>calls.push(['send',channel])}};
  return {w,calls};
}
test('visible recovery raises without focus and asks the existing renderer to repaint',()=>{
  const {w,calls}=fakeWindow();assert.equal(recoverWindow(w,true),true);
  assert.deepEqual(calls,[['raise'],['top',true,process.platform==='win32'?'screen-saver':'floating'],['invalidate'],['send','pet:repaint']]);
});
test('non-topmost policy is honored without raising the role above other windows',()=>{
  const {w,calls}=fakeWindow();recoverWindow(w,false);assert.equal(calls.some(c=>c[0]==='raise'),false);assert.deepEqual(calls[0],['top',false,process.platform==='win32'?'screen-saver':'floating']);
});
test('Windows native demotion is reconciled and other platforms retain floating level',()=>{
  const {w,calls}=fakeWindow();w.isAlwaysOnTop=()=>false;setTopmost(w,true,'win32');
  assert.deepEqual(calls,[['top',false],['top',true,'screen-saver']]);calls.length=0;
  w.isAlwaysOnTop=()=>true;setTopmost(w,true,'darwin');assert.deepEqual(calls,[['top',true,'floating']]);
});
test('recovery never shows hidden, minimized or destroyed windows',()=>{
  for(const property of ['isDestroyed','isVisible','isMinimized']){
    const {w,calls}=fakeWindow();w[property]=()=>property!=='isVisible';assert.equal(recoverWindow(w,true),false);assert.deepEqual(calls,[]);
  }
});
test('native fullscreen detector distinguishes maximized work area from full display',()=>{
  let bottom=1056;const api={foreground:()=>1n,rect:(_h,r)=>{Object.assign(r,{left:0,top:0,right:1920,bottom});return 1;}};
  const screen={screenToDipRect:(_w,r)=>r},displays=[{bounds:{x:0,y:0,width:1920,height:1080}}];
  assert.equal(foregroundFullscreen(screen,displays,api),false);bottom=1080;assert.equal(foregroundFullscreen(screen,displays,api),true);
});
test('native fullscreen detector uses Electron conversion for a negative mixed-DPI display',()=>{
  const api={foreground:()=>1n,rect:(_h,r)=>{Object.assign(r,{left:-1920,top:0,right:0,bottom:1080});return 1;}};
  const screen={screenToDipRect:(_w,r)=>({x:r.x/1.5,y:0,width:r.width/1.5,height:r.height/1.5})};
  assert.equal(foregroundFullscreen(screen,[{bounds:{x:-1280,y:0,width:1280,height:720}}],api),true);
  assert.equal(foregroundFullscreen(screen,[],api),false);
});
test('native foreground API failures return unknown rather than a false exit',()=>{
  const screen={screenToDipRect:()=>assert.fail('no rect')};
  assert.equal(foregroundFullscreen(screen,[],{}),null);
  assert.equal(foregroundFullscreen(screen,[],{foreground:()=>0,rect(){}}),null);
  assert.equal(foregroundFullscreen(screen,[],{foreground:()=>1,rect:()=>0}),null);
});

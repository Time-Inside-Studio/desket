// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {configureRendering,setTopmost,recoverWindow}=require('../dist/runtime/desktop-visibility.cjs');

test('software rendering requires an explicit startup flag; ordinary GPU policy is preserved',()=>{
  let disabled=0;const app={disableHardwareAcceleration(){disabled++;}};
  configureRendering(app,['app']);assert.equal(disabled,0);
  configureRendering(app,['app','--software-rendering']);assert.equal(disabled,1);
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

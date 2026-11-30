// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict');
const {waitForWindow,ready}=require('../../dist/runtime/platform/startup-ready.cjs');
test('startup waits for both renderer bootstrap and visible unminimized native window',async()=>{
  let tick=0,reads=0;const window={isDestroyed:()=>false,isVisible:()=>tick>=2,isMinimized:()=>tick===2,webContents:{isDestroyed:()=>false,executeJavaScript:async()=>{reads++;return tick>=4;}}};
  await waitForWindow(window,'ready',{now:()=>tick,timeoutMs:8,delay:async()=>tick++});assert.equal(tick,4);assert.equal(reads,2);
});
test('hidden, stalled and closed windows never produce a successful receipt',async()=>{
  for(const kind of ['hidden','renderer','closed']){let tick=0;const window={isDestroyed:()=>kind==='closed',isVisible:()=>kind!=='hidden',isMinimized:()=>false,webContents:{isDestroyed:()=>false,executeJavaScript:async()=>kind!=='renderer'}};
    await assert.rejects(waitForWindow(window,'ready',{now:()=>tick,timeoutMs:3,delay:async()=>tick++}),{code:kind==='closed'?'update-start-window-closed':'update-start-window-timeout'});
  }
});
test('ordinary and author entries notify only after their actual renderer checks; unsupervised entries have no channel',async()=>{
  const calls=[];function win(name,visible=true){return {isDestroyed:()=>false,isVisible:()=>visible,isMinimized:()=>false,webContents:{isDestroyed:()=>false,executeJavaScript:async script=>{calls.push([name,script]);return true;}}};}
  const client={request:async action=>calls.push(action)};
  await ready(null);assert.deepEqual(calls,[]);
  await ready(client,win('platform'));assert.deepEqual(calls.map(v=>Array.isArray(v)?v[0]:v),['platform','startup-ready']);calls.length=0;
  await ready(client,win('platform',false),win('creative'));assert.deepEqual(calls.map(v=>Array.isArray(v)?v[0]:v),['platform','creative','startup-ready']);
});

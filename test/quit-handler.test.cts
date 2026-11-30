// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {quitHandler}=require('../dist/runtime/quit-handler.cjs');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(confirm=async()=>true,flush=async()=>{}){
  const calls=[];let handler;
  const event=()=>({preventDefault(){calls.push('prevent');}});
  handler=quitHandler({app:{quit(){calls.push('quit');handler(event());}},confirm,
    prepare(){calls.push('prepare');},flush,finish(){calls.push('finish');},onError(){calls.push('error');}});
  return {calls,request:()=>handler(event())};
}
test('cancelled quit leaves tray, IPC and save pipeline untouched and permits retry',async()=>{
  let approved=false;const f=fixture(async()=>approved);
  f.request();await settle();assert.deepEqual(f.calls,['prevent']);
  approved=true;f.request();await settle();assert.deepEqual(f.calls,['prevent','prevent','prepare','quit','finish']);
});
test('repeated quits share one preflight and wait for journal before tray removal',async()=>{
  let confirm,flush;const f=fixture(()=>new Promise(r=>{confirm=r;}),()=>new Promise(r=>{flush=r;}));
  f.request();f.request();await settle();assert.deepEqual(f.calls,['prevent','prevent']);
  confirm(true);await settle();assert.deepEqual(f.calls,['prevent','prevent','prepare']);
  f.request();flush();await settle();assert.deepEqual(f.calls,['prevent','prevent','prepare','prevent','quit','finish']);
});
test('journal error cannot strand the application after shutdown has begun',async()=>{
  const f=fixture(undefined,async()=>{throw Error('disk unavailable');});f.request();await settle();
  assert.deepEqual(f.calls,['prevent','prepare','error','quit','finish']);
});
test('failed preflight keeps application intact and can be retried',async()=>{
  let fail=true;const f=fixture(async()=>{if(fail)throw Error('window unavailable');return true;});
  f.request();await settle();assert.deepEqual(f.calls,['prevent','error']);
  fail=false;f.request();await settle();assert.deepEqual(f.calls,['prevent','error','prevent','prepare','quit','finish']);
});

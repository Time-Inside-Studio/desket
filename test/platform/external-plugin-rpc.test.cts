// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {ExternalPluginRPC}=require('../../dist/runtime/platform/external-plugin-rpc.cjs');
const binding={senderId:7,mainFrame:true,frameURL:'pet-plugin-p0://example.clock/index.html'};
const wire=(id,method='state.read',args={target:'opaque-role-a'})=>JSON.stringify({protocol:1,requestId:id,method,args});
function session(extra={}){return new ExternalPluginRPC({pluginId:'example.clock',senderId:7,frameURL:binding.frameURL,grants:['state.read'],targets:['opaque-role-a'],readState:async()=>({revision:0,mood:'neutral'}),...extra});}
const read=async(s,b,w)=>JSON.parse(await s.receive(b,w));
test('host-bound sender and target cannot be replaced by guest identity',async()=>{
  const s=session();assert.equal((await read(s,binding,wire('ok'))).ok,true);
  for(const b of [{...binding,senderId:8},{...binding,mainFrame:false},{...binding,frameURL:binding.frameURL+'?fake'}])assert.equal((await read(s,b,wire('wrong'))).error.code,'INVALID_SENDER');
  assert.equal((await read(s,binding,wire('scope','state.read',{target:'opaque-role-b'}))).error.code,'SCOPE_DENIED');
  assert.equal((await read(s,binding,JSON.stringify({...JSON.parse(wire('spoof')),pluginId:'example.other'}))).error.code,'INVALID_CONTRACT');
  assert.equal((await read(session({grants:[]}),binding,wire('denied'))).error.code,'PERMISSION_DENIED');
});
test('revocation aborts in-flight work and rejects its late completion',async()=>{
  let release,signal;const s=session({readState:(_,options)=>{signal=options.signal;return new Promise(r=>release=r);}});
  const pending=read(s,binding,wire('late'));await Promise.resolve();assert.equal(s.pending.size,1);s.revoke();
  assert.equal((await pending).error.code,'SESSION_REVOKED');assert.equal(signal.aborted,true);release({secret:'not delivered'});
  assert.equal((await read(s,binding,wire('new'))).error.code,'SESSION_REVOKED');assert.equal(s.pending.size,0);
});
test('timeouts, response size and exceptions return bounded redacted errors',async()=>{
  assert.equal((await read(session({timeoutMs:10,readState:()=>new Promise(()=>{})}),binding,wire('timeout'))).error.code,'TIMEOUT');
  assert.equal((await read(session({readState:()=>{throw Error('private-root-and-secret');}}),binding,wire('error'))).error.code,'HOST_ERROR');
  assert.equal((await read(session({readState:()=>({data:'x'.repeat(17000)})}),binding,wire('large'))).error.code,'LIMIT_EXCEEDED');
  assert.equal((await read(session(),binding,'x'.repeat(17000))).error.code,'LIMIT_EXCEEDED');
});
test('concurrency, duplicate IDs and sustained message floods are bounded',async()=>{
  const s=session({readState:()=>new Promise(()=>{})});const pending=Array.from({length:4},(_,i)=>read(s,binding,wire('p'+i)));
  assert.equal((await read(s,binding,wire('extra'))).error.code,'BUSY');assert.equal((await read(s,binding,wire('p0'))).error.code,'DUPLICATE_REQUEST');s.revoke();await Promise.all(pending);
  const rate=session();for(let i=0;i<32;i++)await read(rate,binding,wire('r'+i,'capabilities.get',{}));
  assert.equal((await read(rate,binding,wire('rate','capabilities.get',{}))).error.code,'RATE_LIMITED');
});

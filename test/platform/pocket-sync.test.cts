const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs');
const {createPocketSync}=require('../../dist/runtime/platform/pocket-sync.cjs');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pocket-sync-'));
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});});
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from('test-sealed:'+value),decryptString:value=>{const text=value.toString();if(!text.startsWith('test-sealed:'))throw Error('invalid test envelope');return text.slice(12);}};
  const repo=new SettingsRepository(root,{library:{view:()=>({items:[]})},safeStorage});
  const guard=(scope,writing)=>{if(writing&&repo.busy)throw Error('busy');};
  const sync=createPocketSync(repo,guard,{addresses:()=>['127.0.0.1'],local:ip=>ip==='127.0.0.1',port:0});
  t.after(async()=>{await sync.command('pocket-stop',{});});
  return {root,repo,sync};
}
async function pair(sync,state=undefined){
  if(!state){await sync.command('pocket-start',{address:'127.0.0.1'});state=await sync.command('pocket-status',{});}
  const code=state.invite.split('#')[1].split('.')[1];
  const response=await post(state,'pair',{},code);
  assert.equal(response.status,200);
  return (await response.json()).token;
}
async function post(state,route,body={},token=undefined){
  const options={method:'POST',headers:{...(token?{authorization:`Bearer ${token}`} :{}),'content-type':'application/json'},body:JSON.stringify(body),tls:{rejectUnauthorized:false}};
  return fetch(`https://${state.address}:${state.port}/desket/v1/${route}`,options);
}
const model={baseUrl:'https://api.example/v1',model:'pocket-chat',memoryModel:'pocket-chat',enabled:true};
test('discovery PIN expires after failures while QR and persistent scoped sync still work',async t=>{
  const {repo,sync}=fixture(t);
  const state=await sync.command('pocket-start',{address:'127.0.0.1'});
  assert.match(state.pin,/^\d{8}$/);
  for(let index=0;index<5;index++)assert.equal((await post(state,'pin',{},state.pin==='00000000'?'11111111':'00000000')).status,403);
  assert.equal((await post(state,'pin',{},state.pin)).status,403);
  const token=await pair(sync,state);
  assert.equal((await sync.command('pocket-status',{})).expiresAt,0);
  const info=await (await post(state,'hello',{addresses:['10.1.2.3','8.8.8.8']},token)).json();
  assert.deepEqual(info.scopes,['preferences','worldbook','model']);
  const request={scope:{kind:'model'},revision:repo.core().revision,value:model};
  assert.equal((await post(state,'apply',request,token)).status,200);
  assert.equal(repo.core().data.api.models.chat.model,model.model);
  await sync.command('pocket-options',{scopes:['preferences'],automatic:true});
  for(const route of ['read','apply','push','credentials','resources'])assert.equal((await post(state,route,request,token)).status,400);
  sync.stop();await sync.resume();
  const resumed=await sync.command('pocket-status',{});
  assert.equal(resumed.running,true);assert.deepEqual(resumed.scopes,['preferences']);
  await sync.command('pocket-stop',{});await sync.resume();assert.equal((await sync.command('pocket-status',{})).running,false);
});
test('new model key needs explicit approval on the matching endpoint and stays outside snapshots',async t=>{
  const {sync,repo}=fixture(t);
  await sync.command('pocket-options',{scopes:['model','credentials'],automatic:true});
  const state=await sync.command('pocket-start',{address:'127.0.0.1'});
  const {token}=await (await post(state,'pin',{},state.pin)).json();
  assert.equal((await post(state,'pin',{},state.pin)).status,403);
  const scope={kind:'model'};
  await post(state,'apply',{scope,revision:repo.core().revision,value:model},token);
  const apiKey='test-new-key';
  assert.equal((await post(state,'credentials',{baseUrl:'https://other.example',apiKey},token)).status,400);
  const {id}=await (await post(state,'credentials',{baseUrl:model.baseUrl,apiKey},token)).json();
  assert.ok(id);assert.equal(JSON.stringify(await sync.command('pocket-status',{})).includes(apiKey),false);
  assert.equal(repo.core().data.connections[0].keyRef,null);
  await sync.command('pocket-approve',{id});
  assert.ok(repo.core().data.connections[0].keyRef);
  assert.equal((await (await post(state,'read',{scope},token)).text()).includes(apiKey),false);
});
async function push(state,token,repo,value=model){
  const {revision}=require('../../dist/runtime/platform/pocket-data.cjs').readPocketData(repo,{kind:'model'});
  return post(state,'push',{scope:{kind:'model'},revision,value},token);
}
test('pocket sync rejects anonymous requests and consumes pairing invite once',async t=>{
  const {sync}=fixture(t);await sync.command('pocket-start',{address:'127.0.0.1'});const state=await sync.command('pocket-status',{});
  const anonymous=await post(state,'revision',{scope:{kind:'model'}});assert.equal(anonymous.status,403);
  const token=await pair(sync,state);const paired=await sync.command('pocket-status',{});assert.equal(paired.paired,true);assert.equal(paired.invite,undefined);
  const {status}=await post(paired,'pair',{},state.invite.split('#')[1].split('.')[1]);assert.equal(status,403);
  const read=await post(paired,'read',{scope:{kind:'model'}},token);assert.equal(read.status,200);assert.equal(typeof (await read.json()).revision,'string');
});
test('pending writes can be rejected or approved once',async t=>{
  const {repo,sync}=fixture(t),token=await pair(sync),state=await sync.command('pocket-status',{});
  const rejectedResponse=await push(state,token,repo);const rejectedId=(await rejectedResponse.json()).id;
  assert.equal((await sync.command('pocket-status',{})).pending.id,rejectedId);
  assert.equal((await sync.command('pocket-reject',{id:rejectedId})).message,'已拒绝本次写入');
  const rejectedState=await post(await sync.command('pocket-status',{}),'status',{id:rejectedId},token);assert.equal((await rejectedState.json()).state,'rejected');
  await assert.rejects(sync.command('pocket-reject',{id:rejectedId}),/已更新/);
  const approvedResponse=await push(await sync.command('pocket-status',{}),token,repo);const approvedId=(await approvedResponse.json()).id;
  assert.equal((await sync.command('pocket-approve',{id:approvedId})).message,'已接收手机上的变更');
  assert.equal(repo.core().data.api.models.chat.model,'pocket-chat');
  const approvedState=await post(await sync.command('pocket-status',{}),'status',{id:approvedId},token);assert.equal((await approvedState.json()).state,'applied');
  await assert.rejects(sync.command('pocket-approve',{id:approvedId}),/已更新/);
});
test('withdrawal prevents a stale approval and keeps the local service unchanged',async t=>{
  const {repo,sync}=fixture(t),token=await pair(sync),state=await sync.command('pocket-status',{});
  const {id}=await (await push(state,token,repo)).json();
  const withdrawn=await post(state,'cancel',{id},token);
  assert.equal((await withdrawn.json()).state,'rejected');
  await assert.rejects(sync.command('pocket-approve',{id}),/已更新/);
  assert.equal(repo.core().data.api,undefined);
});
test('approval rechecks the desktop revision and preserves conflicting state',async t=>{
  const {repo,sync}=fixture(t),token=await pair(sync),state=await sync.command('pocket-status',{});
  const response=await push(state,token,repo);const id=(await response.json()).id;
  repo.defaults({height:420},repo.core().revision);
  await assert.rejects(sync.command('pocket-approve',{id}),/改变/);
  assert.equal(repo.core().data.api,undefined);assert.equal((await sync.command('pocket-status',{})).pending.id,id);
  await sync.command('pocket-reject',{id});
});
test('stopping resumes paired access and forgetting requires a new pairing',async t=>{
  const {sync}=fixture(t),token=await pair(sync);
  const stopped=await sync.command('pocket-stop',{});assert.equal(stopped.running,false);assert.equal(stopped.paired,true);
  await sync.command('pocket-start',{address:'127.0.0.1'});const resumed=await sync.command('pocket-status',{});assert.equal(resumed.invite,undefined);
  const read=await post(resumed,'read',{scope:{kind:'model'}},token);assert.equal(read.status,200);
  const forgotten=await sync.command('pocket-forget',{});assert.equal(forgotten.paired,false);assert.equal(forgotten.running,false);
  await sync.command('pocket-start',{address:'127.0.0.1'});const unpaired=await sync.command('pocket-status',{});assert.ok(unpaired.invite);
  const old=await post(unpaired,'read',{scope:{kind:'model'}},token);assert.equal(old.status,403);
});

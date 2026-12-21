const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs');
const {createPocketSync}=require('../../dist/runtime/platform/pocket-sync.cjs');
const {addresses,lan,local,tailscale,formatEndpoint}=require('../../dist/runtime/platform/pocket-discovery.cjs');
test('only Tailscale adapters expose tailnet endpoints and IPv6 addresses are classified properly',()=>{
  const ipv4=address=>({address,family:'IPv4',internal:false});
  const ipv6=address=>({address,family:'IPv6',internal:false});
  const interfaces={
    Ethernet:[ipv4('192.168.0.2'),ipv4('100.64.1.4'),ipv6('fd12:3456:789a::2'),ipv6('240e:3b0::1234'),ipv6('fe80::1%eth0')],
    Tailscale:[ipv4('100.64.1.5')],tailscale0:[ipv4('100.127.255.1')],
    utun3:[ipv6('fd7a:115c:a1e0::1234'),ipv4('100.110.1.3')],
    tun0:[ipv4('100.89.1.9')],
  };
  assert.deepEqual(addresses(interfaces),['192.168.0.2','100.64.1.5','100.127.255.1','100.110.1.3','fd12:3456:789a::2','240e:3b0::1234','fd7a:115c:a1e0::1234']);
  for(const ip of ['100.63.1.1','100.128.0.1','100.100.0.7','100.100.100.100','100.115.92.4','100.115.93.2','100.64.1.999','100.064.1.2'])assert.equal(tailscale(ip),false);
  assert.equal(tailscale('fd7a:115c:a1e0::1234'),true);
  assert.equal(lan('100.64.1.5'),false);
  assert.equal(lan('fd12:3456:789a::2'),true);
  assert.equal(lan('fd7a:115c:a1e0::1234'),false);
  assert.equal(local('100.127.1.3','100.64.1.5'),true);
  assert.equal(local('fd7a:115c:a1e0::9','fd7a:115c:a1e0::1'),true);
  assert.equal(local('100.127.1.3','192.168.0.2'),false);
  assert.equal(local('192.168.0.3','100.64.1.5'),false);
  assert.equal(local('10.1.2.3','192.168.0.2'),true);
  assert.equal(local('240e:3b0::99','240e:3b0::1234'),true);
});
function fixture(t,interfaces=['127.0.0.1']){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pocket-sync-'));
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});});
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from('test-sealed:'+value),decryptString:value=>{const text=value.toString();if(!text.startsWith('test-sealed:'))throw Error('invalid test envelope');return text.slice(12);}};
  const repo=new SettingsRepository(root,{library:{view:()=>({items:[]})},safeStorage});
  const guard=(scope,writing)=>{if(writing&&repo.busy)throw Error('busy');};
  const sync=createPocketSync(repo,guard,{addresses:()=>[...interfaces],local:ip=>ip==='::1'||ip.startsWith('127.0.0.'),port:0});
  t.after(async()=>{await sync.command('pocket-stop',{});});
  return {root,repo,sync};
}
async function pair(sync,state=undefined,confirm=true){
  if(!state){await sync.command('pocket-start',{address:'127.0.0.1'});state=await sync.command('pocket-status',{});}
  const code=state.invite.split('#')[1].split('.')[1];
  const response=await post(state,'pair',{},code);
  assert.equal(response.status,200);
  if(confirm) await sync.command('pocket-options',{scopes:state.scopes,automatic:state.automatic});
  return (await response.json()).token;
}
async function post(state,route,body={},token=undefined){
  const options={method:'POST',headers:{...(token?{authorization:`Bearer ${token}`} :{}),'content-type':'application/json'},body:JSON.stringify(body),tls:{rejectUnauthorized:false}};
  return fetch(`https://${formatEndpoint(state.address,state.port)}/desket/v1/${route}`,options);
}
test('Keychain access is checked before inviting and can be retried without losing a pairing',async t=>{
  const {root,repo,sync}=fixture(t);
  const denied=Object.assign(Error('钥匙串（-25293）'),{code:'ERR_DESKET_KEYCHAIN'});
  const file=path.join(root,'pocket-pairing.json');
  repo.safe.prepareEncryption=()=>{throw denied;};
  await assert.rejects(sync.command('pocket-start',{}),/-25293/);
  const blocked=await sync.command('pocket-status',{});
  assert.equal(blocked.running,false);
  assert.equal(blocked.invite,undefined);
  assert.equal(fs.existsSync(file),false);
  delete repo.safe.prepareEncryption;
  const token=await pair(sync);
  sync.stop();
  const original=fs.readFileSync(file);
  const restarted=createPocketSync(repo,()=>{},{addresses:()=>['127.0.0.1'],local:()=>true,port:0});
  t.after(()=>restarted.stop());
  const decrypt=repo.safe.decryptString;
  repo.safe.decryptString=()=>{throw denied;};
  await assert.rejects(restarted.command('pocket-status',{}),/-25293/);
  assert.deepEqual(fs.readFileSync(file),original);
  repo.safe.decryptString=decrypt;
  const state=await restarted.command('pocket-start',{});
  assert.equal((await post(state,'hello',{},token)).status,200);
  await restarted.command('pocket-forget',{id:state.selected});
  assert.ok(await pair(restarted));
});
test('legacy pairing keeps the same certificate, grants and token through migration and restart',async t=>{
  const {root,repo,sync}=fixture(t);
  const token=await pair(sync);
  const original=await sync.command('pocket-options',{scopes:['model'],automatic:true});
  await sync.command('pocket-stop',{});
  const file=path.join(root,'pocket-pairing.json');
  const {sealed}=JSON.parse(fs.readFileSync(file,'utf8'));
  const {cert,key,peers}=JSON.parse(repo.safe.decryptString(Buffer.from(sealed,'base64')));
  const legacy={cert,key,deviceHash:peers[0].deviceHash};
  fs.writeFileSync(file,JSON.stringify({sealed:repo.safe.encryptString(JSON.stringify(legacy)).toString('base64')}));
  for(let i=0;i<2;i++){
    const restarted=createPocketSync(repo,()=>{},{addresses:()=>['127.0.0.1'],local:ip=>ip==='127.0.0.1',port:0});
    try {
      const state=await restarted.command('pocket-start',{address:'127.0.0.1'});
      assert.equal(state.fingerprint,original.fingerprint);
      assert.equal(state.peers.length,1);
      const hello=await (await post(state,'hello',{},token)).json();
      assert.deepEqual(hello.scopes,['model']);
      assert.equal(hello.automatic,true);
      await restarted.command('pocket-options',{scopes:['model'],automatic:true});
    } finally { restarted.stop(); }
  }
});
test('group members inherit one policy with independent approvals and revocation',async t=>{
  const {sync,repo}=fixture(t);
  const first=await pair(sync);
  const state=await sync.command('pocket-status',{});
  const second=await pair(sync,await sync.command('pocket-invite',{}),false);
  const selected=await sync.command('pocket-status',{});
  assert.equal(selected.peers.length,2);
  assert.equal(selected.group,true);
  assert.equal((await post(state,'hello',{},first)).status,200);
  const hello=async token=>(await post(state,'hello',{},token)).json();
  assert.deepEqual((await hello(second)).scopes,state.scopes);
  assert.equal((await hello(second)).otherMembers,1);
  await sync.command('pocket-options',{scopes:['model'],automatic:true});
  await sync.command('pocket-select',{id:state.selected,group:true});
  assert.deepEqual((await hello(first)).scopes,['model']);
  assert.deepEqual((await hello(second)).scopes,['model']);
  const {cursor}=await hello(first);
  const body={scope:{kind:'model'},revision:repo.core().revision,value:model};
  const a=await (await post(state,'push',body,first)).json();
  assert.equal((await (await post(state,'status',{id:a.id},second)).json()).state,'unknown');
  assert.equal((await (await post(state,'apply',body,second)).json()).state,'applied');
  assert.notEqual((await hello(first)).cursor,cursor);
  await sync.command('pocket-reject',{id:a.id});
  await sync.command('pocket-forget',{id:state.selected});
  assert.equal((await post(state,'hello',{},first)).status,403);
  assert.deepEqual((await hello(second)).scopes,['model']);
});
test('two desktops pair by pinned invitation and synchronize changes in both directions',async t=>{
  const a=fixture(t), b=fixture(t);
  const source=await a.sync.command('pocket-start',{address:'127.0.0.1'});
  const invite=source.invite;
  const bad=invite.replace(source.fingerprint,'a'.repeat(43));
  await assert.rejects(b.sync.command('pocket-connect',{invite:bad}),/证书/);
  const paired=await b.sync.command('pocket-connect',{invite});
  assert.ok(paired.outbound && !paired.needsReview && paired.group);
  assert.ok(!JSON.stringify(paired).includes(invite.split('#')[1].split('.')[1]));
  const options={scopes:['model'],automatic:true};
  await a.sync.command('pocket-options',options);
  const write=(repo,value)=>require('../../dist/runtime/platform/pocket-data.cjs').preparePocketWrite(repo,{kind:'model'},value,repo.core().revision).apply();
  write(a.repo,model);
  await b.sync.command('pocket-options',options);
  async function waitFor(repo,name){
    for(let i=0;i<80;i++){
      if(repo.core().data.api?.models.chat.model===name)return;
      await new Promise(resolve=>setTimeout(resolve,40));
    }
    assert.fail((await b.sync.command('pocket-status',{})).message);
  }
  await waitFor(b.repo,model.model);
  write(b.repo,{...model,model:'from-second'});
  b.sync.changed('model');
  await waitFor(a.repo,'from-second');
  write(a.repo,{...model,model:'from-first'});
  a.sync.changed('model');
  await waitFor(b.repo,'from-first');

  const third=fixture(t);
  const invitation=await a.sync.command('pocket-invite',{});
  await third.sync.command('pocket-connect',{invite:invitation.invite});
  assert.deepEqual((await a.sync.command('pocket-status',{})).scopes,options.scopes);
  await waitFor(third.repo,'from-first');
  write(third.repo,{...model,model:'from-third'});
  third.sync.changed('model');
  await waitFor(b.repo,'from-third');
});

test('desktop pairing code confirms a pinned nearby endpoint',async t=>{
  const {sync}=fixture(t);
  const state=await sync.command('pocket-start',{address:'127.0.0.1'});
  const address=state.invite.split('#')[0]+'#'+state.fingerprint;
  const desktop=require('../../dist/runtime/platform/pocket-client.cjs');
  const remote=await desktop.connect(address,[],true,state.pin);
  const hello=await desktop.client(remote).post('hello');
  assert.equal(hello.needsReview,true);
  await assert.rejects(desktop.connect(address,[],true,state.pin));
});
const model={baseUrl:'https://api.example/v1',model:'pocket-chat',memoryModel:'pocket-chat',enabled:true};
test('paired message exchange respects scope settings, checks revisions and preserves both histories',async t=>{
  const {root,repo,sync}=fixture(t),token=await pair(sync),state=await sync.command('pocket-status',{});
  await sync.command('pocket-options',{scopes:['model'],automatic:true});
  const scope={kind:'messages',characterId:'test.role',version:'1.0.0'};
  const request=async body=>(await post(state,'messages',{scope,...body},token)).json();
  assert.match((await request({op:'care'})).error,/开启对话/);
  assert.match((await request({op:'index'})).error,/开启对话/);
  await sync.command('pocket-options',{scopes:['messages'],automatic:true});
  assert.match((await request({op:'index'})).error,/相同版本/);
  repo.library={view:()=>({items:[scope]}),resolve:()=>({manifest:{name:'角色'}})};
  assert.deepEqual(await request({op:'care'}),{handled:false});
  const remove=repo.registerLive('active',{...scope,handlesCare:()=>true});
  assert.deepEqual(await request({op:'care'}),{handled:true});
  remove();
  const {ProfileDatabase}=require('../../dist/runtime/platform/profile-database.cjs');
  const {SessionStore}=require('../../dist/runtime/session-store.cjs');
  repo.database=new ProfileDatabase(path.join(root,'chat.db'));
  try{
    const store=new SessionStore(repo.database,{...repo.profiles.ensurePrimary(scope.characterId).profile,name:'角色'});
    const turn=(prefix,channel)=>['user','assistant'].map((role,index)=>({role,id:prefix+index,text:prefix+role,time:100+index,channel,presentation:'private'}));
    store.append('default',turn('secret','qq'));
    store.append('default',turn('local','desktop'));
    const active=store.create({title:'留在当前会话'});
    const info={id:'default',title:'手机',createdAt:100,memoryPolicy:'timeline'};
    const revision=(await request({op:'index'})).sessions.find(row=>row.id==='default').revision;
    const incoming={op:'append',id:'default',info,revision,rows:turn('mobile','pocket')};
    const refreshed = [];
    const stop = repo.registerLive('active', { ...scope, checkChatWrite() {}, refreshChat(id, rows) {
      refreshed.push([id, ...rows.map(row => row.id)]);
    } });
    const turnId='mobile-reservation-0001';
    const reserve={op:'reserve',id:'default',revision,turnId};
    assert.equal((await request(reserve)).turnId,turnId);
    assert.throws(()=>sync.checkTurn(scope.characterId,scope.version,'default'),/正在回复/);
    sync.checkTurn(scope.characterId,scope.version,active.id);
    assert.match((await request({...reserve,turnId:'competing-reservation'})).error,/正在回复/);
    assert.match((await request(incoming)).error,/正在回复/);
    const result=await request({...incoming,turnId});
    sync.checkTurn(scope.characterId,scope.version,'default');
    assert.match((await request({...incoming,turnId})).error,/过期/);
    assert.equal(result.added,2,JSON.stringify(result));
    assert.match((await request(incoming)).error,/刚刚更新/);
    incoming.revision=result.revision;
    assert.equal((await request(incoming)).added,0);
    stop();
    assert.deepEqual(refreshed, [['default', 'mobile0', 'mobile1']]);
    const {Journal}=require('../../dist/runtime/journal.cjs');
    const journal=new Journal(path.join(repo.profiles.findPrimary(scope.characterId).dataRoot,'journal'));
    assert.deepEqual((await journal.list({kind:'chat'})).items.map(row=>row.id),['mobile1','mobile0']);
    const read=await request({op:'read',id:'default',revision:result.revision,known:['mobile0','mobile1']});
    assert.deepEqual(read.ids,['local0','local1','mobile0','mobile1']);
    assert.equal(read.rows.length,2);
    assert.doesNotMatch(JSON.stringify(read),/secret|private/);
    assert.equal(store.readMessages('default').length,6);
    assert.equal(store.historyForContext('default').at(-1).content,'mobileassistant');
    incoming.rows[1].text='changed';
    assert.match((await request(incoming)).error,/内容不同/);
    assert.equal(store.readMessages('default').at(-1).text,'mobileassistant');
    const created=await request({...incoming,id:'fresh',info:{...info,id:'fresh'},revision:'',rows:turn('new','pocket')});
    assert.equal(created.added,2);
    assert.equal(store.active().id,active.id);
    const long=Array.from({length:251},(_,index)=>turn(`long-${index}-`,'desktop')).flat();
    store.append(active.id,long.map(row=>({...row,text:'测'.repeat(1900)})));
    const pageRequest={op:'read',id:active.id,known:[],revision:(await request({op:'index'})).sessions.find(row=>row.id===active.id).revision};
    const first=await request(pageRequest);
    assert.ok(first.next>0 && first.next<500);
    const second=await request({...pageRequest,offset:first.next});
    const third=await request({...pageRequest,offset:second.next});
    assert.equal(third.next,null);
    assert.deepEqual([...first.rows,...second.rows,...third.rows].map(row=>row.id),long.slice(-500).map(row=>row.id));
    assert.equal(store.readMessages(active.id,{limit:0}).length,502);
    await sync.command('pocket-options',{scopes:[],automatic:true});
    assert.match((await request({op:'index'})).error,/开启对话/);
  }finally{repo.database.close();}
});
test('paired change notifications wake on edits, catch up after reconnect and omit unchanged data',async t=>{
  const {sync,repo}=fixture(t),token=await pair(sync),state=await sync.command('pocket-status',{});
  await sync.command('pocket-options',{scopes:['model'],automatic:true});
  const {cursor}=await (await post(state,'hello',{},token)).json();
  assert.ok(cursor);
  assert.equal((await post(state,'changes',{cursor})).status,403);
  const scope={kind:'model'};
  const {revision}=await (await post(state,'read',{scope},token)).json();
  assert.deepEqual(await (await post(state,'read',{scope,knownRevision:revision},token)).json(),{revision,unchanged:true});
  const watching=post(state,'changes',{cursor},token);
  await new Promise(resolve=>setTimeout(resolve,30));
  sync.changed('characters');
  assert.equal((await (await post(state,'hello',{},token)).json()).cursor,cursor);
  await post(state,'apply',{scope,revision:repo.core().revision,value:model},token);
  sync.changed('model');
  const update=await (await watching).json();
  assert.notEqual(update.cursor,cursor);
  assert.deepEqual(Object.keys(update),['cursor']);
  assert.deepEqual(await (await post(state,'changes',{cursor,scoped:true},token)).json(),{...update,kind:'model'});
  sync.changed('model');
  const missed=await (await post(state,'changes',{cursor,scoped:true},token)).json();
  assert.deepEqual(Object.keys(missed),['cursor']);
  assert.deepEqual(await (await post(state,'changes',{cursor},token)).json(),missed);
  assert.deepEqual((await (await post(state,'read',{scope,knownRevision:revision},token)).json()).value,model);
  await sync.command('pocket-options',{scopes:['worldbook'],automatic:true});
  assert.notEqual((await (await post(state,'changes',update,token)).json()).cursor,update.cursor);
  assert.equal((await post(state,'read',{scope,knownRevision:revision},token)).status,400);
});
test('adding and removing a second interface preserves the invitation and pending sync', async t=>{
  const interfaces=['127.0.0.1'];
  const {sync,repo}=fixture(t,interfaces);
  const state=await sync.command('pocket-start',{address:interfaces[0]});
  interfaces.push('::1');
  await sync.resume();
  const updated=await sync.command('pocket-status',{});
  assert.equal(updated.invite.split('#')[1],state.invite.split('#')[1]);
  assert.deepEqual(updated.invite.split('#')[0].split(','),updated.endpoints);
  assert.deepEqual(updated.addresses,interfaces);
  const token=await pair(sync,state);
  const {id}=await (await push(state,token,repo)).json();
  interfaces.shift();
  await sync.resume();
  const migrated=await sync.command('pocket-status',{});
  assert.equal(migrated.address,interfaces[0]);
  assert.equal(migrated.fingerprint,state.fingerprint);
  assert.equal((await (await post(migrated,'status',{id},token)).json()).state,'pending');
  assert.deepEqual((await (await post(migrated,'hello',{},token)).json()).addresses,[formatEndpoint(migrated.address,migrated.port)]);
});
test('discovery PIN expires after failures while QR and persistent scoped sync still work',async t=>{
  const {root,repo,sync}=fixture(t);
  const state=await sync.command('pocket-start',{address:'127.0.0.1'});
  assert.match(state.pin,/^\d{8}$/);
  for(let index=0;index<5;index++)assert.equal((await post(state,'pin',{},state.pin==='00000000'?'11111111':'00000000')).status,403);
  assert.equal((await post(state,'pin',{},state.pin)).status,403);
  const token=await pair(sync,state);
  assert.equal((await sync.command('pocket-status',{})).expiresAt,0);
  const info=await (await post(state,'hello',{addresses:['10.1.2.3','8.8.8.8','100.81.2.3','100.100.100.100','fd7a:115c:a1e0::7','240e:3b0::8','fe80::1']},token)).json();
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root,'pocket-options.json'),'utf8')).phoneAddresses,['10.1.2.3','100.81.2.3','fd7a:115c:a1e0::7','240e:3b0::8']);
  assert.deepEqual(info.scopes,state.scopes);
  assert.equal(info.scopes.length,13);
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
  await sync.command('pocket-options',{scopes:['model','credentials'],automatic:true});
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
  const token=await pair(sync,state,false);const paired=await sync.command('pocket-status',{});assert.equal(paired.paired,true);assert.equal(paired.invite,undefined);
  assert.equal(state.pairingPhase,'waiting');
  assert.equal(paired.pairingPhase,'connecting');
  assert.equal((await post(state,'hello',{},'z'.repeat(43))).status,403);
  assert.equal((await sync.command('pocket-status',{})).pairingPhase,'connecting');
  assert.equal((await post(state,'hello',{},token)).status,200);
  assert.equal((await sync.command('pocket-status',{})).pairingPhase,'connected');
  const hello=await (await post(state,'hello',{},token)).json();
  assert.deepEqual(hello.scopes,state.scopes);
  assert.equal(hello.automatic,true);
  assert.equal(hello.needsReview,false);
  await sync.command('pocket-options',{scopes:['model'],automatic:true});
  const ready=await (await post(state,'hello',{},token)).json();
  assert.deepEqual(ready.scopes,['model']);
  assert.notEqual(hello.cursor,ready.cursor);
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

test('a dismissed QR cannot be reused and group options survive removing the final member',async t=>{
  const {sync}=fixture(t);
  const opts={scopes:['messages','groups'],automatic:false};
  await sync.command('pocket-options',opts);
  const old=await sync.command('pocket-invite',{});
  assert.equal(old.pin,undefined);
  await sync.command('pocket-cancel-invite',{invite:old.invite});
  const fresh=await sync.command('pocket-invite',{});
  assert.equal((await post(fresh,'pair',{},old.invite.split('.').at(-1))).status,403);
  const token=await pair(sync,fresh,false);
  const hello=await (await post(fresh,'hello',{},token)).json();
  assert.deepEqual(new Set(hello.scopes),new Set(opts.scopes));
  assert.equal(hello.automatic,false);
  const state=await sync.command('pocket-forget',{});
  assert.deepEqual(new Set(state.scopes),new Set(opts.scopes));
  assert.equal(state.automatic,false);
});

test('different grants in a legacy group require one review and never expand on restart',async t=>{
  const {root,repo,sync}=fixture(t);
  const first=await pair(sync);
  const second=await pair(sync,await sync.command('pocket-invite',{}),false);
  sync.stop();
  const file=path.join(root,'pocket-pairing.json');
  const {sealed}=JSON.parse(fs.readFileSync(file,'utf8'));
  const legacy=JSON.parse(repo.safe.decryptString(Buffer.from(sealed,'base64')));
  legacy.group=false;
  legacy.peers[0].scopes=['model','messages'];
  legacy.peers[1].scopes=['model','care'];
  legacy.peers[1].automatic=false;
  fs.writeFileSync(file,JSON.stringify({sealed:repo.safe.encryptString(JSON.stringify(legacy)).toString('base64')}));
  for(const review of [true,false]){
    const restarted=createPocketSync(repo,()=>{},{addresses:()=>['127.0.0.1'],local:()=>true,port:0});
    try {
      const state=await restarted.command('pocket-start',{});
      assert.equal(state.needsReview,review);
      assert.equal(state.automatic,false);
      assert.deepEqual(state.scopes,['model']);
      for(const token of [first,second]){
        const hello=await (await post(state,'hello',{},token)).json();
        assert.deepEqual(hello.scopes,review?[]:['model']);
      }
      if(review)await restarted.command('pocket-options',{scopes:state.scopes,automatic:false});
    } finally {restarted.stop();}
  }
});

test('three-way auto-merge resolves concurrent edits, preserves edits over deletes, and converges deterministically', () => {
  const {mergeSnapshot, fieldHashes} = require('../../dist/runtime/platform/pocket-client.cjs');
  const base = {address:'a', notes:'n'};
  assert.deepEqual(mergeSnapshot('preferences', {...base,address:'b'}, {...base,notes:'x'}, fieldHashes(base)), {address:'b',notes:'x'});
  assert.deepEqual(mergeSnapshot('preferences', {...base,address:'b'}, {...base,address:'c'}, fieldHashes(base), false, 100, 200), {address:'c',notes:'n'});
  assert.deepEqual(mergeSnapshot('preferences', {...base,address:'b'}, {...base,address:'c'}, fieldHashes(base), false, 300, 200), {address:'b',notes:'n'});
  const a={id:'a'}, b={id:'b'}, c={id:'c'};
  assert.deepEqual(mergeSnapshot('events',{rows:[b]},{rows:[a,c]},fieldHashes({rows:[a]})), {rows:[b,c]});
  assert.deepEqual(mergeSnapshot('events',{rows:[]},{rows:[{...a,name:'x'}]},fieldHashes({rows:[a]})), {rows:[{...a,name:'x'}]});
  assert.deepEqual(mergeSnapshot('care',{at:20},{at:10}),{at:20});
  assert.deepEqual(mergeSnapshot('care',{at:Date.now()+600000},{at:10}),{at:10});
  assert.deepEqual(
    mergeSnapshot('model',{baseUrl:'https://a.test',model:'m1',memoryModel:'',enabled:true},{baseUrl:'https://b.test',model:'m2',memoryModel:'',enabled:true},{},false,100,200),
    {baseUrl:'https://b.test',model:'m2',memoryModel:'',enabled:true},
  );
});

test('group members authenticate and sync while the original inviter is offline', async t => {
  const a=fixture(t), b=fixture(t), c=fixture(t);
  const status = node => node.sync.command('pocket-status',{});
  const wait = async check => {
    for (let i=0;i<100;i++) {
      if (await check()) return;
      await new Promise(resolve=>setTimeout(resolve,50));
    }
    assert.fail([await status(b), await status(c)].map(x=>x.message+' '+x.peers.length).join(' / '));
  };
  const write=(repo,value)=>require('../../dist/runtime/platform/pocket-data.cjs').preparePocketWrite(repo,{kind:'model'},value,repo.core().revision).apply();
  write(a.repo,model);
  for(const node of [a,b,c]) await node.sync.command('pocket-options',{scopes:['model'],automatic:true});
  for (const node of [b,c]) {
    const {invite}=await a.sync.command('pocket-invite',{});
    await node.sync.command('pocket-connect',{invite});
  }
  await wait(async()=> (await status(b)).peers.length===2 && (await status(c)).peers.length===2);
  assert.equal((await status(a)).groupId,(await status(c)).groupId);
  await wait(()=>[b,c].every(node=>node.repo.core().data.api?.models.chat.model===model.model));
  await new Promise(resolve=>setTimeout(resolve,400));
  await a.sync.command('pocket-stop',{});
  write(b.repo,{...model,model:'no-hub'});
  b.sync.changed('model');
  await wait(()=>c.repo.core().data.api?.models.chat.model==='no-hub');
  write(c.repo,{...model,model:'back'});
  c.sync.changed('model');
  await wait(()=>b.repo.core().data.api?.models.chat.model==='back');
});

test('group handshake rejects unknown members, wrong signer, replay and revoked certificates', async t => {
  const {createGroup, alias}=require('../../dist/runtime/platform/pocket-group.cjs');
  const group=createGroup(true);
  async function identity() {
    const {sync,repo,root}=fixture(t);
    await pair(sync);
    const {fingerprint}=await sync.command('pocket-status',{});
    const {sealed}=JSON.parse(fs.readFileSync(path.join(root,'pocket-pairing.json'),'utf8'));
    return {pin:fingerprint, data:JSON.parse(repo.safe.decryptString(Buffer.from(sealed,'base64')))};
  }
  const a=await identity(), b=await identity(), x=await identity();
  const roster={id:a.pin,peers:[{pin:b.pin,endpoints:[]}],removed:[]};
  b.data.mesh=x.data.mesh=roster;
  const challenge=()=>group.answer(roster,a.pin,b.pin,'challenge',{}).nonce;
  const verify=packet=>group.answer(roster,a.pin,b.pin,'member',packet);
  assert.throws(()=>group.answer(roster,a.pin,x.pin,'challenge',{}));
  assert.throws(()=>verify(group.response(x.data,b.pin,a.pin,challenge())));
  assert.throws(()=>verify(group.response(b.data,b.pin,x.pin,challenge())));
  const signed=group.response(b.data,b.pin,a.pin,challenge());
  assert.equal(verify(signed),null);
  assert.throws(()=>verify(signed));
  const revoked=group.response(b.data,b.pin,a.pin,challenge());
  roster.removed.push(b.pin);
  assert.throws(()=>verify(revoked));
  const name=alias(b.pin);
  assert.equal(alias(b.pin,name.split('-')[1]),name);
  assert.notEqual(alias(x.pin,name.split('-')[1]),name);
  assert.notEqual(alias(b.pin),name);
});

test('removing a member propagates to other group members and cannot be undone by a stale roster', async t => {
  const a=fixture(t), b=fixture(t), c=fixture(t);
  const status = node => node.sync.command('pocket-status',{});
  for (const node of [b,c]) {
    const {invite}=await a.sync.command('pocket-invite',{});
    await node.sync.command('pocket-connect',{invite});
  }
  for(let i=0;i<100 && (await status(b)).peers.length!==2;i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal((await status(b)).peers.length,2);
  await a.sync.command('pocket-forget',{id:(await status(a)).selected});
  for(let i=0;i<100 && (await status(b)).peers.length!==1;i++) await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal((await status(b)).peers.length,1);
  await new Promise(resolve=>setTimeout(resolve,400));
  assert.equal((await status(b)).peers.length,1);
  assert.equal((await status(a)).peers.length,1);
});

test('previously connected members converge on a single group, ungrouped devices adopt scanner group, and distinct groups cannot merge', () => {
  const {createGroup}=require('../../dist/runtime/platform/pocket-group.cjs');
  const mesh=createGroup(true);
  const a='a'.repeat(43), b='b'.repeat(43), c='c'.repeat(43), d='d'.repeat(43);
  const left={mesh:{id:b,peers:[],removed:[]}}, right={mesh:{id:a,peers:[],removed:[]}};
  const packet=mesh.packet(right,c,['127.0.0.1:39761']);
  assert.throws(()=>mesh.accept(left,d,packet,c));
  assert.equal(left.mesh.id,b);
  assert.equal(mesh.accept(left,d,packet,c,true),true);
  assert.equal(left.mesh.id,a);
  mesh.accept(right,c,mesh.packet(left,d,[]),d,true);
  assert.equal(left.mesh.id,right.mesh.id);
  // Ungrouped exhibitor adopts an already-grouped scanner's group ID during pairing.
  const fresh: { mesh?: { id: string; peers: unknown[]; removed: string[] } } = {};
  assert.equal(mesh.accept(fresh, d, packet, c, false, true), true);
  assert.equal(fresh.mesh?.id, a);
});

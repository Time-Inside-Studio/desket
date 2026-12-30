const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository}=require('../../dist/runtime/platform/settings-repository.cjs');
const {readPocketData,preparePocketWrite}=require('../../dist/runtime/platform/pocket-data.cjs');
const {CharacterLibrary}=require('../../dist/runtime/character-library.cjs');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'pocket-data-'));
  t.after(()=>{repo.database?.close();assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));fs.rmSync(root,{recursive:true,force:true});});
  const pack=new CharacterLibrary(root,{builtinRoot:path.resolve(__dirname,'../../docs/package-examples/character/payload')}).builtin;
  const library={view:()=>({items:['test.alpha','test.beta'].map(characterId=>({characterId,version:'bundled',name:characterId}))}),resolve(id){const selected=Object.create(pack);selected.manifest={...pack.manifest,characterId:id,name:id,runtime:{adapter:'layered-v1'}};return selected;}};
  const repo=new SettingsRepository(root,{library,safeStorage:{isEncryptionAvailable:()=>false}});
  return {root,repo,library};
}
const model={baseUrl:'https://api.example/v1',model:'alpha-chat',memoryModel:'alpha-chat',enabled:true};
test('empty model setup accepts phone push and writes a credential-free service',t=>{
  const {repo}=fixture(t),read=readPocketData(repo,{kind:'model'}),prepared=preparePocketWrite(repo,{kind:'model'},model,read.revision);
  assert.match(prepared.summary,/未配置/);prepared.apply();
  const config=repo.core().data;assert.equal(config.api.models.chat.model,'alpha-chat');assert.equal(config.api.models.memory.mode,'inherit');assert.equal(config.connections.length,1);assert.equal(config.connections[0].keyRef,null);
});
test('model sync preserves unrelated API uses and old connections',t=>{
  const {repo}=fixture(t),initial=readPocketData(repo,{kind:'model'}),write=preparePocketWrite(repo,{kind:'model'},model,initial.revision);write.apply();
  const next={...model,baseUrl:'https://other.example/v1',model:'beta-chat',memoryModel:'beta-memory'};
  const data=repo.core().data,oldConnection=data.connections[0],models=structuredClone(data.api.models);models.presentation.prompt='retained prompt';repo.saveApi({revision:repo.core().revision,candidateId:'new',models});
  const valid=readPocketData(repo,{kind:'model'}),apply=preparePocketWrite(repo,{kind:'model'},next,valid.revision);apply.apply();
  assert.equal(repo.core().data.connections.some(row=>row.id===oldConnection.id),true);assert.equal(repo.core().data.api.models.presentation.prompt,'retained prompt');
  assert.equal(repo.core().data.api.models.memory.mode,'custom');assert.equal(repo.core().data.api.models.memory.model,'beta-memory');
});
test('native protocols survive mobile import, desktop resolution and export', t => {
  const {repo} = fixture(t), scope = {kind:'model'};
  for (const protocol of ['responses','messages','interactions']) {
    const value = {...model,activeProviderId:'main',providers:[{...model,id:'main',name:'Demo',protocol}]};
    preparePocketWrite(repo,scope,value,readPocketData(repo,scope).revision).apply();
    assert.equal(repo.resolveApi('chat').provider,protocol);
    assert.equal(repo.resolveApi('memory').provider,protocol);
    assert.deepEqual(readPocketData(repo,scope).value,value);
  }
});
test('sync retains effort for an unchanged model and drops it on a protocol change',t=>{
  const {repo}=fixture(t),scope={kind:'model'};
  const write=protocol=>preparePocketWrite(repo,scope,{
    ...model,activeProviderId:'main',providers:[{...model,id:'main',name:'Demo',protocol}],
  },readPocketData(repo,scope).revision).apply();
  write('responses');
  const {revision,models}=repo.apiView();
  models.chat.reasoningEffort='low';
  repo.saveApi({revision,models});
  write('responses');
  assert.equal(repo.resolveApi('chat').reasoningEffort,'low');
  write('messages');
  assert.equal(repo.resolveApi('chat').reasoningEffort,undefined);
});
test('model sync supports disabled memory model',t=>{
  const {repo}=fixture(t),read=readPocketData(repo,{kind:'model'}),value={...model,memoryModel:''};
  preparePocketWrite(repo,{kind:'model'},value,read.revision).apply();
  assert.equal(repo.core().data.api.models.memory.mode,'disabled');assert.equal(repo.core().data.api.models.memory.enabled,false);
});
test('model sync imports multiple providers and activates the selected one',t=>{
  const {repo}=fixture(t),read=readPocketData(repo,{kind:'model'});
  const value={baseUrl:'https://second.example/v1',model:'second-chat',memoryModel:'second-chat',enabled:true,activeProviderId:'second',providers:[
    {id:'first',name:'主力服务',baseUrl:'https://first.example/v1',model:'first-chat',memoryModel:'',enabled:false},
    {id:'second',name:'轻量服务',baseUrl:'https://second.example/v1',model:'second-chat',memoryModel:'second-chat',enabled:true},
  ]};
  preparePocketWrite(repo,{kind:'model'},value,read.revision).apply();
  const data=repo.core().data;
  assert.equal(data.connections.filter(row=>row.type==='chat').length,2);
  assert.equal(repo.resolveApi('chat').baseUrl,'https://second.example/v1');
  assert.equal(repo.resolveApi('chat').model,'second-chat');
  assert.deepEqual(readPocketData(repo,{kind:'model'}).value,value);
  const reordered={...value,providers:[...value.providers].reverse()};
  preparePocketWrite(repo,{kind:'model'},reordered,repo.core().revision).apply();
  assert.deepEqual(readPocketData(repo,{kind:'model'}).value,reordered);
  const single={...value,providers:[value.providers[1]]};
  preparePocketWrite(repo,{kind:'model'},single,repo.core().revision).apply();
  assert.deepEqual(readPocketData(repo,{kind:'model'}).value,single);
  assert.equal(repo.core().data.connections.length,1);
});
test('desktop export includes multiple chat services without credentials',t=>{
  const {repo}=fixture(t), API=require('../../dist/runtime/platform/global-api-settings.cjs');
  const first=repo.saveConnection({name:'主力服务',type:'chat',baseUrl:'https://first.example/v1',key:'first-key'},repo.core().revision).connections.at(-1);
  const second=repo.saveConnection({name:'轻量服务',type:'chat',baseUrl:'https://second.example/v1',key:'second-key'},repo.core().revision).connections.at(-1);
  const models=API.defaults();Object.assign(models.chat,{connectionId:second.id,model:'second-chat',enabled:true});
  repo.saveApi({revision:repo.core().revision,models});
  const value=readPocketData(repo,{kind:'model'}).value;
  assert.equal(value.providers.length,2);
  assert.equal(value.activeProviderId,second.id);
  assert.equal(JSON.stringify(value).includes('first-key'),false);
  assert.equal(JSON.stringify(value).includes('second-key'),false);
  assert.equal(value.providers.find(row=>row.id===first.id).name,'主力服务');
});
test('model export and changes keep secrets and prompts scoped to the original service',t=>{
  const {repo}=fixture(t),scope={kind:'model'};
  preparePocketWrite(repo,scope,model,readPocketData(repo,scope).revision).apply();
  const {data,revision}=repo.core();
  const ref=repo.storeSecret('local-secret');
  data.connections[0].keyRef=ref;
  data.api.models.chat.prompt='local prompt';
  repo.writeCore(data,revision);
  const exported=readPocketData(repo,scope);
  assert.deepEqual(exported.value,model);
  assert.ok(!JSON.stringify(exported).includes(ref));
  preparePocketWrite(repo,scope,{...model,baseUrl:'https://changed.example/v1'},exported.revision).apply();
  const saved=repo.core().data;
  assert.equal(saved.connections[0].keyRef,ref);
  assert.equal(saved.connections[1].keyRef,null);
  assert.equal(saved.api.models.chat.prompt,'local prompt');
});
test('care settlement persists the original clock, ignores duplicate actions and fences stale revisions', t => {
  const {repo} = fixture(t);
  const {settle} = require('../../dist/runtime/platform/pocket-profile.cjs');
  const scope = {kind:'care',characterId:'test.alpha',version:'bundled'};
  const previous = readPocketData(repo, scope);
  const request = { action:'rest', actionId:'rest-action-000001', revision:previous.revision };
  const settled = settle(repo, scope, request);
  assert.equal(settled.value.actionId,request.actionId);
  assert.equal(settled.value.sleepOverride.until, settled.value.at + 7200000);
  assert.deepEqual(settle(repo,scope,request),settled);
  assert.deepEqual(settle(repo,scope,{...request,actionId:'rest-action-000002'}),settled);
  assert.deepEqual(readPocketData(repo,scope).value,settled.value);
});

test('profile data round trips with independent revisions and local-only permissions', t => {
  const {repo,root} = fixture(t);
  const {ProfileDatabase} = require('../../dist/runtime/platform/profile-database.cjs');
  repo.database = new ProfileDatabase(path.join(root,'profiles.db'));

  for (const kind of ['memories','events','care','wardrobe','summaries']) {
    const scope = {kind,characterId:'test.alpha',version:'bundled'};
    const before = readPocketData(repo,scope);
    const next = structuredClone(before.value);
    if (kind === 'memories') next.rows.push({id:'id-a',text:'海风',topics:[],sources:[],importance:3,pinned:true,created:1,updated:1,mentions:1});
    if (kind === 'events') next.rows.push({id:'id-b',title:'生日',when:'2027-01-01T10:00',annual:true,confirmed:true,enabled:true,generate:false,revision:1,advanceHours:1,remindMinutes:0,memoryId:'',sourceId:''});
    if (kind === 'care') next.hunger = 12;
    if (kind === 'summaries') next.rows.push({id:'default',summary:'一起听海'});
    assert.equal(next.adultMode,undefined);
    const pending = preparePocketWrite(repo,scope,next,before.revision);
    pending.apply();
    assert.deepEqual(readPocketData(repo,scope).value,next);
    if (kind === 'memories') assert.throws(() => pending.apply());
    assert.throws(() => preparePocketWrite(repo,scope,{},readPocketData(repo,scope).revision));
  }
});

test('group sync retains local profile binding and limits shared history to completed text records', t => {
  const {repo,root} = fixture(t);
  const {Store} = require('../../dist/runtime/shared-chat/store.cjs');
  const {exchangeGroups} = require('../../dist/runtime/platform/pocket-groups.cjs');
  const store = new Store(root);
  const run = input => exchangeGroups(repo,{store},input);
  const record = {id:'shared',topic:'海风',status:'completed',started:100,ended:300,
    participants:['test.alpha','test.beta'].map(characterId=>({characterId,name:characterId,version:'bundled'})),
    lines:[{id:'line',name:'test.alpha',speaker:'test.alpha',kind:'assistant',text:'你好',time:120}]};
  assert.throws(()=>run({op:'append',record:{...record,status:'active'}}));
  assert.throws(()=>run({op:'append',record:{...record,participants:record.participants.slice(0,1)}}));
  assert.equal(run({op:'append',record}).added,true);
  assert.equal(run({op:'append',record}).added,false);
  assert.throws(()=>run({op:'append',record:{...record,topic:'冲突'}}));
  assert.ok(store.session('shared').participants[0].profileId);
  assert.deepEqual(run({op:'read',id:'shared'}).record,record);
  store.record({...store.session('shared'),id:'other',collectionScene:'home'});
  assert.deepEqual(run({op:'index'}).ids,['shared']);
  assert.equal(run({op:'index'}).heads.shared,'1:line:0:');
  const profile = store.session('shared').participants[0].profileId;
  const reply = {...record.lines[0],id:'second',time:400,text:'明天见'};
  const resumed = {...record,topic:'海边',renamedAt:350,lines:[...record.lines,reply]};
  assert.ok(run({op:'append',record:resumed}).added);
  assert.equal(store.session('shared').participants[0].profileId,profile);
  assert.equal(run({op:'append',record}).added,false);
  assert.deepEqual(run({op:'read',id:'shared'}).record,resumed);
  assert.equal(run({op:'index'}).heads.shared,'2:second:350:海边');
});

test('preferences and worldbook enforce exact shapes, identity, and revision',t=>{
  const {repo}=fixture(t),scope={kind:'preferences',characterId:'test.alpha',version:'bundled'},read=readPocketData(repo,scope),next={address:'小澄',relationship:'朋友',catchphrase:'嗯',notes:'简短'};
  const apply=preparePocketWrite(repo,scope,next,read.revision);assert.throws(()=>preparePocketWrite(repo,scope,{...next,key:'secret'},read.revision),/字段无效/);apply.apply();assert.equal(readPocketData(repo,scope).value.address,'小澄');
  const worldScope={kind:'worldbook',characterId:'test.alpha',version:'bundled'},book=readPocketData(repo,worldScope);assert.throws(()=>readPocketData(repo,{...worldScope,version:'other'}),/相同版本的角色包/);
  const worldWrite=preparePocketWrite(repo,worldScope,book.value,book.revision);worldWrite.apply();
});
test('local HTTP model addresses round-trip in legacy and multi-service sync', t => {
  const {repo} = fixture(t), scope = {kind:'model'};
  const local = {...model, baseUrl:'http://192.168.1.20:8080/v1'};
  const services = {...local, activeProviderId:'lan', providers:[
    {...local, id:'lan', name:'LAN'},
    {...local, id:'loopback', name:'Local', baseUrl:'http://[::1]:8000/v1'},
  ]};
  for (const value of [local, services]) {
    preparePocketWrite(repo, scope, value, readPocketData(repo, scope).revision).apply();
    assert.deepEqual(readPocketData(repo, scope).value, value);
  }
});
test('model mapping rejects unsupported values and sensitive URL components',t=>{
  const {repo}=fixture(t),read=readPocketData(repo,{kind:'model'});
  for(const value of [{...model,key:'secret'},{...model,baseUrl:'http://api.example/v1'},{...model,baseUrl:'https://user:pass@api.example/v1'},{...model,baseUrl:'https://api.example/v1?token=x'},{...model,baseUrl:'https://api.example/v1#key'}])assert.throws(()=>preparePocketWrite(repo,{kind:'model'},value,read.revision));
});

test('single provider keeps its portable id and cannot silently move or delete a credential',t=>{
  const {repo}=fixture(t),scope={kind:'model'};
  const item={...model,id:'phone',name:'Phone'};
  const value={...model,providers:[item],activeProviderId:item.id};
  const write=v=>preparePocketWrite(repo,scope,v,repo.core().revision).apply();
  write(value);
  const {data,revision}=repo.core();
  assert.notEqual(data.api.models.chat.connectionId,item.id);
  data.connections[0].keyRef=repo.storeSecret('fixture');
  repo.writeCore(data,revision);
  const baseUrl='https://new.example/v1';
  assert.throws(()=>write({...value,baseUrl,providers:[{...item,baseUrl}]}),/密钥/);
  assert.throws(()=>write({...value,activeProviderId:'other',providers:[{...item,id:'other'}]}),/密钥/);
  assert.throws(()=>write({...value,providers:[item,item]}),/标识/);
  assert.throws(()=>write({...model,baseUrl:'',memoryModel:'',enabled:false}),/保留/);
  assert.deepEqual(readPocketData(repo,scope).value,value);
});

test('provider merge retains selection, respects row deletions and asks on concurrent edits',()=>{
  const {mergeSnapshot,fieldHashes}=require('../../dist/runtime/platform/pocket-client.cjs');
  const a={...model,id:'a',name:'A'},b={...model,id:'b',name:'B'},c={...model,id:'c',name:'C'};
  const list=(...providers)=>({...model,activeProviderId:'b',providers});
  const previous=fieldHashes(list(a,b));
  const merge=(left,right)=>mergeSnapshot('model',left,right,previous);
  assert.deepEqual(merge(list(b),list(a,b,c)),list(b,c));
  assert.deepEqual(merge(list(b,c),list(a,b)),list(b,c));
  assert.equal(merge(list({...a,name:'one'},b),list({...a,name:'two'},b)),undefined);
  assert.deepEqual(merge({...model,baseUrl:'',enabled:false,memoryModel:''},list(b)),list(b));
});

test('group reconciliation exchanges divergent messages once and tolerates an older peer',async t=>{
  const {repo,root} = fixture(t);
  const {Store} = require('../../dist/runtime/shared-chat/store.cjs');
  const {exchangeGroups} = require('../../dist/runtime/platform/pocket-groups.cjs');
  const {reconcile} = require('../../dist/runtime/platform/pocket-client.cjs');
  let reads=0;
  function endpoint(name){
    const store=new Store(path.join(root,name));
    const post=(_,input)=>{ if(input.op==='read')reads++;return exchangeGroups(repo,{store},input); };
    post('groups',{op:'append',record:{id:'g',topic:'散步',started:10,status:'completed',
      participants:['test.alpha','test.beta'].map(characterId=>({characterId,name:characterId,version:'bundled'})),
      lines:[{id:name,kind:'user',text:name,time:20}]}});
    return {post,store};
  }
  const local=endpoint('left'),remote=endpoint('right');
  const sync=()=>reconcile(local,remote,{scopes:['groups'],remote:{bases:{}}},[],{scopes:['groups']});
  assert.equal((await sync()).issue,undefined);
  for(const side of [local,remote])assert.deepEqual(side.store.session('g').lines.map(l=>l.id),['left','right']);
  reads=0;await sync();assert.equal(reads,0);
  remote.post=()=>({ids:['g']});await sync();assert.equal(reads,0);
});


test('role backup captures and restores chats and portable profile atomically', t => {
  const {repo, root} = fixture(t);
  const {ProfileDatabase} = require('../../dist/runtime/platform/profile-database.cjs');
  const {SessionStore} = require('../../dist/runtime/session-store.cjs');
  const {createRoleBackup} = require('../../dist/runtime/platform/role-backup.cjs');
  repo.database = new ProfileDatabase(path.join(root, 'profile.db'));
  const ctx = repo.context('test.alpha', 'bundled');
  const profile = {...ctx.profile, name: '测试角色'};
  const manifest = {...ctx.pack.manifest, characterId: 'test.alpha'};
  const store = new SessionStore(repo.database, profile);
  const backup = createRoleBackup(repo, manifest, 'bundled', () => store);
  store.append(store.active().id, [{id:'user-1', role:'user', text:'你好', time:1}, {id:'assistant-1', role:'assistant', text:'你好呀', time:2}]);
  const raw = backup.capture();
  const parsed = JSON.parse(raw);
  assert.equal(parsed.sessions[0].messages.length, 2);
  store.append(store.active().id, [{id:'extra', role:'user', text:'临时', time:3}]);
  const plan = backup.prepare(parsed);
  plan.apply();
  assert.deepEqual(store.readMessages().map(row=>row.id), ['user-1','assistant-1']);
  assert.throws(() => backup.prepare({...parsed, packageVersion:'wrong'}), /格式无效/);
  ctx.dispose();
});

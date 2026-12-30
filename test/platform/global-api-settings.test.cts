/* oxlint-disable eslint/no-unused-vars */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository,FILE,ROLE_FILE}=require('../../dist/runtime/platform/settings-repository.cjs');
const API=require('../../dist/runtime/platform/global-api-settings.cjs'),{CharacterLibrary}=require('../../dist/runtime/character-library.cjs');
function fixture(t){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'global-api-'));
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(root).startsWith('global-api-'));fs.rmSync(root,{recursive:true,force:true});});
  const pack=new CharacterLibrary(root,{builtinRoot:path.resolve(__dirname,'../../docs/package-examples/character/payload')}).builtin;
  const library={view:()=>({items:['test.alpha','test.beta'].map(characterId=>({characterId,name:characterId,version:'bundled'}))}),resolve(id){const p=Object.create(pack);p.manifest={...pack.manifest,characterId:id,name:id,runtime:{adapter:'layered-v1'}};return p;}};
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:s=>Buffer.from('enc:'+s),decryptString:b=>{if(!b.toString().startsWith('enc:'))throw Error('invalid');return b.toString().slice(4);}};
  const repo=new SettingsRepository(root,{library,safeStorage});
  const service=(name='API',type='chat')=>repo.saveConnection({name,type,baseUrl:'http://127.0.0.1:9876/v1',key:'synthetic-key'},repo.core().revision).connections.at(-1);
  const save=(models,extra={})=>repo.saveApi({revision:repo.core().revision,models,...extra});
  const legacy=(id,models)=>{const role=repo.role(id,'bundled'),file=path.join(root,'characters',id,ROLE_FILE),meta=JSON.parse(fs.readFileSync(file));Object.assign(meta.models,models);fs.writeFileSync(file,JSON.stringify(meta));return {role,file};};
  return {root,repo,library,safeStorage,service,save,legacy};
}
test('model connections accept local HTTP at save and request time and require HTTPS for public hosts', t => {
  const {repo} = fixture(t);
  const routes = require('../../dist/runtime/model-routes.cjs');
  const save = (baseUrl, type = 'chat') => repo.saveConnection({name: 'Test', type, baseUrl}, repo.core().revision).connections.at(-1);
  for (const host of ['localhost', '127.1.2.3', '[::1]', '10.1.2.3', '172.16.0.1', '172.31.255.254', '192.168.1.1', '[fd00::1]', '[::ffff:192.168.1.1]']) {
    const address = 'http://' + host + ':8080/v1';
    const {baseUrl} = save(address + '/');
    assert.equal(baseUrl, address);
    assert.equal(routes.endpoint({baseUrl, provider: 'chat'}), new URL(address + '/chat/completions').href);
    assert.equal(routes.endpoint({baseUrl, provider: 'jev'}), new URL(address + '/systemone').href);
  }
  assert.equal(save('192.168.1.2:8080/v1').baseUrl, 'http://192.168.1.2:8080/v1');
  assert.equal(save('localhost:8080').baseUrl, 'http://localhost:8080');
  assert.equal(save('https://model.example.com/v1').baseUrl, 'https://model.example.com/v1');
  assert.throws(() => save('http://192.168.1.2:8080', 'qq'));
  for (const baseUrl of ['model.example.com/v1', 'http://172.15.0.1', 'http://172.32.0.1', 'http://192.168.1.1.example.com',
    'http://[2001:db8::1]', 'http://[::ffff:192.0.2.1]', 'ftp://localhost', 'http://10.0.0.1/?query', 'http://localhost/#fragment']) {
    assert.throws(() => save(baseUrl), baseUrl);
    assert.throws(() => routes.endpoint({baseUrl, provider: 'chat'}), baseUrl);
  }
});

test('settings write preserves an existing colliding temporary file and can retry',t=>{
  const {root,repo}=fixture(t),crypto=require('node:crypto'),initial=repo.core();repo.writeCore(initial.data,initial.revision);
  const file=path.join(root,FILE),old=fs.readFileSync(file),collision=file+'.tmp-owned-collision';fs.writeFileSync(collision,'another writer');
  const random=crypto.randomUUID;try{crypto.randomUUID=()=> 'owned-collision';const state=repo.core();assert.throws(()=>repo.writeCore(state.data,state.revision));}finally{crypto.randomUUID=random;}
  assert.equal(fs.readFileSync(collision,'utf8'),'another writer');assert.deepEqual(fs.readFileSync(file),old);assert.equal(fs.existsSync(file+'.lock'),false);
  const state=repo.core();repo.writeCore(state.data,state.revision);assert.deepEqual(fs.readFileSync(file),old);assert.equal(fs.readFileSync(collision,'utf8'),'another writer');
});
test('one global API configuration is usable without roles and inherited by two roles after reopen',t=>{
  const {root,repo,library,safeStorage,service,save}=fixture(t);assert.equal(repo.profiles.listPrimary().length,0);
  const c=service(),models=API.defaults();for(const p of ['chat','presentation','memory'])Object.assign(models[p],{connectionId:c.id,enabled:true,model:'shared-'+p});
  models.chat.sampling={temperature:0,top_k:32};
  save(models);assert.equal(repo.profiles.listPrimary().length,0);assert.equal(repo.resolveApi('chat').key,'synthetic-key');
  const reopened=new SettingsRepository(root,{library,safeStorage});
  for(const id of ['test.alpha','test.beta'])assert.equal(reopened.resolve(id,'bundled').connections.chat.model,'shared-chat');
  for(const id of ['test.alpha','test.beta'])assert.deepEqual(reopened.resolve(id,'bundled').connections.chat.sampling,{temperature:0,top_k:32});
  const invalid=reopened.apiView().models;invalid.chat.sampling={top_k:1.5};
  assert.throws(()=>reopened.saveApi({revision:reopened.core().revision,models:invalid}),/top_k/);
  const reset=reopened.apiView().models;reset.chat.sampling={};
  reopened.saveApi({revision:reopened.core().revision,models:reset});
  assert.equal(reopened.resolveApi('chat').sampling,undefined);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root,FILE))).version,2);
  assert.ok(!JSON.stringify(reopened.platform()).includes('synthetic-key'));
});
test('migration groups identical old routes, requires a choice, preserves pending behavior and keeps alternatives',t=>{
  const {repo,service,save,legacy}=fixture(t),c=service(),models=API.defaults();Object.assign(models.chat,{connectionId:c.id,enabled:true,model:'old'});
  legacy('test.alpha',models);legacy('test.beta',models);let view=repo.apiView();assert.equal(view.candidates.length,1);assert.equal(view.candidates[0].sources.length,2);
  assert.equal(repo.resolve('test.alpha','bundled').connections.chat.model,'old');assert.throws(()=>save(models),/旧 API 方案/);
  legacy('test.beta',{chat:{...models.chat,model:'different'}});view=repo.apiView();assert.equal(view.candidates.length,2);
  const chosen=view.candidates.find(c=>c.models.chat.model==='old');save(chosen.models,{candidateId:chosen.id});
  assert.equal(repo.resolve('test.beta','bundled').connections.chat.model,'old');assert.equal(repo.apiView().migration.sources.length,2);
});
test('model discovery resolves a saved service before global API adoption without saving a model or enabling a purpose',t=>{
  const {root,repo,service}=fixture(t),c=service(),before=fs.readFileSync(path.join(root,FILE));
  assert.equal(repo.apiView().configured,false);
  assert.deepEqual(repo.resolveApiService('chat',c.id),{baseUrl:c.baseUrl,provider:'chat',key:'synthetic-key'});
  assert.deepEqual(fs.readFileSync(path.join(root,FILE)),before);
  assert.equal(repo.profiles.listPrimary().length,0);
  assert.throws(()=>repo.resolveApiService('chat',null),/选择已保存/);
  assert.throws(()=>repo.resolveApiService('image',c.id),/不支持/);
  const qq=service('robot','qq'),jev=service('presentation','jev');
  assert.throws(()=>repo.resolveApiService('chat',qq.id),/协议/);
  assert.throws(()=>repo.resolveApiService('memory',jev.id),/协议/);
  assert.equal(repo.resolveApiService('presentation',jev.id).provider,'jev');
});
test('legacy raw settings and credentials are outside API candidate discovery',t=>{
  const {root,repo,safeStorage}=fixture(t),dir=path.join(root,'characters','test.alpha');fs.mkdirSync(dir,{recursive:true});
  const file=path.join(dir,'state.json'),bytes=JSON.stringify({version:4,hunger:80,settings:{},ai:{baseUrl:'http://127.0.0.1:9876/v1',model:'raw'}});fs.writeFileSync(file,bytes);fs.writeFileSync(path.join(root,'credential.bin'),safeStorage.encryptString('old-synthetic'));
  assert.deepEqual(repo.apiView().candidates,[]);assert.equal(repo.profiles.listPrimary().length,0);assert.equal(fs.readFileSync(file,'utf8'),bytes);assert.equal(fs.existsSync(path.join(root,FILE)),false);
});
test('stale settings, invalid protocols and held locks cannot overwrite the last saved global API',t=>{
  const {root,repo,service,save}=fixture(t),c=service(),models=API.defaults();Object.assign(models.chat,{connectionId:c.id,enabled:true,model:'good'});save(models);
  const revision=repo.core().revision;save({...models,chat:{...models.chat,model:'new'}});
  assert.throws(()=>repo.saveApi({revision,models}),/已改变/);
  const before=fs.readFileSync(path.join(root,FILE));assert.throws(()=>save({...models,image:{...models.image,connectionId:c.id}}),/协议/);assert.deepEqual(fs.readFileSync(path.join(root,FILE)),before);
  fs.writeFileSync(path.join(root,FILE)+'.lock','owned');assert.throws(()=>save(models));assert.deepEqual(fs.readFileSync(path.join(root,FILE)),before);fs.unlinkSync(path.join(root,FILE)+'.lock');save(models);
});
test('switching to global APIs preserves QQ settings, encrypted references and binding bytes exactly',t=>{
  const {root,repo,service,save,legacy}=fixture(t),qq=service('QQ','qq'),c=service(),models=API.defaults();Object.assign(models.chat,{connectionId:c.id,enabled:true,model:'global'});
  const {file}=legacy('test.alpha',{}),meta=JSON.parse(fs.readFileSync(file));Object.assign(meta.models.qq,{connectionId:qq.id,enabled:true});Object.assign(meta.qq,{self:'123456',player:'654321',binding:'existing-proof',enabled:true});fs.writeFileSync(file,JSON.stringify(meta));
  const before=fs.readFileSync(file),connection=structuredClone(repo.core().data.connections.find(c=>c.id===qq.id));save(models);
  repo.resolve('test.alpha','bundled');assert.deepEqual(fs.readFileSync(file),before);assert.deepEqual(repo.core().data.connections.find(c=>c.id===qq.id),connection);assert.equal(repo.resolve('test.alpha','bundled').qq.binding,'existing-proof');
});
test('old role API writes are rejected, while QQ-only edits remain available',t=>{
  const {repo}=fixture(t),a=repo.role('test.alpha','bundled');
  assert.throws(()=>repo.saveRole({...a,section:'models',patch:{models:{chat:a.meta.models.chat}}}),/设置 → AI 聊天/);
  const next=repo.saveRole({...a,section:'models',patch:{models:{qq:a.meta.models.qq},qq:a.meta.qq}});assert.deepEqual(next.meta.models.chat,a.meta.models.chat);
});
test('vision verification is global, target-bound and invalidated by model or credential changes',t=>{
  const {repo,service,save}=fixture(t),c=service(),models=API.defaults();Object.assign(models.chat,{connectionId:c.id,enabled:true,model:'vision'});save(models);
  const row=repo.resolveApi('chat'),target=require('../../dist/runtime/vision-config.cjs').identity(row,row.key);repo.verifyApiVision(target,repo.core().revision);
  for(const id of ['test.alpha','test.beta'])assert.equal(repo.resolve(id,'bundled').connections.chat.visionVerified,true);
  const current=repo.apiView().models;save({...current,chat:{...current.chat,model:'other'}});assert.equal(repo.resolveApi('chat').visionVerified,false);
  assert.throws(()=>repo.verifyApiVision(target,repo.core().revision),/已改变/);
  let r=repo.resolveApi('chat');repo.verifyApiVision(require('../../dist/runtime/vision-config.cjs').identity(r,r.key),repo.core().revision);
  repo.saveConnection({...c,key:'new-key'},repo.core().revision);assert.equal(repo.resolveApi('chat').visionVerified,false);
});
test('role backup restoration cannot replace global APIs or active connection references',t=>{
  const {root,repo,service,save}=fixture(t),Backup=require('../../dist/runtime/data-backup.cjs'),c=service(),models=API.defaults();Object.assign(models.chat,{connectionId:c.id,enabled:true,model:'first'});save(models);
  const role=repo.role('test.alpha','bundled'),dir=path.join(root,'characters',role.characterId),backup=Backup.inspect(Backup.create(dir,['state'],{characterId:role.characterId}));save({...models,chat:{...models.chat,model:'second'}});
  const before=fs.readFileSync(path.join(root,FILE));Backup.stage(dir,backup,['state']);Backup.applyPending(dir);assert.deepEqual(fs.readFileSync(path.join(root,FILE)),before);assert.equal(repo.resolve(role.characterId,'bundled').connections.chat.model,'second');
  assert.throws(()=>repo.deleteConnection(c.id,repo.core().revision),/全局/);
});

test('reasoning effort survives reopen, resets, and rejects unsupported protocol combinations',t=>{
  const {root,repo,library,safeStorage,service,save}=fixture(t);
  const responses=service('Response','responses'),gemini=service('Gemini','interactions');
  const models=API.defaults();
  Object.assign(models.chat,{connectionId:responses.id,model:'demo',enabled:true,reasoningEffort:'low'});
  save(models);
  const reopened=new SettingsRepository(root,{library,safeStorage});
  assert.equal(reopened.resolveApi('chat').reasoningEffort,'low');
  assert.equal(reopened.resolve('test.alpha','bundled').connections.chat.reasoningEffort,'low');
  const next=repo.apiView().models;
  Object.assign(next.chat,{connectionId:gemini.id,reasoningEffort:'none'});
  assert.throws(()=>save(next),/思考强度/);
  next.chat.reasoningEffort='';
  save(next);
  assert.equal(repo.resolveApi('chat').reasoningEffort,undefined);
});

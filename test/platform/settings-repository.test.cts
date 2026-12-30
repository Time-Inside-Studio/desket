// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {SettingsRepository,FILE,ROLE_FILE}=require('../../dist/runtime/platform/settings-repository.cjs');
test('package updates change the launch version in recent characters and the saved roster',t=>{
  const {repo}=fixture(t);
  const selection={characterId:'test.alpha',version:'bundled'};
  repo.recordLaunch(selection);
  repo.saveMultiRole({...repo.multiRole(),roster:[selection]});
  const [last]=repo.launchHistory();
  repo.updateLaunchVersions([{...selection,version:'2.0.0'},{characterId:'test.beta',version:'1.0.0'}]);
  assert.deepEqual(repo.launchHistory(),[{...last,version:'2.0.0'}]);
  assert.deepEqual(repo.multiRole().roster,[{...selection,version:'2.0.0'}]);
});

test('appearance mode defaults to wardrobe and saves atomically with desktop defaults',t=>{
  const {repo}=fixture(t),initial=repo.platform();
  assert.equal(initial.appearanceMode,'wardrobe');
  const saved=repo.defaults({height:320},initial.revision,'classic');
  assert.equal(saved.appearanceMode,'classic');assert.equal(saved.defaults.height,320);
  assert.throws(()=>repo.defaults({height:340},initial.revision,'wardrobe'),/改变/);
  assert.throws(()=>repo.defaults({height:340},saved.revision,'unknown'),/无效/);
  assert.equal(repo.platform().defaults.height,320);assert.equal(repo.appearanceMode(),'classic');
});

test('confirmed runtime appearance survives reopen while behavior remains unchanged',t=>{
  const {root,library,repo}=fixture(t),before=repo.role('test.alpha','bundled');
  repo.runtimeAppearance('test.alpha','bundled',{...before.effective,expression:'neutral'},{expression:'neutral'});
  const after=new SettingsRepository(root,{library,safeStorage:{}}).role('test.alpha','bundled');
  assert.equal(after.effective.expression,'neutral');assert.equal(after.effective.behaviorMode,before.effective.behaviorMode);
});

const {CharacterLibrary}=require('../../dist/runtime/character-library.cjs');
function saveAPI(repo,models){return repo.saveApi({revision:repo.core().revision,candidateId:'new',models:Object.fromEntries(['chat','presentation','memory','image'].map(p=>[p,models[p]]))});}
function fixture(t){
  const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'platform-settings-'));
  t.after(()=>{assert.equal(path.dirname(fs.realpathSync(root)),fs.realpathSync(os.tmpdir()));assert.ok(path.basename(root).startsWith('platform-settings-'));fs.rmSync(root,{recursive:true,force:true});});
  const pack=new CharacterLibrary(root,{builtinRoot:path.resolve(__dirname,'../../docs/package-examples/character/payload')}).builtin;
  const library={view:()=>({items:['test.alpha','test.beta'].map(characterId=>({characterId,version:'bundled',name:characterId}))}),resolve(id){assert.ok(['test.alpha','test.beta'].includes(id));const selected=Object.create(pack);selected.manifest={...pack.manifest,characterId:id,name:id,runtime:{adapter:'layered-v1'}};return selected;}};
  const safeStorage={isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from('encrypted:'+value),decryptString:value=>{const str=value.toString();if(!str.startsWith('encrypted:'))throw Error('damaged');return str.slice(10);}};
  const repo=new SettingsRepository(root,{library,safeStorage});
  const role=id=>repo.role('test.'+id,'bundled');
  const save=(view,section,patch)=>repo.saveRole({characterId:view.characterId,profileId:view.profileId,version:view.version,revision:view.revision,platformRevision:view.platformRevision,section,patch});
  return {root,repo,role,save,library,safeStorage};
}
test('platform defaults are lazy, new roles inherit and individual overrides survive reopen',t=>{
  const {root,repo,role,save,library,safeStorage}=fixture(t);assert.equal(repo.platform().defaults.height,390);assert.equal(fs.existsSync(path.join(root,FILE)),false);
  let a=role('alpha'),b=role('beta');assert.equal(a.sources.height,'platform');a=save(a,'desktop',{height:480});
  const platform=repo.platform();repo.defaults({height:300,voiceVolume:12},platform.revision);
  assert.equal(role('alpha').effective.height,480);assert.equal(role('beta').effective.height,300);
  assert.equal(role('alpha').effective.voiceVolume,12);
  const reopened=new SettingsRepository(root,{library,safeStorage});assert.equal(reopened.role('test.alpha','bundled').effective.height,480);
  a=role('alpha');save(a,'desktop',{});assert.equal(role('alpha').effective.height,300);assert.equal(fs.existsSync(path.join(root,'characters','test.alpha','state.json')),false);
});
test('performance modes inherit, persist per role, and can return to the global value',t=>{
  const {root,repo,role,save,library,safeStorage}=fixture(t);
  assert.equal(repo.platform().defaults.performanceMode,'balanced');
  assert.equal(role('alpha').effective.performanceMode,'balanced');
  assert.equal(role('beta').sources.performanceMode,'platform');
  save(role('alpha'),'desktop',{performanceMode:'smooth'});
  repo.defaults({performanceMode:'economy'},repo.platform().revision);
  assert.equal(role('alpha').effective.performanceMode,'smooth');
  assert.equal(role('beta').effective.performanceMode,'economy');
  const reopened=new SettingsRepository(root,{library,safeStorage});
  assert.equal(reopened.role('test.alpha','bundled').effective.performanceMode,'smooth');
  assert.equal(reopened.role('test.beta','bundled').effective.performanceMode,'economy');
  save(role('alpha'),'desktop',{});
  assert.equal(role('alpha').sources.performanceMode,'platform');
  assert.equal(role('alpha').effective.performanceMode,'economy');
  assert.throws(()=>repo.defaults({performanceMode:'invalid'},repo.platform().revision));
});

test('role behavior, persona, appearance and worldbook are editable without runtime or cross-role writes',t=>{
  const {repo,role,save}=fixture(t);let a=role('alpha');save(a,'behavior',{sleepStart:22,careMode:'standard',proactive:false});
  a=role('alpha');save(a,'character',{character:{address:'小叶'},persona:{notes:'晚安约定'},appearance:{sceneAutoBody:false}});
  a=role('alpha');assert.equal(a.meta.character.address,'小叶');assert.equal(a.effective.sleepStart,22);assert.equal(a.effective.sceneAutoBody,false);assert.equal(role('beta').meta.character.address,'');assert.equal(role('beta').effective.sleepStart,0);
  const book={...a.worldbook.book,entries:[{id:'a',title:'约定',content:'晚上说晚安',keywords:['晚上'],enabled:true,always:false,priority:1}]};
  repo.worldbook({characterId:a.characterId,profileId:a.profileId,version:a.version,book,revision:a.worldbook.revision});assert.equal(role('alpha').worldbook.book.entries.length,1);assert.equal(role('beta').worldbook.book.entries.length,0);
});
test('saving contributed desktop fields preserves revoked overrides and resets only editable fields',t=>{
  const {repo,role,save}=fixture(t);save(role('alpha'),'desktop',{height:480,voiceVolume:17,sceneSound:true});
  let a=role('alpha');a=repo.saveRole({...a,section:'desktop',patch:{}},{desktopFields:['height']});
  assert.equal(a.sources.height,'platform');assert.equal(a.effective.voiceVolume,17);assert.equal(a.effective.sceneSound,true);
  assert.throws(()=>repo.saveRole({...a,section:'desktop',patch:{voiceVolume:30}},{desktopFields:['height']}),/撤销/);
  assert.equal(role('alpha').effective.voiceVolume,17);assert.equal(role('beta').effective.voiceVolume,45);
});
test('stale revisions, identity mismatches, invalid fields and damaged files preserve originals',t=>{
  const {root,repo,role,save}=fixture(t);const a=role('alpha');save(a,'behavior',{sleepStart:21});assert.throws(()=>save(a,'behavior',{sleepStart:20}),/改变/);
  const current=role('alpha');assert.throws(()=>save(current,'desktop',{sleepStart:5}),/字段/);assert.throws(()=>save(current,'behavior',{sleepStart:99}),/无效/);
  assert.throws(()=>repo.saveRole({...current,profileId:role('beta').profileId,section:'behavior',patch:{sleepStart:20}}),/改变/);
  const file=path.join(root,'characters','test.alpha',ROLE_FILE);fs.writeFileSync(file,'{damaged');assert.throws(()=>role('alpha'));assert.equal(fs.readFileSync(file,'utf8'),'{damaged');
});
test('connections hide secrets, reject in-use deletion and enforce protocol and domain boundaries',t=>{
  const {root,repo,role,save}=fixture(t);let platform=repo.platform();platform=repo.saveConnection({name:'本机模型',type:'chat',baseUrl:'http://127.0.0.1:8000/v1',key:'test-connection-secret'},platform.revision);
  const c=platform.connections[0];assert.equal(c.hasKey,true);assert.ok(!JSON.stringify(platform).includes('test-connection-secret'));assert.ok(!fs.readFileSync(path.join(root,FILE),'utf8').includes('test-connection-secret'));
  const a=role('alpha'),models=structuredClone(a.meta.models);models.chat={...models.chat,connectionId:c.id,enabled:true,model:'mock-model'};saveAPI(repo,models);
  assert.equal(repo.resolve('test.alpha','bundled').connections.chat.key,'test-connection-secret');assert.equal(repo.resolve('test.beta','bundled').connections.chat.key,'test-connection-secret');
  assert.throws(()=>repo.deleteConnection(c.id,repo.platform().revision),/全局/);
  assert.throws(()=>repo.saveConnection({...c,baseUrl:'https://other.example/v1'},repo.platform().revision),/重新填写/);
  const fresh=role('alpha');models.memory={...models.memory,connectionId:c.id,enabled:true,model:'mock'};saveAPI(repo,models);
  assert.throws(()=>repo.saveConnection({...c,type:'image'},repo.platform().revision),/协议/);
});
test('platform and role settings initialize from current defaults instead of historical saves',t=>{
  const {root,repo,role}=fixture(t),dir=path.join(root,'characters','test.alpha');fs.mkdirSync(dir,{recursive:true});
  const state={version:4,hunger:76,settings:{height:420,sleepStart:1},character:{address:'原称呼'},ai:{baseUrl:'http://127.0.0.1:9000/v1',model:'local'}};
  fs.writeFileSync(path.join(dir,'state.json'),JSON.stringify(state));fs.writeFileSync(path.join(root,'shared-settings.json'),JSON.stringify({version:1,settings:{height:455,sleepStart:23},ai:{},routes:{},image:{}}));
  const before=fs.readFileSync(path.join(dir,'state.json'));const a=role('alpha');assert.equal(a.effective.height,390);assert.equal(a.sources.height,'platform');assert.notEqual(a.meta.character.address,'原称呼');
  assert.deepEqual(fs.readFileSync(path.join(dir,'state.json')),before);assert.deepEqual(repo.platform().connections,[]);
});
test('runtime shortcuts update only that role and do not capture platform defaults',t=>{
  const {repo,role}=fixture(t);role('alpha');repo.runtimePatch('test.alpha','bundled',{height:470,walking:true});assert.equal(role('alpha').effective.height,470);assert.equal(role('alpha').effective.behaviorMode,'free');assert.equal(role('beta').effective.height,390);assert.equal(repo.platform().defaults.height,390);
});
test('connection references remain protected when the resource plugin hides installed roles',t=>{
  const {repo,role,save,library}=fixture(t);let platform=repo.platform();platform=repo.saveConnection({name:'角色连接',type:'chat',baseUrl:'http://127.0.0.1:8000/v1'},platform.revision);
  const a=role('alpha'),models=structuredClone(a.meta.models);models.chat={...models.chat,connectionId:platform.connections[0].id,enabled:true,model:'local'};saveAPI(repo,models);
  library.view=()=>({items:[]});assert.equal(repo.platform().connections[0].references[0].characterId,'platform');assert.throws(()=>repo.deleteConnection(platform.connections[0].id,repo.platform().revision),/全局/);
});
test('unavailable encryption uses session-only secrets without plaintext files',t=>{
  const {root,library}=fixture(t);const repo=new SettingsRepository(root,{library,safeStorage:{isEncryptionAvailable:()=>false}});const p=repo.saveConnection({name:'临时连接',type:'chat',baseUrl:'http://localhost:8000/v1',key:'temporary-secret'},repo.platform().revision);assert.equal(p.connections[0].sessionOnly,true);assert.equal(fs.existsSync(path.join(root,'platform-credentials')),false);assert.ok(!fs.readFileSync(path.join(root,FILE),'utf8').includes('temporary-secret'));
});
test('character backups restore preferences without transplanting profile identity or connection bindings',t=>{
  const {root,repo,role,save}=fixture(t),Backup=require('../../dist/runtime/data-backup.cjs');let a=role('alpha');a=save(a,'behavior',{sleepStart:21});
  const dir=path.join(root,'characters','test.alpha'),archive=Backup.inspect(Backup.create(dir,['state'],{characterId:a.characterId}));
  assert.ok(archive.files.some(row=>row.path===ROLE_FILE));save(a,'behavior',{sleepStart:5});Backup.stage(dir,archive,['state']);Backup.applyPending(dir);
  const restored=role('alpha');assert.equal(restored.effective.sleepStart,21);assert.equal(restored.profileId,a.profileId);assert.deepEqual(restored.meta.models,a.meta.models);
});
test('held write locks and unavailable paths do not replace the last saved settings',t=>{
  const {root,repo}=fixture(t);repo.defaults({height:300},repo.platform().revision);const file=path.join(root,FILE),before=fs.readFileSync(file);fs.writeFileSync(file+'.lock','test-owned-lock');assert.throws(()=>repo.defaults({height:400},repo.platform().revision));assert.deepEqual(fs.readFileSync(file),before);assert.equal(fs.readFileSync(file+'.lock','utf8'),'test-owned-lock');
});

test('failed settings backup write preserves both committed settings and previous backup, then retries',t=>{
 const {root,repo}=fixture(t);repo.defaults({height:300},repo.platform().revision);repo.defaults({height:320},repo.platform().revision);
 const file=path.join(root,FILE),before=fs.readFileSync(file),backup=fs.readFileSync(file+'.bak'),revision=repo.platform().revision,open=fs.openSync,write=fs.writeFileSync;let backupFd;
 try{fs.openSync=(name,...args)=>{const fd=open(name,...args);if(typeof name==='string'&&name.startsWith(file+'.bak.tmp-'))backupFd=fd;return fd;};fs.writeFileSync=(target,data,...args)=>{if(target===backupFd){write(target,Buffer.from('partial'));throw Object.assign(Error('injected backup failure'),{code:'ENOSPC'});}return write(target,data,...args);};assert.throws(()=>repo.defaults({height:340},revision),/injected backup failure/);}finally{fs.openSync=open;fs.writeFileSync=write;}
 assert.equal(typeof backupFd,'number');assert.deepEqual(fs.readFileSync(file),before);assert.deepEqual(fs.readFileSync(file+'.bak'),backup);assert.equal(fs.existsSync(file+'.lock'),false);assert.equal(fs.readdirSync(root).some(n=>n.includes('.tmp-')),false);
 repo.defaults({height:340},revision);assert.deepEqual(fs.readFileSync(file+'.bak'),before);assert.equal(repo.platform().defaults.height,340);
});
test('settings backup temporary collision preserves the other writer and both saved copies',t=>{
 const {root,repo}=fixture(t),crypto=require('node:crypto');repo.defaults({height:300},repo.platform().revision);repo.defaults({height:320},repo.platform().revision);const file=path.join(root,FILE),before=fs.readFileSync(file),backup=fs.readFileSync(file+'.bak'),collision=file+'.bak.tmp-owned',revision=repo.platform().revision;fs.writeFileSync(collision,'other writer');const original=crypto.randomUUID;let count=0;
 try{crypto.randomUUID=()=>++count===1?'primary':'owned';assert.throws(()=>repo.defaults({height:340},revision),{code:'EEXIST'});}finally{crypto.randomUUID=original;}
 assert.equal(fs.readFileSync(collision,'utf8'),'other writer');assert.deepEqual(fs.readFileSync(file),before);assert.deepEqual(fs.readFileSync(file+'.bak'),backup);assert.equal(fs.existsSync(file+'.lock'),false);assert.equal(fs.existsSync(file+'.tmp-primary'),false);repo.defaults({height:340},revision);assert.equal(repo.platform().defaults.height,340);
});

test('revoked memory settings preserve saved memory choices while other model and content fields can save',t=>{
  const {repo,role,save}=fixture(t);let a=save(role('alpha'),'content',{automaticMemory:true});
  const original=structuredClone(a.meta.models.memory),models=structuredClone(a.meta.models);models.chat.prompt='统一聊天配置';
  saveAPI(repo,models);a=role('alpha');
  assert.deepEqual(a.meta.models.memory,original);assert.equal(repo.resolve('test.alpha','bundled').connections.chat.prompt,'统一聊天配置');
  a=repo.saveRole({...a,section:'content',patch:{}},{contentMemoryEnabled:false});assert.equal(a.meta.automaticMemory,true);
});

test('proactive tokens save independently above chat limits and survive reopen; malformed values preserve settings',t=>{
  const {repo,role}=fixture(t);let a=role('alpha');const Proactive=require('../../dist/runtime/proactive-config.cjs');
  assert.equal(a.meta.proactive.enabled,false);assert.equal(a.meta.proactive.maxOutputTokens,300);
  a=repo.saveRole({...a,section:'proactive',patch:{proactive:{...Proactive.defaults(),maxOutputTokens:123456}}});
  assert.equal(role('alpha').meta.proactive.maxOutputTokens,123456);assert.notEqual(a.meta.models.chat.maxOutputTokens,123456);assert.equal(role('beta').meta.proactive.maxOutputTokens,300);
  assert.throws(()=>repo.saveRole({...a,section:'proactive',patch:{proactive:{...a.meta.proactive,maxOutputTokens:0}}}),/正整数/);assert.equal(role('alpha').meta.proactive.maxOutputTokens,123456);
});

test('real content membership shares one store across arbitrary IDs, preserving separate personal books',t=>{
 const {repo,role}=fixture(t);const oldView=repo.library.view;repo.library.view=()=>({...oldView(),extensions:[]});repo.content=new(require('../../dist/runtime/platform/content-library.cjs').ContentLibrary)({settings:repo,library:repo.library});
 const assign=id=>repo.content.assign({characterId:'test.'+id,version:'bundled',groupId:'example-work',revision:repo.core().revision});assign('alpha');assign('beta');
 let a=role('alpha'),book=a.collectionWorldbook;repo.collectionSave({characterId:a.characterId,revision:book.revision,baseVersion:book.baseVersion,actions:[{action:'settings',value:{displayName:'同一集合',enabled:true,spoilers:false}}]});
 assert.equal(role('beta').collectionWorldbook.workspace.displayName,'同一集合');assert.equal(role('alpha').collectionWorldbook.revision,role('beta').collectionWorldbook.revision);
 a=role('alpha');repo.worldbook({characterId:a.characterId,version:'bundled',profileId:a.profileId,revision:a.worldbook.revision,book:{...a.worldbook.book,entries:[{id:'p',title:'甲私有',content:'甲私有资料',always:true,enabled:true,keywords:[],priority:0}]}});
 assert.match(repo.collectionPreview({characterId:'test.alpha',version:'bundled'}).text,/甲私有资料/);assert.doesNotMatch(repo.collectionPreview({characterId:'test.beta',version:'bundled'}).text,/甲私有资料/);
 repo.content.assign({characterId:'test.alpha',version:'bundled',groupId:'ungrouped',revision:repo.core().revision});assert.equal(role('alpha').collectionWorldbook.available,false);assert.throws(()=>repo.collectionSave({characterId:'test.alpha',actions:[]}),/不属于/);assert.match(repo.collectionPreview({characterId:'test.alpha',version:'bundled'}).text,/甲私有资料/);
});
test('separate collections use their own package worldbooks and personal workspaces',t=>{
 const {repo,role,library}=fixture(t),oldView=library.view;
 library.view=()=>({...oldView(),extensions:[]});
 library.collections=()=>[{collectionId:'sample.collection',name:'示例集合'},{collectionId:'other',name:'其他集合'}];
 library.collectionWorldbook=group=>({name:group,document:{collectionId:group,entries:[{id:'base',title:'集合资料',content:group+' 的资料'}]}});
 repo.content=new(require('../../dist/runtime/platform/content-library.cjs').ContentLibrary)({settings:repo,library});
 for(const [id,groupId] of [['alpha','sample.collection'],['beta','other']])repo.content.assign({characterId:'test.'+id,version:'bundled',groupId,revision:repo.core().revision});
 const alpha=role('alpha'),beta=role('beta');
 repo.collectionSave({characterId:alpha.characterId,revision:alpha.collectionWorldbook.revision,baseVersion:alpha.collectionWorldbook.baseVersion,actions:[{action:'edit',value:{entry:{id:'local-note',title:'补充',content:'甲集合补充',scope:'sample.collection',tier:'core',keywords:[],spoiler:false,priority:0}}}]});
 assert.match(repo.collectionPreview({characterId:alpha.characterId,version:'bundled'}).text,/sample\.collection 的资料/);
 assert.match(repo.collectionPreview({characterId:alpha.characterId,version:'bundled'}).text,/甲集合补充/);
 const other=repo.collectionPreview({characterId:beta.characterId,version:'bundled'}).text;
 assert.match(other,/other 的资料/);assert.doesNotMatch(other,/甲集合补充|sample\.collection 的资料/);
 assert.equal(role('beta').collectionWorldbook.revision,beta.collectionWorldbook.revision);
});


test('pet sizes apply to the chosen collection and future members, with newer personal edits winning',t=>{
  const {repo,save,root,library}=fixture(t);
  const groups={'test.alpha':'first','test.beta':'second'};
  const content={groupFor:id=>groups[id],groups:()=>({groups:[]}),available:()=>[]};
  repo.content=content;
  const read=id=>repo.role('test.'+id,'bundled','desktop');
  const resize=(id,scope,height)=>repo.preparePetSize({...read(id),height,scope});
  save(read('alpha'),'desktop',{height:401,voiceVolume:27});
  save(read('beta'),'desktop',{height:402});
  const first=resize('alpha','collection',520);
  assert.equal(first.includes(read('alpha')),true);
  assert.equal(first.includes(read('beta')),false);
  assert.equal(read('alpha').effective.height,401);
  first.save();
  assert.equal(read('alpha').effective.height,520);
  assert.equal(read('alpha').defaults.height,520);
  assert.equal(read('alpha').collectionSize,true);
  assert.equal(read('alpha').effective.voiceVolume,27);
  assert.equal(read('beta').effective.height,402);
  groups['test.beta']='first';
  assert.equal(read('beta').effective.height,520);
  resize('alpha','role',310).save();
  assert.equal(read('alpha').effective.height,310);
  assert.equal(read('beta').effective.height,520);
  const reopened=new SettingsRepository(root,{library});reopened.content=content;
  assert.equal(reopened.resolve('test.alpha','bundled').settings.height,310);
  assert.equal(reopened.resolve('test.beta','bundled').settings.height,520);
  groups['test.beta']='second';
  resize('alpha','all',470).save();
  assert.equal(read('alpha').effective.height,470);
  assert.equal(read('beta').effective.height,470);
  assert.equal(repo.platform().defaults.height,470);
  assert.equal(read('alpha').collectionSize,false);
  repo.runtimePatch('test.beta','bundled',{height:360});
  assert.equal(read('beta').effective.height,360);
  save(read('alpha'),'desktop',{height:490});
  assert.equal(read('alpha').effective.height,490);
});

test('pet sizes reject ungrouped or forged targets, stale views and invalid heights without changing settings',t=>{
  const {repo}=fixture(t);
  repo.content={groupFor:()=> 'ungrouped'};
  const read=()=>repo.role('test.alpha','bundled','desktop');
  const input={...read(),scope:'role',height:500};
  for(const patch of [{scope:'collection'},{scope:'collection',groupId:'other'},{scope:'unknown'},{height:601},{height:219},{height:360.5},{profileId:'other'}]){
    assert.throws(()=>repo.preparePetSize({...input,...patch}));
  }
  assert.equal(read().effective.height,390);
  repo.preparePetSize(input).save();
  assert.throws(()=>repo.preparePetSize(input));
  const stale={...read(),scope:'all',height:440};
  repo.defaults({voiceVolume:31},repo.platform().revision);
  assert.throws(()=>repo.preparePetSize(stale));
  assert.equal(read().effective.height,500);
});

test('quickMenu inherits global order, allows per-role overrides and persists chatAssistDefaults',t=>{
  const {repo,save,root,library}=fixture(t);
  assert.deepEqual(repo.platform().quickMenu,['wardrobe','chat','feed','rest','hide']);
  repo.defaults({},repo.platform().revision,undefined,['wardrobe','chat','longChat','journal']);
  assert.deepEqual(repo.platform().quickMenu,['wardrobe','chat','longChat','journal']);
  assert.deepEqual(repo.resolve('test.alpha','bundled').quickMenu,['wardrobe','chat','longChat','journal']);
  const roleView=repo.role('test.alpha','bundled','desktop');
  assert.equal(roleView.quickMenu,null);
  assert.deepEqual(roleView.effectiveQuickMenu,['wardrobe','chat','longChat','journal']);
  save(roleView,'desktop',{quickMenu:[]});
  assert.deepEqual(repo.role('test.alpha','bundled','desktop').quickMenu,[]);
  assert.deepEqual(repo.resolve('test.alpha','bundled').quickMenu,[]);
  save(repo.role('test.alpha','bundled','desktop'),'desktop',{quickMenu:['chat','hide']});
  assert.deepEqual(repo.role('test.alpha','bundled','desktop').quickMenu,['chat','hide']);
  assert.deepEqual(repo.resolve('test.alpha','bundled').quickMenu,['chat','hide']);
  assert.deepEqual(repo.resolve('test.beta','bundled').quickMenu,['wardrobe','chat','longChat','journal']);
  save(repo.role('test.alpha','bundled','desktop'),'desktop',{quickMenu:null});
  assert.equal(repo.role('test.alpha','bundled','desktop').quickMenu,null);
  assert.deepEqual(repo.resolve('test.alpha','bundled').quickMenu,['wardrobe','chat','longChat','journal']);
  repo.defaults({},repo.platform().revision,undefined,[]);
  assert.deepEqual(repo.platform().quickMenu,[]);
  assert.deepEqual(repo.resolve('test.alpha','bundled').quickMenu,[]);
  repo.saveChatAssistDefaults({settings:{title:{enabled:true,model:'gpt-4o-mini'},suggest:{enabled:true,model:'gpt-4o-mini'}}});
  const reopened=new SettingsRepository(root,{library});
  assert.deepEqual(reopened.chatAssistDefaults(),{
    prompted:true,
    settings:{
      title:{enabled:true,model:'gpt-4o-mini'},
      suggest:{enabled:true,model:'gpt-4o-mini'},
      complete:{enabled:false,model:''},
    },
  });
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {Store,fresh,validate}=require('../../dist/runtime/shared-chat/store.cjs'),{Directory}=require('../../dist/runtime/shared-chat/directory.cjs'),{writer}=require('../../dist/runtime/shared-chat/memory.cjs'),{Service}=require('../../dist/runtime/shared-chat/service.cjs');
const Companion=require('../../dist/runtime/companion-store.cjs');
const temporary=fn=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-chat-'));try{return fn(root);}finally{fs.rmSync(root,{recursive:true,force:true});}};
const participant=(id)=>({characterId:id,profileId:crypto.randomUUID(),version:'1.0.0',name:id});
function record(){return {id:crypto.randomUUID(),surface:'window',status:'active',topic:'休息',started:Date.now(),participants:[participant('a'),participant('b')],lines:[],candidates:[]};}
test('independent archive restarts as interrupted and never replays active sessions',()=>temporary(root=>{const s=new Store(root),r=record();s.record(r);const next=new Store(root);assert.equal(next.data.sessions[0].status,'interrupted');assert.equal(next.data.sessions[0].lines.length,0);}));
test('backup excludes all model connections and personal stores, restore disables autonomy',()=>temporary(root=>{const s=new Store(root);s.change(v=>v.settings.autonomous=true);const payload=s.inspect(JSON.stringify(s.backup()));assert.deepEqual(Object.keys(payload).sort(),['format','receipts','revision','sessions','settings','version']);s.restore(payload);assert.equal(s.data.settings.autonomous,false);assert.throws(()=>s.inspect(JSON.stringify({...s.backup(),sha256:'incorrect'})),/校验/);}));
test('invalid interval, identities, selected rosters and oversized records fail before writing',()=>{for(const patch of [{intervalMinutes:0},{intervalMinutes:181},{sidebarFontSize:90},{selected:{window:['a','a'],desktop:[]}}]){const v=fresh();Object.assign(v.settings,patch);assert.throws(()=>validate(v));}const v=fresh(),r=record();r.participants[1].characterId='a';v.sessions.push(r);assert.throws(()=>validate(v));});
test('corrupt archive remains intact and stops writes',()=>temporary(root=>{const s=new Store(root);fs.writeFileSync(s.file,'invalid');const next=new Store(root);assert.ok(next.fatal);assert.throws(()=>next.change(v=>v.sessions=[]));assert.equal(fs.readFileSync(s.file,'utf8'),'invalid');}));
test('record deletion does not traverse or mutate personal memory',()=>temporary(root=>{const s=new Store(root),r=record(),file=path.join(root,'companion.json');fs.writeFileSync(file,'personal');s.record(r);s.remove(r.id);assert.equal(fs.readFileSync(file,'utf8'),'personal');}));
function directoryFixture(){const a=participant('a'),b=participant('b'),items=[a,b].map(p=>({...p,current:true})),instances=[],states=new Map(),profiles=new Map([[a.characterId,{profile:{profileId:a.profileId}}],[b.characterId,{profile:{profileId:b.profileId}}]]),world={read:id=>states.get(id),locks:new Map(),seats:{held:()=>false}};const dir=new Directory({library:{view:()=>({items}),resolve:()=>({manifest:{}})},controller:{view:()=>({instances})},world,profiles:{findPrimary:id=>profiles.get(id),ensurePrimary:id=>profiles.get(id)},settings:{liveRoles:new Map()}});return {dir,items,instances,states,world};}
test('installed pets are eligible in window without any desktop instance',()=>{const f=directoryFixture();assert.equal(f.dir.rows('window').length,2);assert.equal(f.dir.rows('desktop').length,0);assert.equal(f.dir.bind('window',['a','b']).length,2);assert.throws(()=>f.dir.bind('desktop',['a','b']),/离开/);});
test('runtime generation, same display, visibility and lease ownership govern desktop',()=>{const f=directoryFixture();for(const [i,id]of ['a','b'].entries()){f.instances.push({characterId:id,instanceId:id,version:'1.0.0',phase:'running'});f.states.set(id,{id,visible:true,enabled:true,displayId:'1',generation:String(i)});}const bound=f.dir.bind('desktop',['a','b']);f.world.locks.set('a','own');assert.equal(f.dir.valid(bound,'desktop','own'),true);assert.equal(f.dir.valid(bound,'desktop','other'),false);f.states.get('b').generation='new';assert.equal(f.dir.valid(bound,'desktop','own'),false);f.world.locks.clear();f.states.get('b').displayId='2';assert.throws(()=>f.dir.bind('desktop',['a','b']),/同一屏幕/);f.states.get('a').visible=false;assert.equal(f.dir.rows('window')[0].eligible,true);assert.equal(f.dir.rows('desktop')[0].eligible,false);});
test('a running pinned package wins over library current version',()=>{const f=directoryFixture();f.items.push({...f.items[0],version:'2.0.0'});f.instances.push({characterId:'a',instanceId:'i',version:'1.0.0',phase:'running'});assert.equal(f.dir.rows('window').find(r=>r.characterId==='a').version,'1.0.0');});
test('inline desktop chat binds precisely the chosen running instances',()=>{const f=directoryFixture();for(const id of ['a','b']){const instanceId=id+'-running';f.instances.push({characterId:id,instanceId,version:'1.0.0',phase:'running'});f.states.set(instanceId,{visible:true,enabled:true,displayId:'same',generation:'first'});}assert.deepEqual(f.dir.bind('desktop',['a-running','b-running'],{byInstance:true}).map(row=>row.characterId),['a','b']);f.instances[1].instanceId='b-restarted';f.states.set('b-restarted',f.states.get('b-running'));assert.throws(()=>f.dir.bind('desktop',['a-running','b-running'],{byInstance:true}),/重新选择/);assert.throws(()=>f.dir.bind('window',['a-running','b-running'],{byInstance:true}),/仅桌面/);});
test('confirmed memory is exact, pinned, source marked and retry idempotent',()=>{const data=Companion.defaults(),put=writer({source:'multi-chat:one',text:'今天一起休息。',names:['甲','乙']});const first=put(data),second=put(data);assert.equal(data.memories.length,1);assert.equal(second.duplicate,true);assert.equal(first.id,second.id);assert.ok(data.memories[0].text.includes('今天一起休息。'));assert.equal(data.memories[0].pinned,true);});
test('source marker protects a successful memory when the receipt is lost and edited content is retried',()=>{const data=Companion.defaults();writer({source:'multi-chat:one',text:'原确认内容',names:['甲','乙']})(data);assert.throws(()=>writer({source:'multi-chat:one',text:'另一段内容',names:['甲','乙']})(data),/已写入其他内容/);assert.equal(data.memories.length,1);assert.ok(data.memories[0].text.endsWith('原确认内容'));});
test('forgotten candidates are not resurrected by confirmation',()=>{const data=Companion.defaults(),put=writer({source:'multi-chat:one',text:'今天一起休息。',names:['甲','乙']});const m=put(data);Companion.forget(data,m.id);assert.throws(()=>put(data),/遗忘/);});
function serviceFixture(root){const store=new Store(root);let now=1000000,idle=100;const rows=[{characterId:'single',displayId:'A',eligible:true},{characterId:'a',displayId:'B',eligible:true},{characterId:'b',displayId:'B',eligible:true},{characterId:'c',displayId:'B',eligible:true}];const service=new Service({store,now:()=>now,idle:()=>idle,world:{suspended:false},directory:{rows:()=>rows},plugins:{get:()=>({})},settings:{resolveApi:()=>({enabled:true,baseUrl:'http://127.0.0.1:12345/v1',model:'local'})}});return {service,store,rows,setNow:n=>now=n,setIdle:n=>idle=n};}
test('collection scenes enforce authored seats and persist five participants',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-collection-chat-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {service,store}=serviceFixture(root);
 const participants=['a','b','c','d','e'].map(participant);
 service.directory.bind=(_surface,ids)=>participants.filter(role=>ids.includes(role.characterId));
 const backdrop={id:'test.collection:break',collectionId:'test.collection',name:'休息室',
  layout:{seats:participants.map(role=>({characterId:role.characterId})),beatsPerRound:2}};
 const backdropCatalog={get:()=>backdrop};
 await assert.rejects(service.start({backdropId:'break',ids:['a','b']}),/集合包/);
 await assert.rejects(service.start({backdropId:backdrop.id,backdropCatalog,ids:['a','missing']}),/站位/);
 const {sessionId}=await service.start({backdropId:backdrop.id,backdropCatalog,ids:participants.map(role=>role.characterId)});
 const recorded=store.session(sessionId);
 assert.equal(recorded.collectionScene,backdrop.id);
 assert.equal(recorded.participants.length,5);
 assert.equal(new Store(root).session(sessionId).participants.length,5);
});
test('collection scripts play offline in order, await a cue and save the completed performance', async t => {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-script-chat-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {service,store}=serviceFixture(root);
 const cast=['a','b','c'].map(participant);
 service.directory.bind=(_surface,ids)=>cast.filter(role=>ids.includes(role.characterId));
 service.directory.valid=()=>true;
 service.plugins.get=()=>{throw Error('script must play offline');};
 const cues=[];
 service.presentWindow=async ()=>{cues.push(service.active.live.cue);};
 const backdrop={id:'test.collection:break', collectionId:'test.collection', script:[
  {speaker:'a',text:'茶泡好了。',camera:'wide'},
  {speaker:'b',text:'谢谢。',action:'尝了一口点心',motion:'eat',waitFor:'continue'},
 ]};
 const input={backdropId:backdrop.id,backdropCatalog:{get:()=>backdrop}};
 await assert.rejects(service.start({...input,ids:['a','c']}),/全部发言角色/);
 const {sessionId}=await service.start({...input,ids:['a','b']});
 const session=service.active;
 service.playScript(session);
 await session.task;
 assert.equal(session.stage,'waiting');
 assert.equal(session.scriptIndex,1);
 assert.throws(()=>service.finishScript(),/尚未演完/);
 service.scenarioTurn({},true);
 await session.task;
 assert.deepEqual(cues.map(cue=>[cue.camera,cue.motion]),[['wide',undefined],[undefined,'eat']]);
 service.finishScript();
 const finished=store.session(sessionId);
 assert.equal(finished.status,'completed');
 assert.deepEqual(finished.lines.map(line=>line.text),['茶泡好了。','（尝了一口点心） 谢谢。']);
});
test('autonomy waits a full interval then idle, missing pairs remain enabled',()=>temporary(root=>{const f=serviceFixture(root);f.service.settingsChange({autonomous:true,intervalMinutes:1});assert.equal(f.service.status().code,'interval');f.setNow(1060001);f.setIdle(0);assert.equal(f.service.status().code,'idle');f.setIdle(100);assert.equal(f.service.status().code,'ready');for(const r of f.rows)r.eligible=false;assert.equal(f.service.status().code,'roles');assert.equal(f.store.data.settings.autonomous,true);}));
test('desktop do not disturb pauses autonomy without changing its saved preference',()=>temporary(root=>{const f=serviceFixture(root);let quiet=true;f.service.runtimeServices={quiet:()=>quiet};f.service.settingsChange({autonomous:true,intervalMinutes:1});f.setNow(1060001);assert.equal(f.service.status().code,'quiet');assert.equal(f.store.data.settings.autonomous,true);quiet=false;assert.equal(f.service.status().code,'ready');}));
test('pair selection skips lone monitor, respects exclusions and favours least used',()=>temporary(root=>{const f=serviceFixture(root);assert.equal(f.service.pair().length,0);f.setNow(1060000);assert.deepEqual(f.service.pair().map(r=>r.characterId),['a','b']);f.service.lastUsed.set('a',100);assert.deepEqual(f.service.pair().map(r=>r.characterId),['b','c']);f.store.change(v=>v.settings.excluded=['b','c']);assert.equal(f.service.pair().length,0);}));
test('rolling hour cap, changed interval and restart never catch up missed calls',()=>temporary(root=>{const f=serviceFixture(root);f.service.settingsChange({autonomous:true,intervalMinutes:20});f.setNow(10000000);f.store.change(v=>{v.settings.attempts=[8000000,8500000,8700000];v.settings.lastAttempt=8700000;});assert.equal(f.service.status().code,'interval');f.service.settingsChange({intervalMinutes:1});assert.equal(f.service.status().code,'interval');f.service.started=10000000;f.setNow(10030000);assert.equal(f.service.status().code,'interval');}));
test('new or newly unbusy pets must independently remain eligible for sixty seconds',()=>temporary(root=>{const f=serviceFixture(root);f.service.observeEligibility();f.setNow(1060000);assert.equal(f.service.pair().length,2);assert.equal(f.service.pair(3).length,3);f.rows[1].eligible=false;f.rows[2].eligible=false;f.rows[3].eligible=false;f.service.observeEligibility();f.setNow(1120000);f.rows[1].eligible=true;f.rows[2].eligible=true;assert.equal(f.service.pair().length,0);f.setNow(1180000);assert.equal(f.service.pair().length,2);f.rows[1].generation='restarted';assert.equal(f.service.pair().length,0);}));

test('whole rounds require an exact roster and accept action-only or single-role plain replies',()=>{
 const {readRound}=require('../../dist/runtime/shared-chat/context.cjs');
 const order=['first','second','third'];
 const turns=[{speaker:'first',text:'喝茶。'},{speaker:'second',action:'倒茶',motion:'nod'},{speaker:'third',text:'谢谢！'}];
 const payload=(content,finish_reason='stop')=>({choices:[{message:{content},finish_reason}]});
 const batch=value=>payload(JSON.stringify({turns:value}));
 const usage={prompt_tokens:12345,completion_tokens:1234,total_tokens:13579};
 const round=readRound({...batch(turns),usage},order);
 assert.deepEqual(round.map(line=>line.usage),[usage,undefined,undefined]);
 assert.deepEqual(readRound(batch(turns),order)[1],{text:'',action:'倒茶',motion:'nod'});
 const beats=[{speaker:'first',text:'等等',pauseMs:20},{speaker:'first',text:'来了'}];
 assert.deepEqual(readRound(payload(JSON.stringify({beats})),order).map(row=>row.speaker),['first','first']);
 assert.throws(()=>readRound(payload(JSON.stringify({beats:[{...beats[0],pauseMs:-1}]})),order),/时间/);
 assert.throws(()=>readRound(payload(JSON.stringify({beats:[{...beats[0],speaker:'outsider'}]})),order),/发言人/);
 assert.deepEqual(readRound(payload('```json\n{"action":"倒茶"}\n```'),['first']),[{text:'',action:'倒茶',motion:'none'}]);
 assert.deepEqual(readRound(payload('好。'),['first']),[{text:'好。',action:'',motion:'none'}]);
 assert.deepEqual(readRound(payload('{"text":"好。","action":"nod"}'),['first']),[{text:'好。',action:'',motion:'nod'}]);
 assert.equal(readRound(payload('{"text":"好。","stageMark":"窗边"}'),['first'],{first:['窗边']})[0].stageMark,'窗边');
 assert.equal(readRound(payload('{"text":"好。","stageMark":"窗边"}'),['first'],{second:['窗边']})[0].stageMark,undefined);
 assert.throws(()=>readRound(batch([turns[1],turns[0],turns[2]]),order),/顺序/);
 assert.throws(()=>readRound(batch([turns[0],turns[0],turns[2]]),order),/顺序/);
 assert.throws(()=>readRound(batch([{...turns[0],speaker:'outsider'},...turns.slice(1)]),order),/顺序/);
 assert.throws(()=>readRound(batch(turns.slice(1)),order),/角色数量/);
 assert.throws(()=>readRound(batch([{speaker:'first'},...turns.slice(1)]),order),/没有台词或动作/);
 assert.throws(()=>readRound(payload(JSON.stringify({turns}),'length'),order),/输出达到上限/);
});
test('offline confirmation respects the formal profile lease without spawning a runtime',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-chat-'));
 try{const {ProfileRepository}=require('../../dist/runtime/platform/profile-repository.cjs'),{ProfileLeases}=require('../../dist/runtime/platform/ownership.cjs'),{Memory}=require('../../dist/runtime/shared-chat/memory.cjs'),profiles=new ProfileRepository(root),leases=new ProfileLeases(),worldId=crypto.randomUUID(),binding=profiles.bindPrimary({schemaVersion:1,characterId:'test.actor',packageVersion:'1.0.0'},{worldId}),p={characterId:'test.actor',version:'1.0.0',profileId:binding.binding.profile.profileId};
  const {ProfileDatabase}=require('../../dist/runtime/platform/profile-database.cjs'),file=path.join(root,'desket.db');
  let database=new ProfileDatabase(file);
  try{
   const settings={database},memory=new Memory({settings,profiles,leases,worldId,plugins:{get:()=>({})},controller:{view:()=>({instances:[]})},library:{resolve:()=>({manifest:{packageVersion:'1.0.0'}})}}),taken=leases.acquire(binding.binding),input={source:'multi-chat:lease-test',text:'今天一起休息。',names:['甲','乙']};
   await assert.rejects(memory.put(p,input),/写入者/);
   assert.deepEqual(database.listMemories(p.profileId),[]);
   taken.release();
   const result=await memory.put(p,input);
   assert.ok(result.id);
   database.close();
   settings.database=database=new ProfileDatabase(file);
   assert.equal((await memory.put(p,input)).duplicate,true);
   assert.deepEqual(database.listMemories(p.profileId).map(row=>row.id),[result.id]);
   assert.deepEqual(JSON.parse(fs.readFileSync(path.join(binding.dataRoot,'companion.json'),'utf8')).memories,[]);
  }finally{database.close();}
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('partial memory confirmation locks text and retries only failed targets',async()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'pet-live-chat-'));
 try{const {Memory}=require('../../dist/runtime/shared-chat/memory.cjs'),store=new Store(root),r=record();r.status='completed';r.candidates=[{id:'candidate',text:'大家一起休息'}];store.record(r);const calls=[],memory=new Memory({store,profiles:{findPrimary:id=>({profile:{profileId:r.participants.find(p=>p.characterId===id).profileId}})}});memory.put=async p=>{calls.push(p.characterId);if(p.characterId==='b'&&calls.length===2)throw Error('busy');return {id:p.characterId};};
  const input={sessionId:r.id,candidateId:'candidate',text:'大家一起休息',targets:['a','b']};let result=await memory.confirm(input);assert.deepEqual(result.results.map(r=>r.ok),[true,false]);await assert.rejects(memory.confirm({...input,text:'改写已保存内容'}),/锁定/);result=await memory.confirm(input);assert.ok(result.results.every(r=>r.ok));assert.deepEqual(calls,['a','b','b']);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
test('shared context selects the bound profile worldbook and manual relationships, excludes conditioned lore and private data',()=>temporary(root=>{
 const W=require('../../dist/runtime/worldbook.cjs'),Context=require('../../dist/runtime/shared-chat/context.cjs'),a=participant('a'),b=participant('b'),book=W.empty('a');book.entries=[{id:'public',title:'共同资料',content:'allowed-worldbook-content',keywords:[],always:true,enabled:true,priority:1}];
 const profile={summary:'角色介绍',relationships:[{id:'known',role:'朋友',summary:'allowed-manual-relation'},{id:'conditional',conditions:['not-proven'],summary:'forbidden-conditional'}]},pack={read:name=>({profile,persona:{roleInstruction:'allowed-persona',responseInstruction:'自然说话'},appearance:{}}[name])};
 const settings={resolveApi:()=>({enabled:true,baseUrl:'http://127.0.0.1:12345/v1',model:'local',maxOutputTokens:600}),resolve:()=>({view:{profileId:a.profileId,worldbook:{book}},persona:{notes:'allowed-custom-persona'},history:['private-history'],memories:['private-memory']}),collectionBook:()=>({snapshot:()=>null}),content:{groupFor:()=> 'ungrouped'},series:{versions:()=>new Map(),context:()=>({}),resolve:()=>({characterId:'b',status:'manual'})}};
 const request=Context.build({settings,library:{resolve:()=>pack},root,role:a,participants:[a,b],session:{topic:'休息',lines:[]}}),text=JSON.stringify(request.messages);
 for(const word of ['allowed-worldbook-content','allowed-manual-relation','allowed-persona','allowed-custom-persona'])assert.ok(text.includes(word),word);for(const word of ['forbidden-conditional','private-history','private-memory'])assert.ok(!text.includes(word),word);
 settings.resolve=()=>({view:{profileId:crypto.randomUUID()},persona:{}});assert.throws(()=>Context.build({settings,library:{resolve:()=>pack},root,role:a,participants:[a,b],session:{topic:'休息',lines:[]}}),/身份/);
}));

test('persistent text groups replan after input during typing, then reopen without replay',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-im-group-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {service,store}=serviceFixture(root), cast=['a','b'].map(participant);
 const provider={};service.plugins.get=()=>provider;
 service.directory.bind=()=>cast;service.directory.valid=()=>true;
 service.request=(_,role,run)=>run();
 const context=require('../../dist/runtime/shared-chat/context.cjs');
 const build=context.buildRound;
 t.after(()=>{context.buildRound=build;});
 const drafts=[];
 context.buildRound=({session,unsent})=>{drafts.push(unsent);return session.lines.map(l=>l.text);};
 const calls=[];
 service.generate=async history=>{
  calls.push(history);
  const beat={name:'b',speaker:'b',text:'好',delayMs:1};
  return {beats:calls.length===1?[beat,{...beat,text:'旧回复',delayMs:2000}]:[beat],continue:false};
 };
 const {sessionId}=await service.start({ids:['a','b'],topic:''});
 assert.equal(service.active,null);
 service.sendGroup(sessionId,'今天见');
 const ready=Promise.withResolvers();
 service.changed=()=>{if(service.active?.typing&&service.active.row.lines.length===2)ready.resolve();};
 await ready.promise;
 service.insert('等一下');service.insert('改成明天');
 assert.deepEqual(store.session(sessionId).lines.map(l=>l.text),['今天见','好','等一下','改成明天']);
 await service.active.task;
 assert.equal(service.active,null);
 assert.deepEqual(calls[1],['今天见','好','等一下','改成明天']);
 assert.deepEqual(drafts[1],[{speaker:'b',text:'旧回复'}]);
 service.sendGroup(sessionId,'还有人吗');
 await service.active.task;
 assert.deepEqual(new Store(root).session(sessionId).lines.map(l=>l.text),['今天见','好','等一下','改成明天','好','还有人吗','好']);
});

test('delayed group follow-up yields to a new user message without spending another request',async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-im-delay-'));
 t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const {service,store}=serviceFixture(root),cast=['a','b'].map(participant);
 const provider={};service.plugins.get=()=>provider;
 service.directory.bind=()=>cast;service.directory.valid=()=>true;
 service.request=(_,role,run)=>run();
 const context=require('../../dist/runtime/shared-chat/context.cjs');
 const build=context.buildRound;
 t.after(()=>{context.buildRound=build;});
 context.buildRound=({session})=>session.lines.map(l=>l.text);
 let calls=0;
 service.generate=async()=>{
  calls++;
  return {beats:[{name:'b',speaker:'b',text:calls===1?'我看看':'知道啦',delayMs:1}],continue:calls===1,followUpMs:30000};
 };
 const ready=Promise.withResolvers();
 service.changed=()=>{if(service.active?.stage==='waiting')ready.resolve();};
 const {sessionId}=await service.start({ids:['a','b'],topic:'散步'});
 await ready.promise;
 service.sendGroup(sessionId,'改天吧');
 await service.active.task;
 assert.equal(calls,2);
 assert.deepEqual(store.session(sessionId).lines.map(row=>row.text),['我看看','改天吧','知道啦']);
});

test('IM group host sends the Core prompt over HTTP and accepts a quiet response after reopening', async t=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'desket-im-transport-'));
 const requests=[];
 const server=require('node:http').createServer(async(req,res)=>{
  let text='';for await(const chunk of req)text+=chunk;
  const input=JSON.parse(JSON.parse(text).messages.at(-1).content);
  requests.push(input);
  const beats=requests.length===1?[{speaker:'b',text:'周六有空',typingMs:1,quote:input.recent.at(-1).id}]:[];
  res.setHeader('content-type','application/json');
  res.end(JSON.stringify({choices:[{message:{role:'assistant',content:JSON.stringify({beats,continue:false})},finish_reason:'stop'}]}));
 });
 t.after(()=>{server.close();fs.rmSync(root,{recursive:true,force:true});});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const {service,store}=serviceFixture(root),cast=['a','b'].map(participant),provider={};
 service.plugins.get=()=>provider;
 service.directory.bind=()=>cast;service.directory.valid=()=>true;
 service.budget={scope:(_,signal,run)=>run()};
 service.library={resolve:()=>({read:key=>({profile:{summary:'测试'},persona:{roleInstruction:'用短句'},appearance:{}}[key])})};
 service.settings={resolveApi:()=>({enabled:true,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'mock',maxOutputTokens:1000,timeoutMs:5000}),
  resolve:id=>({view:{profileId:cast.find(row=>row.characterId===id).profileId},persona:{},history:['private-history']}),
  content:{groupFor:()=> 'ungrouped'},series:{versions:()=>new Map(),context:()=>({})}};
 const {sessionId}=await service.start({ids:['a','b'],topic:''});
 service.sendGroup(sessionId,'@b 周五见？');
 service.sendGroup(sessionId,'改成周六');
 await service.active.task;
 assert.equal(service.active?.failure?.message,undefined);
 assert.equal(requests.length,1);
 assert.deepEqual(requests[0].mentioned,['b']);
 assert.ok(!JSON.stringify(requests[0]).includes('private-history'));
 assert.equal(store.session(sessionId).lines.at(-1).text,'「你 · 改成周六」\n周六有空');
 service.sendGroup(sessionId,'好，晚安');
 await service.active.task;
 assert.equal(store.session(sessionId).status,'completed');
 assert.equal(store.session(sessionId).lines.length,4);
 assert.equal(requests.length,2);
});

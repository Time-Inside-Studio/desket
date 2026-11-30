// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const Canon=require('../dist/runtime/canon.cjs'),S=require('../dist/runtime/state.cjs'),P=require('../dist/runtime/resource-presets.cjs');
const {CharacterSession}=require('../dist/runtime/character-state.cjs'),Mem=require('../dist/runtime/companion-store.cjs'),Events=require('../dist/runtime/important-events.cjs');
const {Companion}=require('../dist/runtime/companion-runtime.cjs');
test('current premise paraphrases are corrected while past, quoted and hypothetical statements survive',()=>{
  for(const text of ['我们只是同事，没在谈恋爱。','我们没有在一起。','我们不算恋人。','我是一只猫兽人。','我们已经有一个孩子了。','狸丸是我的前任，这些回忆我一直没忘。','我从来不玩游戏，也不喜欢游戏。'])assert.equal(Canon.validateResponse(text).ok,false,text);
  for(const text of ['我没说过我们已经结婚。','别说“我们已经结婚”，还没入籍。','那时候我们没有交往。','要是我们已经结婚，就另说。','我不是猫兽人。','今天不想玩游戏。'])assert.equal(Canon.validateResponse(text).ok,true,text);
  assert.match(Canon.fallback({}, {reason:'unconfirmed-marriage'}).text,/还没有/);
});
test('local memory concepts recall synonyms, merge supported duplicate facts and forget their paraphrases',()=>{
  const d=Mem.defaults(),m=Mem.putMemory(d,{text:'我不喝咖啡，喝了会睡不着。',sources:['one'],pinned:true});
  assert.equal(Mem.retrieve(d,'推荐一杯拿铁吧')[0].id,m.id);assert.equal(Mem.retrieve(d,'今晚喝点什么？')[0].id,m.id);
  Mem.putMemory(d,{text:'我不能喝拿铁。',sources:['two']});assert.equal(d.memories.length,1);assert.deepEqual(m.sources,['one','two']);
  Mem.forget(d,m.id);assert.equal(Mem.putMemory(d,{text:'我不喝美式咖啡。'}),null);
  assert.ok(Mem.putMemory(d,{text:'我喜欢喝咖啡。'}));
});
function run(c,text){const p=c.prepareTurn('test-'+c.revision,null,{...c.versions},P,c.epoch,text);if(p){assert.ok(c.validatePlan(p.events,P));for(const e of p.events)assert.ok(c.commit(e.id,e.revision));}return p;}
for(const outfit of ['work','casual'])for(const pose of ['standing','sitting','back-standing','back-sitting'])test(`${outfit} ${pose}: trousers return survives saving and retains its original family`,()=>{
  let c=new CharacterSession({...S.defaults().settings,outfit,pose,adultMode:true,autoSleep:false},'home',pose,'desktop');
  assert.ok(run(c,'脱下上衣；继续脱裤子'));assert.equal(c.settings.outfit,'underwear');
  const saved=S.normalize({settings:c.settings});c=new CharacterSession(saved.settings,'home',pose,'desktop');
  assert.ok(run(c,'穿回裤子'));assert.equal(c.settings.outfit,outfit);assert.equal(c.settings.pose,pose);
  assert.ok(run(c,'穿回上衣'));assert.equal(c.settings.outfit,outfit);
});
test('unknown trousers source and an outfit lock cannot be bypassed',()=>{
  const c=new CharacterSession({...S.defaults().settings,outfit:'underwear',adultMode:true},'home');
  assert.equal(run(c,'穿回裤子'),null);assert.equal(c.lastPreparation.reason,'pants-source-unknown');
  const known=new CharacterSession({...S.defaults().settings,adultMode:true},'home');run(known,'脱下上衣；脱下裤子');known.manual({lock:'outfit'},P);assert.equal(run(known,'穿回裤子'),null);
});
test('desktop reminders wait for a receipt and do not block the QQ channel',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-reminder-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  let visible=false;const calls=[];const c=new Companion({root,deliver:async item=>{calls.push(item.channel);return {status:item.channel==='qq'?'queued':visible?'presented':'deferred'};}});
  c.qq={bound:()=>true,summary:()=>({})};await c.command('event:save',{title:'测试',when:'2026-11-02T12:00',channel:'both',generate:false});const now=Events.parse('2026-11-02T12:00');
  await c.tick(now);let job=Object.values(c.store.data.occurrences)[0];assert.equal(job.delivered,false);assert.equal(job.channels.qq.status,'queued');
  visible=true;await c.tick(now+1);job=Object.values(c.store.data.occurrences)[0];assert.equal(job.delivered,false);assert.equal(job.channels.desktop.status,'done');assert.deepEqual(calls,['desktop','qq','desktop']);
});
test('long structured replies expose a truncation diagnostic without corrupting their spans',()=>{
  const full='用于检查长回复边界。'.repeat(250),r=require('../dist/runtime/dialogue-result.cjs').decode(JSON.stringify({segments:[{text:full,emotion:'neutral'}]}));
  assert.ok(r.diagnostic.truncated);assert.equal(r.diagnostic.generatedChars,full.length);assert.equal(r.presentation.at(-1).end,r.text.length);
});
test('usage rollups count a request once and keep unknown usage separate from configured price',()=>{
  const Usage=require('../dist/runtime/model-usage.cjs'),items=[],row={role:'dialogue',model:'local-fixture',time:Date.now(),status:'success',diagnostic:{usage:{prompt_tokens:100,completion_tokens:50}}};
  Usage.record(items,row);Usage.record(items,row);Usage.record(items,{...row,countedUsage:false,status:'cancelled',diagnostic:{}});
  assert.equal(items.length,1);assert.equal(items[0].calls,2);assert.equal(items[0].input,100);assert.equal(items[0].output,50);assert.equal(items[0].unknown,1);assert.equal(items[0].cancelled,1);assert.throws(()=>Usage.price({model:'fixture',input:-1,output:1,currency:'CNY'}));
});
const vm=require('node:vm');
test('mixed past/current statements and unrelated subjects retain their scope',()=>{
  for(const text of ['以前我们没有交往，但我们现在没有在一起。','我和你并非恋人。','我不认识其他人，我是一只猫兽人。'])assert.equal(Canon.validateResponse(text).ok,false,text);
  for(const text of ['他和女朋友已经有一个孩子了。','我不是猫兽人，也不是人类。','如果我们已经结婚，你觉得怎样？'])assert.equal(Canon.validateResponse(text).ok,true,text);
});
test('recent serious touch stops only carry over to the same action and are replaced by explicit renewed permission',()=>{
  const Mood=require('../dist/runtime/mood-plan.cjs'),history=[{role:'user',content:'摸你的尾巴'},{role:'assistant',content:'别碰尾巴，弄疼我了。'}];
  assert.equal(Mood.turnEvent({text:'我继续摸你的尾巴',history}).kind,'boundary-touch');
  for(const text of ['我继续摸你的头','他继续摸自己的尾巴','如果我继续摸你的尾巴呢？'])assert.notEqual(Mood.turnEvent({text,history}).kind,'boundary-touch',text);
  history.push({role:'assistant',content:'现在不疼了，可以摸尾巴。'});assert.notEqual(Mood.turnEvent({text:'我继续摸你的尾巴',history}).kind,'boundary-touch');
});
test('effective context separates the selected clothing, location and expired activity',()=>{
  const Context=require('../dist/runtime/role-context.cjs'),Daily=require('../dist/runtime/daily.cjs'),state=S.defaults();state.settings.helmet=true;state.activity={kind:'work',until:100};
  assert.equal(Context.effective(state,null,101).scene,'home');assert.equal(Context.effective(state,null,101).stats.activity,null);
  const session={location:'festival',effective:s=>({...s,settings:{...s.settings,outfit:'casual'}})},current=Context.effective(state,session,50);
  assert.equal(current.stats.settings.outfit,'casual');assert.equal(current.scene,'festival');assert.equal(current.activity.kind,'work');
  for(let i=0;i<3;i++){const result=Daily.reaction(state,'massage');if(result)assert.doesNotMatch(result.text,/今天搬|搬的东西/);}
});
test('transport initializes every window, invalidates revisions and preload hydrates cached recipes',()=>{
  const {StateTransport}=require('../dist/runtime/state-transport.cjs'),transport=new StateTransport(),a={},b={},first={settings:{outfit:'work'},appearanceEdits:{revision:1,entries:{one:'recipe'}}};
  assert.ok(transport.packet(a,first).appearanceEdits);assert.equal(transport.packet(a,first).appearanceEdits,undefined);assert.ok(transport.packet(b,first).appearanceEdits);
  assert.ok(transport.packet(a,{...first,appearanceEdits:{revision:2,entries:{two:'new'}}}).appearanceEdits);
  let api,listener;const ipc={invoke:async()=>first,on:(event,cb)=>{if(event==='state:update')listener=cb;},send(){}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/electron/pet-preload.cjs'),'utf8'),{require:()=>({contextBridge:{exposeInMainWorld:(_,value)=>api=value},ipcRenderer:ipc})});
  return api.get().then(()=>{let result;api.onUpdate(value=>result=value);listener(null,{settings:{outfit:'casual'}});assert.equal(result.appearanceEdits.entries.one,'recipe');});
});
test('late touch candidate preserves real local priority and does not consume a special line',t=>{
  const dialogueInteraction=require('../dist/runtime/interaction.js').createInteraction({rules:require('../assets/interaction-rules.json')});t.after(()=>dialogueInteraction.dispose());
  const source=fs.readFileSync(path.join(__dirname,'../dist/runtime/main.cjs'),'utf8'),code=source.slice(source.indexOf('function beginTouch('),source.indexOf('function touchPart('));
  const state=S.defaults(),settings={...state.settings};let options,picks=0,spoken;
  const sandbox={dialogueInteraction,storyRuntime:{active:null},require,crypto:require('node:crypto'),structuredClone,Date,Math,quitting:false,suspended:false,chatController:null,bathSession:null,sceneSession:null,sceneWindow:null,sceneContext:null,state,pet:{isVisible:()=>true},lastInteraction:0,replyInteraction:{blocked:()=>false},S:{...S,partInteract:()=>({text:'听见了，等一下。',touchOverride:true})},touchGenerator:{current:{promise:Promise.resolve()}},touchLibrary:{playable:()=>[],pick:()=>{picks++;return {text:'继续摸吧'};}},touchSetup:()=>({context:{key:'stable'}}),currentPose:()=>settings.pose,sceneStats:()=>state,touchWaiter:{wait:(_,record,callbacks)=>{options={record,callbacks};}},broadcast(){},persist(){},speak:r=>spoken=r,chatDelivery:()=>({surface:'desktop'}),notify(){}};
  require('./helpers/interaction.cts')(sandbox);
  vm.runInNewContext(code,sandbox);sandbox.beginTouch('head');assert.equal(options.record.part,'crown');options.callbacks.ready(options.record);
  assert.equal(spoken.text,'听见了，等一下。');assert.equal(picks,0);
});
test('pinned unrelated facts remain eligible and unsupported multi-topic facts do not merge',()=>{
  const d=Mem.defaults();Mem.putMemory(d,{text:'生日是六月七日',pinned:true});assert.equal(Mem.retrieve(d,'今天晴天')[0].text,'生日是六月七日');
  Mem.putMemory(d,{text:'我不喜欢咖啡。'});Mem.putMemory(d,{text:'他不喜欢咖啡。'});Mem.putMemory(d,{text:'我不喜欢咖啡和牛奶。'});assert.equal(d.memories.length,4);
});
test('unrecognized reminder receipts remain uncertain across restart',async t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-receipt-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));let calls=0;
  const args={root,deliver:async()=>{calls++;return {status:'unrecognized'};}},c=new Companion(args),now=Events.parse('2026-11-02T12:00');
  await c.command('event:save',{title:'未确认展示',when:'2026-11-02T12:00',generate:false});await c.tick(now);assert.equal(Object.values(c.store.data.occurrences)[0].channels.desktop.status,'uncertain');await new Companion(args).tick(now+1000);assert.equal(calls,1);
});
test('preload captures recipe changes before page subscription and does not regress on a late state:get',async()=>{
  const listeners=[],replies=[];let api;const ipc={invoke:()=>new Promise(r=>replies.push(r)),on:(event,fn)=>{if(event==='state:update')listeners.push(fn);},send(){}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/electron/pet-preload.cjs'),'utf8'),{require:()=>({contextBridge:{exposeInMainWorld:(_,value)=>api=value},ipcRenderer:ipc})});
  const pending=api.get(),fresh={revision:2,entries:{fresh:true}};for(const fn of listeners)fn(null,{appearanceEdits:fresh});replies.shift()({settings:{outfit:'work'},appearanceEdits:{revision:1,entries:{old:true}}});
  assert.equal((await pending).appearanceEdits.revision,2);let seen;api.onUpdate(s=>seen=s);for(const fn of listeners)fn(null,{settings:{outfit:'casual'}});assert.equal(seen.appearanceEdits.entries.fresh,true);
});

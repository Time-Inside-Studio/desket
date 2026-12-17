// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http');
const Log=require('../../dist/runtime/model-log.cjs'),Models=require('../../dist/runtime/model-routes.cjs'),Rules=require('../../dist/runtime/prompt-rules.cjs');
const Packs=require('../../dist/runtime/character-pack.cjs'),{createCanon}=require('../../dist/runtime/canon-factory.cjs'),{createMood}=require('../../dist/runtime/mood-plan-factory.cjs');
const {createPresentationRuntime}=require('../../dist/runtime/plugins/presentation-runtime.cjs');
const {createAI}=require('../../dist/runtime/ai-factory.cjs'),{Companion}=require('../../dist/runtime/companion-runtime.cjs');
function fixture(t){const root=fs.mkdtempSync(path.join(os.tmpdir(),'a06-context-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));return root;}
function services(t){const pack=require('../fixtures/companion.cts').pack,canon=createCanon({pack}),base=createMood({pack,canon}),presentation=createPresentationRuntime(),role=presentation.create({pack});
  t.after(()=>{role.dispose();presentation.close();});
  const state=require('../../dist/runtime/state.cjs').createStateContext({characterId:pack.manifest.characterId,adapter:pack.manifest.runtime.adapter,appearance:role.appearance,persona:pack.read('persona'),appearanceRules:pack.read('appearanceRules'),services:{canon,dialogue:require('../../dist/runtime/dialogue-factory.cjs').createDialogue({pack,canon,composition:role.composition,interaction:require('../../dist/runtime/interaction.js').createInteraction({rules:pack.read('interactionRules')})}),daily:require('../../dist/runtime/daily-factory.cjs').createDaily({behavior:pack.read('behavior'),canon})}});
  t.after(()=>state.dispose());return {pack,canon,mood:base,characterState:role.attach(state).characterState};
}
test('explicit preview uses supplied services for chat/Jev and never invokes the legacy Mood or CharacterState',t=>{
  const {mood,characterState}=services(t),active=Packs.active;
  Packs.active=()=>{throw Error('legacy active role reached');};t.after(()=>{Packs.active=active;});
  const first=Rules.createPromptRules({mood:{...mood,structuredInstruction:'FIRST_ROLE',planningPolicy:'FIRST_POLICY'},characterState:{...characterState,instruction:'FIRST_APPEARANCE'}});
  const second=Rules.createPromptRules({mood:{...mood,structuredInstruction:'SECOND_ROLE',planningPolicy:'SECOND_POLICY'},characterState:{...characterState,instruction:'SECOND_APPEARANCE'}});
  for(const preview of [first,second,first]){
    const which=preview===first?'FIRST':'SECOND',other=which==='FIRST'?'SECOND':'FIRST';
    assert.match(preview.describe('dialogue'),new RegExp(which+'_ROLE'));assert.doesNotMatch(preview.describe('dialogue'),new RegExp(other+'_ROLE'));
    for(const provider of ['chat','jev'])for(const appearance of [false,true]){
      const text=preview.describe('presentation',{config:{provider,prompt:'PRIVATE_DRAFT'},appearance});
      assert.doesNotMatch(text,/PRIVATE_DRAFT|legacy mood reached/);assert.equal(text.includes(which+'_APPEARANCE'),appearance);assert.doesNotMatch(text,new RegExp(other+'_APPEARANCE'));
    }
    assert.match(preview.describe('memory'),/sourceId/);
  }
  assert.throws(()=>Rules.createPromptRules({mood}),/显式/);assert.throws(()=>Rules.createPromptRules({mood,characterState:{}}),/显式/);
});
test('bound loggers isolate interleaved async work, old completion, clear, close and a newly active legacy store',async t=>{
  const root=fixture(t),a=new Log.Store(path.join(root,'a.json')),b=new Log.Store(path.join(root,'b.json')),la=Log.createLogger({store:a}),lb=Log.createLogger({store:b});t.after(()=>{a.dispose();b.dispose();});
  let resume;const wait=new Promise(r=>resume=r);
  const old=la.scope(()=>la.track('old',{},[],async trace=>{trace.note({stage:'pending'});await wait;la.note('late',{owner:'a'});}));
  await lb.scope(async()=>{lb.note('b1',{});await Promise.resolve();lb.note('b2',{});});
  const legacy=Log.init(path.join(root,'legacy.json'));t.after(()=>legacy.dispose());resume();await old;
  assert.deepEqual(a.rows.map(r=>r.role),['old','late']);assert.deepEqual(b.rows.map(r=>r.role),['b1','b2']);assert.equal(legacy.rows.length,0);
  assert.ok(a.rows[0].turn);assert.equal(a.rows[0].turn,a.rows[1].turn);assert.equal(b.rows[0].turn,b.rows[1].turn);assert.notEqual(a.rows[0].turn,b.rows[0].turn);
  const cleared=a.start('cleared');a.clear();cleared.end('success');assert.equal(a.rows.length,0);
  const trace=a.start('closing');a.dispose();const bytes=fs.readFileSync(a.file);trace.end('error');await la.track('after',{},[],async()=>{});la.note('after',{});
  assert.deepEqual(fs.readFileSync(a.file),bytes);assert.equal(legacy.rows.length,0);lb.note('still-open',{});assert.equal(b.rows.at(-1).role,'still-open');
  assert.throws(()=>Log.createLogger({store:{}}),/显式/);
});
test('explicit logger retains failed flush for retry without redirecting or losing buffered records',t=>{
  const root=fixture(t),file=path.join(root,'logs.json'),store=new Log.Store(file),logger=Log.createLogger({store});
  fs.mkdirSync(file+'.tmp');logger.note('buffered',{apiKey:'private'});assert.match(store.error,/写入失败/);assert.throws(()=>store.dispose(),/写入失败/);assert.equal(store.closed,undefined);
  fs.rmdirSync(file+'.tmp');store.dispose();assert.equal(JSON.parse(fs.readFileSync(file)).rows[0].role,'buffered');assert.doesNotMatch(fs.readFileSync(file,'utf8'),/private/);
});
test('bound AI, Companion, routes, diagnostics and memory fallback never use mutable legacy logging',async t=>{
  const root=fixture(t),s=services(t),store=new Log.Store(path.join(root,'bound.json')),logger=Log.createLogger({store});t.after(()=>store.dispose());
  const legacy=Log.init(path.join(root,'legacy.json'));t.after(()=>legacy.dispose());
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;if(req.method==='GET'){res.end(JSON.stringify({data:[{id:'fixture'}]}));return;}
    const body=JSON.parse(raw),content=body.model==='memory-bad'?'invalid':body.model==='memory'?' {"memories":[]}':body.model==='planner'?JSON.stringify({expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal'}):body.model==='presentation'?' {"expression":"neutral"}':'嗯，我在。';
    res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}));
  });await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const baseUrl=`http://127.0.0.1:${server.address().port}/v1`,config={baseUrl,model:'planner',provider:'chat',enabled:true};
  const routes=Models.createMoodRoutes({...s,logger}),ai=createAI({...s,touchDialogue:require('../../dist/runtime/touch-dialogue-factory.cjs').createTouchDialogue({pack:s.pack,interaction:require('../../dist/runtime/interaction.js').createInteraction({rules:s.pack.read('interactionRules')})}),logger});
  const c=new Companion({root,safe:{isEncryptionAvailable:()=>false},...s,logger});t.after(()=>c.stop());c.change(d=>{d.routes.presentation=config;d.routes.memory={...config,model:'memory'};});
  const saved={};for(const name of ['track','note','scope']){saved[name]=Log[name];Log[name]=()=>{throw Error('unbound legacy logging');};}t.after(()=>Object.assign(Log,saved));
  await c.generateTurn({text:'你好'},({signal})=>ai.reply({config:{...config,model:'dialogue'},text:'你好',signal}));
  await routes.presentation({...config,model:'presentation'},'','你好。','',undefined);
  assert.deepEqual(await routes.extract({...config,model:'memory'},'',[{id:'a',text:'我喜欢温水'}]),[]);
  await assert.rejects(routes.extract({...config,model:'memory-bad'},'',[{id:'a',text:'我喜欢温水'}]));
  await routes.listModels(config,'');await require('../../dist/runtime/ai-diagnostics.cjs').testConnection({...config,logger});
  await c.command('route:models',{role:'presentation',...config});await c.command('route:models',{role:'memory',...config,model:'memory'});await c.command('route:test',{role:'memory',...config,model:'memory'});
  assert.equal(legacy.rows.length,0);for(const role of ['dialogue','presentation','memory','probe','mood-validation','turn-ready'])assert.ok(store.rows.some(row=>row.role===role),role);
});

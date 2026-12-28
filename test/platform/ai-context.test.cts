// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),http=require('node:http');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createAI}=require('../../dist/runtime/ai-factory.cjs'),{createCanon}=require('../../dist/runtime/canon-factory.cjs'),{createTouchDialogue}=require('../../dist/runtime/touch-dialogue-factory.cjs');
function fixture(id){
  const data={persona:{roleInstruction:id+' role',evidenceInstruction:id+' evidence rule',responseInstruction:id+' response rule'},relationship:{label:id+' relationship',instruction:id+' premise',sceneInstruction:id+' scene',groups:[id+'-group'],branch:'none'},profile:{identity:{summary:id+' summary'},styleRules:[]},dialogue:{lines:[{id:id+'-source',actor:id+' actor',zhHans:id+' evidence'}]},canonRules:{outfitScene:{},sceneTerms:{home:'日常'},gates:{}},appearanceRules:{defaults:{outfit:id+'-coat'}},facts:{facts:[]}};
  const pack={manifest:{name:id+' name',identity:{actor:id+' actor'},characterId:'test.'+id,runtime:{adapter:'layered-v1'}},read:key=>data[key]};
  const interaction={labels:{[id==='a'?'crown':'torso']:id+' part'},canonicalPart:part=>part==='head'?'crown':part};
  const canon=createCanon({pack}),touchDialogue=createTouchDialogue({pack,interaction}),mood={instruction:()=>id+' mood',table:()=>[{id:'neutral'}],span:(start,end,emotion)=>({start,end,emotion,sweat:'none',tail:'calm'}),structuredInstruction:id+' structured rule'};
  return {options:{pack,canon,touchDialogue,mood},data,interaction,part:id==='a'?'head':'torso',stats:{settings:{outfit:id+'-coat',pose:'standing'},story:{}}};
}
async function provider(t){
  const requests=[];let respond=()=>({choices:[{message:{content:'safe response'}}]});
  const server=http.createServer(async(req,res)=>{let raw='';for await(const bytes of req)raw+=bytes;const body=JSON.parse(raw);requests.push(body);res.setHeader('Content-Type','application/json');const value=await respond(body);if(!res.destroyed)res.end(JSON.stringify(value));});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  return {requests,config:{baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-test',maxOutputTokens:1024},setRespond:fn=>respond=fn};
}
test('cold AI and touch-prompt wrappers plus explicit factories do not import legacy role services',()=>{
  const forbidden=new Set(['./character-pack.cjs','./canon.cjs','./relationship.cjs','./touch-dialogue.cjs','./interaction.js','./mood-plan.cjs']);
  function isolated(name){const file=path.resolve(__dirname,'../../dist/runtime',name),module={exports:{}},local=createRequire(file);vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,structuredClone,require:id=>{assert.ok(!forbidden.has(id),'implicit '+id);return id.endsWith('-factory.cjs')?isolated(id.slice(2)):local(id);}});return module.exports;}
  assert.equal(isolated('ai.cjs').outputBudget({text:'你好'}).tokens,512);assert.equal(typeof isolated('touch-dialogue.cjs').createTouchDialogue,'function');
  const f=fixture('a'),api=isolated('ai-factory.cjs').createAI(f.options);assert.equal(api.validateCanonResponse('safe').ok,true);
  const touch=isolated('touch-dialogue-factory.cjs').createTouchDialogue({pack:f.options.pack,interaction:f.interaction});assert.match(touch.buildPrompt({part:'head'}),/a premise/);
});
test('local time and daily context reach the model while detailed traces omit request and reply text', async t => {
  const server = await provider(t);
  const role = fixture('a');
  const events = [];
  const logger = { track: async (_name, _meta, _secrets, run) => run({
    request: value => events.push(value), response: value => events.push(value),
    note: value => events.push(value), end: (...args) => events.push(args),
  }) };
  const api = createAI({ ...role.options, logger });
  const realityContext = { generatedAt: Date.now(), timezone: 'Asia/Shanghai', offsetMinutes: 480, city: '虚构港' };
  await api.reply({ config: { ...server.config, realityContext }, text: '你好', stats: role.stats });
  const body = JSON.stringify(server.requests[0].messages);
  assert.match(body, /虚构港/);
  assert.match(body, /当地时间/);
  assert.doesNotMatch(JSON.stringify(events), /虚构港|safe response/);
});

test('concurrent A/B real HTTP chat and touch requests keep persona evidence mood and relationship selected',async t=>{
  const p=await provider(t),a=fixture('a'),b=fixture('b'),aa=createAI(a.options),ab=createAI(b.options),annotations=[];
  await Promise.all([aa.reply({config:p.config,text:'hello evidence a',stats:a.stats,onResult:r=>annotations.push(r)}),ab.reply({config:p.config,text:'hello evidence b',stats:b.stats,onResult:r=>annotations.push(r)})]);
  for(const id of ['a','b']){const body=p.requests.find(row=>row.messages.at(-1).content==='hello evidence '+id),system=body.messages.filter(row=>row.role==='system').map(row=>row.content).join('\n');for(const value of ['role','summary','evidence','mood','premise'])assert.ok(system.includes(id+' '+value),value);assert.ok(!system.includes((id==='a'?'b':'a')+' role'));assert.equal(body.max_tokens,512);}
  assert.deepEqual(annotations.map(r=>r.sourceIds[0]).sort(),['a-source','b-source']);
  await Promise.all([aa.reply({config:p.config,text:'unused',mode:'touch',touchContext:{part:a.part},stats:a.stats}),ab.reply({config:p.config,text:'unused',mode:'touch',touchContext:{part:b.part},stats:b.stats})]);
  for(const id of ['a','b']){const body=p.requests.find(row=>row.messages.at(-1).content.includes?.(id+' name'));assert.ok(body);assert.match(body.messages.at(-1).content,new RegExp(id+' part'));assert.equal(body.max_tokens,160);assert.ok(!body.messages.some(row=>String(row.content).includes('已交往同居的关系')));}
  assert.equal(p.requests.length,4);assert.throws(()=>b.options.touchDialogue.buildPrompt({part:'head'}),/未知/);
});
test('persona identity relationship and touch-label snapshots survive later source mutation and disabled reads',async t=>{
  const p=await provider(t),f=fixture('a'),api=createAI(f.options);f.data.persona.roleInstruction='changed role';f.data.relationship.instruction='changed premise';f.interaction.labels.crown='changed label';f.options.pack.manifest.name='changed name';f.options.pack.read=()=>{throw Error('late read');};f.options.touchDialogue.labels.crown='changed public label';
  await api.reply({config:p.config,text:'unused',mode:'touch',stats:f.stats,touchContext:{part:'head'}});
  const text=p.requests[0].messages.map(row=>row.content).join('\n');assert.match(text,/a role/);assert.match(text,/a premise/);assert.match(text,/a name/);assert.match(text,/a part/);assert.ok(!text.includes('changed'));
});
test('structured chat and library batches preserve selected annotations without mixing history',async t=>{
  const p=await provider(t),f=fixture('b'),api=createAI(f.options),seen=[];
  p.setRespond(()=>({choices:[{message:{content:'{"segments":[{"text":"safe response","emotion":"neutral"}]}'}}]}));
  const result=await api.replyTurn({config:p.config,text:'structured evidence',stats:f.stats,onResult:r=>seen.push(r)});assert.equal(result.text,'safe response');assert.ok(p.requests[0].messages.some(row=>row.content.includes?.('b structured rule')));assert.deepEqual(seen[0].sourceIds,['b-source']);
  p.setRespond(()=>({choices:[{message:{content:'{"parts":[]}'}}]}));const batch=await api.reply({config:p.config,text:'batch',mode:'touch-library',history:[{role:'user',content:'private old chat'}],stats:f.stats,maxTokens:2048,onResult:r=>seen.push(r)});
  assert.equal(batch,'{"parts":[]}');assert.equal(p.requests[1].max_tokens,2048);assert.ok(!JSON.stringify(p.requests[1]).includes('private old chat'));assert.equal(seen[1].status,'batch-evidence');assert.deepEqual(seen[1].sourceIds,['b-source']);assert.equal(p.requests.length,2);
});
test('selected Canon controls replacements and unavailable data blocks batches before transport',async t=>{
  const p=await provider(t),f=fixture('a'),base=f.options.canon,notes=[];
  const api=createAI({...f.options,canon:{...base,validateResponse:()=>({ok:false,reason:'a-only'}),fallback:()=>({text:'a replacement',sourceIds:['a-fallback'],factIds:[]})}});
  assert.equal(await api.reply({config:p.config,text:'test',stats:f.stats,onResult:r=>notes.push(r)}),'a replacement');assert.deepEqual(notes[0].sourceIds,['a-fallback']);assert.equal(notes[0].reason,'a-only');assert.equal(p.requests.length,1);
  const unavailable=createAI({...f.options,canon:{...base,buildContext:()=>({error:'a unavailable'}),fallbackText:'a offline'}});
  assert.equal(await unavailable.reply({config:p.config,text:'test',stats:f.stats}),'a offline');await assert.rejects(unavailable.reply({config:p.config,text:'batch',mode:'touch-library'}),/a unavailable/);assert.equal(p.requests.length,1);
});
test('cancelling A request leaves B usable and does not emit an A completion annotation',async t=>{
  const p=await provider(t),a=fixture('a'),b=fixture('b'),aa=createAI(a.options),ab=createAI(b.options),controller=new AbortController();let release,entered;
  const ready=new Promise(resolve=>entered=resolve);p.setRespond(body=>body.messages.at(-1).content==='hold a'?new Promise(resolve=>{release=resolve;entered();}):{choices:[{message:{content:'b response'}}]});
  let completions=0;const pending=aa.reply({config:p.config,text:'hold a',stats:a.stats,signal:controller.signal,onResult:()=>completions++});const rejected=assert.rejects(pending);await ready;controller.abort();await rejected;
  assert.equal(await ab.reply({config:p.config,text:'go b',stats:b.stats}),'b response');release({choices:[{message:{content:'late a'}}]});assert.equal(completions,0);assert.equal(p.requests.length,2);
});
test('invalid explicit services and persona fail instead of resolving the active role',()=>{
  const f=fixture('a');for(const key of ['canon','touchDialogue','mood'])assert.throws(()=>createAI({...f.options,[key]:null}),/缺少/);f.data.persona={};assert.throws(()=>createAI(f.options),/缺少/);assert.throws(()=>createTouchDialogue({pack:f.options.pack}),/缺少/);
});

test('packet and strict responses preserve multi-message plans beside the mood head', async t => {
  const p = await provider(t), f = fixture('a'), api = createAI(f.options);
  const plan = { version:1, continuation:'await-user', beats:[{kind:'message',text:'来。'}, {kind:'message',text:'好。',sceneAction:'kiss'}] };
  const head = {intent:'respond',happiness:1,desktopAction:'none'};
  const config = {...p.config, inlinePresentation:true,sceneState:{sceneKey:'room'},sceneActions:['kiss'],
    sceneChoices:['sample:garden'],sceneMarks:['窗边']};
  const text = JSON.stringify({...head,segments:[{mood:'neutral',action:-1,text:'来。好。'}],plan});
  p.setRespond(()=>({status:'completed',output_text:text}));
  const native=await api.replyTurn({config:{...config,provider:'responses'},text:'在吗',stats:f.stats});
  assert.deepEqual(native.head.plan,plan);
  const content = '<<<DESKET:HEAD>>>\n'+JSON.stringify({...head,mood:'neutral',plan})+'\n<<<DESKET:BODY>>>\n来。好。\n<<<DESKET:END>>>';
  p.setRespond(()=>({choices:[{finish_reason:'stop',message:{content}}]}));
  const packet=await api.replyTurn({config,text:'在吗',stats:f.stats});
  const controls = p.requests.at(-1).messages.find(row => row.role === 'system' && row.content.includes('"sceneChange":["sample:garden"]'));
  assert.match(controls.content, /回复 JSON/);
  assert.ok(controls.content.includes('"sceneMark":["窗边"]'));
  assert.ok(controls.content.includes('"sceneAction":["kiss"]'));
  assert.deepEqual(packet.head.plan,plan);
  assert.equal(packet.text,'来。好。');
});

test('deep chat sends one bounded batch to the same endpoint and returns only the final reply',async t=>{
  const p=await provider(t),f=fixture('c'),api=createAI(f.options);
  const query='海边';let reads=0;
  p.setRespond(body=>body.tools?{choices:[{finish_reason:'tool_calls',message:{content:null,tool_calls:[{
    id:'one',type:'function',function:{name:'search_memory',arguments:JSON.stringify({query})},
  }]}}]}:{choices:[{message:{content:'一起去海边吧'}}]});
  const response=await api.reply({config:{...p.config,allowSearch:true,frontendRouting:{streaming:true}},
    text:'帮我查一下之前去过哪里',stats:f.stats,searchMemory:value=>{assert.equal(value,query);reads++;return ['海边约定'];}});
  assert.equal(response,'一起去海边吧');assert.equal(reads,1);assert.equal(p.requests.length,2);
  assert.equal(p.requests[0].stream,true);assert.equal(p.requests[1].tools,undefined);
  assert.equal(p.requests[1].messages.at(-1).tool_call_id,'one');assert.match(p.requests[1].messages.at(-1).content,/海边约定/);
});

test('ordinary inline turns share a JSON prefix and allow the model to choose local tools',async t=>{
  const p=await provider(t), f=fixture('a'),api=createAI(f.options);
  p.setRespond(()=>({choices:[{finish_reason:'stop',message:{content:JSON.stringify({
    segments:[{text:'普通回复',mood:'neutral',action:-1}],intent:'respond',happiness:1,desktopAction:'none',
  })}}]}));
  for (const message of ['早安','晚安']) {
    await api.replyTurn({config:{...p.config,allowSearch:true,inlinePresentation:true,memories:[{text:message+'资料'}]},
      text:message,stats:{...f.stats,energy:message==='早安'?92:28}});
  }
  assert.equal(p.requests.length,2);
  const prefix=p.requests[0].messages[0].content;
  assert.equal(prefix,p.requests[1].messages[0].content);
  assert.equal(prefix.split('a role').length-1,1);
  assert.doesNotMatch(prefix,/<<<DESKET:/);
  for (const body of p.requests) {
    assert.ok(body.tools.some(tool => tool.function.name === 'search_character_lore'));
    assert.doesNotMatch(prefix,/早安资料|晚安资料|当前状态：饱腹/);
    assert.equal(body.response_format.type, 'json_object');
  }
});

test('native structured replies use one request and require successful provider completion', async t => {
  const p = await provider(t), f = fixture('a'), api = createAI(f.options);
  const text = JSON.stringify({intent:'respond',happiness:1,desktopAction:'none',segments:[{mood:'neutral',action:-1,text:'收到。'}]});
  const send = status => {
    p.setRespond(() => ({status,output_text:text}));
    return api.replyTurn({config:{...p.config,provider:'responses',inlinePresentation:true},text:'在吗',stats:f.stats});
  };
  assert.equal((await send('completed')).text,'收到。');
  assert.equal(p.requests.length,1);
  assert.equal(p.requests[0].text.format.strict,true);
  assert.doesNotMatch(p.requests[0].instructions,/<<<DESKET:/);
  await assert.rejects(send('incomplete'),/未完成/);
});

test('inline dialogue recovers a missing end once, without turning ambiguous completion into success', async t => {
  const p = await provider(t), f = fixture('a'), api = createAI(f.options);
  const content = '<<<DESKET:HEAD>>>\n{"mood":"neutral","intent":"respond"}\n<<<DESKET:BODY>>>\n[m:neutral]在呢。';
  const send = finish_reason => {
    p.setRespond(() => ({ choices: [{ finish_reason, message: { content } }] }));
    return api.replyTurn({ config: { ...p.config, inlinePresentation: true }, text: '在吗', stats: f.stats });
  };
  assert.equal((await send('stop')).text, '在呢。');
  assert.equal(p.requests.length, 1);
  await assert.rejects(send(undefined), /结束标记/);
  await assert.rejects(send('length'), /结束标记|上限/);
  assert.equal(p.requests.length, 3);
});

test('an unsupported tool endpoint downgrades once per AI instance, with one request on later turns',async t=>{
  const p=await provider(t), f=fixture('a'), api=createAI(f.options);
  const options={config:{...p.config,allowSearch:true},text:'查找之前的聊天记录',stats:f.stats,searchMemory:()=>[]};
  let attempts=0;
  const server=http.createServer(async(req,res)=>{
    let raw='';for await(const bytes of req)raw+=bytes;
    const body=JSON.parse(raw);attempts++;
    if(body.tools){res.writeHead(422);res.end();return;}
    res.end(JSON.stringify({choices:[{message:{content:'回复'}}]}));
  });
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  options.config.baseUrl='http://127.0.0.1:'+server.address().port+'/v1';
  assert.equal(await api.reply(options),'回复');assert.equal(attempts,2);
  assert.equal(await api.reply(options),'回复');assert.equal(attempts,3);
});

test('streaming Chat Completions can look up weather without a lookup phrase and stream only the final lines', async t => {
  const requests = [], deltas = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const bytes of req) raw += bytes;
    const body = JSON.parse(raw);
    requests.push(body);
    res.writeHead(200, {'Content-Type':'text/event-stream'});
    const chunk = (delta, finish_reason = null) => res.write('data: ' + JSON.stringify({choices:[{delta,finish_reason}]}) + '\n\n');
    if (body.tools) {
      chunk({reasoning_content:'private'});
      chunk({tool_calls:[{index:0,id:'c',type:'function',function:{name:'get_weather',arguments:'{'}}]});
      chunk({tool_calls:[{index:0,function:{arguments:'}'}}]},'tool_calls');
    } else {
      chunk({content:'{"segments":[{"mood":"neutral","action":-1,"text":"带'});
      chunk({content:'伞"}],"intent":"care","happiness":0,"desktopAction":"none"}'},'stop');
    }
    res.end('data: [DONE]\n\n');
  });
  await listenLoopback(server);
  t.after(()=>{server.closeAllConnections();server.close();});
  const role = fixture('a');
  const api = createAI(role.options);
  const result = await api.replyTurn({text:'我准备出门啦',stats:role.stats,onDelta:line=>deltas.push(line),config:{
    baseUrl:'http://127.0.0.1:'+server.address().port,model:'example',inlinePresentation:true,allowSearch:true,
    frontendRouting:{streaming:true}, realityTools:{get_weather:async()=>['雨']},
  }});
  assert.equal(result.text,'带伞');
  assert.deepEqual(deltas,['带','伞']);
  assert.equal(requests.length,2);
  assert.equal(requests[1].tools,undefined);
  assert.equal(requests[1].messages.at(-1).tool_call_id,'c');
  assert.match(requests[1].messages.at(-1).content,/雨/);
});

test('inline prompts expand history, refresh time, and keep temporary notes outside the stable prefix', async t => {
  const p = await provider(t), f = fixture('a');
  let time = Date.UTC(2026, 1, 1, 8, 30);
  const api = createAI({...f.options, now:()=>time});
  const history = Array.from({length:32}, (_, index) => ({role:index % 2 ? 'assistant' : 'user',content:'片段'+index}));
  const content = JSON.stringify({segments:[{mood:'neutral',text:'在呢',action:-1}],intent:'respond',happiness:0,desktopAction:'none'});
  p.setRespond(()=>({choices:[{finish_reason:'stop',message:{content}}]}));
  for (const unsentReply of [['草稿示例'], undefined]) {
    await api.replyTurn({text:'早', history, stats:f.stats, config:{...p.config,inlinePresentation:true,unsentReply,
      realityContext:{generatedAt:time,timezone:'UTC',offsetMinutes:0}}});
    time += 60000;
  }
  const [first, second] = p.requests.map(body=>body.messages);
  assert.equal(first[0].content,second[0].content);
  assert.equal(first.filter(row=>row.role !== 'system').length,33);
  assert.match(JSON.stringify(first),/草稿示例/);
  assert.doesNotMatch(JSON.stringify(second),/草稿示例|08:30/);
  assert.match(JSON.stringify(second),/08:31/);
});

test('chat endpoints rejecting response_format reuse JSON instructions and remember the downgrade', async t => {
  const requests = [];
  const server = http.createServer(async(req,res)=>{
    let raw='';
    for await (const bytes of req) raw+=bytes;
    const body=JSON.parse(raw);
    requests.push(body);
    if (body.response_format) { res.writeHead(422); res.end(); return; }
    const content=JSON.stringify({segments:[{mood:'neutral',text:'收到',action:-1}],intent:'respond',happiness:0,desktopAction:'none'});
    res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content}}]}));
  });
  await listenLoopback(server);
  t.after(()=>{server.closeAllConnections();server.close();});
  const role=fixture('a'), api=createAI(role.options);
  const config={baseUrl:'http://127.0.0.1:'+server.address().port,model:'fixture',inlinePresentation:true,frontendRouting:{streaming:true}};
  for (const text of ['早安','午安']) assert.equal((await api.replyTurn({config,text,stats:role.stats})).text,'收到');
  assert.deepEqual(requests.map(row=>row.response_format?.type),['json_object',undefined,undefined]);
  assert.ok(requests.every(row=>row.messages[0].content.includes('segments')));
});

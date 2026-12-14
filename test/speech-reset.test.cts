// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const DesketPlayback=require('../dist/runtime/playback.js');
const DesketVoice={Player:class extends require('../dist/runtime/voice.js').Player{async load(){return false;}}};

async function fixture(extra={},i18n){
  const handlers={},pages=[],closed=[],nodes=new Map();let frame;
  const old={id:'old-chat',text:'Previous chat reply. '.repeat(10),source:'chat'};
  const initial={lastSpeech:old,composerOpen:true};
  const element=()=>({textContent:'',scrollTop:0,scrollHeight:100,clientHeight:100,clientWidth:200,
    addEventListener(){},getBoundingClientRect:()=>({height:100,left:0})});
  const api={get:async()=>initial,speechPage:p=>pages.push(p),speechClose:id=>closed.push(id),speechHover(){},speechSize(){},speechReady(){},
    onUpdate:f=>handlers.update=f,onSpeech:f=>handlers.speech=f,onActivity:f=>handlers.activity=f,...extra};
  const document={querySelector:s=>{if(!nodes.has(s))nodes.set(s,element());return nodes.get(s);},
    fonts:{ready:Promise.resolve()},body:{},addEventListener(name,fn){handlers[name]=fn;}};
  const context={window:{desket:api,desketI18n:i18n,addEventListener(){}},DesketPlayback,DesketVoice,document,ResizeObserver:class{observe(){}},requestAnimationFrame:f=>frame=f};
  await vm.runInNewContext(fs.readFileSync(require.resolve('../dist/runtime/speech.js'),'utf8'),context);
  handlers.activity({active:true});
  return {handlers,pages,closed,document,old,nodes,state:()=>context.window.__speechState(),tick:now=>frame(now)};
}

for(const completed of [false,true])test('clearing a '+(completed?'completed':'partially revealed')+' chat prevents replay on hide/show',async()=>{
  const f=await fixture();f.tick(10);f.tick(100);if(completed)f.nodes.get('#line').onclick({});
  assert.equal(f.state().complete,completed);f.document.body.onpointerenter();assert.equal(f.state().hover,true);
  f.handlers.update({lastSpeech:null,composerOpen:false});const count=f.pages.length;
  assert.equal(f.state().id,undefined);assert.equal(f.state().text,'');assert.equal(f.state().hover,false);
  f.handlers.activity({active:false});f.handlers.activity({active:true});f.tick(200);f.tick(300);
  assert.equal(f.pages.length,count);assert.equal(f.state().text,'');
  const edge={id:'edge-new',text:'At the edge.',source:'edge-local'};
  f.handlers.update({lastSpeech:edge,composerOpen:false});f.handlers.speech(edge);
  assert.equal(f.state().id,edge.id);assert.equal(f.state().generation,2);
  const starts=f.pages.filter(p=>p.id===edge.id&&p.phase==='prepare');assert.equal(starts.length,1);
  f.nodes.get('#line').onclick({});for(let t=400;t<=12000;t+=100)f.tick(t);
  assert.deepEqual(f.closed,[edge.id],'stale hover and linger must not keep the new edge card open');
});

const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
test('easter egg plays every sentence automatically and ignores skip, Escape and hover until its final end',async()=>{
  const f=await fixture(),line={id:'egg-locked',text:'先站起来。再坐下。',source:'pose-repeat-easter-egg'};
  f.handlers.update({lastSpeech:line,composerOpen:false});f.handlers.speech(line);
  f.tick(10);f.tick(110);
  const before=f.state().text;
  f.nodes.get('#line').onclick({});f.handlers.keydown({key:'Escape',preventDefault(){}});
  f.document.body.onpointerenter();
  assert.equal(f.state().text,before);assert.equal(f.state().hover,false);assert.equal(f.closed.length,0);
  for(let now=210;now<=12000&&!f.state().ended;now+=100)f.tick(now);
  assert.equal(f.state().ended,true);assert.equal(f.state().page,1);
  const end=f.pages.filter(p=>p.id===line.id&&p.phase==='end');
  assert.equal(end.length,1);assert.equal(end[0].offset,line.text.length);
  f.handlers.keydown({key:'Escape',preventDefault(){}});assert.deepEqual(f.closed,[line.id]);
});
test('automatic sentence transitions paint the next glyph without an empty card',async()=>{
  const f=await fixture();f.handlers.speech({id:'smooth',text:'谢了。小心脚下。',source:'chat'});
  for(let now=10;now<=1300&&f.state().page===0;now+=16)f.tick(now);
  assert.equal(f.state().page,1);assert.equal(f.nodes.get('#text').textContent,'小');
  const packets=f.pages.filter(p=>p.id==='smooth');
  assert.ok(packets.length<25,'idle progress is throttled while revealing every glyph');
  assert.ok(packets.every((p,i)=>!i||p.offset>=packets[i-1].offset&&p.elapsed>=packets[i-1].elapsed));
  f.document.body.onpointerenter();const paused=f.pages.at(-1);
  assert.equal(paused.phase,'pause');f.tick(1400);assert.equal(f.pages.at(-1),paused);
  f.document.body.onpointerleave();assert.equal(f.pages.at(-1).phase,'resume');
});
test('appearance gate holds text and face packets until commit, and later actions wait for the next sentence',async()=>{
  const waits=[],f=await fixture({speechGate:packet=>new Promise(resolve=>waits.push({packet,resolve}))});
  f.handlers.speech({id:'gate',text:'先开。再合。',source:'chat',appearanceEvents:[{id:'open',offset:0},{id:'close',offset:3}]});
  f.tick(10);f.tick(110);await flush();assert.equal(waits.length,1);assert.equal(f.nodes.get('#text').textContent,'');
  assert.equal(f.pages.filter(p=>p.id==='gate'&&p.phase==='play').length,0);
  assert.equal(f.pages.at(-1).phase,'pause');assert.equal(f.pages.at(-1).offset,0);assert.equal(f.pages.at(-1).speaking,false);
  waits[0].resolve(true);await flush();assert.equal(f.nodes.get('#text').textContent,'先开。');
  f.nodes.get('#line').onclick({});await flush();assert.equal(waits.length,2);assert.equal(f.nodes.get('#text').textContent,'先开。');
  assert.equal(f.pages.at(-1).phase,'pause');assert.equal(f.pages.at(-1).offset,3);
  waits[1].resolve(true);await flush();assert.equal(f.nodes.get('#text').textContent,'再');
  f.tick(210);f.tick(310);assert.equal(f.nodes.get('#text').textContent,'再合。');
});

test('closing or replacing a reply while gated ignores late acknowledgements',async()=>{
  for(const replace of [false,true]){
    let release;const f=await fixture({speechGate:()=>new Promise(resolve=>release=resolve)});
    f.handlers.speech({id:'gate',text:'完成了。',source:'chat',appearanceEvents:[{id:'event',offset:0}]});f.tick(10);f.tick(110);await flush();
    if(replace)f.handlers.speech({id:'new',text:'新的回应。',source:'chat'});else f.handlers.keydown({key:'Escape',preventDefault(){}});
    const count=f.pages.length;release(true);await flush();assert.equal(f.pages.length,count);assert.ok(!f.nodes.get('#text').textContent.includes('完成了'));
  }
});

test('rejected IPC gating stops playback with a neutral local fallback',async()=>{
  const f=await fixture({speechGate:async()=>{throw Error('closed');}});
  f.handlers.speech({id:'gate-fail',text:'完成了。',source:'chat',appearanceEvents:[{id:'event',offset:0}]});f.tick(10);f.tick(110);await flush();
  assert.equal(f.nodes.get('#text').textContent,'这次没能完成，先保持原样。');assert.equal(f.pages.at(-1).phase,'close');
});
test('failed speech preparation follows the interface language without translating later dialogue',async()=>{
  let changed;const i18n={language:'en',on:(_event,fn)=>{changed=fn;},t(){return this.language==='en'?'Could not complete this action.':'這次未能完成。';}};
  const f=await fixture({speechGate:async()=>false},i18n);
  f.handlers.speech({id:'gate-fail',text:'作者原文。',source:'chat',appearanceEvents:[{id:'event',offset:0}]});f.tick(10);f.tick(110);await flush();
  assert.equal(f.nodes.get('#text').textContent,'Could not complete this action.');i18n.language='zh-TW';changed();assert.equal(f.nodes.get('#text').textContent,'這次未能完成。');
  f.handlers.speech({id:'next',text:'下一句原文。',source:'chat'});f.tick(210);f.tick(310);const displayed=f.nodes.get('#text').textContent;i18n.language='en';changed();assert.equal(f.nodes.get('#text').textContent,displayed);
});
test('speech publishes stopped mouth at a semantic hold and keeps next text hidden until release',async()=>{
  const f=await fixture();
  const parts=[{text:'别夸我，',emotion:'shy'},{text:'我听着。',emotion:'neutral'}];
  const mood={table:()=>[{id:'shy'},{id:'neutral'}],span:(start,end,emotion)=>({start,end,emotion})};
  const line={id:'semantic-hold',source:'chat',...require('../dist/runtime/dialogue-result.cjs').decode(JSON.stringify({segments:parts}),{mood})};
  f.handlers.speech(line);for(let t=10;t<=310;t+=10)f.tick(t);
  assert.equal(f.nodes.get('#text').textContent,parts[0].text);
  const packet=f.pages.filter(p=>p.id===line.id).at(-1);assert.equal(packet.offset,parts[0].text.length);assert.equal(packet.speaking,false);
  assert.equal(f.state().progress.holding,true);
  f.handlers.activity({active:false});for(let t=320;t<=1310;t+=10)f.tick(t);assert.equal(f.state().progress.elapsed,300);
  f.handlers.activity({active:true});for(let t=1320;t<=1850;t+=10)f.tick(t);
  assert.equal(f.nodes.get('#text').textContent,parts[0].text+parts[1].text[0]);
  f.nodes.get('#line').onclick({});assert.equal(f.state().complete,true);assert.equal(f.pages.at(-1).phase,'complete');assert.equal(f.pages.at(-1).speaking,false);
  f.nodes.get('#line').onclick({});assert.equal(f.pages.at(-1).phase,'close');
});

test('desktop shows one sentence, pauses on hover and never ends the reply between sentences',async()=>{
  const f=await fixture();f.handlers.speech({id:'two',text:'先坐。喝口水。',source:'chat'});
  for(let t=10;t<=1010;t+=100)f.tick(t);assert.equal(f.state().text,'先坐。');assert.equal(f.state().page,0);
  f.document.body.onpointerenter();const elapsed=f.state().progress.elapsed;
  for(let t=1110;t<=9000;t+=100)f.tick(t);assert.equal(f.state().page,0);assert.equal(f.state().progress.elapsed,elapsed);
  f.document.body.onpointerleave();for(let t=9010;t<=13010;t+=100)f.tick(t);
  assert.equal(f.state().page,1);assert.ok(f.state().text.startsWith('喝'));assert.ok(!f.state().text.includes('先坐'));
  assert.ok(!f.pages.filter(p=>p.id==='two').some(p=>p.phase==='end'));
  const packets=f.pages.filter(p=>p.id==='two');for(let i=1;i<packets.length;i++){assert.ok(packets[i].seq>packets[i-1].seq);assert.ok(packets[i].offset>=packets[i-1].offset);assert.ok(packets[i].elapsed>=packets[i-1].elapsed);}
  f.handlers.keydown({key:'Escape',preventDefault(){}});assert.deepEqual(f.closed,['two']);
});

test('desktop clicks complete only the current sentence then advance, replace and finally close',async()=>{
  const f=await fixture();f.handlers.speech({id:'click',text:'第一句。第二句。第三句。',source:'chat'});
  const click=()=>f.nodes.get('#line').onclick({});click();assert.equal(f.state().text,'第一句。');assert.equal(f.state().page,0);
  click();assert.equal(f.state().page,1);assert.equal(f.state().text,'第');click();assert.equal(f.state().text,'第二句。');
  f.handlers.speech({id:'replace',text:'新的。最后。',source:'chat'});assert.equal(f.state().page,0);assert.equal(f.state().text,'');
  click();click();click();assert.equal(f.state().text,'最后。');click();assert.deepEqual(f.closed,['replace']);
});

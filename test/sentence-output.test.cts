// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../dist/runtime/sentence-output.js'),{Clock,ReplyClock}=require('../dist/runtime/playback.js'),E=require('../dist/runtime/expression.js');

test('text before the first expression plays without a previous stage', () => {
  const clock = new Clock({ id: 'partial', text: 'ab', presentation: [{ start: 1, end: 2, emotion: 'neutral' }] });
  clock.advance(30);
  assert.equal(clock.displayText, 'a');
  clock.advance(30);
  assert.equal(clock.stage.emotion, 'neutral');
});

test('sentence output preserves source spans, closers, repeated sentences and non-sentence punctuation',()=>{
  const cases=[
    ['今天辛苦了。过来歇会儿吧。',['今天辛苦了。','过来歇会儿吧。']],
    ['“先坐。”好吗？！\n好。  好。',['“先坐。”','好吗？！','好。','好。']],
    ['别急……我在，慢慢说。',['别急……我在，慢慢说。']],
    ['价格3.14元。看 https://example.com/a?q=1.2&ok=yes，再说。',['价格3.14元。','看 https://example.com/a?q=1.2&ok=yes，再说。']],
    ['Wait. Really? 好！',['Wait.','Really?','好！']],
    ['🐾好。\n e\u0301好。',['🐾好。','e\u0301好。']],
    ['   \n\n ',[]],['！！！\n……',[]],['就这样',['就这样']]
  ];
  for(const [text,expected] of cases){
    const items=S.split(text);assert.deepEqual(items.map(s=>s.text),expected);let end=0;
    for(const s of items){assert.ok(s.start>=end);assert.equal(text.slice(s.start,s.end),s.text);end=s.end;}
    if(items.length)assert.equal(items.map(s=>s.text).join('').replace(/\s/g,''),text.replace(/\s/g,''));
  }
  assert.equal(S.qqDelay('好。'),1000);assert.equal(S.qqDelay('字'.repeat(100)),4000);assert.equal(S.qqDelay('字'.repeat(10)),1400);
});

test('reply sentences share monotonic playback and retain the previous face at a sentence boundary',()=>{
  const text='小心。谢了。',line={id:'reply',source:'chat',text,playbackVersion:1,presentation:[
    {start:0,end:3,emotion:'concern',sweat:'none'},
    {start:3,end:6,emotion:'amused',sweat:'none'}
  ]};
  const clock=new ReplyClock(line),face=new E.Player();face.prepare(line);face.progress(clock.packet('prepare'));
  assert.equal(face.sample(0).active,false);
  for(let i=0;i<45;i++){clock.advance(100);face.progress(clock.packet('play'));}
  assert.equal(clock.ended,true);assert.equal(clock.displayText,'小心。');assert.equal(face.sample(0).emotion,'concern');
  const prior=clock.packet('complete');assert.equal(clock.next(),true);
  const next=clock.packet('play');assert.ok(next.seq>prior.seq);assert.ok(next.elapsed>=prior.elapsed);assert.ok(next.offset>=prior.offset);
  assert.equal(face.progress(next),true);assert.equal(face.sample(0).emotion,'concern');assert.equal(face.sample(0).active,true);
  clock.advance(30);face.progress(clock.packet('play'));assert.equal(face.sample(0).emotion,'amused');assert.equal(clock.displayText,'谢');
  clock.paused=true;const elapsed=clock.elapsed;clock.advance(100);assert.equal(clock.elapsed,elapsed);
  clock.paused=false;clock.finish();face.progress(clock.packet('complete'));assert.equal(clock.displayText,'谢了。');
  face.progress(clock.packet('end'));assert.equal(face.sample(0).active,false);
});

test('identical expressions still send distinct sentences and annotations do not consume spoken offsets',()=>{
  const text='好。好。',line={id:'same',text:text+'\n系统说明',spokenText:text,presentation:[{start:0,end:4,emotion:'amused',sweat:'none'}]};
  const c=new ReplyClock(line);for(let i=0;i<45;i++)c.advance(100);
  const stage=c.current.stageStarted;c.next();c.advance(30);
  assert.ok(c.current.stageStarted<0,'same emotion continues its existing active time');assert.equal(stage,100);
  assert.deepEqual(c.pages,['好。','好。']);c.finish();assert.equal(c.displayText,'好。\n系统说明');assert.equal(c.offset,text.length);assert.equal(c.speaking,false);
});

test('intermediate sentence pacing scales with length and keeps a reading beat after reveal',()=>{
  for(const sentence of ['谢了。','先把东西放下，过来坐一会儿吧。','字'.repeat(100)+'。']){
    const clock=new ReplyClock({id:'pace',text:sentence+'最后一句。'});
    let revealedAt=null;
    while(!clock.ended){clock.advance(10);if(clock.textComplete&&revealedAt===null)revealedAt=clock.elapsed;assert.ok(clock.elapsed<10000);}
    assert.ok(clock.elapsed-revealedAt>=490,'leave time to read fully revealed text');
    if(sentence==='谢了。')assert.ok(clock.elapsed<=1100,'short sentence no longer waits 4.2 seconds');
    clock.next();assert.equal(clock.current.readingDuration,4200,'final sentence keeps its reading time');
  }
});

test('appearance actions use full-reply offsets across sentences and commit only once',async()=>{
  const {Client}=require('../dist/runtime/appearance-playback.js');let commits=0;
  const event={sessionId:'session',id:'outfit',epoch:0,revision:0,offset:5};
  const line={id:'appearance',text:'先坐。换好了。',appearanceEvent:event},clock=new ReplyClock(line);
  const client=new Client({surface:'desktop',getState:()=>({desktopAppearance:{id:'session',epoch:0,revision:0}}),isActive:()=>true,load:async()=>({ready:true}),commit:async()=>{commits++;return {ok:true};}});
  client.receive(line);clock.finish();await client.advance(line,clock.packet('complete').offset);assert.equal(commits,0);
  clock.next();await client.advance(line,clock.packet('play').offset);assert.equal(commits,0);
  clock.advance(60);await client.advance(line,clock.packet('play').offset);assert.equal(commits,1);
  clock.finish();await client.advance(line,clock.packet('complete').offset);assert.equal(commits,1);
});

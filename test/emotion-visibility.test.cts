// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const E=require('../dist/runtime/expression.js'),P=require('../dist/runtime/presentation.js'),M=require('./fixtures/companion.cts').createFixtureMood();
const {Clock}=require('../dist/runtime/playback.js'),{decode:decodeResult}=require('../dist/runtime/dialogue-result.cjs');
const decode=content=>decodeResult(content,{mood:M});
const plan={expressions:['shy','wry'],intent:'respond',interest:'user',engagement:'normal'};
function turn(text,input='示例角色，你好可爱。',p=plan){return M.complete(text,p,M.reconcile(p,{text:input}).diagnostic,{text:input,stats:{energy:80}},decode(text));}
function make(parts=[['别这么夸我。','shy'],['坐吧，我听着。','neutral']],extra={}){
  const result=decode(JSON.stringify({segments:parts.map(([text,emotion])=>({text,emotion}))}));
  return {id:'visible',source:'chat',...result,...extra};
}
test('legacy fallback retains first compatible plan without inventing turning points',()=>{
  for(const p of [plan,{...plan,expressions:['flushed']}]){
    const r=turn('坐吧，我听着。','示例角色，你好可爱。',p);
    assert.deepEqual(r.presentation.map(s=>s.emotion),[p.expressions[0]]);
    assert.equal(r.diagnostic.associationSources[0].basis,'validated-plan');
  }
  const r=turn('别这么夸我，怪不好意思的。坐吧。');
  assert.deepEqual(r.presentation.map(s=>s.emotion),['shy','shy']);
  assert.equal(r.diagnostic.associationSources[0].basis,'text-evidence');
  assert.equal(r.diagnostic.associationSources[1].basis,'validated-plan');
  const structured=make([['坐吧。','amused']]);
  assert.equal(M.complete(structured.text,plan,null,{},structured).presentation[0].emotion,'amused');
});
test('intimacy evidence identifies speaker reactions, not users, quotes, apologies or negation',()=>{
  for(const text of ['别这么夸我。','怪不好意思的。','我有点害羞。','你让我有点不好意思。','被你夸得有点不好意思。'])assert.equal(turn(text,undefined,null).presentation[0].emotion,'shy',text);
  assert.equal(turn('你这样盯着，我脸都红了。',undefined,null).presentation[0].emotion,'flushed');
  for(const text of ['你有点不好意思。','她怪不好意思的。','小猫的脸都红了。','他说“我脸都红了”。','我没有不好意思。','我不会害羞。','不好意思，迟到了。','不好意思，借过。','你好。','谢谢认可我的工作。']){
    assert.ok(!['shy','flushed'].includes(turn(text,undefined,null).presentation[0].emotion),text);
  }
  for(const input of ['你好','这只小猫好可爱','她真可爱','示例角色的工作能力真棒','他说“示例角色可爱”','示例角色一点也不可爱'])assert.equal(turn('我听着。',input,null).presentation[0].emotion,'neutral');
  for(const input of ['这只小猫好可爱','她真可爱','工作能力很棒'])assert.ok(!['shy','flushed'].includes(turn('我听着。',input).presentation[0].emotion));
  assert.equal(turn('我听着。','一直看着你，我喜欢你。').presentation[0].emotion,'shy');
});
test('richer fallback still yields to harm, boundary and state dependencies',()=>{
  assert.equal(turn('先看看伤口。','我被别人揍了').presentation[0].emotion,'concern');
  const refused=turn('继续吧。','（用力扯你的尾巴）');assert.match(refused.text,/别再/);assert.equal(refused.presentation[0].emotion,'displeased');
  const explicit=make([['别再摸了，到此为止。','shy']]);assert.equal(M.complete(explicit.text,plan,null,{},explicit).presentation[0].emotion,'displeased');
  const exhausted={...plan,expressions:['tired','shy']};const r=turn('我听着。','我好累',exhausted);
  assert.equal(r.presentation[0].emotion,'shy');assert.equal(r.diagnostic.discardedPlan[0].emotion,'tired');
  for(const input of ['游戏里我被揍了','如果我被揍了'])assert.equal(turn('我听着。',input).presentation[0].emotion,'shy');
});
test('short stage holds 800 active milliseconds, freezes next text and stops the mouth',()=>{
  const line=make(),c=new Clock(line),p=new E.Player();p.prepare(line);
  assert.equal(p.sample(99999).active,false);
  for(let n=0;n<21;n++){c.advance(10);p.progress(c.packet('play'));}
  assert.equal(c.offset,6);assert.equal(c.holding,true);assert.equal(c.speaking,false);assert.equal(p.sample(99999).emotion,'shy');
  assert.equal(p.sample(99999).speaking,false);const at=c.elapsed,remaining=c.remainingHold;
  c.paused=true;for(let n=0;n<100;n++)c.advance(100);assert.equal(c.elapsed,at);assert.equal(c.remainingHold,remaining);
  c.paused=false;while(c.elapsed<820){c.advance(10);assert.equal(c.offset,6);}
  c.advance(10);p.progress(c.packet('play'));assert.equal(c.elapsed,830);assert.equal(c.offset,7);assert.equal(p.sample(99999).emotion,'neutral');
  while(!c.ended)c.advance(10);
  assert.equal(c.elapsed-c.lastEntered,c.readingDuration);assert.equal(c.textComplete,true);
});
test('identical neighbors merge, skip selects final emotion and replacement cannot replay',()=>{
  const line=make([['好。','shy'],['嗯。','shy'],['坐吧。','wry']]),c=new Clock(line),p=new E.Player();p.prepare(line);
  assert.equal(c.stages.length,2);for(let n=0;n<82;n++)c.advance(10);assert.equal(c.offset,4);
  c.advance(10);assert.equal(c.offset,5);assert.equal(c.stage.emotion,'wry');
  c.finish();p.progress(c.packet('complete'));assert.equal(c.holding,false);assert.equal(p.sample(10000).emotion,'wry');assert.equal(c.speaking,false);
  p.prepare({...line,id:'replacement'});assert.equal(p.progress(c.packet('play')),false);assert.equal(p.sample(10001).active,false);
});
test('frame delays cannot spend unseen hold time and identical sentence continuations do not restart it',()=>{
  const c=new Clock(make());c.advance(100);assert.equal(c.stageStarted,100);
  for(let n=0;n<7;n++)c.advance(100);assert.equal(c.offset,6);c.advance(100);assert.equal(c.offset,7);assert.equal(c.stageStarted,900);
  const line=make([['好。','shy'],['嗯，','shy'],['坐吧。','neutral']]);
  const first=new Clock({...line,text:'好。'});while(!first.ended)first.advance(100);
  const second=new Clock({...line,text:'嗯，坐吧。',offset:2},first);second.advance(100);
  assert.equal(second.stage.emotion,'neutral','already displayed shy stage does not charge another 800ms');
});
test('hold boundaries preserve emoji and combining graphemes without treating system annotations as speech',()=>{
  const line=make([['e\u0301👨‍👩‍👧‍👦','shy'],['🐾好。','neutral']]);
  const c=new Clock({...line,spokenText:line.text,text:line.text+'\n[系统提示]'}),allowed=E.boundaries(c.text);
  while(!c.ended){c.advance(10);assert.ok(allowed.has(c.visible));assert.ok(c.offset<=line.text.length);if(c.visible>line.text.length)assert.equal(c.speaking,false);}
  assert.equal(c.stages[0].end,line.presentation[0].end);
});
test('avatar and scene-offset clocks share stage holds and active-time pauses',()=>{
  const line=make([['别夸我，','shy'],['我听着。','neutral']]);const avatar=new P.Player();avatar.start(line,0);
  for(let t=10;t<=300;t+=10)avatar.sample(t);
  assert.equal(avatar.clock.holding,true);assert.equal(avatar.sample(300).speaking,false);const held=avatar.clock.remainingHold;
  for(let t=310;t<=1300;t+=10)avatar.sample(t,false);assert.equal(avatar.clock.remainingHold,held);
  for(let t=1310;t<=1830;t+=10)avatar.sample(t);assert.equal(avatar.sample(1830).emotion,'neutral');
  const prefix='前句。',scene=new Clock({...line,text:line.text,offset:prefix.length,presentation:line.presentation.map(s=>({...s,start:s.start+prefix.length,end:s.end+prefix.length}))});
  for(let n=0;n<50;n++)scene.advance(10);assert.equal(scene.holding,true);assert.equal(scene.packet('play').offset,prefix.length+4);
  const many=new Clock(make(Array.from({length:8},(_,i)=>['好',i%2?'wry':'shy'])));while(!many.ended)many.advance(10);
  assert.ok(many.elapsed>=8*800);assert.ok(many.elapsed<8*800+100,'final hold consumes the existing reading budget');
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const E=require('../dist/runtime/expression.js'),P=require('../dist/runtime/presentation.js'),{appearance:manifest}=require('./fixtures/touch-library.cts');
async function fixture(){
  let now=1000;const draws=[],lines=[],context=new Proxy({drawImage:(...args)=>draws.push(args)},{get:(o,k)=>o[k]||(()=>{})});
  const canvas={clientWidth:104,clientHeight:114,dataset:{},getContext:()=>context};
  class Rig{async update(state){this.bundle={settings:state.settings};}draw(){}dispose(){this.disposed=true;}}
  const world={window:{devicePixelRatio:2},DesketExpression:E,DesketPresentation:P,DesketComposition:{Rig},document:{hidden:false,createElement:()=>({getContext:()=>context})},performance:{now:()=>now},requestAnimationFrame:()=>{},Image:class{}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../dist/runtime/chat-avatars.js'),'utf8'),world);
  const head=new world.window.DesketChatAvatars(manifest,canvas,row=>lines.push(row));
  await head.update({settings:{outfit:'work',expression:'lookingRight'},energy:80,sleeping:false});
  return {head,canvas,draws,lines,world,advance(ms=60){now+=ms;head.tick(now);},setTime(n){now=n;}};
}
const row=id=>({id,role:'assistant',source:'chat',text:'先看看伤在哪里。你现在安全了吗？',presentation:P.segments('先看看伤在哪里。你现在安全了吗？')});
test('one high-DPI head uses a head-only source crop and seeds history without replay',async()=>{
  const f=await fixture();f.head.sync([row('history')]);assert.equal(f.head.starts,0);assert.equal(f.head.playing,false);
  assert.equal(f.canvas.width,208);assert.equal(f.canvas.height,228);
  assert.deepEqual(f.draws.at(-1).slice(1,5),[164,0,140,154]);assert.equal(f.head.face.emotion,'lookingRight');
});
test('live messages deduplicate and survive stale or repeated transcript refreshes',async()=>{
  const f=await fixture(),old=row('history'),live=row('live');f.head.receive(live);f.head.sync([old]);assert.equal(f.head.row.id,'live');
  f.head.sync([old,live]);f.head.receive(live);f.advance();f.head.sync([old,live]);assert.equal(f.head.starts,1);assert.equal(f.head.playing,true);
  assert.equal(f.lines.length,1);f.head.clear();assert.equal(f.head.row,null);assert.equal(f.head.playing,false);assert.equal(f.head.face.emotion,'lookingRight');
});
test('history arriving before the matching speech event does not swallow live animation',async()=>{
  const f=await fixture(),live=row('live');f.head.sync([live]);assert.equal(f.head.starts,0);f.head.receive(live);assert.equal(f.head.starts,1);
  f.head.sync([live]);f.head.receive(live);assert.equal(f.head.starts,1);
});
test('hidden playback freezes, resumes from the same progress, and messages arriving hidden stay silent',async()=>{
  const f=await fixture();f.head.receive(row('first'));for(let i=0;i<5;i++)f.advance();const elapsed=f.head.player.elapsed;
  f.head.pause();f.advance(20000);assert.equal(f.head.player.elapsed,elapsed);f.head.resume();f.advance();assert.equal(f.head.player.elapsed,elapsed);
  f.advance();assert.ok(f.head.player.elapsed>elapsed);assert.equal(f.head.starts,1);assert.equal(f.head.face.dialogueActive,true);
  f.head.pause();f.head.receive(row('hidden-arrival'));f.head.resume();f.advance();assert.equal(f.head.playing,false);assert.equal(f.head.starts,1);
});
test('completion restores saved idle eyes without erasing the last reply; disposal stops drawing',async()=>{
  const f=await fixture();f.head.receive(row('reply'));for(let i=0;i<180;i++)f.advance();
  assert.equal(f.head.playing,false);assert.equal(f.head.face.emotion,'lookingRight');assert.equal(f.head.row.id,'reply');
  const count=f.draws.length;f.head.dispose();f.advance();assert.equal(f.draws.length,count);assert.equal(f.head.rig.disposed,true);
});

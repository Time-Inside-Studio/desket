// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');const assert=require('node:assert/strict');
const fs=require('node:fs/promises'),path=require('node:path'),os=require('node:os');
const {Journal,dayOf}=require('../dist/runtime/journal.cjs');const M=require('../dist/runtime/message.js');const {floatingLayout}=require('../dist/runtime/ui-layout.cjs');const {Player}=require('../dist/runtime/expression.js');
async function temp(t){const dir=await fs.mkdtemp(path.join(os.tmpdir(),'bunji-message-test-'));t.after(async()=>{if(path.dirname(dir)===path.resolve(os.tmpdir())&&path.basename(dir).startsWith('bunji-message-test-'))await fs.rm(dir,{recursive:true,force:true});});return dir;}
const noon=new Date(2026,9,28,12).getTime();
test('bounded mood diagnostics round-trip and are deleted with normal chat records',async t=>{
  const dir=await temp(t),j=new Journal(dir),context={moodOriginal:'null',moodFinal:JSON.stringify({expressions:['concern'],intent:'care',interest:'user',engagement:'normal'}),moodFallback:'true',moodReason:'planner-failed',moodEvent:'user-harmed',moodPlayback:'local-event',moodExpressions:'["concern"]',moodResponse:'{"format":"invalid","error":"invalid-json"}',moodError:'Invalid planner output',apiKey:'DO-NOT-LOG'};
  await j.append({id:'mood-diagnostic',time:noon,kind:'chat',role:'assistant',text:'先确认安全。',context});
  const row=(await j.list({kind:'chat'})).items[0];assert.equal(row.context.moodFinal,context.moodFinal);assert.equal(row.context.moodReason,'planner-failed');assert.ok(!row.context.apiKey);
  for(const key of ['moodPlayback','moodExpressions','moodResponse','moodError'])assert.equal(row.context[key],context[key]);
  await j.clearKind('chat');assert.equal((await j.list({kind:'chat'})).items.length,0);
});
test('touch API journal metadata survives writing and reading without changing text',async t=>{
  const dir=await temp(t),j=new Journal(dir);
  const context={outfit:'work',pose:'back-sitting',scene:'work',part:'occiput',affectionTier:'close',source:'touch-api',canonStatus:'generated',canonReason:'no-known-contradiction',canonSourceIds:'Message_1_3_2_10'};
  const text='原文 <tag> 不按语义替换。';
  await j.append({id:'touch-api-context',time:noon,kind:'interaction',role:'assistant',text,context});
  const row=(await new Journal(dir).list({kind:'interaction'})).items[0];
  assert.deepEqual(row.context,context);assert.equal(row.text,text);assert.equal((await j.list({kind:'chat'})).items.length,0);
});
test('journal pagination remains stable when newer records arrive, with type/date validation',async t=>{
  const dir=await temp(t),j=new Journal(dir);
  await j.append(Array.from({length:125},(_,i)=>({id:'row-'+i,time:noon+i,kind:i%2?'interaction':'chat',role:'assistant',text:'第'+i+'条。'})));
  const first=await j.list();assert.equal(first.items.length,50);assert.equal(first.items[0].id,'row-124');
  await j.append({id:'new',time:noon+999,kind:'chat',role:'user',text:'后来的一句'});
  const second=await j.list({cursor:first.cursor});assert.equal(second.items[0].id,'row-74');assert.equal(new Set([...first.items,...second.items].map(x=>x.id)).size,100);
  const filtered=await j.list({kind:'interaction',date:dayOf(noon)});assert.equal(filtered.items.length,50);assert.ok(filtered.items.every(r=>r.kind==='interaction'));
  assert.equal((await j.list({date:'2026-10-27'})).items.length,0);
  assert.equal((await j.list({cursor:{day:'../../state',offset:0}})).items[0].id,'new');
  await j.append({id:'new',time:noon,kind:'chat',role:'user',text:'不应重复'});assert.equal((await j.list()).items.filter(r=>r.id==='new').length,1);
});
test('legacy migration is retry-safe and never invents chat timestamps',async t=>{
  const dir=await temp(t),state={history:[{role:'user',content:'旧问题'},{role:'assistant',content:'旧回答'}],events:[{id:'bond-25',time:noon,text:'相处事件'}]};
  const j=new Journal(dir);await j.migrate(state);await fs.unlink(path.join(dir,'migration-v1.json'));
  const restarted=new Journal(dir);await restarted.migrate(state);const r=await restarted.list();assert.equal(r.items.length,3);assert.equal(r.items.filter(x=>x.time===null).length,2);assert.equal(r.items.filter(x=>x.kind==='event').length,1);
});
test('interrupted UTF-8 tail is preserved separately and later appends remain readable',async t=>{
  const dir=await temp(t),file=path.join(dir,dayOf(noon)+'.jsonl');
  await fs.writeFile(file,JSON.stringify({id:'kept',time:noon,kind:'interaction',role:'assistant',text:'原有中文。'})+'\n{"broken":"未完成');
  const j=new Journal(dir);await j.append({id:'after',time:noon+1,kind:'chat',role:'user',text:'后续中文 🐾'});
  const r=await j.list();assert.deepEqual(r.items.map(x=>x.id),['after','kept']);assert.ok((await fs.readdir(dir)).some(f=>f.includes('.damaged-')));
});
test('journal write failure is recoverable without poisoning the serial queue',async t=>{
  const dir=await temp(t),blocked=path.join(dir,'blocked');await fs.writeFile(blocked,'file');let errors=0;
  const j=new Journal(blocked,{onError:()=>errors++});await assert.rejects(j.append({id:'x',time:noon,kind:'chat',role:'user',text:'仍可回应'}));await j.flush();assert.equal(errors,2);assert.ok(j.error);
  j.root=path.join(dir,'working');await j.append({id:'y',time:noon,kind:'chat',role:'user',text:'恢复写入'});assert.equal(j.error,'');assert.deepEqual((await j.list()).items.map(r=>r.id),['y','x']);
});
test('measured pagination preserves all Unicode text and reveal can be skipped/replaced safely',()=>{
  const text='他说：“先坐下。”\n第二行，工作和吃饭。🐾👨‍👩‍👧‍👦'.repeat(20),measure=t=>M.glyphs(t).length*14;
  for(const width of [120,280,600]){const pages=M.paginate(text,measure,width,3);assert.equal(pages.join(''),text);assert.ok(pages.length>1);for(const p of pages)assert.ok(!/[\uD800-\uDBFF]$/.test(p));}
  const r=new M.Reveal();r.reset('你好🐾');r.advance(60);assert.equal(r.text,'你好');assert.equal(r.complete,false);r.finish();assert.equal(r.text,'你好🐾');r.reset('新话');assert.equal(r.text,'');r.advance(30);assert.equal(r.text,'新');
});
test('floating dialogue avoids the head near the top and composer retains bottom anchor',()=>{
  const area={x:-1920,y:0,width:1920,height:1040},b={x:-500,y:10,width:440,height:505},anchors={frame:{width:440,height:505},head:{x:165,y:64,width:100,height:90},toolbar:{x:65,y:455,width:310,height:42}};
  const a=floatingLayout(b,anchors,area,{composerHeight:58}),c=floatingLayout(b,anchors,area,{composerHeight:104});
  assert.equal(a.composer.y+a.composer.height,c.composer.y+c.composer.height);assert.ok(a.speech.x+a.speech.width<=b.x+anchors.head.x||a.speech.x>=b.x+anchors.head.x+anchors.head.width);
  for(const rect of [a.speech,a.composer,a.toolbar]){assert.ok(rect.x>=area.x&&rect.y>=area.y&&rect.x+rect.width<=0&&rect.y+rect.height<=1040);}
  const sitting=floatingLayout({...b,y:200},{...anchors,head:{...anchors.head,y:240}},area);assert.ok(sitting.speech.y>a.speech.y);
});
test('page-driven speaking stops at the revealed page and resumes on the next one',()=>{
  const p=new Player();p.page({text:'这是一段台词',phase:'start',duration:2000,emotion:'concern'},100);assert.equal(p.sample(700).speaking,true);p.page({phase:'complete'},750);assert.equal(p.sample(800).speaking,false);p.page({text:'下一段',phase:'start',duration:900},900);assert.equal(p.sample(1200).speaking,true);p.page({phase:'pause'},1300);assert.equal(p.sample(1400).speaking,false);
});

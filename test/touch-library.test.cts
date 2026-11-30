// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const T=require('../dist/runtime/touch-library.cjs'),S=require('../dist/runtime/state.cjs');
const today=new Date(2026,9,29,12).getTime(),tomorrow=today+86400000;
function fixture(counts={ears:2,crown:2}){
  const library=new T.TouchLibrary(),stats=S.defaults();stats.settings.adultMode=false;
  const config={baseUrl:'http://127.0.0.1:1111/v1',model:'fake',persona:'角色',notes:'相处补充',scene:'work'};
  library.settings({enabled:true,combos:[{id:'standing:work:helmet',counts}]});
  const options={stats,config,key:'PRIVATE_KEY',history:[{role:'user',content:'PRIVATE_HISTORY'}]};
  return {library,options,context:T.contextFor(stats,'standing',config,'work')};
}
function response(options,suffix=''){
  const targets=JSON.parse(options.text.match(/生成清单：([^\n]+)/)[1]);
  return JSON.stringify({parts:targets.map(({part,count})=>({part,lines:Array.from({length:count},(_,i)=>({text:`<script>原文</script> ${part} ${i} ${suffix}`,category:i===1?'special':'normal',suitable:i!==0}))}))});
}
test('daily candidates use actual location instead of inferring work activity from clothing',async t=>{
  const {library,options}=fixture({crown:2}),calls=[];
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-home-plan-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));library.file=path.join(dir,'library.json');
  options.config.scene='home';options.stats.sceneLocation='home';
  const current=T.contextFor(options.stats,'standing',options.config,'home');options.context=current;
  await new T.LibraryGenerator(library,async request=>{calls.push(request);return response(request);},()=>{},()=>today).run(options);
  assert.equal(calls.length,1);assert.equal(calls[0].config.scene,'home');
  assert.equal(library.data.plan.jobs[0].context.scene,'home');assert.ok(library.pick(current,'crown',()=>.9));
  assert.equal(library.pick(T.contextFor(options.stats,'standing',options.config,'work'),'crown'),null);
  const restored=new T.TouchLibrary(library.file);restored.clock=()=>today;
  assert.equal(restored.data.plan.jobs[0].context.scene,'home');assert.ok(restored.pick(current,'crown',()=>.9));
});
test('approved known-OOC candidates remain inspectable but never play or count as ready',async()=>{
 const {library,options,context}=fixture({ears:1});
 await new T.LibraryGenerator(library,async()=>JSON.stringify({parts:[{part:'ears',lines:[{text:'我是示例角色B。',category:'normal',suitable:true}]}]}),()=>{},()=>today).run(options);
 const row=library.data.drafts[0];assert.equal(row.canon.status,'ooc');library.review([row.id],'normal');
 library.data.retained[0].canon={status:'candidate'};
 assert.equal(library.pick(context,'ears'),null);assert.equal(library.summary(context).readyParts,0);assert.equal(library.data.retained.length,1);
});
test('legacy-approved candidates with wrong ages or tenure are rechecked, not deleted',async()=>{
 const {library,options,context}=fixture({ears:2});
 await new T.LibraryGenerator(library,async()=>JSON.stringify({parts:[{part:'ears',lines:['我二十多岁。','我工龄八年。'].map(text=>({text,category:'normal',suitable:true}))}]}),()=>{},()=>today).run(options);
 assert.ok(library.data.drafts.every(row=>row.canon.status==='ooc'));
 library.review(library.data.drafts.map(row=>row.id),'normal');
 for(const row of library.data.retained)row.canon={version:4,status:'candidate'};
 assert.equal(library.pick(context,'ears'),null);assert.equal(library.summary(context).readyParts,0);
 assert.equal(library.data.retained.length,2);
});
test('story changes and adult switch invalidate contexts without destroying retained lines',async()=>{
 const {library,options,context}=fixture({ears:1});
 await new T.LibraryGenerator(library,async request=>response(request),()=>{},()=>today).run(options);library.review([library.data.drafts[0].id],'normal');
 options.stats.story={unlockedGroups:['Message_18_5_10'],relationshipBranch:'intimate',drunk:true};
 assert.notEqual(T.contextFor(options.stats,'standing',options.config,'work').key,context.key);
 assert.equal(library.pick(T.contextFor(options.stats,'standing',options.config,'work'),'ears'),null);assert.equal(library.data.retained.length,1);
 options.stats.story={};options.stats.settings.adultMode=true;
 assert.notEqual(T.contextFor(options.stats,'standing',options.config,'work').key,context.key);
});
test('context uses fixed cohabitation and role, not legacy affection, credentials or provider',()=>{
  const {options,context}=fixture();assert.equal(context.relationship,'post-route-cohabiting');
  options.stats.affection=100;options.config.model='new-model';options.config.baseUrl='https://other.test/v1';
  assert.equal(T.contextFor(options.stats,'standing',options.config,'work').key,context.key);
  for(const patch of [{settings:{...options.stats.settings,helmet:false}},{settings:{...options.stats.settings,outfit:'casual'}}])assert.notEqual(T.contextFor({...options.stats,...patch},'standing',options.config,'work').key,context.key);
  assert.notEqual(T.contextFor(options.stats,'sitting',options.config,'work').key,context.key);
  assert.notEqual(T.contextFor(options.stats,'standing',{...options.config,persona:'改变'},'work').key,context.key);
});
test('supported catalog, quotas, aliases and per-day limits are validated',()=>{
  assert.equal(new T.TouchLibrary().data.settings.enabled,false);
  assert.ok(T.catalog.every(combo=>combo.outfit!=='bath-safe'&&combo.parts.length>0));
  assert.ok(T.catalog.some(combo=>combo.pose==='back-standing'));
  for(const input of [{enabled:true,combos:[{id:'bad',counts:{}}]},{enabled:true,combos:[{id:T.catalog[0].id,counts:{ears:11}}]},{enabled:true,combos:[{id:T.catalog[0].id,counts:{ears:1.5}}]},{enabled:true,combos:T.catalog.slice(0,3).map(combo=>({id:combo.id,counts:Object.fromEntries(combo.parts.map(part=>[part,10]))}))}])assert.throws(()=>T.validateSettings(input));
  assert.equal(T.validateSettings({enabled:true,combos:[]}).combos.length,0);
});

test('all selected supported contexts get independent quotas and fixed relationship',async()=>{
  const {library,options}=fixture();options.stats.settings.adultMode=true;
  const choices=['standing:work:helmet','sitting:casual:bare','back-standing:work:bare'];
  library.settings({enabled:true,combos:choices.map(id=>({id,counts:{ears:1,tail:2,back:1}}))});let calls=0;
  await new T.LibraryGenerator(library,async r=>{calls++;return response(r);},()=>{},()=>today).run(options);
  assert.equal(calls,3);assert.deepEqual([...new Set(library.data.drafts.map(row=>row.comboId))],choices);
  assert.ok(library.data.plan.jobs.every(job=>job.context.relationship==='post-route-cohabiting'));
  assert.equal(library.data.plan.jobs[0].targets.reduce((n,t)=>n+t.count,0),3);assert.equal(library.data.plan.jobs[2].targets.reduce((n,t)=>n+t.count,0),4);
});
test('only selected combinations are generated, batches <=6, cohabiting relationship only, candidates play immediately',async()=>{
  const {library,options,context}=fixture({ears:10,crown:3,nose:0});const calls=[],before=JSON.stringify(options.stats);
  const generator=new T.LibraryGenerator(library,async request=>{calls.push(request);return response(request);},()=>{},()=>today);
  await generator.run(options);
  assert.equal(calls.length,3);assert.equal(library.data.drafts.length,8); // split batches can contain duplicates; no top-up loop
  assert.ok(calls.every(call=>call.history.length===0&&call.maxTokens===2048&&!Object.hasOwn(call.stats,'affection')&&call.signal));
  assert.ok(calls.every(call=>/恋人 · 同居中/.test(call.text)&&!/PRIVATE_HISTORY/.test(JSON.stringify(call))));
  assert.equal(library.pick(context,'ears',()=>.5).librarySource,'candidate');assert.equal(JSON.stringify(options.stats),before);
  const snapshot=JSON.stringify(library.data);assert.doesNotMatch(snapshot,/PRIVATE_KEY|PRIVATE_HISTORY|baseUrl/);
  await generator.run(options);assert.equal(calls.length,3);
});
test('player approval overrides model suitability/category without rewriting text',async()=>{
  const {library,options,context}=fixture();const generator=new T.LibraryGenerator(library,async request=>response(request),()=>{},()=>today);await generator.run(options);
  const row=library.data.drafts.find(row=>row.part==='ears'&&!row.suitable);library.review([row.id],'normal');
  assert.equal(library.pick(context,'ears',()=>.5).text,row.text);assert.match(row.text,/<script>/);
  assert.equal(library.data.retained.length,1);assert.equal(library.data.drafts.length,3);
  const crown=library.data.drafts.find(row=>row.part==='crown');library.review([crown.id],'special');assert.equal(library.pick(context,'head',()=>0).category,'special');assert.notEqual(library.pick(context,'crown').text,crown.text);assert.equal(library.pick(context,'crown'),null);
});
test('random normal library avoids immediate repeats and keeps reusable lines',async()=>{
  const {library,options,context}=fixture({ears:3});await new T.LibraryGenerator(library,async request=>response(request),()=>{},()=>today).run(options);
  library.review(library.data.drafts.map(row=>row.id),'normal');const a=library.pick(context,'ears',()=>0),b=library.pick(context,'ears',()=>0);
  assert.notEqual(a.text,b.text);assert.equal(library.data.usedSpecial.length,0);assert.equal(library.data.retained.length,3);
});
test('special once tombstone survives restart, delete, midnight, reimport and category downgrade',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-library-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const {options,context}=fixture(),file=path.join(dir,'library.json'),library=new T.TouchLibrary(file);library.settings({enabled:true,combos:[{id:'standing:work:helmet',counts:{ears:1}}]});
  await new T.LibraryGenerator(library,async request=>response(request),()=>{},()=>today).run(options);
  const row=library.data.drafts[0];library.review([row.id],'special');assert.equal(library.pick(context,'ears').text,row.text);library.review([row.id],'delete');
  const restored=new T.TouchLibrary(file);await new T.LibraryGenerator(restored,async request=>response(request),()=>{},()=>tomorrow).run(options);
  restored.review(restored.data.drafts.map(row=>row.id),'normal');assert.equal(restored.data.retained[0].category,'special');assert.equal(restored.pick(context,'ears'),null);assert.ok(restored.data.usedSpecial.includes(row.textId));
  fs.writeFileSync(file,'broken');const backup=new T.TouchLibrary(file);assert.equal(backup.blocked,false);assert.equal(backup.pick(context,'ears'),null);
  fs.writeFileSync(file+'.bak','broken');const corrupt=new T.TouchLibrary(file);assert.equal(corrupt.blocked,true);assert.equal(corrupt.pick(context,'ears'),null);
});
test('midnight expires only drafts, snapshots next settings, skips missed days and rejects clock rollback',async()=>{
  const {library,options,context}=fixture({ears:2});let clock=today,calls=0;
  const generator=new T.LibraryGenerator(library,async request=>{calls++;return response(request,String(clock));},()=>{},()=>clock);
  await generator.run(options);library.review([library.data.drafts[0].id],'normal');
  library.settings({enabled:true,combos:[{id:'standing:work:helmet',counts:{nose:3}}]});await generator.run(options);assert.equal(calls,1);
  clock+=4*86400000;await generator.run(options);assert.equal(calls,2);assert.equal(library.data.drafts.length,3);assert.ok(library.data.drafts.every(row=>row.part==='nose'&&row.day===T.dayOf(clock)));assert.equal(library.pick(context,'ears').part,'ears');
  await generator.run(options,today);assert.equal(calls,2);assert.equal(library.data.day,T.dayOf(clock));
});
test('disabled or unconfigured API still expires old drafts but never sends requests',async()=>{
  const {library,options}=fixture();let calls=0;const generator=new T.LibraryGenerator(library,async r=>{calls++;return response(r);},()=>{},()=>today);await generator.run(options);
  library.settings({...library.data.settings,enabled:false});await generator.run(options,tomorrow);assert.equal(library.data.drafts.length,0);assert.equal(library.data.plan,null);assert.equal(calls,1);
  library.settings({...library.data.settings,enabled:true});await generator.run({...options,config:{...options.config,baseUrl:''}},tomorrow);assert.equal(calls,1);
});
test('adult combinations require current adult switch, zero quotas cost no calls',async()=>{
  const {library,options}=fixture();library.settings({enabled:true,combos:[{id:T.catalog.find(c=>c.restricted).id,counts:{ears:2}},{id:'standing:work:helmet',counts:{}}]});let calls=0;
  await new T.LibraryGenerator(library,async r=>{calls++;return response(r);},()=>{},()=>today).run(options);assert.equal(calls,0);assert.equal(library.data.plan.jobs.length,0);
});
test('failures pause without automatic retries; explicit retry preserves completed jobs',async()=>{
  for(const failure of ['401','429','timeout','empty','JSON']){
    const {library,options}=fixture({ears:6,crown:2});let calls=0,fail=true;
    const generator=new T.LibraryGenerator(library,async request=>{calls++;if(calls===2&&fail){if(failure==='empty')return '{"parts":[]}';if(failure==='JSON')return 'bad';throw new Error(failure);}return response(request);},()=>{},()=>today);
    await generator.run(options);assert.equal(library.data.plan.paused,true);assert.equal(library.data.plan.jobs[0].status,'done');assert.equal(calls,2);
    await generator.run(options);assert.equal(calls,2);fail=false;await generator.run(options,today,{retryFailed:true});assert.equal(calls,3);assert.equal(library.data.plan.jobs[0].status,'done');assert.equal(library.data.plan.paused,false);
  }
});
test('cancellation and midnight reject even providers that ignore AbortSignal',async()=>{
  const {library,options}=fixture({ears:1});let resolve,request,clock=today;
  const generator=new T.LibraryGenerator(library,r=>{request=r;return new Promise(r=>resolve=r);},()=>{},()=>clock);
  let pending=generator.run(options);generator.cancel();resolve(response(request));await pending;assert.equal(library.data.drafts.length,0);assert.equal(library.data.plan.jobs[0].status,'interrupted');
  pending=generator.run(options,today,{retryFailed:true});clock=tomorrow;resolve(response(request));await pending;
  assert.equal(library.data.day,T.dayOf(tomorrow));assert.equal(library.data.plan,null);assert.equal(library.data.drafts.length,0);
});
test('same-day restart does not repeat completed requests and interrupted jobs require consent',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-restart-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'data.json'),{options}=fixture();
  const library=new T.TouchLibrary(file);library.settings({enabled:true,combos:[{id:'standing:work:helmet',counts:{ears:1}}]});let calls=0;
  await new T.LibraryGenerator(library,async r=>{calls++;return response(r);},()=>{},()=>today).run(options);
  let loaded=new T.TouchLibrary(file),generator=new T.LibraryGenerator(loaded,async r=>{calls++;return response(r);},()=>{},()=>today);await generator.run(options);assert.equal(calls,1);
  const data=structuredClone(loaded.data);data.plan.jobs[0].status='running';loaded.commit(data);loaded=new T.TouchLibrary(file);assert.equal(loaded.data.plan.paused,true);
  generator=new T.LibraryGenerator(loaded,async r=>{calls++;return response(r);},()=>{},()=>today);await generator.run(options);assert.equal(calls,1);await generator.run(options,today,{retryFailed:true});assert.equal(calls,2);
});
test('profile changes freeze same-day plan, ordinary pose/affection/provider changes do not regenerate',async()=>{
  const {library,options}=fixture();let calls=0;const generator=new T.LibraryGenerator(library,async r=>{calls++;return response(r);},()=>{},()=>today);await generator.run(options);
  await generator.run({...options,stats:{...options.stats,affection:0},config:{...options.config,model:'another'}});assert.equal(calls,1);
  await generator.run({...options,config:{...options.config,persona:'new'}});assert.equal(calls,1);assert.match(library.data.plan.error,/角色设定/);
});
test('parser validates structure and bounds without semantic filtering; listing paginates and filters',async()=>{
  const targets=[{part:'ears',count:2}],text='长'.repeat(2001);
  const parsed=T.parseBatch(JSON.stringify({parts:[{part:'ears',lines:[{text,category:'normal',suitable:false},{text:'  原文 <b>  ',category:'special',suitable:true},{text:'ignored',category:'normal',suitable:true}]}]}),targets);assert.equal(parsed[0].text.length,2000);assert.equal(parsed[1].text,'原文 <b>');assert.equal(parsed.length,2);assert.throws(()=>T.parseBatch('null',targets));
  const {library,options}=fixture(Object.fromEntries(require('../dist/runtime/interaction.js').availableParts('standing').map(part=>[part,3])));await new T.LibraryGenerator(library,async r=>response(r),()=>{},()=>today).run(options);
  assert.equal(library.list().rows.length,30);assert.equal(library.list({page:1}).rows.length,9);assert.equal(library.list({part:'ears'}).total,3);assert.equal(library.list({category:'special'}).total,13);assert.equal(library.list({view:'retained'}).total,0);
});
test('save failure cannot consume/return a special line and blocks further cache use',async()=>{
  const {library,options,context}=fixture({ears:1});await new T.LibraryGenerator(library,async r=>response(r),()=>{},()=>today).run(options);library.review([library.data.drafts[0].id],'special');
  library.file=path.join(__filename,'impossible.json');assert.equal(library.pick(context,'ears'),null);assert.equal(library.blocked,true);assert.equal(library.pick(context,'ears'),null);
});

test('legacy unreviewed caches migrate to drafts, not approved lines, with once records intact',t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-migrate-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const file=path.join(dir,'old.json');
 fs.writeFileSync(file,JSON.stringify({version:1,contexts:{old:{context:{pose:'standing',outfit:'work',helmet:true,scene:'work',tier:'close'},parts:{ears:[{text:'旧候选',category:'special'}]}}},usedSpecial:['consumed'],specialIds:['consumed']}));
 const library=new T.TouchLibrary(file);assert.equal(library.blocked,false);assert.equal(library.data.retained.length,0);assert.equal(library.data.drafts.length,1);assert.deepEqual(library.data.usedSpecial,['consumed']);
});
test('old tier-based daily plans and retained lines survive without replay or automatic regeneration',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-old-plan-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {library,options}=fixture({ears:1});
 await new T.LibraryGenerator(library,async request=>response(request),()=>{},()=>today).run(options);
 library.review([library.data.drafts[0].id],'special');
 const previous=structuredClone(library.data),plan=previous.plan;
 plan.profile='legacy-profile';plan.affection=12;plan.tier='reserved';
 for(const job of plan.jobs){job.context.profile=plan.profile;job.context.key='legacy-context';job.context.tier='reserved';delete job.context.relationship;}
 for(const line of previous.retained){line.context.profile=plan.profile;line.context.key='legacy-context';line.context.tier='reserved';delete line.context.relationship;}
 previous.usedSpecial=['previously-consumed'];
 const file=path.join(dir,'library.json');fs.writeFileSync(file,JSON.stringify(previous));
 const restored=new T.TouchLibrary(file);let calls=0;
 await new T.LibraryGenerator(restored,async()=>{calls++;throw Error('must not generate during migration');},()=>{},()=>today).run(options);
 assert.equal(restored.blocked,false);assert.equal(restored.data.retained.length,1);assert.deepEqual(restored.data.usedSpecial,['previously-consumed']);
 assert.equal(restored.pick(T.contextFor(options.stats,'standing',options.config,'work'),'ears'),null);
 assert.equal(calls,0);assert.equal(restored.data.plan.paused,true);assert.match(restored.data.plan.error,/角色设定已改变/);
});

test('current candidates and retained normals mix without repeats; stale candidates never play',async()=>{
 const {library,options,context}=fixture({ears:3});let clock=today;
 await new T.LibraryGenerator(library,async r=>response(r),()=>{},()=>clock).run(options);
 library.review([library.data.drafts[0].id],'normal');
 const a=library.pick(context,'ears',()=>.5),b=library.pick(context,'ears',()=>.5);
 assert.notEqual(a.textId,b.textId);assert.deepEqual(new Set([a.librarySource,b.librarySource]),new Set(['retained','candidate']));
 clock=tomorrow;assert.equal(library.pick(context,'ears',()=>.5).librarySource,'retained');
 assert.equal(library.data.drafts.length,2,'expiry at selection does not delete inspectable data');
});
test('candidate special consumed before retention cannot replay after saving, downgrade or restart',async t=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-candidate-once-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
 const {options,context}=fixture({ears:2}),file=path.join(dir,'library.json'),library=new T.TouchLibrary(file);
 library.settings({enabled:true,combos:[{id:'standing:work:helmet',counts:{ears:2}}]});
 await new T.LibraryGenerator(library,async r=>response(r),()=>{},()=>today).run(options);
 const a=library.pick(context,'ears',()=>0);assert.equal(a.librarySource,'candidate');assert.equal(a.category,'special');
 library.review([a.id],'normal');assert.equal(library.data.retained[0].category,'special');
 assert.notEqual(library.pick(context,'ears',()=>0).textId,a.textId);
 const restored=new T.TouchLibrary(file);restored.clock=()=>today;assert.notEqual(restored.pick(context,'ears',()=>0).textId,a.textId);
});
test('retention failure leaves original candidates intact and never reports success',async()=>{
 const {library,options}=fixture({ears:1});await new T.LibraryGenerator(library,async r=>response(r),()=>{},()=>today).run(options);
 const before=structuredClone(library.data.drafts);library.file=path.join(__filename,'impossible.json');
 assert.throws(()=>library.review([before[0].id],'normal'));assert.deepEqual(library.data.drafts,before);assert.equal(library.data.retained.length,0);
});
test('edge quotas are opt-in, use the existing budget and never become anatomical touch parts',async()=>{
 const {library,options}=fixture({});const edges=require('../dist/runtime/edge-events.cjs');
 for(const row of T.defaultSettings().combos)for(const id of Object.keys(edges.labels))assert.equal(row.counts[id]||0,0);
 const settings=T.validateSettings({enabled:true,combos:[{id:'standing:work:helmet',counts:{ears:1}}]});
 assert.equal(settings.combos[0].counts['edge-top'],undefined);
 library.settings({enabled:true,combos:[{id:'sitting:work:helmet',counts:{'edge-sit':2,'edge-left':1}}]});let calls=0;
 await new T.LibraryGenerator(library,async r=>{calls++;assert.match(r.text,/不是身体部位/);return response(r);},()=>{},()=>today).run(options);
 assert.equal(calls,1);assert.equal(library.data.drafts.length,3);
 const context=T.contextFor(options.stats,'sitting',options.config,'work');assert.equal(library.pick(context,'edge-sit',()=>.5).librarySource,'candidate');
 assert.ok(library.list().labels['edge-top']);assert.equal(library.list().defaults['edge-top'],0);
 assert.throws(()=>S.partInteract(options.stats,'edge-top'));
});

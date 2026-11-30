// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const T=require('../dist/runtime/touch-library.cjs'),S=require('../dist/runtime/state.cjs'),E=require('../dist/runtime/edge-events.cjs');
const clock=new Date(2026,9,30,12).getTime();
function contexts(stats,config={}){return ['standing','sitting','back-standing','back-sitting'].flatMap(pose=>['work','casual','suit'].map(outfit=>T.contextFor({...stats,settings:{...stats.settings,outfit,helmet:outfit==='work'}},pose,config,outfit==='work'?'work':'home')));}
test('one independent edge group exposes all events; clothing groups only expose body parts',()=>{
  const edge=T.catalog.filter(c=>c.scope==='edge');assert.equal(edge.length,1);assert.deepEqual(edge[0].parts,Object.keys(E.labels));
  assert.ok(T.catalog.filter(c=>c.scope!=='edge').every(c=>c.parts.every(p=>!E.isEdge(p))));
  assert.equal(new Set(contexts(S.defaults()).map(c=>T.edgeContext(c).key)).size,1);
  const lib=new T.TouchLibrary();lib.saveLocal({comboId:T.EDGE_ID,part:'edge-top',lines:['到顶了，慢点。']});
  for(const context of contexts(S.defaults()))assert.equal(lib.pickLocal(context,'edge-top').text,'到顶了，慢点。');
});
test('edge candidates generate once and play across clothing and pose changes, including one-shot records',async()=>{
  const stats=S.defaults(),config={baseUrl:'http://localhost',model:'fake'},lib=new T.TouchLibrary();let calls=0;
  lib.settings({enabled:true,combos:[{id:T.EDGE_ID,counts:{'edge-top':1,'edge-bottom':1}}]});
  await new T.LibraryGenerator(lib,async req=>{calls++;assert.equal(req.config.libraryScope,'edge');assert.match(req.text,/所有衣装|与衣装/);assert.doesNotMatch(req.text,/姿态：standing；衣装/);return JSON.stringify({parts:[{part:'edge-top',lines:[{text:'到顶了。',category:'normal',suitable:true}]},{part:'edge-bottom',lines:[{text:'坐着陪你。',category:'special',suitable:true}]}]});},()=>{},()=>clock).run({stats,config});
  assert.equal(calls,1);for(const context of contexts(stats,config))assert.equal(lib.pick(context,'edge-top').text,'到顶了。');
  assert.equal(lib.pick(contexts(stats,config)[0],'edge-bottom').category,'special');assert.equal(lib.pick(contexts(stats,config).at(-1),'edge-bottom'),null);
});
test('legacy quotas merge without expansion and old offline edits remain shared and editable after restart',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-edge-scope-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const lib=new T.TouchLibrary(),file=path.join(dir,'library.json');
  lib.data.settings={enabled:false,combos:[{id:'standing:work:helmet',counts:{ears:2,'edge-top':2}},{id:'sitting:casual:bare',counts:{ears:1,'edge-top':3,'edge-sit':1}}]};
  lib.data.localOverrides={'standing:work:helmet':{'edge-top':['旧顶边台词。'],ears:['摸耳朵。']},'sitting:casual:bare':{'edge-top':['另一条顶边台词。']}};
  fs.writeFileSync(file,JSON.stringify(lib.data));const restored=new T.TouchLibrary(file);assert.equal(restored.blocked,false);
  const group=restored.data.settings.combos.find(c=>c.id===T.EDGE_ID);assert.equal(group.counts['edge-top'],3);assert.equal(group.counts['edge-sit'],1);assert.ok(restored.data.settings.combos.filter(c=>c.id!==T.EDGE_ID).every(c=>!Object.keys(c.counts).some(E.isEdge)));
  assert.deepEqual(restored.localBank(T.EDGE_ID,'edge-top',S.defaults()).lines,['旧顶边台词。','另一条顶边台词。']);
  restored.saveLocal({comboId:T.EDGE_ID,part:'edge-top',reset:true});const again=new T.TouchLibrary(file);assert.equal(again.blocked,false);assert.equal(again.localBank(T.EDGE_ID,'edge-top',S.defaults()).custom,false);assert.equal(again.pickLocal(contexts(S.defaults())[0],'edge-top'),null);
  assert.deepEqual(again.localBank('standing:work:helmet','ears',S.defaults()).lines,['摸耳朵。']);
});
test('unfinished legacy clothing-bound edge plans pause until tomorrow without losing completed jobs',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-edge-plan-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const stats=S.defaults(),config={baseUrl:'http://localhost',model:'fake'},ctx=T.contextFor(stats,'standing',config,'work'),lib=new T.TouchLibrary(),file=path.join(dir,'library.json');
  lib.data.day=T.dayOf(clock);lib.data.settings={enabled:true,combos:[{id:'standing:work:helmet',counts:{'edge-top':1}}]};
  lib.data.plan={day:lib.data.day,profile:ctx.profile,jobs:[{id:'0',comboId:'standing:work:helmet',context:ctx,targets:[{part:'edge-top',count:1}],status:'pending'}]};
  fs.writeFileSync(file,JSON.stringify(lib.data));const restored=new T.TouchLibrary(file);assert.equal(restored.blocked,false);assert.equal(restored.data.plan.edgeScopeLegacy,true);
  let calls=0;const gen=new T.LibraryGenerator(restored,async()=>{calls++;return JSON.stringify({parts:[{part:'edge-top',lines:[{text:'慢点。',category:'normal',suitable:true}]}]});},()=>{},()=>clock);
  await gen.run({stats,config},clock,{retryFailed:true});assert.equal(calls,0);assert.equal(restored.data.plan.jobs[0].status,'pending');
  gen.clock=()=>clock+86400000;restored.clock=gen.clock;await gen.run({stats,config},clock+86400000);assert.equal(calls,1);assert.equal(restored.data.plan.jobs[0].comboId,T.EDGE_ID);
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),vm=require('node:vm'),{createRequire}=require('node:module');
const {createTouchLibrary}=require('../../dist/runtime/touch-library-factory.cjs');
const {createSubstateCatalog}=require('../../dist/runtime/substate-catalog-factory.cjs');
const C=require('../../dist/runtime/composition.js'),I=require('../../dist/runtime/interaction.js');
const now=new Date(2026,10,8,12).getTime();
function fixture(id,adapter='layered-v1'){
  const outfit=id+'-coat',part=id==='a'?'crown':'torso';
  const rules={defaults:{outfit,pose:'standing'},outfitNames:{[outfit]:id+' outfit'},poseNames:{standing:'standing'},headNames:{none:'none'},waistNames:{none:'none'},restrictedOutfits:[]};
  const pose={width:40,height:80,bodies:{[outfit]:{default:'body'}},headwear:{},waist:{},eyes:{},mouths:{},expressionEyes:{},expressionMouths:{},runtimeEyes:{},runtimeMouths:{neutral:[]},runtimeEffects:{}};
  const data={relationship:{id:id+'-relationship',label:id+' label',instruction:id+' premise',sceneInstruction:id+' scene',branch:'none',groups:[]},appearance:{composition:{version:1,assets:{body:{file:id+'.png'}},poses:{standing:pose}}}};
  data.behavior={edge:{'edge-top':id+' edge'}};
  const sources={assets:[{id:'body',source:id==='a'?'湿身.png':'干燥.png',category:'body'}]};
  const pack={manifest:{characterId:'test.'+id,identity:{actor:id+' actor'},runtime:{adapter}},read:key=>data[key],catalog:()=>sources,file:file=>file};
  const composition=C.createComposition({rules}),interaction=I.createInteraction({rules:{labels:{[part]:id+' part'},regions:{standing:[[part,[[0,0],[1,0],[1,1]]]]},fallbackParts:{standing:part},backOnly:[]}});
  const canon={VERSION:id==='a'?21:22,companionStory:story=>({...story,unlockedGroups:[id+'-group'],relationshipBranch:'none'}),fingerprint:()=>id+'-revision',validateResponse:text=>({ok:!text.includes('forbidden '+id),reason:id+'-check',sourceIds:[id+'-source']})};
  const dialogue={partBank:()=>({lines:[{text:id+' local'}]})},substates=createSubstateCatalog({pack,composition}),presets={entries:{},substates:{}};
  const options={pack,canon,dialogue,composition,interaction,substates,presets};
  const stats={settings:{outfit,pose:'standing',adultMode:false},story:{},hunger:80,energy:80};
  const config={persona:id+' persona',baseUrl:'http://127.0.0.1:1',model:'fake'};
  return {options,data,sources,part,outfit,stats,config,combo:'standing:'+outfit+':bare',dispose(){composition.dispose();interaction.dispose();}};
}
test('dialogue library projects localized appearance labels without changing the stored combination',async()=>{
  const f=fixture('a');try{
    f.options.pack.manifest.presentation={localized:{en:{labels:{outfits:{[f.outfit]:'Coat {{name}}'},poses:{standing:'Standing'}}}}};
    const api=createTouchLibrary(f.options),library=new api.TouchLibrary(),before=JSON.stringify(library.data),entry=library.list().catalog.find(item=>item.id===f.combo);
    const {localizedDialogueCombo}=await import('../../src/renderer/shared/dialogue-library-label.mts');
    const {createI18n}=require('../flat-i18n-helper.cts'),i18n=await createI18n(['dialogue']);
  const text=language=>i18n.getFixedT(language);
    assert.equal(entry.label,'家中 / a outfit / standing');assert.equal(localizedDialogueCombo(entry,'en',text('en')),'Home / Coat {{name}} / Standing');
    assert.equal(localizedDialogueCombo(entry,'zh-CN',text('zh-CN')),'家中 / a outfit / standing');assert.equal(JSON.stringify(library.data),before);assert.equal(entry.id,f.combo);
  }finally{f.dispose();}
});
function content(part,text='shared candidate',category='normal'){return JSON.stringify({parts:[{part,lines:[{text,category,suitable:true}]}]});}
function setup(api,f,file){const library=new api.TouchLibrary(file);library.settings({enabled:true,combos:[{id:f.combo,counts:{[f.part]:1}}]});library.clock=()=>now;return library;}
test('cold wrappers and explicit factories never import active or legacy role services',()=>{
  const forbidden=new Set(['./character-pack.cjs','./canon.cjs','./relationship.cjs','./dialogue.cjs','./composition.js','./interaction.js','./substate-catalog.cjs','./resource-presets.cjs','./edge-events.cjs']);
  function isolated(name){const file=path.resolve(__dirname,'../../dist/runtime',name),module={exports:{}},local=createRequire(file);vm.runInNewContext(fs.readFileSync(file,'utf8'),{module,structuredClone,require:id=>{assert.ok(!forbidden.has(id),'implicit '+id);return id.endsWith('-factory.cjs')?isolated(id.slice(2)):local(id);}});return module.exports;}
  assert.equal(typeof isolated('touch-library.cjs').createTouchLibrary,'function');assert.equal(typeof isolated('substate-catalog.cjs').createSubstateCatalog,'function');
  const f=fixture('a');try{const api=isolated('touch-library-factory.cjs').createTouchLibrary(f.options);assert.equal(api.contextFor(f.stats,'standing',f.config,'home').relationship,'a-relationship');const bridge=isolated('substate-catalog.cjs');bridge.initializeLegacy({pack:f.options.pack,composition:f.options.composition});assert.equal(bridge.current(f.options.presets,f.stats.settings).traits.surface,'wet');}finally{f.dispose();}
});
for(const adapter of ['bunji-v1','layered-v1'])test(adapter+': selected catalogs relationship validation and context keys remain A/B isolated',()=>{
  const a=fixture('a',adapter),b=fixture('b',adapter);try{
    const ta=createTouchLibrary(a.options),tb=createTouchLibrary(b.options),ca=ta.contextFor(a.stats,'standing',a.config,'home'),cb=tb.contextFor(b.stats,'standing',b.config,'home');
    const packs=require('../../dist/runtime/character-pack.cjs'),active=packs.active;packs.active=()=>{throw Error('edge preview queried active');};
    try{a.data.behavior.edge['edge-top']='changed';for(const [api,f,id]of [[ta,a,'a'],[tb,b,'b']])assert.deepEqual(new api.TouchLibrary().localBank(api.EDGE_ID,'edge-top',f.stats).defaults,[id+' edge']);}finally{packs.active=active;}
    assert.deepEqual(ta.catalog[0].parts,['crown']);assert.deepEqual(tb.catalog[0].parts,['torso']);assert.notEqual(ca.profile,cb.profile);assert.notEqual(ca.key,cb.key);
    assert.equal(ca.appearance.traits.surface,'wet');assert.equal(cb.appearance.traits.surface,'dry');assert.equal(ca.relationship,'a-relationship');assert.equal(cb.relationship,'b-relationship');
    assert.match(ta.batchPrompt(ca,[{part:a.part,count:1}]),/a premise/);assert.match(tb.batchPrompt(cb,[{part:b.part,count:1}]),/b premise/);
    if(adapter==='layered-v1'){assert.match(tb.batchPrompt(cb,[]),/b actor/);assert.ok(!tb.batchPrompt(cb,[]).includes('按已交往、同居'));}
    assert.equal(ta.parseBatch(content(a.part,'forbidden a'),[{part:a.part,count:1}],ca)[0].canon.status,'ooc');
    assert.equal(tb.parseBatch(content(b.part,'forbidden a'),[{part:b.part,count:1}],cb)[0].canon.status,'candidate');
    assert.throws(()=>ta.validateSettings({enabled:true,combos:[{id:b.combo,counts:{torso:1}}]}));
  }finally{a.dispose();b.dispose();}
});
test('package and public-result mutations leave catalog substate snapshots and local defaults intact',()=>{
  const f=fixture('a');try{
    const api=createTouchLibrary(f.options),library=new api.TouchLibrary(),before=api.contextFor(f.stats,'standing',f.config,'home');
    f.data.relationship.id='changed';f.data.appearance.composition.assets.body.file='changed.png';f.sources.assets[0].source='干燥.png';f.options.pack.read=()=>{throw Error('late read');};f.options.pack.catalog=()=>{throw Error('late catalog');};
    api.catalog[0].parts.length=0;api.labels.crown='changed';api.edgeContext(before).parts.length=0;
    const view=library.list();view.catalog[0].parts.length=0;view.settings.combos.length=0;
    const saved=library.settings({enabled:false,combos:[{id:f.combo,counts:{crown:1}}]});saved.combos.length=0;
    const bank=library.localBank(f.combo,'crown',f.stats);bank.lines[0]='changed';
    assert.equal(library.localBank(f.combo,'crown',f.stats).lines[0],'a local');assert.equal(library.data.settings.combos.length,1);assert.deepEqual(api.catalog[0].parts,['crown']);assert.ok(api.edgeContext(before).parts.length>0);
    assert.deepEqual(api.contextFor(f.stats,'standing',f.config,'home'),before);
  }finally{f.dispose();}
});
test('missing dialogue banks expose an editable fallback line',()=>{
  const f=fixture('a');
  try{
    f.options.dialogue={partBank:()=>({})};
    const api=createTouchLibrary(f.options);
    assert.deepEqual(new api.TouchLibrary().localBank(f.combo,f.part,f.stats).lines,['……先停一下。']);
  }finally{f.dispose();}
});
test('explicit generated caches restore source metadata and one-shot consumption without cross-context playback',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'platform-touch-context-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const a=fixture('a'),b=fixture('b');try{
    const ta=createTouchLibrary(a.options),tb=createTouchLibrary(b.options),file=path.join(dir,'library.json'),lib=setup(ta,a,file);let calls=0;
    const options={stats:a.stats,config:a.config};await new ta.LibraryGenerator(lib,async()=>{calls++;return content(a.part,'shared candidate','special');},()=>{},()=>now).run(options);
    const ca=ta.contextFor(a.stats,'standing',a.config,'home'),cb=tb.contextFor(b.stats,'standing',b.config,'home');
    const restored=new ta.TouchLibrary(file);restored.clock=()=>now;await new ta.LibraryGenerator(restored,async()=>{calls++;throw Error('unexpected request');},()=>{},()=>now).run(options);assert.equal(calls,1);
    assert.equal(restored.pick(cb,'crown'),null);const line=restored.pick(ca,'head',()=>0);assert.deepEqual(line.canon.sourceIds,['a-source']);line.context.appearance.traits.surface='changed';
    assert.equal(restored.data.drafts[0].context.appearance.traits.surface,'wet');const again=new ta.TouchLibrary(file);again.clock=()=>now;assert.equal(again.pick(ca,'crown'),null);
    fs.writeFileSync(file,'broken');const backup=new ta.TouchLibrary(file);backup.clock=()=>now;assert.equal(backup.blocked,false);assert.equal(backup.pick(ca,'crown'),null);
  }finally{a.dispose();b.dispose();}
});
test('cancelled A provider completion cannot import into either context while B finishes normally',async()=>{
  const a=fixture('a'),b=fixture('b');try{
    const ta=createTouchLibrary(a.options),tb=createTouchLibrary(b.options),la=setup(ta,a),lb=setup(tb,b);let release;
    const ga=new ta.LibraryGenerator(la,()=>new Promise(resolve=>release=resolve),()=>{},()=>now),gb=new tb.LibraryGenerator(lb,async()=>content(b.part),()=>{},()=>now);
    const pending=ga.run({stats:a.stats,config:a.config});assert.ok(release);ga.cancel();await gb.run({stats:b.stats,config:b.config});release(content(a.part));await pending;
    assert.equal(la.data.drafts.length,0);assert.equal(la.data.plan.paused,true);assert.equal(lb.data.drafts.length,1);assert.deepEqual(lb.data.drafts[0].canon.sourceIds,['b-source']);
  }finally{a.dispose();b.dispose();}
});
test('generic prompt upgrade preserves old candidates and requires review before any generation',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'platform-touch-review-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));const f=fixture('a');
  try{
    const api=createTouchLibrary(f.options),file=path.join(dir,'library.json'),lib=setup(api,f,file),options={stats:f.stats,config:f.config};
    await new api.LibraryGenerator(lib,async()=>content(f.part),()=>{},()=>now).run(options);
    const old=structuredClone(lib.data);old.promptRevision=8;lib.commit(old);
    const restored=new api.TouchLibrary(file);restored.clock=()=>now;let calls=0;
    await new api.LibraryGenerator(restored,async()=>{calls++;return content(f.part);},()=>{},()=>now).run(options);
    assert.equal(api.PROMPT_REVISION,9);assert.equal(restored.data.needsReview,true);assert.equal(restored.data.drafts.length,1);assert.equal(calls,0);
    assert.equal(restored.pick(api.contextFor(f.stats,'standing',f.config,'home'),f.part),null);
  }finally{f.dispose();}
});
test('explicit invalid dependencies reject instead of consulting compatibility services',()=>{
  const f=fixture('a');try{for(const key of ['canon','dialogue','composition','interaction','substates','presets'])assert.throws(()=>createTouchLibrary({...f.options,[key]:null}),/缺少/);assert.throws(()=>createSubstateCatalog({pack:f.options.pack}),/缺少/);}finally{f.dispose();}
});

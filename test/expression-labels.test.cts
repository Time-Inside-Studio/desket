// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {temporary}=require('./fixtures/temporary.cts'),{appearance,composition}=require('./fixtures/touch-library.cts');
const manifest=structuredClone(appearance),L=require('../dist/runtime/expression-labels.js'),E=require('../dist/runtime/expression.js');
manifest.composition.poses.standing.expressionEyes={sampleEye:'body'};manifest.composition.poses.standing.expressionMouths={sampleMouth:'body'};
const {ExpressionLabelStore}=require('../dist/runtime/expression-label-store.cjs'),{expressionMenu}=require('../dist/runtime/appearance-menu.cjs').createAppearanceMenu({appearance:manifest,composition}),Models=require('../dist/runtime/model-routes.cjs');
function fixture(t){return new ExpressionLabelStore(temporary(t,'expression-names-'),manifest);}
test('personal expression names survive reopen and reset only the selected item',t=>{
  const store=fixture(t),eye=Object.keys(manifest.composition.poses.standing.expressionEyes)[0];
  store.save({kind:'presets',id:'amused',name:'  真正的笑脸  '});store.save({kind:'eyes',id:eye,name:'抬眼看人'});
  assert.equal(new ExpressionLabelStore(path.dirname(store.file),manifest).data.presets.amused,'真正的笑脸');
  store.save({kind:'presets',id:'amused',name:''});assert.equal(L.presets(store.data).amused,E.names.amused);assert.equal(store.data.eyes[eye],'抬眼看人');
});
test('invalid names and resource IDs cannot overwrite existing personal labels',t=>{
  const store=fixture(t);store.save({kind:'presets',id:'amused',name:'微笑'});const before=fs.readFileSync(store.file,'utf8');
  for(const input of [{kind:'presets',id:'unknown',name:'名称'},{kind:'eyes',id:'__proto__',name:'名称'},{kind:'presets',id:'amused',name:' '},{kind:'presets',id:'amused',name:'x'.repeat(81)},{kind:'presets',id:'amused',name:'a\nb'}])assert.throws(()=>store.save(input));
  assert.equal(fs.readFileSync(store.file,'utf8'),before);
});
test('unreadable personal labels are preserved rather than silently overwritten',t=>{
  const store=fixture(t);fs.writeFileSync(store.file,'{damaged');const reopened=new ExpressionLabelStore(path.dirname(store.file),manifest);
  assert.ok(reopened.error);assert.throws(()=>reopened.save({kind:'presets',id:'amused',name:'新名称'}));assert.equal(fs.readFileSync(store.file,'utf8'),'{damaged');
});
test('menu renames are display-only and keep original settings keys',t=>{
  const store=fixture(t),eye=Object.keys(manifest.composition.poses.standing.expressionEyes)[0],mouth=Object.keys(manifest.composition.poses.standing.expressionMouths)[0];
  for(const [kind,id,name] of [['presets','amused','自定义笑脸'],['eyes',eye,'自定义眼睛'],['mouths',mouth,'自定义嘴巴']])store.save({kind,id,name});
  let patch;const menu=expressionMenu({},'standing',value=>patch=value,store.data);
  menu[1].submenu.find(x=>x.label==='自定义笑脸').click();assert.equal(patch.expression,'amused');
  menu[2].submenu.find(x=>x.label==='自定义眼睛').click();assert.equal(patch.expressionEyes,eye);
  menu[3].submenu.find(x=>x.label==='自定义嘴巴').click();assert.equal(patch.expressionMouth,mouth);
  assert.equal(menu[1].submenu.length,23);
});
test('renamed preset descriptions reach both presentation protocols without changing IDs',async t=>{
  const store=fixture(t);store.save({kind:'presets',id:'amused',name:'校正后的开心'});
  assert.equal(Models.jevBody('小心脚下。','',store.data).questions.emotion_0.criteria.amused,'校正后的开心');
  let body;const original=global.fetch;global.fetch=async(_url,options)=>{body=JSON.parse(options.body);return new Response(JSON.stringify({choices:[{message:{content:'{"expression":"amused"}'}}]}));};t.after(()=>global.fetch=original);
  const result=await Models.presentation({provider:'chat',baseUrl:'https://example.invalid/v1',model:'fixture',enabled:true},'','小心脚下。','',undefined,store.data);
  assert.ok(body.messages[0].content.includes('校正后的开心'));assert.equal(body.max_tokens,256);assert.ok(result.every(row=>row.emotion==='amused'));assert.equal(Object.keys(store.data.presets).length,1);
});

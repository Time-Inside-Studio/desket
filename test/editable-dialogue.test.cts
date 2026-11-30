// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const T=require('../dist/runtime/touch-library.cjs'),S=require('../dist/runtime/state.cjs'),D=require('../dist/runtime/dialogue.cjs');
const comboId='sitting:work:helmet';
function context(stats,pose='sitting'){return T.contextFor(stats,pose,{},'work');}
test('every body and edge target has editable defaults without modifying pet state',()=>{
  const stats=S.defaults(),before=JSON.stringify(stats),lib=new T.TouchLibrary();
  for(const combo of T.catalog)for(const part of combo.parts){const bank=lib.localBank(combo.id,part,stats);assert.ok(bank.lines.length,combo.id+part);assert.ok(bank.lines.every(text=>typeof text==='string'&&text.trim()));assert.equal(bank.custom,false);}
  assert.equal(JSON.stringify(stats),before);
  assert.deepEqual(D.partBank(stats,'crown','standing').lines.map(l=>typeof l==='string'?l:l.text),lib.localBank('standing:work:helmet','crown',stats).lines);
});
test('offline edits persist, rotate, remain combination-specific and restore defaults',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-edit-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const file=path.join(dir,'library.json'),lib=new T.TouchLibrary(file),stats=S.defaults();
  lib.saveLocal({comboId:T.EDGE_ID,part:'edge-bottom',lines:['先别压了。','坐着陪你呢。']});
  assert.equal(lib.data.settings.enabled,false);assert.equal(lib.data.plan,null);
  assert.equal(lib.pickLocal(context(stats),'edge-bottom',()=>0).text,'先别压了。');
  const restored=new T.TouchLibrary(file);assert.equal(restored.blocked,false);
  assert.equal(restored.pickLocal(context(stats),'edge-bottom',()=>0).text,'坐着陪你呢。');
  assert.equal(restored.pickLocal(context(stats,'standing'),'edge-bottom',()=>0).text,'先别压了。');
  restored.saveLocal({comboId:'standing:work:helmet',part:'crown',lines:['头顶。']});assert.equal(restored.pickLocal(context(stats,'standing'),'head').text,'头顶。');
  restored.saveLocal({comboId,part:'ears',lines:['听着呢。','听着呢。']});assert.equal(restored.pickLocal(context(stats),'ears').text,'听着呢。');assert.equal(restored.pickLocal(context(stats),'ears').text,'听着呢。');
  restored.saveLocal({comboId:T.EDGE_ID,part:'edge-bottom',reset:true});assert.equal(restored.localBank(T.EDGE_ID,'edge-bottom',stats).custom,false);assert.equal(restored.pickLocal(context(stats),'edge-bottom'),null);
});
test('invalid or excessive offline edits are rejected without changing library',()=>{
  const lib=new T.TouchLibrary(),before=JSON.stringify(lib.data);
  for(const patch of [{comboId:'bad',part:'ears',lines:['x']},{comboId,part:'edge-lift',lines:['x']},{comboId,part:'ears',lines:[]},{comboId,part:'ears',lines:[' ']},{comboId,part:'ears',lines:['x'.repeat(501)]},{comboId,part:'ears',lines:Array(31).fill('x')}])assert.throws(()=>lib.saveLocal(patch));
  assert.equal(JSON.stringify(lib.data),before);
});
test('editing generated entries updates text and canon check without resurrecting consumed specials',()=>{
  const lib=new T.TouchLibrary(),stats=S.defaults(),ctx=context(stats),text='坐着聊聊。',tid=T.textId(text);
  lib.data.retained.push({id:'editable',comboId,part:'ears',text,textId:tid,category:'special',context:ctx,day:T.dayOf()});lib.data.specialIds.push(tid);lib.data.usedSpecial.push(tid);
  lib.edit({id:'editable',view:'retained',text:'我在听。',category:'normal'});
  assert.equal(lib.data.retained[0].text,'我在听。');assert.equal(lib.data.retained[0].category,'special');assert.equal(lib.pick(ctx,'ears'),null);assert.ok(lib.data.usedSpecial.includes(T.textId('我在听。')));
  lib.data.drafts.push({id:'draft',comboId,part:'crown',text,textId:tid,category:'normal',context:ctx,day:T.dayOf()});
  lib.edit({id:'draft',view:'drafts',text:'我是示例角色B。',category:'normal'});assert.equal(lib.data.drafts[0].canon.status,'ooc');assert.equal(lib.pick(ctx,'crown'),null);
  assert.throws(()=>lib.edit({id:'missing',view:'drafts',text:'x',category:'normal'}));
});

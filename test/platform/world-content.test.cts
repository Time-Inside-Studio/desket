// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {riding,contactContent}=require('../../dist/runtime/platform/world-content.cjs');
const upper={id:'upper',characterId:'example-work.tojiro'},lower={id:'lower',characterId:'example-work.bunji'};
test('canonical contact cannot leak to reverse pair, strangers or an unbound relationship',()=>{
  assert.equal(contactContent('above-pressure',[upper,lower],()=>false),null);
  assert.equal(contactContent('above-pressure',[lower,upper],()=>true),null);
  assert.equal(contactContent('below-pressure',[upper,lower],()=>true),null);
  assert.equal(contactContent('above-pressure',[upper,{...lower,characterId:'someone.else'}],()=>true),null);
  let n=0;assert.equal(contactContent('above-pressure',[upper,lower],()=>++n===1),null);
});
test('reviewed dialogue text is an attributed excerpt of the archived original',()=>{
  const evidence=JSON.parse(fs.readFileSync(path.resolve(__dirname,'../../assets/canon-topics/tojiro-evidence.json'),'utf8')),found=new Map();
  function visit(value){if(!value||typeof value!=='object')return;if(value.id&&value.zhHans)found.set(value.id,value);for(const child of Object.values(value))if(child&&typeof child==='object')visit(child);}
  visit(evidence);
  for(const line of riding.lines){const source=found.get(line.sourceId);assert.ok(source,line.sourceId);assert.equal(source.group,riding.group);assert.ok(source.zhHans.replace(/\s/g,'').includes(line.text.replace(/\s/g,'')));assert.equal(source.speakerType,line.characterId.endsWith('bunji')?'bunji':'tojiro');}
  const result=contactContent('above-pressure',[upper,lower],()=>true);assert.deepEqual(result.turns.map(r=>r.id),['lower','upper']);assert.ok(result.turns.every(r=>r.sourceId&&r.source==='world-canon-contact'));
});

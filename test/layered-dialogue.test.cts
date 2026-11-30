// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs'),D=require('../dist/runtime/dialogue.cjs'),E=require('../dist/runtime/expression.js');
const additions=require('../assets/layered-dialogue.json');
const noon=new Date(2026,9,29,12).getTime();
function fresh(outfit='work',pose='standing'){
  const s=S.defaults(noon);s.settings=S.validateSettings({outfit,pose,autoSleep:false},s.settings);return s;
}
test('46 layered daily lines are unique, bounded and explicitly not original-game quotations',()=>{
  const groups=[...Object.values(additions.outfits).flatMap(Object.values),...Object.values(additions.back)],lines=groups.flat();
  assert.equal(lines.length,46);assert.equal(new Set(lines.map(l=>l.text)).size,46);assert.match(additions.provenance,/非原作/);
  for(const line of lines){assert.ok(line.text.length>5&&line.text.length<=80);assert.ok(E.profiles[line.emotion]);assert.doesNotMatch(line.text,/\\[a-z]+\[/i);}
});
test('new outfits select authored lines and preserve rotation across save normalization',()=>{
  for(const outfit of Object.keys(additions.outfits)){
    const s=fresh(outfit),lines=Array.from({length:3},(_,i)=>S.partInteract(s,'crown',noon+i*7000));
    assert.equal(new Set(lines.map(l=>l.text)).size,3);
    for(const line of lines){assert.equal(line.kind,'adaptation');assert.equal(line.outfit,outfit);assert.equal(line.scene,'home');assert.deepEqual(line.sourceIds,[]);assert.ok(E.profiles[line.face.reaction]);assert.match(line.id,new RegExp('^layered-'+outfit));}
    const restored=S.normalize(s,noon+21000);assert.equal(S.partInteract(restored,'crown',noon+21000).text,lines[0].text);
    for(const part of ['torso','hand','legs'])assert.equal(D.part(fresh(outfit),part).text,additions.outfits[outfit][part][0].text);
  }
});
test('back responses use actual rendered orientation, not only saved pose',()=>{
  for(const [part,group] of [['crown','occiput'],['ears','head'],['torso','back'],['hand','limbs'],['legs','limbs'],['feet','limbs'],['tail','tail']]){
    const s=fresh(),reply=S.partInteract(s,part,noon,'back-standing');assert.equal(reply.text,additions.back[group][0].text);assert.equal(reply.kind,'adaptation');assert.equal(reply.helmet,true);assert.equal(s.settings.pose,'standing');
    const p=new E.Player();p.start(reply,0);assert.equal(p.sample(300).emotion,reply.emotion);
  }
  const s=fresh('work','back-sitting');assert.equal(D.part(s,'torso','standing').kind,'adaptation');
});
test('repeat and fatigue overrides do not keep an authored quote ID or false provenance',()=>{
  const s=fresh('shirt');S.partInteract(s,'crown',noon);S.partInteract(s,'crown',noon+1000);
  const repeat=S.partInteract(s,'crown',noon+2000);assert.equal(repeat.kind,'adaptation');assert.equal(repeat.id,undefined);assert.equal(repeat.provenance,undefined);assert.ok(repeat.sourceIds.length);assert.equal(repeat.face.reaction,'displeased');
  const tired=fresh('swim');tired.energy=10;const line=S.partInteract(tired,'hand',noon);assert.equal(line.kind,'adaptation');assert.equal(line.face.reaction,'tired');assert.equal(line.provenance,undefined);
});

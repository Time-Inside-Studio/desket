// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const I=require('../dist/runtime/interaction.js'),S=require('../dist/runtime/state.cjs'),T=require('../dist/runtime/touch-dialogue.cjs');
const manifest=require('../assets/manifest.json'),lines=require('../assets/layered-dialogue.json');
const noon=new Date(2026,9,29,12).getTime();
test('back head, back and buttocks have independent standing/seated, scaled and mirrored hotspots',()=>{
  const points={
    'back-standing':{occiput:[.44,.16],back:[.45,.40],buttocks:[.68,.64],tail:[.30,.70],legs:[.68,.85]},
    'back-sitting':{occiput:[.50,.17],back:[.50,.42],buttocks:[.74,.76],tail:[.45,.90],legs:[.90,.83]}
  };
  for(const [pose,parts] of Object.entries(points))for(const scale of [.5,1,2])for(const mirror of [false,true]){
    const box={x:-160,y:50,width:502*scale,height:760*scale},top=manifest.composition.poses[pose].contentTop;
    for(const [part,[u,v]] of Object.entries(parts))assert.equal(I.partAt(box.x+(mirror?1-u:u)*box.width,box.y+(top+(1-top)*v)*box.height,box,top,mirror,pose),part,`${pose}:${part}:${scale}:${mirror}`);
    assert.equal(I.partAt(box.x-1,box.y,box,top,mirror,pose),null);
  }
});
test('back-only buttons follow actual pose and old front labels are not duplicated',()=>{
  const buttons=Object.keys(I.labels).map(part=>({dataset:{part}})),container={querySelectorAll:()=>buttons};
  for(const pose of ['standing','back-standing','sitting','back-sitting','standing']){
    I.updateButtons(container,pose);const back=pose.startsWith('back-');
    for(const part of ['back','occiput','buttocks']){
      const button=buttons.find(b=>b.dataset.part===part);assert.equal(button.hidden,!back);assert.equal(button.disabled,!back);
    }
    for(const part of ['crown','torso'])assert.equal(buttons.find(b=>b.dataset.part===part).hidden,back);
    for(const part of ['nose','chin','chest','nipples','abdomen','groin'])assert.equal(buttons.find(b=>b.dataset.part===part).disabled,back);
  }
});
test('all three back interactions rotate independent local replies without increasing affection',()=>{
  for(const pose of ['back-standing','back-sitting'])for(const part of ['back','occiput','buttocks']){
    const s=S.defaults(noon);s.settings.autoSleep=false;const affection=s.affection;
    const replies=Array.from({length:3},(_,i)=>S.partInteract(s,part,noon+i*7000,pose));
    assert.equal(new Set(replies.map(r=>r.text)).size,3);assert.equal(s.affection,affection);
    for(const reply of replies){assert.equal(reply.part,part);assert.equal(reply.kind,'adaptation');const authored=lines.back[part].find(l=>l.text===reply.text);assert.ok(authored);assert.deepEqual(reply.sourceIds,authored.sourceIds||[]);}
    const restored=S.normalize(s,noon+21000);assert.equal(S.partInteract(restored,part,noon+21000,pose).part,part);
    const repeat=S.partInteract(restored,part,noon+22000,pose);assert.equal(repeat.part,part);
    const third=S.partInteract(restored,part,noon+23000,pose);assert.equal(third.kind,'adaptation');
  }
});
test('legacy back requests migrate to named points; delayed frontal requests fall back to front anatomy',()=>{
  const s=S.defaults(noon);s.settings.autoSleep=false;
  for(const [legacy,part] of [['head','occiput'],['crown','occiput'],['torso','back']])assert.equal(S.partInteract(s,legacy,noon,'back-standing').part,part);
  for(const [previous,part] of [['occiput','crown'],['back','torso'],['buttocks','legs']])assert.equal(S.partInteract(s,previous,noon,'standing').part,part);
});
test('external touch prompts retain exact new point names and back orientation',()=>{
  for(const part of ['back','occiput','buttocks']){
    const prompt=T.buildPrompt({part,pose:'back-sitting',affection:30,outfit:'work'});
    assert.ok(prompt.includes(`部位：${I.labels[part]}（${part}）`));assert.match(prompt,/back-sitting/);
  }
});

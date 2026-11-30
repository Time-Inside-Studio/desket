// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');
const S=require('../dist/runtime/state.cjs'),D=require('../dist/runtime/dialogue.cjs'),{partAt}=require('../dist/runtime/interaction.js');
const bank=require('../assets/interaction-dialogue.json'),corpus=require('../assets/dialogue-bunji.json'),manifest=require('../assets/manifest.json');
const noon=new Date(2026,9,28,12).getTime();
test('every clothing/helmet and region has rotating source-based replies without click farming',()=>{
 for(const [outfit,helmet,scene] of [['work',true,'work'],['work',false,'break'],['casual',false,'home'],['suit',true,'home'],['matsuri',false,'festival'],['hanra',false,'home'],['zenra',false,'bath']])for(const part of require('../dist/runtime/interaction.js').availableParts('standing')){
  const s=S.defaults(noon);s.settings=S.validateSettings({outfit,helmet,adultMode:true},s.settings);const affinity=s.affection;
  const replies=Array.from({length:3},(_,i)=>S.partInteract(s,part,noon+i*7000));assert.equal(new Set(replies.map(r=>r.text)).size,3);for(const r of replies){assert.equal(r.scene,scene);assert.equal(r.kind,'adaptation');assert.ok(r.sourceIds.length);assert.equal(r.outfit,outfit);}assert.equal(s.affection,affinity);
  const restored=S.normalize(s,noon+21000);assert.equal(S.partInteract(restored,part,noon+21000).text,replies[0].text);
 }
});
test('source references exist, display lines have no game control codes, all assets share pose scale',()=>{
 const ids=new Set(corpus.lines.map(l=>l.id));for(const group of Object.values(bank.evidence))for(const id of group)assert.ok(ids.has(id),id);
 const leaves=o=>typeof o==='string'?[o]:Object.values(o).flatMap(leaves);for(const text of leaves({outfits:bank.outfits,actions:bank.actions}))assert.doesNotMatch(text,/\\[a-z]+\[/i);
 for(const scene of ['work','break','home','festival','bath'])assert.ok(fs.existsSync(path.join(__dirname,'../assets',manifest.scenes[scene].file)));
 const standing=manifest.poses.standing,sitting=manifest.poses.sitting;assert.equal(standing.width,sitting.width);assert.equal(standing.height,sitting.height);assert.ok(sitting.contentTop>0);
 for(const info of Object.values(manifest.poses))assert.ok(fs.existsSync(path.join(__dirname,'../assets',info.layers.helmet)));
});
test('adult defaults, clothing controls, and invalid part validation cannot bypass normal mode',()=>{
 const s=S.defaults(noon);assert.equal(s.settings.adultMode,false);assert.equal(s.settings.helmet,true);
 for(const outfit of ['hanra','zenra']){s.settings=S.validateSettings({outfit},s.settings);assert.equal(s.settings.outfit,'work');s.settings.outfit=outfit;assert.equal(D.part(s,'head').outfit,'work');}
 s.settings=S.validateSettings({adultMode:true,outfit:'zenra',helmet:false},s.settings);assert.equal(s.settings.outfit,'zenra');s.settings=S.validateSettings({adultMode:false},s.settings);assert.equal(s.settings.outfit,'work');assert.equal(s.settings.helmet,false);
 assert.throws(()=>S.partInteract(s,'invalid',noon),/未知点击部位/);
});
test('anatomical regions remain correct in standing, sitting, scaled and mirrored portraits',()=>{
 const points={standing:{nose:[.45,.12],crown:[.45,.06],torso:[.20,.29],hand:[.15,.59],chest:[.45,.35],abdomen:[.45,.48],groin:[.46,.60],legs:[.33,.80],feet:[.67,.975],tail:[.835,.84]},sitting:{nose:[.45,.18],crown:[.45,.06],torso:[.20,.36],hand:[.12,.77],chest:[.45,.49],abdomen:[.45,.66],groin:[.47,.82],legs:[.65,.89],feet:[.33,.97],tail:[.90,.90]}};
 for(const [pose,regions] of Object.entries(points))for(const scale of [.5,1,2])for(const mirrored of [false,true]){const b={x:-180,y:60,width:502*scale,height:760*scale},top=pose==='sitting'?manifest.poses.sitting.contentTop:0;for(const [part,[u,v]] of Object.entries(regions))assert.equal(partAt(b.x+(mirrored?1-u:u)*b.width,b.y+(top+(1-top)*v)*b.height,b,top,mirrored,pose),part,`${pose}:${part}:${scale}:${mirrored}`);}
 const b={x:100,y:60,width:200,height:400};assert.equal(partAt(99,100,b),null);assert.equal(partAt(200,100,b,.3),null);assert.equal(partAt(200,200,b,.3),'ears');assert.equal(partAt(200,200,{width:0,height:0}),null);
});
test('new face and nipple hotspots take precedence over broad regions',()=>{
 const b={x:0,y:0,width:502,height:760};
 const points={ears:[.38,.04],crown:[.46,.05],nose:[.44,.12],chin:[.44,.19],nipples:[.28,.34],chest:[.45,.38]};
 for(const [part,[u,v]] of Object.entries(points))assert.equal(partAt(b.x+u*b.width,b.y+v*b.height,b,0,false,'standing'),part,part);
 assert.equal(D.part(S.defaults(noon),'head').part,'crown');
});
test('all existing interaction outcomes use the shared character bank',()=>{
 const s=S.defaults(noon);s.settings.autoSleep=false;
 for(const a of ['hello','feed','pet','play','festival','rest','hello','rest','schedule']){const r=S.interact(s,a,noon);assert.equal(r.kind,'adaptation');assert.ok(r.sourceIds.length);}
});

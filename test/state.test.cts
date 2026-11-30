// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');
const S=require('../dist/runtime/state.cjs');const G=require('../dist/runtime/geometry.cjs');
test('unclipped viewports remain stable while Windows rounds logical dimensions at fractional DPI',()=>{
  const area={x:0,y:0,width:1920,height:1080};
  for(const width of [442,443])for(const height of [508,509])assert.equal(G.viewport({x:400,y:160,width,height},area),null);
  assert.deepEqual(G.viewport({x:-20,y:100,width:442,height:509},area),{left:20,right:442,top:0,bottom:509});
  assert.deepEqual(G.viewport({x:1800,y:900,width:442,height:509},area),{left:0,right:120,top:0,bottom:180});
});
const noon=new Date(2026,9,28,12).getTime();
test('cursor size migrates old saves, persists and clamps invalid settings',()=>{
 assert.equal(S.normalize({settings:{height:390}}).settings.cursorScale,100);
 for(const cursorScale of [50,75,100,137,200]){
  const state=S.defaults();state.settings=S.validateSettings({cursorScale},state.settings);
  assert.equal(S.normalize(JSON.parse(JSON.stringify(state))).settings.cursorScale,cursorScale);
 }
 assert.equal(S.validateSettings({cursorScale:0}).cursorScale,50);
 assert.equal(S.validateSettings({cursorScale:999}).cursorScale,200);
 assert.equal(S.validateSettings({cursorScale:123.6}).cursorScale,124);
 for(const cursorScale of [NaN,Infinity,'150',null])assert.equal(S.validateSettings({cursorScale},{...S.defaults().settings,cursorScale:125}).cursorScale,125);
});
test('chat output ceiling migrates old saves, preserves selected limits and rejects unsupported values',()=>{
 assert.equal(S.normalize({ai:{model:'saved'}}).ai.maxOutputTokens,20000);
 for(const limit of [1,64,128,400,512,1536,2048,20000,32769,100000])assert.equal(S.normalize(JSON.parse(JSON.stringify({...S.defaults(),ai:{maxOutputTokens:limit}}))).ai.maxOutputTokens,limit);
 for(const limit of [0,-1,Number.MAX_SAFE_INTEGER+1,1.5,'1024',null])assert.equal(S.normalize({ai:{maxOutputTokens:limit}}).ai.maxOutputTokens,20000);
});
test('suit is normal clothing, persists, and has aligned original layers for both poses',()=>{
 const s=S.defaults(noon);s.settings=S.validateSettings({outfit:'suit',helmet:true},s.settings);
 assert.equal(s.settings.outfit,'suit');assert.equal(s.settings.adultMode,false);
 assert.equal(S.normalize(JSON.parse(JSON.stringify(s)),noon).settings.outfit,'suit');
 assert.equal(S.validateSettings({adultMode:false},s.settings).outfit,'suit');
 assert.equal(S.validateSettings({outfit:'invalid'},s.settings).outfit,'suit');
 const manifest=require('../assets/manifest.json');
 for(const pose of ['standing','sitting']){
  const info=manifest.poses[pose];assert.equal(info.layers.suit,`${pose}-suit.png`);
  const image=fs.readFileSync(path.join(__dirname,'../assets',info.layers.suit));
  assert.equal(image.subarray(1,4).toString(),'PNG');
  assert.equal(image.readUInt32BE(16),info.width);assert.equal(image.readUInt32BE(20),info.height);
 }
});
test('offline decay and sleeping recovery are elapsed-time based',()=>{
 const s=S.defaults(noon);s.settings.autoSleep=false;s.settings.careMode='standard';S.advance(s,noon+3600000);assert.equal(s.hunger,73);assert.equal(s.energy,82.8);
 s.sleepOverride={value:true,until:noon+3*3600000};S.advance(s,noon+2*3600000);assert.equal(s.energy,94.8);
 S.advance(s,noon+2*3600000);assert.equal(s.energy,94.8);
});
test('sleep schedule supports midnight wrap and manual override expiry',()=>{
 const s=S.defaults(noon);s.settings.sleepStart=23;s.settings.sleepEnd=7;
 const time=h=>new Date(2026,9,28,h).getTime();assert.equal(S.sleeping(s,time(0)),true);assert.equal(S.sleeping(s,time(12)),false);assert.equal(S.sleeping(s,time(23)),true);
 s.sleepOverride={value:false,until:time(2)};assert.equal(S.sleeping(s,time(1)),false);assert.equal(S.sleeping(s,time(3)),true);
 s.settings.sleepStart=s.settings.sleepEnd;assert.equal(S.sleeping(s,time(23)),false);
});
test('feeding and petting have cooldowns, sleep prevents accidental feeding',()=>{
 const s=S.defaults(noon);s.hunger=40;S.interact(s,'feed',noon);assert.equal(s.hunger,60);const affection=s.affection;
 S.interact(s,'feed',noon+1000);assert.equal(s.affection,affection);assert.ok(s.hunger<60);
 S.interact(s,'pet',noon+1000);const p=s.affection;S.interact(s,'pet',noon+2000);assert.equal(s.affection,p);
 S.interact(s,'rest',noon+3000);const h=s.hunger;S.interact(s,'feed',noon+3000);assert.equal(s.hunger,h);
});
test('adult outfit guard and explicit festival flow',()=>{
 const s=S.defaults(noon);s.settings.outfit='zenra';s.settings.adultMode=false;const safe=S.normalize(s,noon);assert.equal(safe.settings.outfit,'work');
 const r=S.interact(safe,'festival',noon);assert.equal(safe.settings.outfit,'matsuri');assert.equal(r.outfit,'matsuri');
 safe.settings.adultMode=true;safe.settings.adultAuto=true;const festival=S.interact(safe,'festival',noon+1000);assert.equal(festival.outfit,'matsuri');
 safe.settings.outfit='work';const rest=S.interact(safe,'rest',noon+2000);assert.equal(rest.outfit,'work');assert.equal(safe.settings.outfit,'work');
 safe.settings.outfit='zenra';assert.equal(S.normalize(safe,noon).settings.outfit,'zenra');
});
test('corrupt files recover, validated state round-trips, no API key in schema',()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-test-'));try{
 const file=path.join(dir,'state.json');fs.writeFileSync(file,'{invalid');assert.equal(S.load(file,noon).hunger,76);
 const s=S.normalize({hunger:900,settings:{height:900,mode:'invalid'},history:[{role:'system',content:'bad'},{role:'user',content:'hi'}],apiKey:'SECRET'},noon);
 assert.equal(s.hunger,100);assert.equal(s.settings.height,600);assert.equal(s.settings.mode,'original');assert.equal(s.history.length,1);
 S.save(file,s);assert.equal(S.load(file,noon).history[0].content,'hi');assert.ok(!fs.readFileSync(file,'utf8').includes('SECRET'));
 }finally{fs.rmSync(dir,{recursive:true,force:true});}
});
test('geometry clamps disconnected/negative-origin monitors and alpha click-through',()=>{
 const area={x:-1920,y:0,width:1920,height:1040};const b=G.clampBounds({x:100,y:2000,width:400,height:500},area);assert.deepEqual(b,{x:-400,y:540,width:400,height:500});
 const hit={canvas:{x:0,y:0,width:100,height:100},width:2,height:2,mask:[0,255,0,255],regions:[{x:0,y:100,width:100,height:20}]};const bounds={x:200,y:0,width:100,height:120};
 assert.equal(G.hitTest({x:210,y:20},bounds,hit),false);assert.equal(G.hitTest({x:280,y:20},bounds,hit),true);assert.equal(G.hitTest({x:210,y:110},bounds,hit),true);
 assert.ok(G.sizeFor(600,{width:800,height:500}).height<=500);
});

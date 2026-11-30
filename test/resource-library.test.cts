// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {listenLoopback}=require('../tools/loopback-port.cts');
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),crypto=require('node:crypto');
const E=require('../dist/runtime/expression.js'),P=require('../dist/runtime/presentation.js'),C=require('../dist/runtime/composition.js'),S=require('../dist/runtime/state.cjs'),Models=require('../dist/runtime/model-routes.cjs');
const {Workshop}=require('../tools/legacy-workshop.cts'),{expressionMenu,clothingMenu}=require('../dist/runtime/appearance-menu.cjs');
const manifest=require('../assets/manifest.json'),catalog=require('../assets/layered/catalog.json'),builtins=require('../dist/runtime/resource-presets.cjs'),extra=require('../assets/wardrobe-presets.json'),usage=require('../assets/resource-usage.json');
function store(t){const tmp=path.resolve(os.tmpdir()),root=fs.mkdtempSync(path.join(tmp,'bunji-resource-library-'));t.after(()=>{assert.ok(path.resolve(root).startsWith(tmp+path.sep));fs.rmSync(root,{recursive:true,force:true});});return new Workshop(root,manifest,null,builtins);}
test('every original pack image is indexed, unchanged and reachable through a classified surface',()=>{
  const root=path.resolve(__dirname,'../示例角色图包'),files=fs.readdirSync(root).filter(f=>f.endsWith('.png'));
  assert.equal(files.length,catalog.assets.length);assert.equal(usage.assets.length,files.length);
  for(const row of catalog.assets){assert.equal(crypto.createHash('sha256').update(fs.readFileSync(path.join(root,row.source))).digest('hex'),row.sha256);assert.ok(row.enabled);assert.ok(fs.existsSync(path.resolve(__dirname,'../assets',manifest.composition.assets[row.id].file)));assert.ok(usage.assets.find(a=>a.id===row.id).destinations.length>1,row.source);}
});
test('all expression presets have original eyes, three mouth frames and both blush styles',()=>{
  for(const pose of ['standing','sitting']){const info=manifest.composition.poses[pose];assert.equal(Object.keys(info.expressionEyes).length,48);assert.equal(Object.keys(info.expressionMouths).length,50);
    for(const [id,p] of Object.entries(E.profiles)){assert.ok(E.names[id]);assert.ok(manifest.composition.assets[info.runtimeEyes[p.eyes]],id);assert.equal(info.runtimeMouths[p.mouth].length,3);for(const asset of info.runtimeMouths[p.mouth])assert.ok(manifest.composition.assets[asset]);if(p.blushVariant)assert.ok(info.expressionBlush[p.blushVariant]);}
  }
});
test('expression selection is persistent, validated and independent from wardrobe choices',()=>{
  const s=S.normalize({settings:{expression:'angry',expressionEyes:'哭眼_1',expressionMouth:'笑_香烟_2',expressionBlush:true}}).settings;
  assert.equal(s.expression,'angry');assert.equal(s.expressionEyes,'哭眼_1');assert.equal(S.validateSettings({outfit:'casual',pose:'sitting'},s).expression,'angry');assert.equal(S.validateSettings({expression:'bad',expressionEyes:'../../bad'},s).expressionEyes,s.expressionEyes);
  let selected=s;const menu=expressionMenu(s,'standing',patch=>selected=S.validateSettings(patch,s));menu.find(m=>m.label==='自动表情（模型选择）').click();assert.equal(selected.expression,'auto');
  assert.equal(expressionMenu(s,'back-standing',()=>{}).find(m=>m.label==='表情组合').enabled,false);
});
test('manual preset and independently selected eye/mouth resources resolve in each pose, with sleep priority',()=>{
  for(const pose of ['standing','sitting']){
    const bundle=C.resolve(manifest,S.validateSettings({pose,expression:'angry'}));const info=bundle.info;
    assert.deepEqual(C.faceIds(bundle,{emotion:'neutral'}).slice(0,2),[info.runtimeEyes.angry,info.runtimeMouths.stern[0]]);
    const custom=C.resolve(manifest,S.validateSettings({pose,expression:'custom',expressionEyes:'哭眼_1',expressionMouth:'笑_香烟_2'}));
    assert.deepEqual(C.faceIds(custom,{emotion:'neutral'}).slice(0,2),[info.expressionEyes['哭眼_1'],info.expressionMouths['笑_香烟_2']]);
    assert.equal(C.faceIds(custom,{emotion:'sleep',eyes:'eyes-sleep',mouth:'mouth-neutral'})[0],info.runtimeEyes.sleep);
  }
});
test('late expression labels display without restarting speech and never patch a newer message',()=>{
  const p=new E.Player(),text='今天见到你很高兴。';p.page({id:'a',text,fullText:text,phase:'start',duration:270},0);p.page({phase:'complete'},270);
  const labels=P.segments(text).map(s=>({...s,emotion:'amused'}));assert.equal(p.patch('a',labels,2,2500),true);assert.equal(p.sample(2500).emotion,'amused');assert.equal(p.sample(2500).speaking,false);assert.equal(p.sample(5200).emotion,'neutral');
  p.start({id:'b',text:'好。'},5300);assert.equal(p.patch('a',labels,3,5400),false);
});
test('chat avatars hold expressions through reading and reject completed-message replay',()=>{
  const p=new P.Player(),text='这可难办。';p.start({id:'a',text,presentation:P.segments(text)},0);for(let now=30;now<=810;now+=30)p.sample(now);assert.equal(p.sample(810).emotion,'awkward');
  for(let now=840;now<=10020;now+=30)p.sample(now);assert.equal(p.patch('a',P.segments(text)),false);assert.equal(p.sample(10050).done,true);assert.equal(p.sample(10080).speaking,false);
  p.start({id:'b',text:'好。'},11000);assert.equal(p.late,false);
});
test('all new clothing states validate, respect privacy and retain stable names after personal edits',t=>{
  const w=store(t);assert.equal(w.presetError,'');assert.equal(w.presetFatal,undefined);
  assert.equal(Object.keys(w.appearanceEdits.entries).length,Object.keys(builtins.entries).length);
  for(const [scope,items] of Object.entries(extra.substates)){
    const [pose,outfit]=scope.split(':');assert.ok(builtins.substates[scope].length<=32);
    for(const item of items){const p=w.loadPreset(outfit,pose,item.id).project;assert.ok(w.validatePreset(outfit,pose,p));const assets=p.states[0].layers.flatMap(l=>l.frames);if(assets.some(id=>manifest.composition.assets[id].restricted))assert.equal(p.restricted,true);}
  }
  const scope='standing:work',choice=extra.substates[scope][0],p=w.loadPreset('work','standing',choice.id).project;p.name='我的保留搭配';w.savePreset('work','standing',p,choice.id);
  const reloaded=new Workshop(path.dirname(w.root),manifest,null,builtins);assert.equal(reloaded.loadPreset('work','standing',choice.id).project.name,'我的保留搭配');
});
test('wardrobe exposes compatible materials and fixed special drawings without borrowed facial anchors',()=>{
  for(const [key,project] of Object.entries(extra.entries)){
    const [pose,outfit]=key.split(':');assert.ok(manifest.composition.poses[pose].bodies[outfit]);
    if(project.fixedArtwork){assert.equal(project.states[0].layers.length,1);assert.equal(project.states[0].layers[0].slot,'body');assert.equal(project.states[0].layers[0].follow,false);}
  }
  const settings=S.validateSettings({outfit:'shirt',pose:'standing'});const menu=clothingMenu(settings,builtins,()=>{},()=>{});assert.ok(menu.find(m=>m.label==='衬衫').submenu[0].submenu.some(m=>m.label==='脱上衣'));assert.ok(menu.find(m=>m.label==='身体状态与个人搭配').submenu.some(m=>m.label.includes('汗水')));
  const safe=C.appearanceOptions(builtins,'shirt','standing').filter(i=>!i.restricted);assert.ok(safe.length>1);
});
test('chat presentation requests only a preset ID and locally derives immutable spans and effects',async t=>{
  let answer={expression:'awkward'},calls=0;
  const server=http.createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;const body=JSON.parse(raw);calls++;assert.equal(body.max_tokens,256);assert.equal(body.response_format.type,'json_object');const input=JSON.parse(body.messages[1].content);assert.equal(input.segments,undefined);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(answer)}}]}));});
  await listenLoopback(server);t.after(()=>{server.closeAllConnections();server.close();});
  const config={provider:'chat',enabled:true,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'fake'};const text='这可难办。嗯。';const result=await Models.presentation(config,'fake',text,'');assert.ok(result.every(s=>s.emotion==='awkward'&&s.sweat==='face'));assert.deepEqual(result.map(s=>[s.start,s.end]),P.segments(text).map(s=>[s.start,s.end]));
  answer={expression:'../../bad'};await assert.rejects(Models.presentation(config,'fake',text,''),/表情组合/);assert.equal(calls,2);
});

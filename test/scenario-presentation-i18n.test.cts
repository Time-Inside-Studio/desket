// @ts-nocheck — Synthetic stage actors exercise the runtime projection.
const {test}=require('node:test'),assert=require('node:assert/strict');
const {stageAssets,stageDisplayActors}=require('../dist/runtime/scenario-stage/assets.cjs');

test('stage actors use the eye and mouth frames bound to their stage outfit', () => {
  const path = require('node:path');
  const { pathToFileURL } = require('node:url');
  const file = relative => path.resolve('fixture', relative);
  const url = id => pathToFileURL(file(`${id}.png`)).href;
  const assets = Object.fromEntries(
    ['standing', 'sitting', 'neutral', 'other-blink', 'blink', 'closed', 'talk', 'chew']
      .map(id => [id, {file:`${id}.png`}]),
  );
  const face = {
    runtimeEyes:{neutral:'neutral', blink:'other-blink'},
    runtimeEyesByOutfit:{coat:{neutral:'neutral', blink:'blink', sleep:'closed'}},
    runtimeMouths:{neutral:['neutral']},
    runtimeMouthsByOutfit:{coat:{neutral:['neutral', 'talk'], eat:['neutral', 'chew']}},
  };
  const pack = {
    manifest:{characterId:'local.role', presentation:{}},
    file,
    read(name) {
      if (name === 'appearanceRules') return {defaults:{outfit:'coat'}};
      return {composition:{assets, poses:{
        standing:{width:100, height:200, bodies:{coat:{default:'standing'}}, ...face},
        sitting:{width:100, height:150, bodies:{normal:{default:'sitting'}}, ...face},
      }}};
    },
  };
  const { poses } = stageAssets(pack);
  assert.equal(poses.standing.blink, url('blink'));
  assert.equal(poses.standing.closed, url('closed'));
  assert.deepEqual(poses.standing.mouths, [url('neutral'), url('talk')]);
  assert.deepEqual(poses.standing.eat, [url('neutral'), url('chew')]);
  assert.equal(poses.sitting.eyes, url('neutral'));
  assert.equal(poses.sitting.blink, null);
  assert.deepEqual(poses.sitting.eat, []);
});
test('stage display names use the pinned character package without changing actors or dialogue',async()=>{
  const source=[{characterId:'local.role',name:'原始角色',seat:{stance:'standing'},poses:{standing:{body:'original.png'}}}],participants=[{characterId:'local.role',version:'1.2.3',name:'原始角色'}],calls=[];
  const library={resolve(id,version){calls.push([id,version]);return {manifest:{presentation:{localized:{en:{name:'Display name'},'zh-TW':{name:'顯示名稱'}}}}};}};
  const projected=stageDisplayActors(source,participants,library),{localizedCatalogLabel}=await import('../src/renderer/shared/catalog-display.mts');
  assert.deepEqual(calls,[['local.role','1.2.3']]);assert.equal(localizedCatalogLabel(projected[0],'en'),'Display name');assert.equal(localizedCatalogLabel(projected[0],'zh-HK'),'原始角色');
  assert.equal(projected[0].name,'原始角色');assert.equal(projected[0].poses.standing.body,'original.png');assert.equal(source[0].localizedNames,undefined);assert.equal(participants[0].name,'原始角色');
  const moved=stageDisplayActors([{...source[0],version:'2.0.0'}],participants,library);assert.deepEqual(calls[1],['local.role','2.0.0']);assert.equal(moved[0].characterId,'local.role');
});

test('chat presentation projects pinned package names without changing stored participants or dialogue',async()=>{
  const {projectParticipants}=require('../dist/runtime/character-presentation.cjs');
  const {localizedCatalogLabel,localizedSpeakerName}=await import('../src/renderer/shared/catalog-display.mts');
  const saved=[{characterId:'local.role',version:'1.2.3',name:'原始角色'},{characterId:'missing',version:'1',name:'未安装'}],calls=[];
  const library={resolve(id,version){calls.push([id,version]);if(id==='missing')throw Error('not installed');return {manifest:{presentation:{localized:{en:{name:'Display name'},'zh-TW':{name:'顯示名稱'}}}}};}};
  const cache=new Map(),view=projectParticipants(saved,library,cache),line={kind:'assistant',speaker:'local.role',name:'原始角色',text:'原始剧情和台词'};
  projectParticipants(saved,library,cache);
  assert.deepEqual(calls,[['local.role','1.2.3'],['missing','1']]);assert.equal(localizedCatalogLabel(view[0],'en'),'Display name');assert.equal(localizedCatalogLabel(view[1],'en'),'未安装');
  assert.equal(localizedSpeakerName(line,view,'en','You'),'Display name');assert.equal(localizedSpeakerName({...line,name:'作者指定别名'},view,'en','You'),'作者指定别名');
  assert.equal(localizedSpeakerName({kind:'user',speaker:'user',name:'你'},view,'en','You'),'You');
  assert.equal(saved[0].name,'原始角色');assert.equal(saved[0].localizedNames,undefined);assert.equal(line.text,'原始剧情和台词');
});

test('group chat translates known status labels and leaves unknown service messages alone',async()=>{
  const {localizedGroupChatReason}=await import('../src/renderer/shared/group-chat-display.mts');
  const {createI18n}=require('./flat-i18n-helper.cts'),i18n=await createI18n(['core','group-chat']);
  const t=i18n.t.bind(i18n);
  assert.equal(localizedGroupChatReason('正在私聊或其他活动',t),'In private chat or another activity');
  assert.equal(localizedGroupChatReason('角色正在starting',t),'Character status: Starting');
  assert.equal(localizedGroupChatReason('服务返回的原始错误 {{value}}',t),'服务返回的原始错误 {{value}}');
  assert.equal(i18n.t(($)=>$['group-chat-autonomy-off']),'Automatic chat is off');
});

test('scene entry preview carries display names from the pinned character version',()=>{
  const {entryPreview}=require('../dist/runtime/scenario-stage/entry-preview.cjs');
  const actor={characterId:'local.role',name:'原始角色',seat:{stance:'standing',center:100,floor:200,height:300},poses:{standing:{width:100,height:200,body:'body.png',eyes:'eyes.png',mouths:[]}}};
  const catalog={catalog:{views:new Map([['v',{id:'v',variants:[{id:'rain'}]}]])},configurations:new Map([['c',{viewId:'v'}]]),select:()=>({actors:[actor],scenery:{background:'background.png'}})};
  const calls=[],characterLibrary={resolve(id,version){calls.push([id,version]);return {manifest:{presentation:{localized:{en:{name:'Display name'}}}}};}};
  const view=entryPreview(catalog,{view:'v',id:'c',variant:'rain',ids:['local.role']},{characterLibrary,participants:[{characterId:'local.role',version:'1.2.3'}]});
  assert.deepEqual(calls,[['local.role','1.2.3']]);assert.deepEqual(view.actors[0].localizedNames,{en:'Display name'});
  assert.equal(view.actors[0].name,'原始角色');assert.equal(actor.name,'原始角色');assert.equal(actor.localizedNames,undefined);
});

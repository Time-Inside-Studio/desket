// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const UI=require('../../dist/runtime/platform/ui-contributions.cjs');
function findField(blocks,name){
  for(const block of blocks||[]){
    if(block.type==='field'&&block.id===name)return block;
    if(block.type==='group'){const field=findField(block.blocks,name);if(field)return field;}
  }
}
function fixture(connections=[],runningDefaults=[]){
  const nodes=new Map(['role-back','page-settings','page-role'].map(id=>[id,{}]));nodes.get('page-role').hidden=true;
  let model;
  const ui={revision:1,items:[{id:'desktop',label:'桌面',kind:'settings',scope:'platform',section:'desktop',block:'desktop'},{id:'voice',label:'短语音',kind:'settings',scope:'platform',section:'sound',block:'voice'}]};
  let choice=2,fail=false,revision='first',defaults={height:390,voiceVolume:45},saves=0;
  let general={silentMode:'off',backgroundMode:'off',backgroundScope:'home',windowBackdrop:'off',characterId:'',collectionId:'',imageId:''};
  const calls=[];
  const messages=[],api={async command(command,input){calls.push({command,input});return {returned:true};},async settings(command,input){
    if(command==='connection-save'){
      connections.push({...input.connection,id:'created',references:[]});return api.settings('platform');
    }
    if(command==='api-save'){
      calls.push({command,input});if(fail)return {error:'save failed'};
      return api.settings('platform');
    }
    if(command==='chat-assist-defaults'){
      calls.push({command,input});return {...await api.settings('platform'),chatAssistPrompted:true};
    }
    if(command==='ui')return structuredClone(ui);
    if(command==='unsaved')return {choice};
    if(command==='platform')return {revision,general,runningDefaults,vibrancySupported:true,platform:'win32',collections:[],api:{configured:false,candidates:[],models:{chat:{},memory:{mode:'disabled'},presentation:{},image:{enabled:false}}},defaults:{...defaults},connections,schema:{height:{type:'number',label:'高度',min:220,max:600},voiceVolume:{type:'number',label:'音量',group:'sound',min:0,max:100}}};
    if(command==='general-save'){general={...general,...input.general};saves++;return {revision,general};}
    if(command==='defaults'){try{UI.guard(ui,command,input);if(fail)throw Error('模拟保存失败');assert.equal(input.revision,revision);saves++;defaults={...defaults,...input.patch};revision='saved'+saves;return api.settings('platform');}catch(e){return {error:e.message};}}
    throw Error(command);
  }};
  let languageChanged=()=>{};
  const window={platform:api,interfaceLanguage:{onChange(callback){languageChanged=callback;}},renderPlatformSettings(mode,next){assert.equal(mode,'platform');model=next;}},document={getElementById:id=>nodes.get(id)};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../../dist/runtime/platform-settings.js'),'utf8'),{window,document,structuredClone,console,clearTimeout,setTimeout});
  window.PlatformSettings.connect({status:(...m)=>messages.push(m),runtime:()=>null,navigate:()=>{},library:()=>({items:[{characterId:'test.role',name:'Role',presentation:{collectionId:'test.series'}}]})});
  return {api,calls,settings:window.PlatformSettings,input:name=>findField(model?.controls,name),model:()=>model,tabs:()=>model.tabs,ui,messages,changeLanguage:language=>languageChanged(language),setChoice:v=>choice=v,setFail:v=>fail=v,saves:()=>saves,defaults:()=>defaults};
}
test('general settings only save selected sources with their required targets',async()=>{
  const f=fixture();await f.settings.openPlatform();
  assert.equal(f.input('close-action').value,'ask');
  assert.equal(f.input('hide-on-fullscreen').value,false);
  assert.equal(f.model().automatic,true);
  f.input('hide-on-fullscreen').change(true);
  f.input('close-action').change('tray');
  assert.equal(f.input('silent-mode').value,'off');assert.equal(f.input('immersive-background').value,'off');assert.equal(f.input('window-backdrop').value,'off');assert.equal(f.input('background-scope'),undefined);
  assert.equal(f.input('startup-character'),undefined);
  f.input('silent-mode').change('character');f.input('immersive-background').change('collection');f.input('window-backdrop').change('frosted');
  assert.equal(f.input('background-scope').value,'home');f.input('background-scope').change('all');
  await f.input('background-scope').change('all');
  assert.equal(f.saves(),1);
  assert.equal(f.settings.hasUnsavedChanges(),true);
  f.input('startup-character').change('test.role');await f.input('background-collection').change('test.series');
  assert.equal(f.saves(),2);assert.equal(f.settings.hasUnsavedChanges(),false);
  assert.equal(f.input('close-action').value,'tray');
  assert.equal(f.input('hide-on-fullscreen').value,true);
  assert.equal(f.input('startup-character').value,'test.role');assert.equal(f.input('background-collection').value,'test.series');assert.equal(f.input('window-backdrop').value,'frosted');assert.equal(f.input('background-scope').value,'all');
  await f.input('immersive-background').change('image');assert.equal(f.saves(),2);
  f.input('immersive-background').change('recent');await f.input('window-backdrop').change('mica');assert.equal(f.saves(),3);assert.equal(f.input('window-backdrop').value,'mica');
});
test('dirty contribution forms preserve cancel/save failure, and save or discard only by the chosen leave action',async()=>{
  const f=fixture();await f.settings.openPlatform('desktop');const input=f.input('height');input.change(420);
  assert.equal(f.settings.hasUnsavedChanges(),true);assert.equal(await f.settings.openPlatform('sound'),false);assert.equal(f.input('height'),input);assert.equal(input.value,420);
  f.setChoice(0);f.setFail(true);assert.equal(await f.settings.openPlatform('sound'),false);assert.equal(f.saves(),0);assert.equal(input.value,420);assert.match(f.messages.at(-1)[0],/保存失败/);
  f.setFail(false);assert.equal(await f.settings.openPlatform('sound'),true);assert.equal(f.defaults().height,420);assert.equal(f.settings.hasUnsavedChanges(),false);
  f.input('voiceVolume').change(9);f.setChoice(1);await f.settings.openPlatform('desktop');assert.equal(f.defaults().voiceVolume,45);assert.equal(f.saves(),1);
});
test('revoked contributions keep a dirty draft readable and reject its save after reenable until discarded',async()=>{
  const f=fixture();await f.settings.openPlatform('desktop');const input=f.input('height');input.change(440);
  f.ui.revision++;f.ui.items=f.ui.items.filter(i=>i.block!=='desktop');await f.settings.reconcile(structuredClone(f.ui));assert.equal(input.value,440);assert.equal(f.settings.hasUnsavedChanges(),true);
  f.setChoice(0);assert.equal(await f.settings.openPlatform('sound'),false);assert.equal(f.saves(),0);assert.match(f.messages.at(-1)[0],/入口已改变/);
  f.ui.revision++;f.ui.items.push({id:'desktop-new',label:'桌面',kind:'settings',scope:'platform',section:'desktop',block:'desktop'});assert.equal(await f.settings.openPlatform('desktop'),false);
  f.setChoice(1);assert.equal(await f.settings.openPlatform('desktop'),true);assert.equal(f.input('height').value,390);
});
test('clean settings fall back to general when all contributed sections are revoked',async()=>{
  const f=fixture();await f.settings.openPlatform('desktop');f.ui.revision++;f.ui.items=[];await f.settings.reconcile(structuredClone(f.ui));assert.deepEqual(Array.from(f.tabs(),tab=>tab.id),['general','links','connections']);assert.equal(f.settings.hasUnsavedChanges(),false);
});
test('changing interface language keeps an unsaved settings draft and its controls',async()=>{
  const f=fixture();await f.settings.openPlatform('desktop');const input=f.input('height');input.change(425);
  f.changeLanguage('en');assert.equal(f.input('height'),input);assert.equal(input.value,425);assert.equal(f.settings.hasUnsavedChanges(),true);assert.equal(f.saves(),0);
});
test('a superseded settings navigation keeps the current form', async () => {
  const f = fixture();
  await f.settings.openPlatform('desktop');
  const form = f.input('height');
  let current = true;
  const opening = f.settings.openPlatform('sound', () => current);
  current = false;
  assert.equal(await opening, false);
  assert.equal(f.input('height'), form);
});
test('connection status renders in each language while preserving user names and an unsaved form',async()=>{
  const name='角色 {{name}} $&',f=fixture([{id:'c1',type:'chat',name:'自定义服务',baseUrl:'https://example.test',hasKey:true,sessionOnly:true,references:[{name}]}]);await f.settings.openPlatform('links');
  const form=f.input('name');form.change('未保存服务');const card=f.model().content.find(block=>block.kind==='connections').blocks[0],status=card.meta.at(-1);
  const {createI18n}=require('../flat-i18n-helper.cts'),i18n=await createI18n(['settings']);
  const text=language=>i18n.getFixedT(language);
  assert.match(status.format(text('en')),/Used by:/);assert.ok(status.format(text('en')).includes(name));f.changeLanguage('zh-TW');assert.match(status.format(text('zh-TW')),/使用位置/);assert.ok(status.format(text('zh-TW')).includes(name));
  assert.equal(f.input('name'),form);assert.equal(form.value,'未保存服务');assert.equal(f.settings.hasUnsavedChanges(),true);
});

test('manual edits cancel the pending gateway check and remove the scan reference',async()=>{
  const connections=[],f=fixture(connections),original=f.api.settings;
  let cancelled=false;
  f.api.settings=async(name,input)=>{
    if(name==='qq-scan')return {id:'scan',appId:'123',gateway:'connecting'};
    if(name==='qq-scan-cancel'){cancelled=true;return {};}
    return original(name,input);
  };
  await f.settings.openPlatform('connections');
  const scan=f.model().controls.find(row=>row.kind==='actions');
  await scan.blocks[0].run();
  f.input('key').change('manual');
  assert.equal(cancelled,true);
  await f.model().save();
  assert.equal(connections[0].scanId,undefined);
  assert.equal(connections[0].key,'manual');
});

test('QQ scan only posts a host-side reference and never fills the password',async()=>{
  const connections=[];
  const f=fixture(connections);
  const original=f.api.settings;
  f.api.settings=async(name,input)=>{
    if(name==='qq-scan')return {id:'scan',appId:'123'};
    if(name==='qq-scan-cancel')return {};
    return original(name,input);
  };
  await f.settings.openPlatform('connections');
  const scan=f.model().controls.find(row=>row.kind==='actions');
  await scan.blocks[0].run();
  assert.equal(f.input('appId').value,'123');
  assert.equal(f.input('key').value,'');
  await f.model().save();
  assert.equal(connections[0].scanId,'scan');
  assert.equal(connections[0].key,'');
});

test('desktop and sound share one draft and save, including the old sound route', async () => {
  const f = fixture();
  await f.settings.openPlatform('sound');
  assert.deepEqual(Array.from(f.tabs(), tab => tab.id), ['general', 'desktop', 'links', 'connections']);
  assert.equal(f.tabs().find(tab => tab.selected).id, 'desktop');
  f.input('height').change(410);
  f.input('voiceVolume').change(26);
  await f.model().save();
  assert.equal(f.saves(), 1);
  assert.deepEqual(f.defaults(), { height: 410, voiceVolume: 26 });
  assert.equal(f.settings.hasUnsavedChanges(), false);
});

test('sound alone stays editable without desktop fields or the wardrobe setting', async () => {
  const f = fixture();
  f.ui.items = f.ui.items.filter(item => item.block === 'voice');
  await f.settings.openPlatform('desktop');
  assert.equal(f.input('height'), undefined);
  assert.equal(f.input('appearance-mode'), undefined);
  f.input('voiceVolume').change(35);
  await f.model().save();
  assert.deepEqual(f.defaults(), { height: 390, voiceVolume: 35 });
});

test('the empty model page leads to service setup without offering an unusable save', async () => {
  const f = fixture();
  await f.settings.openPlatform('memory-model');
  assert.equal(f.model().save, undefined);
  const action = f.model().content.find(item => item.kind === 'callout').blocks.find(item => item.type === 'action');
  await action.run();
  assert.ok(f.input('baseUrl'));
  assert.equal(f.settings.hasUnsavedChanges(), false);
});

test('chat setup and the memory shortcut open the requested model without changing saved data', async () => {
  const f = fixture([{id:'service',type:'chat',name:'Example',baseUrl:'https://example.test',references:[]}]);
  await f.settings.openPlatform('links');
  const choose = f.model().content.find(item => item.kind === 'callout').blocks.find(item => item.type === 'action');
  await choose.run();
  assert.equal(f.model().controls[0].id, 'purpose-chat');
  await f.settings.openPlatform('memory-model');
  assert.equal(f.model().controls[0].blocks[0].id, 'purpose-memory');
  await f.settings.openPlatform('links');
  assert.ok(f.input('baseUrl'));
  assert.equal(f.saves(), 0);
});

test('editing an AI service does not populate the QQ bot form', async () => {
  const f = fixture([{id:'service',type:'chat',name:'Example',baseUrl:'https://example.test',references:[]}]);
  await f.settings.openPlatform('links');
  const card = f.model().content.find(item => item.kind === 'connections').blocks[0];
  await card.blocks[0].blocks[0].run();
  assert.equal(f.input('name').value, 'Example');
  await f.tabs().find(tab => tab.id === 'connections').activate();
  assert.equal(f.input('name').value, '');
  assert.equal(f.input('adapter').value, 'qq-official');
  assert.equal(f.input('appId').value, '');
  assert.equal(f.input('baseUrl'), undefined);
  f.input('adapter').change('onebot-v11');
  assert.equal(f.input('baseUrl').value, '');
});

test('chat setup keeps the new service on retry, preserves other models and only returns after explicit save', async () => {
  const f = fixture();
  await f.settings.openPlatform('chat-setup:origin');
  f.input('baseUrl').change('https://example.test');
  await f.model().save();
  assert.equal(f.input('chat-connection').value,'created');
  await f.model().save();
  assert.equal(f.calls.length,0);
  f.input('chat-model').change(' example ');
  f.input('chat-sampling-temperature').change('0');
  f.input('chat-sampling-top_k').change('24');
  f.setFail(true);
  await f.model().save();
  assert.equal(f.input('chat-model').value,' example ');
  f.setFail(false);
  await f.model().save();
  assert.equal(f.model().assistInquiry.primaryModel,'example');
  await f.model().assistInquiry.onSkip();
  assert.deepEqual(f.calls.map(item=>item.command),['api-save','api-save','chat-assist-defaults','return-to-chat']);
  const {chat,memory,image} = f.calls[1].input.models;
  assert.equal(chat.model,'example');assert.equal(chat.enabled,true);
  assert.equal(chat.sampling.temperature,0);assert.equal(chat.sampling.top_k,24);
  assert.deepEqual(Object.keys(chat.sampling).sort(),['temperature','top_k']);
  assert.equal(memory.mode,'disabled');assert.equal(image.enabled,false);
  assert.equal(f.calls.at(-1).input.token,'origin');
});

test('global drafts distinguish running roles with overrides and preview number changes before saving',async()=>{
  const f=fixture([], [{characterId:'test.role',overrides:[]},{characterId:'private-id',overrides:['height']},{overrides:null}]);
  await f.settings.openPlatform('desktop');
  const height=f.input('height');
  const translate=(key,values)=>key(new Proxy({}, {get:(_,name)=>name}))+JSON.stringify(values||{});
  height.change(430);
  const preview=height.impact(translate);
  assert.match(preview,/settings-uses-default.*Role/);
  assert.match(preview,/settings-keeps-own/);
  assert.match(preview,/settings-default-unknown/);
  assert.doesNotMatch(preview,/private-id/);
  assert.match(preview,/390.*430/);
  assert.equal(f.defaults().height,390);
  await height.commit();
  assert.equal(f.defaults().height,430);
  assert.doesNotMatch(f.input('height').impact(translate),/settings-unsaved-number/);
});

test('home chat guide goes straight to an existing service and never consumes a window return token',async()=>{
  const f=fixture([{id:'service',type:'chat',name:'Example',baseUrl:'https://example.test',references:[]}]);
  await f.settings.openPlatform('chat-setup');
  assert.equal(f.model().chatGuide.current,1);
  assert.equal(f.model().chatGuide.fromChat,false);
  assert.equal(typeof f.model().chatGuide.backHome,'function');
  assert.equal(f.input('chat-connection').value,'service');
  f.input('chat-model').change('demo');
  await f.model().save();
  assert.deepEqual(f.calls.map(item=>item.command),['api-save']);
});

test('notebook model setup preserves the origin through failed saves and returns exactly once',async()=>{
  const f=fixture([{id:'service',type:'chat',name:'Example',baseUrl:'https://example.test',references:[]}]);
  await f.settings.openPlatform('memory-model:note');
  assert.equal(f.model().controls[0].blocks[0].id,'purpose-memory');
  assert.equal(f.model().saveLabel(new Proxy({}, {get:(_,key)=>key})),'settings-guide-save-return-notebook');
  f.setFail(true);
  await f.model().save();
  assert.deepEqual(f.calls.map(item=>item.command),['api-save']);
  f.setFail(false);
  await f.model().save();
  assert.equal(f.calls.at(-1).command,'return-to-notebook');
  assert.equal(f.calls.at(-1).input.token,'note');
  assert.equal(f.model().saveLabel,undefined);
});

test('automatic numeric commits serialize revisions and expose retry after failure', async () => {
  const f = fixture();
  await f.settings.openPlatform('desktop');
  const height = f.input('height');
  f.setFail(true);
  height.change(410);
  await height.commit();
  assert.equal(f.model().retry, true);
  assert.equal(height.value, 410);
  f.setFail(false);
  height.commit();
  await Promise.resolve();
  height.change(460);
  await height.commit();
  assert.equal(f.defaults().height, 460);
  assert.equal(f.model().retry, false);
  assert.equal(f.settings.hasUnsavedChanges(), false);
});
test('chat setup filters reasoning effort by protocol and clears the previous selection on switch', async () => {
  const f=fixture(['responses','interactions','chat'].map(type=>({type,id:type,name:type,references:[]})));
  await f.settings.openPlatform('chat-setup:origin');
  const connection=f.input('chat-connection'), effort=f.input('chat-reasoning-effort');
  connection.change('responses');
  assert.equal(effort.disabled,false);
  assert.ok(effort.options.none);
  effort.change('low');
  connection.change('chat');
  assert.equal(effort.disabled,true);
  assert.equal(effort.value,'');
  connection.change('interactions');
  assert.equal(effort.options.none,undefined);
  assert.ok(effort.options.low);
  effort.change('medium');
  f.input('chat-model').change('demo');
  f.input('chat-tokens').change(4096);
  f.input('chat-timeout').change(45000);
  await f.model().save();
  assert.equal(f.calls[0].input.models.chat.reasoningEffort,'medium');
  assert.equal(f.calls[0].input.models.chat.maxOutputTokens,4096);
  assert.equal(f.calls[0].input.models.chat.timeoutMs,45000);
});

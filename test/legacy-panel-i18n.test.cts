// @ts-nocheck — Minimal DOM bridges for independent companion settings.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
async function translator(){
  const {createI18n}=require('./flat-i18n-helper.cts'),i18n=await createI18n(['panel'],'zh-CN');
  return {i18n,tr:(selector,values)=>i18n.t(selector,values)};
}
function elements(){
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{id,value:'',checked:false,hidden:false,disabled:false,options:[],textContent:'',dataset:{},addEventListener(name,fn){this['on'+name]=fn;},focus(){},contains(){return false;}});return nodes.get(id);};
  const host={open:false,querySelector:selector=>get(selector.slice(1)),contains:()=>false,addEventListener(){}};
  return {nodes,get,host};
}
const script=name=>fs.readFileSync(path.join(__dirname,'../dist/runtime',name+'.js'),'utf8');

test('worldbook language switch preserves edited content and preview results',async()=>{
  const {i18n,tr}=await translator(),{get,host}=elements();let matches=[],saved;
  const entry={id:'one',title:'作者标题',content:'作者正文',keywords:['关键词'],priority:0,enabled:false,always:true};
  const original={characterId:'role',enabled:true,budget:100,entries:[entry]};
  const api={worldbook:async(command,input)=>command==='get'?{book:structuredClone(original),revision:1}:command==='preview'?{entries:[{title:'作者标题',included:true,reason:'keyword',matched:['关键词']}],used:4,budget:100,text:'正文原文 {{name}} $&'}:(saved=structuredClone(input),{book:input.book,revision:2}),characterPack:async()=>({name:'角色原名',presentation:{localized:{en:{name:'Display name'}}}}),confirm:async()=>true};
  const window={desket:api,desketI18n:i18n,panelTranslate:tr,characterSettingsLists:{matches:value=>matches=value},renderWindowOptions:(id,options)=>{const el=get(id);el.options=options;el.value=options[0]?.value||'';}};
  vm.runInNewContext(script('worldbook-panel'),{window,document:{getElementById:()=>host},crypto:{randomUUID:()=> 'new'}});
  host.open=true;host.ontoggle();await new Promise(resolve=>setImmediate(resolve));
  get('wb-content').value='作者正在编辑';get('wb-content').oninput();get('wb-query').value='搜索草稿';await get('wb-preview').onclick();
  await i18n.changeLanguage('en');
  assert.match(get('wb-owner').textContent,/Display name/);assert.match(get('wb-list').options[0].label,/\[Disabled\].*\[Always\].*作者标题/);
  assert.equal(get('wb-content').value,'作者正在编辑');assert.equal(get('wb-query').value,'搜索草稿');assert.match(matches[0],/Included.*Keyword matched/);assert.equal(get('wb-context').textContent,'正文原文 {{name}} $&');
  await get('wb-save').onclick();assert.equal(saved.book.entries[0].content,'作者正在编辑');assert.equal(saved.book.entries[0].title,'作者标题');
});

test('image model and QQ statuses change language without altering drafts or source messages',async()=>{
  const {i18n,tr}=await translator(),image=elements(),qq=elements();let outbox=[],inbox=[];
  const {createVisionStatusTranslator}=await import('../src/renderer/shared/panel-vision-messages.mts');
  const imageForm=image.get('image-form');imageForm.elements={baseUrl:{value:''},apiKey:{value:''},model:{value:''}};imageForm.reportValidity=()=>true;
  const qqForm=qq.get('qq-form');qqForm.elements=Object.fromEntries(['baseUrl','player','eventPort','minHours','maxHours','quietStart','quietEnd','token','eventSecret','enabled','proactive'].map(id=>[id,{value:'',checked:false}]));
  const view={revision:1,image:{hasKey:true,keyPersisted:true,baseUrl:'https://image.test',model:'original-model'},qq:{enabled:true,self:'100',player:'200'},qqStatus:{bound:true,listening:true,connected:true},proactive:{day:'',attempts:2},outbox:[{id:'m1',kind:'reply',status:'failed',player:'200',text:'作者消息 {{x}} $&',parts:['a','b'],partIndex:1}],qqInbox:[{status:'pending',text:'用户消息'}]};
  const api={companion:async command=>command==='view'?view:command==='image:models'?{models:['model-a','model-b'],candidates:['model-b'],baseUrl:'https://image.test'}:{},get:async()=>({aiVisionStatus:'尚未验证图片理解能力；默认不上传图片。'}),onUpdate(){},confirm:async()=>true};
  const window={desket:api,desketI18n:i18n,panelTranslate:tr,panelVisionStatus:createVisionStatusTranslator(tr),characterSettingsLists:{outbox:value=>outbox=value,inbox:value=>inbox=value},renderWindowOptions:(id,options)=>{const el=image.get(id);el.options=options;el.value=options[0]?.value||'';}};
  vm.runInNewContext(script('image-panel'),{window,document:{getElementById:()=>image.host}});vm.runInNewContext(script('qq-panel'),{window,document:{getElementById:()=>qq.host,activeElement:null}});
  await new Promise(resolve=>setImmediate(resolve));qq.host.open=true;qq.host.ontoggle();await new Promise(resolve=>setImmediate(resolve));await image.get('image-models').onclick();
  image.get('image-model-list').value='model-b';imageForm.elements.model.value='正在输入的模型';qqForm.elements.player.value='正在输入的账号';
  await i18n.changeLanguage('en');
  assert.equal(image.get('image-model-list').value,'model-b');assert.equal(imageForm.elements.model.value,'正在输入的模型');assert.equal(qqForm.elements.player.value,'正在输入的账号');
  assert.match(image.get('image-count').textContent,/2 models/);assert.match(qq.get('qq-summary').textContent,/Bridge enabled/);assert.match(outbox[0].title,/Private reply.*Send failed/);
  assert.match(qq.get('qq-vision-status').textContent,/Image understanding has not been verified/i);
  assert.equal(window.panelVisionStatus('第三方状态原文'),'第三方状态原文');
  assert.equal(outbox[0].text,'作者消息 {{x}} $&');assert.match(inbox[0],/用户消息/);
});

test('NapCat status changes language without changing the address draft or log',async()=>{
  const {i18n,tr}=await translator(),{get,host}=elements();let health=[];
  const form=get('napcat-address');form.elements={url:{value:''},autoStart:{checked:false}};
  const snapshot={ready:true,bundled:true,url:'http://127.0.0.1:6099',autoStart:false,folder:'C:\\原始目录',log:'后台日志 {{x}}',process:{state:'running'},admin:{reachable:true},bridge:{state:'connected',bound:true,listening:true}};
  const api={napcat:async()=>snapshot};
  const window={desket:api,desketI18n:i18n,panelTranslate:tr,characterSettingsLists:{health:value=>health=value}};
  vm.runInNewContext(script('napcat-setup'),{window,document:{getElementById:id=>id==='qq-options'?host:host,visibilityState:'visible'},setInterval(){}});
  await new Promise(resolve=>setImmediate(resolve));form.elements.url.value='正在输入的地址';
  await i18n.changeLanguage('en');
  assert.equal(form.elements.url.value,'正在输入的地址');assert.equal(get('napcat-install').textContent,'NapCat installed');assert.match(health[0].text,/Running/);
  assert.match(get('napcat-log').textContent,/后台日志 \{\{x\}\}/);assert.match(get('napcat-status').textContent,/C:\\原始目录/);
});

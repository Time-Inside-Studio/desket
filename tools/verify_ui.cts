// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Offscreen visual checks use fixtures and a separate profile, never real saves or AI. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const out=path.resolve(process.argv.find(a=>a.startsWith('--out='))?.slice(6)||path.join(source,'qa/unified-ui')),checks=[],errors=[],windows=[];
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
let state,S,companion,napcat,imageServer,library,miniHeight=0,speechHeight=0;
let modelLogs,logClipboard='',logConfirm=true;
let aboutRequests=0,aboutFail=process.argv.includes('--about-only');
ipcMain.handle('app:about',()=>{aboutRequests++;if(aboutFail){aboutFail=false;return {error:'版本与组件声明暂时无法读取，请重试。'};}return require(path.join(root,'dist/runtime/about.cjs')).info();});
if(process.argv.includes('--about-only'))ipcMain.handle('story:run',()=>({stories:[]}));
ipcMain.handle('ui:confirm',()=>logConfirm);
ipcMain.handle('model-log:run',(e,command,input)=>{
  if(command==='view')return modelLogs.view();if(command==='level')return modelLogs.setLevel(input);if(command==='clear')return modelLogs.clear();
  if(command==='copy'){logClipboard=modelLogs.export(input);return {ok:true};}return {error:'unknown log command'};
});
const napcatCalls=[];
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
const snapshot=()=>structuredClone(state);
const rows=[
  {id:'ui-1',role:'user',kind:'chat',time:1793251800000,text:'今天的工作终于忙完了。一起去祭典走走吧？'},
  {id:'ui-2',role:'assistant',kind:'chat',time:1793251801000,text:'行。先吃点东西，别饿着肚子乱跑。\n……人多，跟紧一点。'},
  {id:'ui-3',role:'event',kind:'event',time:1793251802000,text:'一起度过了平常的一天。'}
];
ipcMain.handle('state:get',snapshot);ipcMain.handle('home:refresh',snapshot);
ipcMain.handle('journal:list',()=>({items:[...rows].reverse(),cursor:null}));
ipcMain.handle('long-chat:session',()=>({rows:rows.filter(r=>r.role!=='event'),revision:state.chatRevision}));
ipcMain.handle('chat:send',()=>({error:'连接暂时中断，请稍后重试。'}));
ipcMain.handle('companion:run',async(_e,command,input)=>{try{return await companion.command(command,input);}catch(e){return {error:e.message};}});
ipcMain.handle('napcat:run',async(_e,action,input)=>{try{return await napcat.command(action,input);}catch(e){return {error:e.message};}});
ipcMain.handle('settings:save',(_e,p)=>{state.settings=S.validateSettings(p,state.settings);return snapshot();});
ipcMain.handle('library:list',(_e,query)=>library.list(query));
ipcMain.handle('library:local-get',(_e,input)=>library.localBank(input.comboId,input.part,state));
ipcMain.handle('library:local-save',(_e,input)=>{library.saveLocal(input);return {ok:true};});
ipcMain.handle('pet:part',(_e,part)=>({text:'先坐下，歇一会儿。',part}));
ipcMain.on('composer:size',(_e,size)=>{miniHeight=size.height;});
ipcMain.on('speech:size',(_e,size)=>{speechHeight=size.height;});
function check(name,value){assert.ok(value,name);checks.push(name);}
const js=(w,code)=>w.webContents.executeJavaScript(code);
async function wait(w,code){for(let i=0;i<120;i++){if(await js(w,code))return;await delay(50);}throw Error('Timed out: '+code);}
async function windowFor(file,width,height,transparent=false){
  const w=new BrowserWindow({show:false,width,height,frame:false,transparent,backgroundColor:transparent?'#00000000':'#151813',webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,offscreen:true,backgroundThrottling:false}});
  windows.push(w);w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(file+': '+d.message);});
  await w.loadFile(path.join(root,'src',file));await js(w,'document.fonts.ready.then(()=>true)');return w;
}
async function shot(w,name){w.webContents.invalidate();await delay(180);await fs.writeFile(path.join(out,name+'.png'),(await w.webContents.capturePage()).toPNG());}
async function layout(w,name){
  const data=await js(w,`(()=>{const b=document.body,s=getComputedStyle(b);return {theme:[...document.styleSheets].some(s=>s.href?.endsWith('/window-ui.css')),font:s.fontFamily,bold:s.fontWeight,overflow:document.documentElement.scrollWidth>innerWidth};})()`);
  check(name+' loads the shared UI and Geist font',data.theme&&data.font.includes('Geist'));
  check(name+' has no horizontal overflow',!data.overflow);
}
async function visible(w,id){return js(w,`(()=>{const e=document.getElementById(${JSON.stringify(id)}),r=e.getBoundingClientRect();return r.width>0&&r.height>0&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;})()`);}
async function selectTab(w,tab){await js(w,`document.querySelector('[data-tab=${tab}]').click();scrollTo(0,0)`);await delay(120);}
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});S=require(path.join(root,'dist/runtime/state.cjs'));
    modelLogs=require(path.join(root,'dist/runtime/model-log.cjs')).init(path.join(out,'logs-'+Date.now()+'.json'),{onChange:revision=>{for(const w of windows)if(!w.isDestroyed())w.webContents.send('model-log:update',revision);}});
    const napcatFolder=path.join(out,'napcat-fixture');await fs.mkdir(napcatFolder,{recursive:true});for(const file of require('../dist/runtime/napcat-bundle.cjs').REQUIRED){await fs.mkdir(path.dirname(path.join(napcatFolder,file)),{recursive:true});await fs.writeFile(path.join(napcatFolder,file),'fixture');}
    napcat=new (require(path.join(root,'dist/runtime/napcat-admin.cjs')).NapcatAdmin)({file:path.join(napcatFolder,'admin.json'),folder:napcatFolder,electron:{shell:{openExternal:async url=>{napcatCalls.push(url);},openPath:async folder=>{napcatCalls.push(folder);return '';}}}});
    const {Companion}=require(path.join(root,'dist/runtime/companion-runtime.cjs'));
    companion=new Companion({root:path.join(out,'companion-'+Date.now()),safe:{isEncryptionAvailable:()=>false}});companion.qq=new (require(path.join(root,'dist/runtime/qq-runtime.cjs')).QQRuntime)(companion);
    state={...S.defaults(),sleeping:false,displays:[],version:'UI QA',customPack:null,greeting:'坐。今天忙完了？',events:[rows[2]],shortcuts:[],chatRevision:1,busy:false};
    state.settings.autoSleep=false;state.ai={...state.ai,baseUrl:'https://example.invalid/v1',model:'fixture-only'};
    state.appearanceEdits=require(path.join(root,'dist/runtime/resource-presets.cjs'));
    state.homeCard={text:'坐。今天忙完了？',note:'先歇一会儿。'};
    library=new (require(path.join(root,'dist/runtime/touch-library.cjs')).TouchLibrary)(path.join(out,'library-'+Date.now()+'.json'));
    const panel=await windowFor('panel.html',980,780);await wait(panel,'window.__panelReady===true && window.__panelPortraits.every(p=>p.ready)');
    if(process.argv.includes('--about-only')){
      await require('./verify_about_panel.cts')({panel,js,wait,delay,check,shot,layout,selectTab,aboutRequests:()=>aboutRequests,root});
      check('no panel renderer errors',errors.length===0);
      await fs.writeFile(path.join(out,'about'+(root===source?'':'-packaged')+'-check.json'),JSON.stringify({ok:true,root,checks,errors},null,2));
      console.log('About panel: '+checks.length+' passed.');app.exit(0);return;
    }
    if(process.argv.includes('--worldbook-only')){
      const W=require('../dist/runtime/worldbook.cjs'),store=new W.WorldbookStore(path.join(out,'worldbook-profile'),'example-work.bunji');
      const dialogState={cancel:false,input:path.join(out,'import.json'),output:path.join(out,'export.json')};
      ipcMain.handle('worldbook:run',require('../dist/runtime/worldbook-controller.cjs').create({store,getPanel:()=>panel,documents:out,characterName:'测试',dialog:{showOpenDialog:async()=>({canceled:dialogState.cancel,filePaths:[dialogState.input]}),showSaveDialog:async()=>({canceled:dialogState.cancel,filePath:dialogState.output})}}));
      await require('./verify-worldbook-panel.cts')({panel,store,dialogState,out,js,wait,delay,check,shot,layout,selectTab});
      check('no panel renderer errors',errors.length===0);
      await fs.writeFile(path.join(out,'worldbook-ui-check.json'),JSON.stringify({ok:true,checks,errors},null,2));
      console.log('Worldbook UI: '+checks.length+' passed.');app.exit(0);return;
    }
    if(process.argv.includes('--panel-layout-only')||process.argv.includes('--companion-settings-only')){
      const companionOnly=process.argv.includes('--companion-settings-only');
      await require(companionOnly?'./verify_companion_sections.cts':'./verify_panel_layout.cts')({panel,companion,js,wait,delay,check,shot,layout,selectTab,state,snapshot});
      await companion.command('event:save',{title:'已确认事件（布局隔离测试）',when:'2027-11-01T09:00',confirmed:true,enabled:true,channel:'desktop',advanceHours:24,remindMinutes:0});
      await require('./verify_panel_navigation.cts')({panel,companion,js,wait,delay,check,shot});
      check('no panel renderer errors',errors.length===0);
      await fs.writeFile(path.join(out,(companionOnly?'companion-settings':'panel-layout')+(root===source?'':'-packaged')+'-check.json'),JSON.stringify({ok:true,root,checks,errors},null,2));
      console.log('Panel checks: '+checks.length+' passed.');app.exit(0);return;
    }
    check('independent voice button and saved volume defaults are present',await js(panel,"!!document.querySelector('[data-action=voice]') && document.querySelector('#voiceSound').checked && document.querySelector('#voiceVolume').value==='45'"));
    await selectTab(panel,'settings');await js(panel,"document.querySelector('.settings-jump a[href=\"#voice-options\"]').click()");
    await wait(panel,"document.querySelector('#voice-options').open && document.activeElement.id==='voice-options'");
    check('dedicated sound sidebar entry opens and focuses its own settings card',await js(panel,"document.querySelector('.settings-jump a[href=\"#voice-options\"]').getAttribute('aria-current')==='location' && !document.querySelector('#desktop-options #voiceSound')"));
    await js(panel,"(()=>{const v=document.querySelector('#voiceVolume');v.value=62;v.dispatchEvent(new Event('input'));v.dispatchEvent(new Event('change'));})()");
    await wait(panel,"document.querySelector('#voice-volume-label').textContent==='62%'");
    check('voice volume change persists through settings IPC',state.settings.voiceVolume===62);
    await js(panel,"document.querySelector('#voiceSound').click()");await wait(panel,"document.querySelector('#voice-action').disabled");
    check('mute disables independent voice with an explanation',await js(panel,"document.querySelector('#voice-status').textContent.includes('开启角色短语音')"));
    await shot(panel,'voice-settings');
    await js(panel,"(()=>{document.querySelector('#voiceSound').click();const v=document.querySelector('#voiceVolume');v.value=45;v.dispatchEvent(new Event('change'));})()");
    await wait(panel,"!document.querySelector('#voice-action').disabled && document.querySelector('#voice-volume-label').textContent==='45%'");
    await selectTab(panel,'companion');await js(panel,"document.querySelector('#daily-actions').open=true;document.querySelector('#voice-action').scrollIntoView({block:'center'})");await shot(panel,'voice-button');
    await require('./verify_log_panel.cts')({panel,modelLogs,js,wait,delay,check,shot,layout,selectTab,clipboard:()=>logClipboard,confirm:value=>{logConfirm=value;}});
    check('home removes affection and shows the post-route cohabiting premise',await js(panel,`!document.getElementById('affection') && document.querySelectorAll('.stat-grid progress').length===3 && document.getElementById('relationship-summary').textContent.includes('已毕业') && document.getElementById('relationship-summary').textContent.includes('同居')`));
    check('relationship is fixed rather than an unlockable branch',await js(panel,`document.getElementById('story-branch').readOnly && document.getElementById('story-branch').value.includes('同居中')`));
    check('vector frame resource decodes',await js(panel,`new Promise(resolve=>{const im=new Image();im.onload=()=>resolve(im.naturalWidth===96);im.onerror=()=>resolve(false);im.src='../assets/ui/ui-frame.svg';})`));
    await layout(panel,'home');await shot(panel,'home');
    await selectTab(panel,'interaction');
    check('expression library exposes presets and every independently selectable eye and mouth',await js(panel,'document.querySelector("#expression").options.length===25 && document.querySelector("#expressionEyes").options.length===49 && document.querySelector("#expressionMouth").options.length===51'));
    await js(panel,'document.querySelector("#expression").value="angry";document.querySelector("#expression").dispatchEvent(new Event("change"))');
    check('expression preview never saves before apply',state.settings.expression==='auto'&&await js(panel,'window.__appearanceEditor().draft.expression==="angry"'));
    panel.webContents.send('state:update',snapshot());await delay(80);
    check('background state updates preserve a drafted expression',await js(panel,'window.__appearanceEditor().draft.expression==="angry"'));
    await js(panel,'document.querySelector("#apply-appearance").click()');await wait(panel,'window.__appearanceEditor().draft===null');
    check('manual expression applies to the rendered portrait',state.settings.expression==='angry'&&await js(panel,'window.__panelPortraits[1].face.emotion==="angry"'));
    await js(panel,'document.querySelector("#expression-controls").scrollIntoView()');await shot(panel,'expression-library');
    await js(panel,'document.querySelector("#outfit").value="shirt";document.querySelector("#outfit").dispatchEvent(new Event("change"))');
    check('clothing states include matching sweat materials',await js(panel,'[...document.querySelector("#outfit-substate").options].some(o=>o.textContent==="材质 · 衬衫汗水")'));
    await js(panel,'document.querySelector("#cancel-appearance").click();document.querySelector("#expression").value="auto";document.querySelector("#expression").dispatchEvent(new Event("change"));document.querySelector("#apply-appearance").click()');await wait(panel,'window.__appearanceEditor().draft===null');
    check('restore automatic expression keeps the outfit unchanged',state.settings.expression==='auto'&&state.settings.outfit==='work');
    await selectTab(panel,'settings');await layout(panel,'settings');await shot(panel,'settings');
    await js(panel,"document.getElementById('chat-options').open=true;document.getElementById('chat-options').scrollIntoView()");await shot(panel,'settings-chat');
    await js(panel,"document.getElementById('companion-options').open=true;document.getElementById('memory-options').open=true;document.getElementById('event-options').open=true;document.getElementById('companion-options').scrollIntoView()");await wait(panel,'window.__companionReady && document.querySelectorAll("#companion-routes form,#memory-routes form").length===2');
    check('separate presentation and memory model forms preserve dialogue settings',await js(panel,'document.querySelector("#ai-form") && document.querySelector("form[data-role=presentation] option[value=jev]") && !document.querySelector("form[data-role=memory] option[value=jev]")'));
    await js(panel,'document.querySelector("#memory-add textarea").value="用户喜欢温水（UI隔离测试）";document.querySelector("#memory-add").requestSubmit()');await wait(panel,'document.querySelector("#memory-items textarea")?.value.includes("温水")');
    check('manual pinned memory is saved locally without a model request',companion.store.data.memories.length===1&&companion.store.data.memories[0].pinned&&companion.jobs.size===0);
    await js(panel,'(()=>{const f=document.querySelector("#event-add");f.elements.title.value="生日（UI隔离测试）";f.elements.when.value="2027-11-01T09:00";f.requestSubmit();})()');await wait(panel,'document.querySelector("#event-items")?.textContent.includes("已启用")');
    check('event form confirms date and defaults to desktop delivery',companion.store.data.events[0].confirmed&&companion.store.data.events[0].channel==='desktop');await layout(panel,'companion settings');await shot(panel,'settings-companion');
    await require('./verify_panel_navigation.cts')({panel,companion,js,wait,delay,check,shot});
    await js(panel,"document.getElementById('qq-options').open=true;document.getElementById('qq-options').scrollIntoView()");await wait(panel,'window.__qqReady && document.querySelector("#qq-form [name=minHours]").value==="2"');
    check('QQ is opt-in and explains platform risk and signed loopback reports',await js(panel,'!document.querySelector("#qq-form [name=enabled]").checked && !document.querySelector("#qq-form [name=proactive]").checked && document.querySelector("#qq-options").textContent.includes("封号") && document.querySelector("#qq-options").textContent.includes("X-Signature")'));
    await wait(panel,'document.querySelector("#napcat-status").textContent.includes("已找到")');
    check('NapCat offers external setup without an embedded guest or stored tokens',await js(panel,'document.querySelector("#napcat-open").textContent.includes("浏览器") && !document.querySelector("webview,iframe,#napcat-viewport") && !document.querySelector("#napcat-address [type=password]")'));
    await js(panel,'document.querySelector("#napcat-address input").value="http://127.0.0.1:6099/webui?token=fixture";document.querySelector("#napcat-address").requestSubmit()');
    await wait(panel,'document.querySelector("#napcat-status").textContent.includes("不要包含令牌")');
    check('NapCat rejects token-bearing addresses without opening a browser',napcatCalls.length===0);
    await js(panel,'document.querySelector("#napcat-address input").value="http://localhost:6100/webui";document.querySelector("#napcat-address").requestSubmit()');
    await wait(panel,'document.querySelector("#napcat-status").textContent.includes("已保存")');
    await js(panel,'document.querySelector("#napcat-open").click()');await wait(panel,'!document.querySelector("#napcat-open").disabled');
    await js(panel,'document.querySelector("#napcat-folder").click()');await wait(panel,'!document.querySelector("#napcat-folder").disabled');
    check('NapCat controls use saved local URL and the fixed download folder',napcatCalls.length===2&&napcatCalls[0]==='http://localhost:6100/webui'&&napcatCalls[1]===napcatFolder);
    await js(panel,'(()=>{const f=document.querySelector("#qq-form");f.elements.player.value="123456";f.elements.eventSecret.value="ui-only-signing-secret";f.requestSubmit();})()');await wait(panel,'document.querySelector("#qq-status").textContent.includes("已保存")');
    check('saving disabled QQ settings never opens a listener or sends a message',!companion.qq.receiver&&companion.store.data.qq.player==='123456'&&!companion.store.data.qq.enabled);
    await js(panel,'document.querySelector("#qq-disable").click()');await wait(panel,'document.querySelector("#qq-status").textContent.includes("已停用")');await layout(panel,'QQ settings');await shot(panel,'settings-qq');
    await wait(panel,'window.__imageReady');await js(panel,'document.querySelector("#image-options").open=true;document.querySelector("#image-options").scrollIntoView()');
    check('independent image settings explain GET-only and unverified candidates',await js(panel,'document.querySelector("#image-form [name=apiKey]").type==="password" && document.querySelector("#image-options").textContent.includes("不会生成图片") && document.querySelector("#image-options").textContent.includes("未经验证")'));
    await js(panel,'(()=>{const f=document.querySelector("#image-form");f.elements.baseUrl.value="https://image-fixture.invalid/v1";f.elements.apiKey.value="ui-test-only";f.elements.model.value="manual-image-id";f.requestSubmit();})()');await wait(panel,'document.querySelector("#image-status").textContent.includes("已保存")');
    check('image settings save without network and clear typed credentials',companion.store.data.image.model==='manual-image-id'&&companion.secrets.get('image')==='ui-test-only'&&!companion.store.data.usage.image&&await js(panel,'document.querySelector("#image-form [name=apiKey]").value==="" && document.querySelector("#image-key-status").textContent.includes("内存")'));
    const imageCalls=[];let imageMode='ok';imageServer=require('node:http').createServer((req,res)=>{imageCalls.push(req.method+' '+req.url);if(imageMode==='forbidden'){res.writeHead(403).end('private test response');return;}const send=()=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({data:[{id:'gpt-image-2'},{id:'text-only'},{id:'<img src=x onerror=alert(1)>'}]}));};if(imageMode==='slow')setTimeout(send,200);else send();});await new Promise(r=>imageServer.listen(0,'127.0.0.1',r));const imageUrl='http://127.0.0.1:'+imageServer.address().port+'/v1';
    await js(panel,`(()=>{const f=document.querySelector('#image-form');f.elements.baseUrl.value=${JSON.stringify(imageUrl)};f.elements.apiKey.value='ui-transient-only';document.querySelector('#image-models').click();})()`);await wait(panel,'!document.querySelector("#image-results").hidden');
    check('image discovery renders provider IDs as text and only issues GET',imageCalls.length===1&&imageCalls[0]==='GET /v1/models'&&await js(panel,'document.querySelector("#image-model-list").options.length===3 && !document.querySelector("#image-results img")'));
    await js(panel,'document.querySelector("#image-candidates").click();document.querySelector("#image-select").click()');
    check('candidate selection is unverified and unsaved until save clicked',companion.store.data.image.model==='manual-image-id'&&await js(panel,'document.querySelector("#image-model-list").options.length===1 && document.querySelector("#image-form [name=model]").value==="gpt-image-2" && document.querySelector("#image-status").textContent.includes("未经验证")'));
    await layout(panel,'image settings');await shot(panel,'settings-image');
    imageMode='forbidden';await js(panel,'document.querySelector("#image-models").click()');await wait(panel,'document.querySelector("#image-status").textContent.includes("403")');
    check('image auth errors are explicit with no retry or stale model choices',imageCalls.length===2&&await js(panel,'document.querySelector("#image-results").hidden && document.querySelector("#image-status").textContent.includes("网关")'));
    imageMode='slow';await js(panel,'document.querySelector("#image-models").click()');await wait(panel,'!document.querySelector("#image-cancel").disabled');await js(panel,'document.querySelector("#image-cancel").click()');await wait(panel,'document.querySelector("#image-status").textContent.includes("已取消")');await delay(300);
    check('cancelled image discovery cannot repopulate late results',await js(panel,'document.querySelector("#image-results").hidden && !document.querySelector("#image-models").disabled'));
    imageServer.closeAllConnections();await new Promise(r=>imageServer.close(r));imageServer=null;
    await selectTab(panel,'chat');await wait(panel,'window.__journalReady===true');
    check('journal keeps user, character and event entries',await js(panel,'document.querySelectorAll(".journal-entry").length===3'));
    await layout(panel,'journal');await shot(panel,'journal');
    panel.setSize(760,610);await delay(120);
    for(const tab of ['companion','settings','chat','interaction']){await selectTab(panel,tab);await layout(panel,tab+' minimum');await shot(panel,tab+'-small');}
    panel.setSize(520,720);await selectTab(panel,'companion');await layout(panel,'home narrow');await shot(panel,'home-narrow');
    const chat=await windowFor('long-chat.html',780,720);await wait(chat,'window.__longChatReady===true');await layout(chat,'long chat');
    await wait(chat,'document.querySelector("#chat-head")?.dataset.mouth');
    check('one fixed head seeds the latest reply without replaying old mouth animation',await js(chat,`document.querySelectorAll('#chat-head').length===1 && !document.querySelector('#conversation canvas') && !/-[12]$/.test(document.querySelector('#chat-head').dataset.mouth)`));
    check('user messages never allocate portrait canvases',await js(chat,'!document.querySelector(".entry.user canvas")'));
    await shot(chat,'long-chat');
    await js(chat,'Object.defineProperty(document,"hidden",{configurable:true,get:()=>false});true');
    chat.webContents.send('pet:activity',{active:true});chat.webContents.send('pet:speech',{id:'ui-live',source:'chat',text:'我听着，你先坐下来慢慢说，今天的事情一件一件来，别急着把话挤在一起。'});
    const mouthFrames=new Set();for(let i=0;i<12;i++){await delay(120);mouthFrames.add(await js(chat,'document.querySelector("#chat-head").dataset.mouth'));}
    await fs.writeFile(path.join(out,'mouth-probe.json'),JSON.stringify({frames:[...mouthFrames],state:await js(chat,'({active:window.__longChatHead.active,hidden:document.hidden,playing:window.__longChatHead.playing,starts:window.__longChatHead.starts,face:window.__longChatHead.face,clock:window.__longChatHead.player.clock?.packet("play"),external:window.__longChatHead.player.face.external,lastFrame:window.__longChatHead.lastFrame,now:performance.now()})')},null,2));
    check('new assistant reply advances multiple mouth frames',mouthFrames.size>1);
    chat.webContents.send('pet:activity',{active:false});await delay(100);
    const stopped=await js(chat,'document.querySelector("#chat-head").dataset.mouth');await delay(200);
    check('hidden chat stops its avatar animation',stopped===await js(chat,'document.querySelector("#chat-head").dataset.mouth'));
    check('chat composer uses vector frame',await js(chat,'getComputedStyle(document.getElementById("form")).borderImageSource.includes("ui-frame.svg")'));
    chat.setSize(620,490);await delay(100);await layout(chat,'long chat minimum');
    check('minimum chat keeps input and send visible',await visible(chat,'message')&&await visible(chat,'send'));await shot(chat,'long-chat-small');
    await js(chat,"document.getElementById('message').focus()");
    check('chat focus keeps keyboard highlight and cut corners',await js(chat,'getComputedStyle(document.getElementById("form")).filter!=="none" && getComputedStyle(document.getElementById("form")).borderImageSource.includes("ui-frame.svg")'));
    await js(chat,"document.getElementById('message').value='测试失败后保留草稿';document.getElementById('form').requestSubmit()");await wait(chat,'document.getElementById("form").classList.contains("error")');
    check('chat errors remain distinct and retain draft',await js(chat,'getComputedStyle(document.getElementById("status")).color==="rgb(240, 171, 140)" && document.getElementById("message").value.length>0'));
    check('minimum chat error and send stay visible',await visible(chat,'status')&&await visible(chat,'send'));await shot(chat,'long-chat-error');
    chat.webContents.send('pet:activity',{active:true});
    state.settings.expression='lookingRight';chat.webContents.send('state:update',snapshot());
    const headInfo=require(path.join(root,'assets/manifest.json')).composition.poses.standing;
    for(const emotion of ['concern','surprised','comicCry']){
      const text='先看看你伤到哪里。你现在安全吗？',item={id:'head-'+emotion,role:'assistant',source:'chat',text,presentation:[{start:0,end:text.length,emotion,sweat:'none',tail:'calm'}]};
      rows.push(item);state.chatRevision++;chat.webContents.send('state:update',snapshot());chat.webContents.send('pet:speech',item);
      const eye=headInfo.runtimeEyes[emotion==='concern'?'sad':emotion];
      await wait(chat,`window.__longChatHead.face?.emotion===${JSON.stringify(emotion)} && window.__longChatHead.rig.bundle.face.includes(${JSON.stringify(eye)})`);
      check('fixed head draws loaded '+emotion+' eyes despite manual idle',await js(chat,`document.querySelector('#current-text').textContent===${JSON.stringify(text)} && window.__longChatHead.rig.bundle.face.every(id=>!id||window.__longChatHead.rig.bundle.images[id])`));
      await shot(chat,'long-chat-'+emotion);
    }
    state.settings.expression='custom';state.settings.expressionEyes=Object.keys(headInfo.expressionEyes)[0];state.settings.expressionMouth=Object.keys(headInfo.expressionMouths)[0];chat.webContents.send('state:update',snapshot());
    await wait(chat,'window.__longChatHead.rig.bundle.settings.expression==="custom"');
    const customText='喂，你这家伙，手放哪儿呢，先抬头看着我再慢慢说。',custom={id:'head-custom',role:'assistant',source:'chat',text:customText,presentation:[{start:0,end:customText.length,emotion:'surprised',sweat:'none',tail:'calm'}]};
    rows.push(custom);state.chatRevision++;chat.webContents.send('state:update',snapshot());chat.webContents.send('pet:speech',custom);
    await wait(chat,`window.__longChatHead.rig.bundle.face[0]===${JSON.stringify(headInfo.runtimeEyes.surprised)}`);
    const actualMouths=new Set();for(let i=0;i<12;i++){await delay(100);actualMouths.add(await js(chat,'window.__longChatHead.rig.bundle.face[1]'));}
    check('custom idle eyes and mouth yield to actually drawn speaking frames',actualMouths.size>1);
    await shot(chat,'long-chat-custom-takeover');
    await js(chat,'window.__longChatHead.player.completed=true');
    await wait(chat,`!window.__longChatHead.playing && window.__longChatHead.rig.bundle.face[0]===${JSON.stringify(headInfo.expressionEyes[state.settings.expressionEyes])} && window.__longChatHead.rig.bundle.face[1]===${JSON.stringify(headInfo.expressionMouths[state.settings.expressionMouth])}`);
    check('playback end restores actual custom idle eye and mouth assets',true);
    state.settings.expression='lookingRight';chat.webContents.send('state:update',snapshot());
    await js(chat,'window.__headNode=document.querySelector("#chat-head");window.__headStarts=window.__longChatHead.starts');
    for(let i=0;i<12;i++)rows.unshift({id:'head-history-'+i,role:i%2?'assistant':'user',text:'查看历史记录 '+i+' '+('LongUnbrokenText'.repeat(16))});
    state.chatRevision++;chat.webContents.send('state:update',snapshot());await delay(120);
    await js(chat,'document.querySelector("#conversation").scrollTop=0');
    const dockBefore=await js(chat,'document.querySelector("#chat-dock").getBoundingClientRect().top');
    await js(chat,'document.querySelector("#conversation").scrollTop=80');
    check('history refresh and scrolling keep one fixed canvas without replay',await js(chat,'document.querySelector("#chat-head")===window.__headNode && window.__longChatHead.starts===window.__headStarts && !document.querySelector("#conversation canvas")'));
    check('history scroll never moves the current exchange',dockBefore===await js(chat,'document.querySelector("#chat-dock").getBoundingClientRect().top'));
    const longReply='这是一条用于检查完整显示与滚动的回复。\n'+('先把事情慢慢说清楚，不用着急。'.repeat(18))+'\n'+('LongUnbrokenText'.repeat(24));
    rows.push({id:'head-long',role:'assistant',text:longReply});state.chatRevision++;chat.webContents.send('state:update',snapshot());
    await wait(chat,'document.querySelector("#current-reply").dataset.id==="head-long"');
    check('long reply is complete and scrolls internally without expanding the dock',await js(chat,`(()=>{const b=document.querySelector('#current-reply');return document.querySelector('#current-text').textContent===${JSON.stringify(longReply)} && b.scrollHeight>b.clientHeight && b.getBoundingClientRect().height<=98 && b.scrollWidth<=b.clientWidth+1})()`));
    await js(chat,"document.querySelector('#message').value=['第一行','第二行','第三行','第四行','第五行'].join(String.fromCharCode(10));document.querySelector('#message').dispatchEvent(new Event('input'))");await delay(100);
    check('textarea grows to four lines then scrolls rather than allowing manual resize',await js(chat,"(()=>{const m=document.querySelector('#message'),s=getComputedStyle(m);return s.resize==='none' && m.clientHeight<=parseFloat(s.lineHeight)*4+1 && m.scrollHeight>m.clientHeight})()"));
    await layout(chat,'fixed head minimum multiline');check('multiline error layout keeps head, bubble, send and input visible',await visible(chat,'chat-head')&&await visible(chat,'current-reply')&&await visible(chat,'send')&&await visible(chat,'message'));
    await shot(chat,'long-chat-head-small');
    chat.setSize(780,720);await delay(120);await layout(chat,'fixed head standard');await shot(chat,'long-chat-head-standard');
    const priorReply=await js(chat,'document.querySelector("#current-text").textContent');state.busy=true;state.chatPending={id:'head-wait',text:'等待中的消息'};chat.webContents.send('state:update',snapshot());await delay(120);
    check('waiting preserves the last full reply rather than showing a proposed face',priorReply===await js(chat,'document.querySelector("#current-text").textContent'));
    state.busy=false;state.chatPending=null;state.chatClearRevision=1;state.chatRevision++;rows.splice(0);chat.webContents.send('state:update',snapshot());
    await wait(chat,'document.querySelector("#current-text").classList.contains("placeholder")');
    check('clearing records clears the live reply and restores the manual idle face',await js(chat,'!window.__longChatHead.playing && window.__longChatHead.face.emotion==="lookingRight" && document.querySelectorAll("#chat-head").length===1'));
    state.settings.expression='auto';
    const mini=await windowFor('mini.html',370,180,true);await wait(mini,'window.__miniReady===true');await wait(mini,'document.getElementById("form").offsetHeight>0');await delay(100);
    mini.setSize(370,miniHeight);await layout(mini,'mini composer');check('mini send visible',await visible(mini,'send'));await shot(mini,'mini');
    await js(mini,"document.getElementById('message').value='今天过得怎么样？\\n说说祭典上的事吧。\\n有话就慢慢说。';document.getElementById('message').dispatchEvent(new Event('input'))");await delay(100);mini.setSize(370,miniHeight);await delay(100);
    check('multiline mini keeps input and send visible',await visible(mini,'message')&&await visible(mini,'send'));await shot(mini,'mini-multiline');
    state.lastSpeech={id:'ui-speech',text:'……先让路。',source:'chat'};
    const speech=await windowFor('speech.html',260,180,true);await wait(speech,'window.__speechReady===true');await js(speech,'document.getElementById("line").click()');await delay(100);speech.setSize(260,speechHeight);await delay(100);
    await layout(speech,'speech');check('speech line remains unclipped',await js(speech,'getComputedStyle(document.getElementById("line")).clipPath==="none"'));await shot(speech,'speech');
    for(const [w,name] of [[mini,'mini'],[speech,'speech']]){
      check(name+' preserves transparent surroundings',await js(w,'getComputedStyle(document.body).backgroundColor==="rgba(0, 0, 0, 0)"'));
      const image=await w.webContents.capturePage(),pixels=image.toBitmap();check(name+' outer corner stays transparent',pixels[3]===0);
    }
    const pet=await windowFor('pet.html',440,600,true);await wait(pet,'window.__petReady===true');await js(pet,'document.getElementById("toolbar").classList.add("visible")');await layout(pet,'desktop');await shot(pet,'desktop');
    const toolbar=await windowFor('toolbar.html',284,48,true);await wait(toolbar,'window.__toolbarReady===true');
    for(const [width,height] of [[284,48],[148,84]]){
      toolbar.setSize(width,height);await delay(120);await layout(toolbar,'toolbar '+width);
      for(const id of ['feed','rest','chat','hide','menu'])check('toolbar '+width+' keeps '+id+' visible',await visible(toolbar,id));
      await shot(toolbar,'toolbar-'+width);
    }
    mini.setSize(240,miniHeight);await delay(120);
    check('narrow floating composer keeps input and send visible',await visible(mini,'message')&&await visible(mini,'send'));await shot(mini,'mini-narrow');
    state.bathSession={id:'ui-bath',step:1,completed:false,dialogue:{text:'水温合适。慢慢来。'}};
    const bath=await windowFor('bath.html',820,710);await wait(bath,'window.__bathReady===true');await layout(bath,'bath');await shot(bath,'bath');
    bath.setSize(580,530);await delay(120);await layout(bath,'bath minimum');check('minimum bath next button visible',await visible(bath,'next'));await shot(bath,'bath-small');
    check('no renderer errors',errors.length===0);
    const report={ok:true,root,checks,errors};await fs.writeFile(path.join(out,root===source?'source-check.json':'packaged-check.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));app.exit(0);
  }catch(error){imageServer?.closeAllConnections();imageServer?.close();const report={ok:false,root,checks,errors,error:error.stack};console.error(report);await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'failure.json'),JSON.stringify(report,null,2));app.exit(1);}
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Isolated UI verification: loopback provider, synthetic data and fake keys only. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const out=path.join(source,'qa/companion-api'),checks=[],calls=[];
const fakeKey=['qa','route','key'].join('-');
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
let window,server,temp,c,slow=false,status=200,approved=true,confirmations=0;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
const js=code=>window.webContents.executeJavaScript(code);
async function wait(code){for(let i=0;i<120;i++){if(await js(code))return;await delay(30);}throw Error('Timed out: '+code);}
const form=role=>`document.querySelector('form[data-role="${role}"]')`;
async function input(role,name,value){await js(`(()=>{const e=${form(role)}.elements[${JSON.stringify(name)}];e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
const click=(role,selector)=>js(`${form(role)}.querySelector(${JSON.stringify(selector)}).click()`);
async function typeAfterConfirmation(role){
  const selector=form(role)+'.elements.model';
  await js(`${selector}.scrollIntoView({block:'center'})`);await delay(80);
  const point=await js(`(()=>{const r=${selector}.getBoundingClientRect();return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)};})()`);
  window.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});
  window.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});
  await wait(`document.activeElement===${selector}`);
  const before=await js(`${selector}.value`);
  window.webContents.sendInputEvent({type:'char',keyCode:'x'});await delay(60);
  check(role+' accepts mouse focus and typing after '+(approved?'yes':'no'),await js(`${selector}.value.length===${before.length+1}`));
  await input(role,'model',before);
}
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});temp=await fs.mkdtemp(path.join(os.tmpdir(),'bunji-route-ui-'));
    const {Companion}=require(path.join(root,'dist/runtime/companion-runtime.cjs'));
    c=new Companion({root:temp,safe:{isEncryptionAvailable:()=>false}});
    ipcMain.handle('state:get',()=>({...require(path.join(root,'dist/runtime/state.cjs')).defaults(),companion:c.summary()}));
    server=http.createServer(async(req,res)=>{
      let text='';for await(const chunk of req)text+=chunk;const body=text?JSON.parse(text):null;
      calls.push({method:req.method,url:req.url,body});
      if(req.headers.authorization!=='Bearer '+fakeKey){res.writeHead(401);res.end('private payload');return;}
      if(status!==200){res.writeHead(status);res.end('private payload');return;}
      if(req.url.endsWith('/models')){if(slow)await delay(250);res.end(JSON.stringify({data:[{id:'jev-latest'},{id:'qa-text'},{id:'qa-text'}]}));return;}
      const choices={phases:'single',start:'concern',middle:'neutral',end:'neutral',intent:'respond',interest:'user',engagement:'normal',happiness:'0',desktopAction:'none'};
      const data=req.url.endsWith('/systemone')?{answers:Object.fromEntries(Object.keys(body.questions).map(k=>[k,{type:'choice',choice:choices[k],confidence:1}]))}:{choices:[{message:{content:'{"memories":[]}'}}]};
      res.end(JSON.stringify(data));
    });await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const baseUrl='http://127.0.0.1:'+server.address().port+'/v1';
    for(const role of ['presentation','memory'])await c.command('route:save',{role,provider:role==='presentation'?'jev':'chat',baseUrl,model:'',apiKey:fakeKey,enabled:false});
    ipcMain.handle('companion:run',async(_e,name,input)=>{try{return await c.command(name,input);}catch(e){return {error:e.message};}});
    // Mock only the OS dialog; exercise the shared async confirmation and real renderer input.
    const confirm=require(path.join(root,'dist/runtime/confirmation.cjs')).createConfirmation({showMessageBox:async()=>{confirmations++;await delay(30);return {response:approved?1:0};}});
    ipcMain.handle('ui:confirm',(e,message)=>confirm(BrowserWindow.fromWebContents(e.sender),{message}));
    window=new BrowserWindow({show:false,width:1000,height:900,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),sandbox:true,contextIsolation:true,offscreen:true,backgroundThrottling:false}});
    // A minimal host exercises the actual panel module without starting the desktop pet.
    const styles=['dist/renderer/platform/window-ui.css','dist/renderer/windows/main/panel-theme.css','dist/renderer/windows/main/ui-theme.css'].map(file=>'<link rel="stylesheet" href="'+pathToFileURL(path.join(root,file)).href+'">').join('');
    const scripts=['model-prompts.js','prompt-editor.js','companion-panel.js'].map(file=>'<script src="'+pathToFileURL(path.join(root,'src',file)).href+'"></script>').join('');
    const html=path.join(temp,'routes.html');await fs.writeFile(html,'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+styles+'<body class="ui-shell ui-panel"><main><section id="chat-options"></section><section id="memory-sections"></section></main>'+scripts);
    await window.loadFile(html);await wait('window.__companionReady===true');
    await js("window.confirm=()=>{throw Error('Synchronous confirmation must not run')};document.getElementById('companion-options').open=true");
    await wait(`${form('memory')}.elements.baseUrl.value!==''`);
    const routesBefore=JSON.stringify(c.store.data.routes);
    for(const role of ['presentation','memory']){
      await click(role,'.route-models');
      await wait(`!${form(role)}.querySelector('.route-results').hidden`);
      check(role+' deduplicated selectable models',await js(`${form(role)}.querySelector('.route-model-picker').options.length===3`));
      await js(`(()=>{const e=${form(role)}.querySelector('.route-model-picker');e.value=${JSON.stringify(role==='presentation'?'jev-latest':'qa-text')};e.dispatchEvent(new Event('change'));})()`);
      check(role+' choice fills editable model',await js(`${form(role)}.elements.model.value===${JSON.stringify(role==='presentation'?'jev-latest':'qa-text')}`));
      approved=false;const before=calls.length,count=confirmations;
      await click(role,'.route-test');
      for(let i=0;i<100&&confirmations===count;i++)await delay(10);
      await delay(80);check(role+' cancellation sends no provider request',confirmations===count+1&&calls.length===before);
      await typeAfterConfirmation(role);approved=true;
      await click(role,'.route-test');await wait(`${form(role)}.querySelector('.route-probe-status').textContent.includes('测试成功')`);
      await typeAfterConfirmation(role);
    }
    check('list and test do not save drafts or memories',JSON.stringify(c.store.data.routes)===routesBefore&&c.store.data.memories.length===0&&c.store.data.pending.length===0);
    check('GET only for discovery and dedicated protocol for each test',calls.filter(x=>x.method==='GET').length===2&&calls.some(x=>x.url.endsWith('/systemone'))&&calls.some(x=>x.url.endsWith('/chat/completions')));
    status=401;await click('memory','.route-test');await wait(`${form('memory')}.querySelector('.route-probe-status').textContent.includes('密钥')`);
    check('safe actionable failure',await js(`!${form('memory')}.querySelector('.route-probe-status').textContent.includes('private')`));status=200;
    slow=true;await click('memory','.route-models');await input('memory','baseUrl',baseUrl+'/draft');
    await wait(`!${form('memory')}.querySelector('.route-models').disabled`);await delay(300);
    check('editing cancels stale discovery and preserves draft',await js(`${form('memory')}.querySelector('.route-results').hidden&&${form('memory')}.elements.baseUrl.value.endsWith('/draft')`));
    await js("document.getElementById('memory-add').elements.text.focus();document.getElementById('companion-options').open=false;document.getElementById('companion-options').open=true");await delay(100);
    check('background refresh never overwrites dirty draft',await js(`${form('memory')}.elements.baseUrl.value.endsWith('/draft')`));
    await input('memory','baseUrl',baseUrl);slow=false;await click('memory','.route-models');await wait(`!${form('memory')}.querySelector('.route-results').hidden`);
    await js(`${form('memory')}.querySelector('button[type=submit]').click()`);await wait(`${form('memory')}.querySelector('.route-probe-status').textContent.includes('已保存')`);
    check('explicit save keeps chosen model and saved key',c.store.data.routes.memory.model==='qa-text'&&c.secrets.get('memory')===fakeKey);
    // Exercise actual memory controls against the persistent store and its new
    // in-memory index. Local add/edit/forget must never call a model.
    const beforeLocalRequests=calls.length;
    for(const [i,text] of ['用户喜欢 Minecraft','用户周末游泳'].entries()){
      await js(`(()=>{const f=document.getElementById('memory-add');f.elements.text.value=${JSON.stringify(text)};f.requestSubmit();})()`);
      await wait(`document.querySelectorAll('#memory-items textarea').length===${i+1}`);
      check('manual memory '+i+' is persisted and pinned',c.store.data.memories.some(m=>m.text===text&&m.pinned));
      await js(`(()=>{const item=[...document.querySelectorAll('#memory-items .settings-subcard')].find(e=>e.querySelector('textarea')?.value===${JSON.stringify(text)});[...item.querySelectorAll('button')].find(b=>b.textContent==='取消置顶').click();})()`);
      await wait(`(()=>{const item=[...document.querySelectorAll('#memory-items .settings-subcard')].find(e=>e.querySelector('textarea')?.value===${JSON.stringify(text)});return item&&[...item.querySelectorAll('button')].some(b=>b.textContent==='置顶');})()`);
    }
    check('UI-created memories reach English-prefix retrieval without unrelated records',c.memories('mine').length===1&&c.memories('mine')[0].text==='用户喜欢 Minecraft');
    await js("(()=>{const e=document.querySelector('input[aria-label=\"搜索本地记忆\"]');e.value='Minecraft';e.dispatchEvent(new Event('input',{bubbles:true}));e.scrollIntoView({block:'center'});})()");
    await wait("document.querySelectorAll('#memory-items textarea').length===1");
    check('visible memory search filters the actual cards',await js("document.querySelector('#memory-items textarea').value==='用户喜欢 Minecraft'"));
    await delay(120);await fs.writeFile(path.join(out,'memory-index-search.png'),(await window.webContents.capturePage()).toPNG());
    await js("(()=>{const item=document.querySelector('#memory-items .settings-subcard');item.querySelector('textarea').value='用户喜欢 Jazz';[...item.querySelectorAll('button')].find(b=>b.textContent==='保存编辑').click();})()");
    await wait("document.querySelectorAll('#memory-items textarea').length===0");
    check('editing in the UI removes old index terms and adds new terms immediately',c.memories('mine').length===0&&c.memories('jazz').length===1);
    await js("(()=>{const e=document.querySelector('input[aria-label=\"搜索本地记忆\"]');e.value='';e.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await wait("document.querySelectorAll('#memory-items textarea').length===2");approved=true;
    await js("(()=>{const item=[...document.querySelectorAll('#memory-items .settings-subcard')].find(e=>e.querySelector('textarea')?.value==='用户喜欢 Jazz');[...item.querySelectorAll('button')].find(b=>b.textContent==='遗忘').click();})()");
    await wait("document.querySelectorAll('#memory-items textarea').length===1");
    check('confirmed UI forgetting removes the indexed memory and records its fingerprint',c.memories('jazz').length===0&&c.store.data.forgotten.includes(require(path.join(root,'dist/runtime/companion-store.cjs')).hash('用户喜欢 Jazz')));
    const reloaded=new (require(path.join(root,'dist/runtime/companion-store.cjs')).Store)(c.store.file);
    check('local memory persistence rebuilds an isolated index on reload',reloaded.retrieve('游泳').length===1&&reloaded.retrieve('jazz').length===0);
    check('manual memory add, edit, filtering, unpin and forgetting use no model requests',calls.length===beforeLocalRequests);
    await js(`${form('presentation')}.scrollIntoView()`);await delay(150);await fs.writeFile(path.join(out,'desktop.png'),(await window.webContents.capturePage()).toPNG());
    window.setSize(480,900);await delay(100);await js(`${form('memory')}.scrollIntoView()`);await delay(100);await fs.writeFile(path.join(out,'narrow.png'),(await window.webContents.capturePage()).toPNG());
    const report={ok:true,root,checks,requests:calls.length};await fs.writeFile(path.join(out,root===source?'source-check.json':'packaged-check.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
    window.destroy();server.closeAllConnections();server.close();await fs.rm(temp,{recursive:true,force:true});app.exit(0);
  }catch(e){console.error(e);window?.destroy();server?.closeAllConnections();server?.close();app.exit(1);}
});

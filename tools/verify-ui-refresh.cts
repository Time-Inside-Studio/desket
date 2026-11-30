// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
// Real Electron UI/IPC verification. Runs source or a packaged EXE with fresh,
// isolated profiles. Never connects to a real provider or sends QQ messages.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||'qa/ui-refresh-'+Date.now()),exeArg=process.argv.slice(3).find(arg=>!arg.startsWith('--')),exe=exeArg?path.resolve(exeArg):require('electron');
if(fs.existsSync(out))throw Error('Verification directory already exists; choose a fresh directory');fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const rendererErrors=[];
const securityErrors=[];
async function port(){const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const p=server.address().port;await new Promise(resolve=>server.close(resolve));return p;}
async function connect(url){
  const ws=new WebSocket(url),pending=new Map();let id=0;await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  ws.onmessage=e=>{const msg=JSON.parse(e.data);if(msg.method==='Log.entryAdded'&&msg.params.entry.source==='security'&&msg.params.entry.level==='error')securityErrors.push(msg.params.entry.text);if(msg.method==='Runtime.exceptionThrown')rendererErrors.push(msg.params?.exceptionDetails?.exception?.description||msg.params?.exceptionDetails?.text||'renderer exception');if(msg.id){const p=pending.get(msg.id);if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(Error(msg.error.message)):p.resolve(msg.result);}}};
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Diagnostic target closed'));}pending.clear();};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout: '+method));},30000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});
  await send('Runtime.enable');await send('Log.enable');return {send,async js(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;},close:()=>ws.close()};
}
(async()=>{
  const checks=[],check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
  const tojiro=process.argv.find(a=>a.startsWith('--tojiro='))?.slice(9);if(!tojiro)throw Error('Pass --tojiro=<complete pack>');
  const fixture=path.join(out,'fixture-role'),media=path.join(out,'fixture-media'),empty=path.join(out,'fixture-empty'),bad=path.join(out,'fixture-malformed');
  require('./create-character-pack.cts').createStaticPack({root:fixture,image:path.join(root,'assets/icon.png'),characterId:'test.ui-role',name:'界面测试伙伴'});
  const extension=path.join(out,'fixture-extension');fs.mkdirSync(extension);fs.copyFileSync(path.join(root,'assets/icon.png'),path.join(extension,'coat.png'));
  const write=(name,value)=>fs.writeFileSync(path.join(extension,name),JSON.stringify(value));
  write('character-pack.json',{formatVersion:2,packageType:'extension',packageId:'test.ui-coat',targetCharacterId:'test.ui-role',packageVersion:'1.0.0',compatibleMajor:1,name:'测试扩展素材',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}});
  write('appearance.json',{composition:{assets:{coat:{file:'coat.png',label:'测试外套',x:0,y:0,width:512,height:512,order:10,restricted:false}},poses:{standing:{bodies:{coat:{default:'coat'}}}}}});write('rules.json',{outfitNames:{coat:'测试外套'}});
  for(const dir of [media,empty,bad])fs.mkdirSync(dir);fs.copyFileSync(path.join(root,'assets/icon.png'),path.join(media,'scene.png'));fs.writeFileSync(path.join(bad,'character-pack.json'),'{bad');
  let child,page,exit=null,exited,log='',debugPort;
  const call=(command,input={})=>page.js(`window.platform.settings(${JSON.stringify(command)},${JSON.stringify(input)})`).then(r=>{if(r?.error)throw Error(r.error);return r;});
  const command=(command,input={})=>page.js(`window.platform.command(${JSON.stringify(command)},${JSON.stringify(input)})`).then(r=>{if(r?.error)throw Error(r.error);return r;});
  async function wait(fn,label){for(let i=0;i<300;i++){if(exit!==null)throw Error('App exited: '+label);const value=await fn().catch(()=>null);if(value)return value;await pause(80);}throw Error('Timed out: '+label);}
  async function launch(){
    debugPort=await port();const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    for(const [key,folder]of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(out,folder);fs.mkdirSync(env[key],{recursive:true});}
    exit=null;child=spawn(exe,[...(exeArg?[]:['.']),'--profile-root='+path.join(out,'profile'),'--smoke-test','--platform-settings-probe','--character-import-root='+path.resolve(tojiro),'--qa-dir='+out,'--remote-debugging-port='+debugPort],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    fs.appendFileSync(path.join(out,'owned-pids.txt'),String(child.pid)+'\n');exited=new Promise(r=>child.once('exit',code=>{exit=code;r();}));child.stdout.on('data',b=>log=(log+b).slice(-30000));child.stderr.on('data',b=>log=(log+b).slice(-30000));
    const target=await wait(async()=>(await fetch('http://127.0.0.1:'+debugPort+'/json/list').then(r=>r.json())).find(t=>t.url.endsWith('platform.html')),'platform target');page=await connect(target.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'ready');
  }
  async function nav(name){await page.js(`document.querySelector('[data-page=${name}]').click()`);await wait(()=>page.js(`!document.getElementById('page-${name}').hidden`),'navigate '+name);}
  async function shot(name){await page.js('document.fonts.ready.then(()=>true)');await pause(180);const image=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.data,'base64'));}
  async function quit(){await command('exit-settings-probe');page.close();page=null;await Promise.race([exited,pause(10000)]);check('normal process exit',exit===0);}
  async function sceneClick(x,y){await page.js("document.querySelector('.collection-stage').scrollIntoView({block:'center'})");const rect=await page.js("(()=>{const r=document.querySelector('.collection-stage').getBoundingClientRect();return {x:r.x,y:r.y,width:r.width,height:r.height};})()");const coords={x:rect.x+rect.width*x/1920,y:rect.y+rect.height*y/1080};await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',...coords});await page.send('Input.dispatchMouseEvent',{type:'mousePressed',button:'left',clickCount:1,...coords});await page.send('Input.dispatchMouseEvent',{type:'mouseReleased',button:'left',clickCount:1,...coords});}
  async function drop(folder){await nav('home');const xy=await page.js("(()=>{const zone=document.getElementById('resource-zone');zone.scrollIntoView({block:'center'});const r=zone.getBoundingClientRect();return {x:r.x+50,y:r.y+30};})()");for(const type of ['dragEnter','dragOver','drop'])await page.send('Input.dispatchDragEvent',{type,...xy,data:{items:[],files:[folder],dragOperationsMask:1}});}
  try{
    await launch();
    check('workspace heading identifies the home page',await page.js("document.getElementById('page-title').textContent==='我的空间'"));
    check('sidebar identifies Desket and marks the current destination',await page.js("document.querySelector('.space-brand').textContent.trim()==='Desket'&&document.querySelector('[data-page=home]').getAttribute('aria-current')==='page'"));
    check('fresh profile has true empty launch history',(await command('view')).launchHistory.length===0&&await page.js("!document.getElementById('home-characters')"));await shot('01-home-fresh');
    await nav('library');await wait(()=>page.js("document.querySelector('.scene-background')?.complete&&[...document.querySelectorAll('.scene-layer')].every(i=>i.complete&&i.naturalWidth===1920)"),'scene images');
    check('all eight original title layers are rendered',await page.js("document.querySelectorAll('.scene-layer').length===8"));
    check('original logo and author credit remain visible',await page.js("document.querySelector('.scene-logo').complete&&document.querySelector('.scene-logo').alt==='示例作品 / JURODO'&&document.querySelector('.scene-credit').alt.includes('UNTENDO / Kajimaru')"));
    await sceneClick(1030,650);check('uninstalled scene character never launches',(await command('view')).runtime.phase==='idle');
    check('uninstalled character reports an inline status',await page.js("document.getElementById('status').textContent.includes('尚未安装')"));await shot('02-scene');
    for(const folder of [empty,bad]){const result=await page.js(`window.platform.command('identify',{path:${JSON.stringify(folder)}})`);check('invalid resource is rejected '+path.basename(folder),!!result.error);}
    let identified=await command('identify',{path:fixture});check('valid full character folder is recognized',identified.kind==='package'&&identified.info.characterId==='test.ui-role');await command('cancel');
    check('cancelled package cannot install',!!(await page.js(`window.platform.command('install',{token:${JSON.stringify(identified.token)}})`)).error);
    identified=await command('identify',{path:fixture});await command('install',{token:identified.token});
    identified=await command('identify',{path:extension});check('extension folder recognizes its target character',identified.kind==='package'&&identified.info.targetCharacterId==='test.ui-role');await command('install',{token:identified.token});
    const denied=await page.js("window.platform.settings('extension-toggle',{characterId:'example-work.bunji',packageId:'test.ui-coat',enabled:false})");check('extension changes reject the wrong owner',!!denied.error);
    await call('extension-toggle',{characterId:'test.ui-role',packageId:'test.ui-coat',enabled:false});check('owned extension can be disabled',(await command('view')).extensions.find(e=>e.packageId==='test.ui-coat').enabled===false);
    await call('extension-toggle',{characterId:'test.ui-role',packageId:'test.ui-coat',enabled:true});
    let imported=await command('preview');await command('install',{token:imported.token});let view=await command('view');const identity=id=>({characterId:id,version:(view.items.find(i=>i.characterId===id&&i.current)||view.items.find(i=>i.characterId===id)).version});
    check('real ExampleCharacter and ExampleCharacterB packages are available',view.items.some(i=>i.characterId==='example-work.bunji')&&view.items.some(i=>i.characterId==='example-work.tojiro'));
    const roleIdentity=identity('example-work.bunji');
    await drop(media);await wait(()=>page.js("!!document.querySelector('[name=identify-name]')"),'native media folder drop');check('native folder drop opens resource binding UI',await page.js("document.getElementById('resource-result').textContent.includes('已识别图片 / 音乐素材')"));
    await page.js("(()=>{const input=document.querySelector('[name=identify-name]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'拖入素材测试');input.dispatchEvent(new Event('input',{bubbles:true}));})()");await pause(80);await page.js("[...document.querySelectorAll('#resource-result button')].find(b=>b.textContent==='预览归属').click()");await wait(()=>page.js("![...document.querySelectorAll('#resource-result button')].find(b=>b.textContent==='确认安装素材').disabled"),'media binding preview');
    await page.js("(()=>{const input=document.querySelector('[name=identify-name]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'拖入素材更新');input.dispatchEvent(new Event('input',{bubbles:true}));})()");await pause(80);check('editing binding invalidates old preview',await page.js("[...document.querySelectorAll('#resource-result button')].find(b=>b.textContent==='确认安装素材').disabled"));
    await page.js("[...document.querySelectorAll('#resource-result button')].find(b=>b.textContent==='预览归属').click()");await wait(()=>page.js("![...document.querySelectorAll('#resource-result button')].find(b=>b.textContent==='确认安装素材').disabled"),'new preview');
    await page.js("[...document.querySelectorAll('#resource-result button')].find(b=>b.textContent==='确认安装素材').click()");await wait(()=>page.js("document.getElementById('resource-result').textContent.includes('素材已安装')"),'UI media installed');check('confirmed media import completes in actual UI',true);await shot('08-resource-identification');
    identified=await command('identify',{path:media});check('plain media folder is recognized separately',identified.kind==='media'&&identified.files===1);
    let preview=await command('identify-bind',{token:identified.token,name:'示例角色专属测试图片',scope:'role',...roleIdentity});await call('asset-install',{token:preview.token});
    identified=await command('identify',{path:media});preview=await command('identify-bind',{token:identified.token,name:'作品共享测试图片',scope:'group',groupId:'example-work'});await call('asset-install',{token:preview.token});
    const a=await call('role',roleIdentity),b=await call('role',identity('example-work.tojiro'));
    check('private image stays with its owner',a.assets.some(a=>a.name==='示例角色专属测试图片')&&!b.assets.some(a=>a.name==='示例角色专属测试图片'));
    check('same collection shares its group image',a.assets.some(a=>a.name==='作品共享测试图片')&&b.assets.some(a=>a.name==='作品共享测试图片'));
    await page.js(`document.querySelector('[data-page=library]').click()`);await wait(()=>page.js("!document.getElementById('page-library').hidden"),'library');
    await page.js(`document.querySelector('[data-character-id="example-work.bunji"] .button.secondary:last-of-type').click()`);await wait(()=>page.js("!!document.querySelector('.asset-heading')"),'personal assets');
    check('role card opens personal assets',await page.js("document.querySelector('.asset-heading').textContent.includes('示例角色')&&document.querySelector('#role-settings-body').textContent.includes('示例角色专属测试图片')"));await shot('03-personal-assets');
    await nav('settings');await shot('04-settings');await nav('plugins');check('plugin page has no duplicate material table',await page.js("!document.getElementById('plugin-assets')"));await shot('05-plugins');
    const themeSource=process.argv.find(a=>a.startsWith('--theme='))?.slice(8);
    if(themeSource){
      const themed=path.join(out,'fixture-themed'),source=path.resolve(themeSource);for(const row of require('../dist/runtime/character-library.cjs').inventory(source).files){const file=path.join(themed,row.name);fs.mkdirSync(path.dirname(file),{recursive:true});fs.copyFileSync(path.join(source,row.name),file);}
      check('default shell uses real shadcn buttons',await page.js("document.querySelector('#import').dataset.slot==='button'&&document.querySelector('.app-shell').dataset.uiTheme==='vercel-default'"));
      await nav('settings');await page.js("(()=>{const field=document.querySelector('#global-settings-body input[type=number]');window.__draftField=field;window.__draftBefore=field.value;field.value=field.value==='70'?'71':'70';field.dispatchEvent(new Event('input',{bubbles:true}));window.__draftValue=field.value;})()");
      const found=await command('identify',{path:themed});await command('install',{token:found.token});await pause(180);
      check('theme installation preserves an unsaved settings draft',await page.js("window.__draftField.isConnected&&window.__draftField===document.querySelector('#global-settings-body input[type=number]')&&window.__draftField.value===window.__draftValue&&window.PlatformSettings.hasUnsavedChanges()"));
      await page.js("window.__draftField.value=window.__draftBefore;window.__draftField.dispatchEvent(new Event('input',{bubbles:true}))");
      await nav('library');await wait(()=>page.js("!!document.querySelector('[data-runtime-component=PackageLayeredScene]')"),'package scene theme');
      check('imported package selects a real layered scene and sign button family',await page.js("document.querySelector('[data-collection-id=example-work]').dataset.uiTheme==='example-work.worksite'&&!!document.querySelector('[data-runtime-component=SignButton]')&&!!document.querySelector('[data-runtime-component=NoticeCard]')"));await shot('09-theme-collection');
      await page.js("(()=>{const select=document.querySelector('#library-characters [data-character-id=\"example-work.tojiro\"] select');select.value='1.1.0';select.dispatchEvent(new Event('change',{bubbles:true}));})()");await wait(()=>page.js("!document.querySelector('[data-runtime-component=PackageLayeredScene]')"),'older version default theme');
      check('selecting an unthemed version restores the default collection components',await page.js("document.querySelector('[data-collection-id=example-work]').dataset.uiTheme==='vercel-default'"));
      await page.js("(()=>{const select=document.querySelector('#library-characters [data-character-id=\"example-work.tojiro\"] select');select.value='1.1.1-ui';select.dispatchEvent(new Event('change',{bubbles:true}));})()");await wait(()=>page.js("!!document.querySelector('[data-runtime-component=PackageLayeredScene]')"),'reselect theme');
      await page.js("document.querySelector('#library-characters [data-character-id=\"example-work.tojiro\"] .button.secondary').click()");await wait(()=>page.js("!!document.querySelector('#page-role [data-ui-theme=\"example-work.worksite\"] .asset-heading')"),'themed personal assets');
      check('role assets inherit package component family',await page.js("!!document.querySelector('#role-settings-body [data-runtime-component=NoticeCard]')"));await shot('10-theme-personal-assets');
      await nav('home');check('home returns to default Vercel scope',await page.js("document.querySelector('#page-home [data-runtime-component=Card]')?.closest('[data-ui-theme]').dataset.uiTheme==='vercel-default'"));
      // Native folder drop also exercises the actual shadcn import dialog and focus trap.
      const nextManifest=JSON.parse(fs.readFileSync(path.join(themed,'character-pack.json')));nextManifest.packageVersion='1.1.2-ui';fs.writeFileSync(path.join(themed,'character-pack.json'),JSON.stringify(nextManifest));
      await drop(themed);await wait(()=>page.js("!!document.querySelector('[data-slot=dialog-content][data-state=open]')"),'shadcn dialog');
      check('import dialog traps focus in the host component',await page.js("!!document.querySelector('[data-slot=dialog-content]').contains(document.activeElement)"));await shot('11-shadcn-import-dialog');await page.js("document.getElementById('cancel-import').click()");await wait(()=>page.js("!document.querySelector('[data-slot=dialog-content]')"),'dialog dismissed');
    }
    await nav('library');await page.send('Emulation.setDeviceMetricsOverride',{width:780,height:700,deviceScaleFactor:1,mobile:false});
    check('small window avoids horizontal overflow',await page.js('document.documentElement.scrollWidth<=window.innerWidth'));
    const stage=await page.js("(()=>{const r=document.querySelector('.collection-stage').getBoundingClientRect();return {w:r.width,h:r.height};})()");check('scene keeps original aspect ratio at small width',Math.abs(stage.w/stage.h-16/9)<.01);await shot('06-small-scene');
    await page.send('Emulation.setDeviceMetricsOverride',{width:1160,height:820,deviceScaleFactor:1,mobile:false});
    const bounds=await page.js("(()=>{const r=document.querySelector('[data-page=library]').getBoundingClientRect();return {x:r.x+20,y:r.y+20};})()");await page.send('Input.dispatchMouseEvent',{type:'mouseMoved',...bounds});await pause(250);
    check('sidebar item enlarges on hover',await page.js("getComputedStyle(document.querySelector('[data-page=library]')).transform!=='none'"));
    await page.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});check('reduced-motion disables animation',await page.js("getComputedStyle(document.querySelector('[data-page=library]')).transitionDuration==='0s'"));await page.send('Emulation.setEmulatedMedia',{features:[]});
    // Disable autonomous business behavior in this isolated profile; no model API is configured.
    for(const id of ['base.routine','base.interaction']){const plugins=await call('plugins');await call('plugin-toggle',{id,enabled:false,revision:plugins.revision});}
    await nav('library');await sceneClick(1250,420);await wait(async()=>(await command('view')).runtime.phase==='running','ExampleCharacter launched from scene');view=await command('view');
    check('clicking ExampleCharacter starts the exact ExampleCharacter identity',view.runtime.characterId==='example-work.bunji'&&view.runtime.version===roleIdentity.version);
    check('successful scene launch writes one history row',view.launchHistory.length===1&&view.launchHistory[0].characterId==='example-work.bunji');
    await nav('home');await wait(()=>page.js("!!document.querySelector('#home-characters [data-character-id]')"),'history card');await shot('07-home-history');
    await page.js("document.getElementById('browse').click()");await wait(()=>page.js("!document.getElementById('page-runtime').hidden"),'show running');check('continue button shows the running role without adding history',(await command('view')).launchHistory.length===1);
    await command('stop');await quit();await launch();view=await command('view');check('history survives normal process restart',view.launchHistory.length===1&&view.launchHistory[0].characterId==='example-work.bunji');
    await nav('library');await sceneClick(1630,800);await wait(async()=>(await command('view')).runtime.phase==='running','ExampleCharacterB launched from scene');view=await command('view');
    check('clicking ExampleCharacterB starts the exact ExampleCharacterB identity',view.runtime.characterId==='example-work.tojiro'&&view.runtime.version===identity('example-work.tojiro').version);
    check('second role is first in persistent history',view.launchHistory.length===2&&view.launchHistory[0].characterId==='example-work.tojiro');
    if(themeSource){await wait(()=>page.js("!!document.querySelector('#page-runtime [data-runtime-component=DeclarativeRuntime]')"),'runtime composition');check('scene starts selected themed version',view.runtime.version==='1.1.1-ui');check('runtime switches layout, images and host actions from package declarations',await page.js("document.querySelectorAll('#page-runtime [data-runtime-component=SignButton]').length===3&&document.querySelectorAll('#page-runtime .theme-composition-image').length===1&&!!document.querySelector('#page-runtime [data-runtime-component=NoticeCard]')"));await shot('12-theme-runtime');}
    await command('stop');await quit();
    if(themeSource){
      // Damage only the installed optional UI in this owned QA profile, then restart.
      const installed=path.join(out,'smoke-data','character-library','packages','example-work.tojiro','1.1.1-ui','ui','Title_logo.png');
      assert.ok(fs.existsSync(installed),'isolated installed theme');fs.writeFileSync(installed,'damaged optional UI');
      await launch();await nav('library');await page.js("document.querySelector('#library-characters [data-character-id=\"example-work.tojiro\"] .button.secondary').click()");await wait(()=>page.js("document.querySelector('#page-role .theme-warning')?.textContent.includes('默认界面')"),'damaged theme fallback');
      check('damaged installed theme shows a default role interface',await page.js("document.querySelector('#page-role .role-theme').dataset.uiTheme==='vercel-default'"));
      await nav('library');await sceneClick(1630,800);await wait(async()=>(await command('view')).runtime.phase==='running','damaged theme role remains launchable');check('optional UI damage does not disable role launch',(await command('view')).runtime.characterId==='example-work.tojiro');await shot('13-theme-fallback');await command('stop');await quit();
    }
    check('no renderer exceptions',rendererErrors.length===0);
    check('no blocked host styles or CSP errors',securityErrors.length===0);
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:true,checks,rendererErrors,securityErrors,executable:exeArg||'source',scope:'isolated profiles, no real provider or user data'},null,2));console.log(JSON.stringify({ok:true,checks:checks.length,out}));
  }catch(error){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:false,checks,error:error.stack,rendererErrors,securityErrors},null,2));if(page){try{await shot('failure');}catch{}}
    if(page){try{await command('stop');}catch{}try{await command('exit-settings-probe');}catch{}}
    if(child&&exit===null){await Promise.race([exited,pause(6000)]);if(exit===null)child.kill();}page?.close();throw error;
  }finally{fs.writeFileSync(path.join(out,'process.log'),log);}
})().catch(e=>{console.error(e.stack);process.exitCode=1;});


// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
// Real Electron UI/IPC verification. Runs source or a packaged EXE with fresh,
// isolated profiles. Never connects to a real provider or sends QQ messages.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||'qa/global-api-ui-'+Date.now()),exeArg=process.argv.slice(3).find(arg=>!arg.startsWith('--')),exe=exeArg?path.resolve(exeArg):require('electron');
if(fs.existsSync(out))throw Error('Verification directory already exists; choose a fresh directory');fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const rendererErrors=[];
async function port(){const server=net.createServer();await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const p=server.address().port;await new Promise(resolve=>server.close(resolve));return p;}
async function connect(url){
  const ws=new WebSocket(url),pending=new Map();let id=0;await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  ws.onmessage=e=>{const msg=JSON.parse(e.data);if(msg.method==='Runtime.exceptionThrown')rendererErrors.push(msg.params?.exceptionDetails?.exception?.description||msg.params?.exceptionDetails?.text||'renderer exception');if(msg.id){const p=pending.get(msg.id);if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(Error(msg.error.message)):p.resolve(msg.result);}}};
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Diagnostic target closed'));}pending.clear();};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout: '+method));},30000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});
  await send('Runtime.enable');return {send,async js(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;},close:()=>ws.close()};
}
(async()=>{
  const http=require('node:http'),checks=[],requests=[],rolePack=process.argv.find(a=>a.startsWith('--tojiro='))?.slice(9);
  if(!rolePack)throw Error('Pass --tojiro=<complete ExampleCharacterB pack>');
  let hold=false,release,listStatus=200,listCount=0;
  const server=http.createServer(async(req,res)=>{
    if(req.method==='GET'){listCount++;res.statusCode=listStatus;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(listStatus===200?{data:[{id:'global-chat'},{id:'global-after-change'}]}:{error:{message:'synthetic service unavailable'}}));return;}
    let raw='';for await(const b of req)raw+=b;const body=JSON.parse(raw);requests.push(body);
    if(hold&&body.model==='global-chat')await new Promise(r=>release=r);
    const text=JSON.stringify(body.messages||[]);
    let content='好，先坐一会儿。';
    if(text.includes('只返回心情JSON'))content=JSON.stringify({expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',happiness:0,desktopAction:'none',appearance:null});
    else if(text.includes('组合编号'))content=JSON.stringify({expression:'amused'});
    else if(text.includes('Reply with OK'))content='OK';
    if(res.destroyed)return;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
  let child,page,panel,exit,exited,log='';
  async function wait(fn,label){for(let i=0;i<240;i++){if(exit!==null)throw Error('App exited while waiting for '+label);const value=await fn().catch(()=>null);if(value)return value;await pause(70);}throw Error('Timed out: '+label);}
  const call=(command,input={})=>page.js(`window.platform.settings(${JSON.stringify(command)},${JSON.stringify(input)})`).then(r=>{if(r?.error)throw Error(r.error);return r;});
  const command=(command,input={})=>page.js(`window.platform.command(${JSON.stringify(command)},${JSON.stringify(input)})`).then(r=>{if(r?.error)throw Error(r.error);return r;});
  const toggle=async(id,enabled)=>{const v=await call('plugins');return call('plugin-toggle',{id,enabled,revision:v.revision});};
  let debugPort;
  const targets=()=>fetch('http://127.0.0.1:'+debugPort+'/json/list').then(r=>r.json());
  async function launch(){
    debugPort=await port();const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    for(const [key,folder]of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(out,folder);fs.mkdirSync(env[key],{recursive:true});}
    exit=null;child=spawn(exe,[...(exeArg?[]:['.']),'--profile-root='+path.join(out,'profile'),'--smoke-test','--platform-settings-probe','--character-import-root='+path.resolve(rolePack),'--qa-dir='+out,'--remote-debugging-port='+debugPort],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});
    fs.appendFileSync(path.join(out,'owned-pids.txt'),String(child.pid)+'\n');
    exited=new Promise(r=>child.once('exit',code=>{exit=code;r();}));child.stdout.on('data',b=>log=(log+b).slice(-20000));child.stderr.on('data',b=>log=(log+b).slice(-20000));
    const t=await wait(async()=>(await targets()).find(t=>t.url.endsWith('platform.html')),'management target');page=await connect(t.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'ready');
  }
  async function openLinks(){await page.js("document.querySelector('[data-page=settings]').click()");await wait(()=>page.js("!document.getElementById('page-settings').hidden"),'settings page');await page.js("window.PlatformSettings.openPlatform('links')");}
  async function shot(name){await page.js('document.fonts.ready.then(()=>true)');const image=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(image.data,'base64'));}
  async function start(identity){await command('start',identity);await call('open-content',{...identity,tab:'chat'});const t=await wait(async()=>(await targets()).find(t=>t.url.includes('panel.html')),'role panel');panel=await connect(t.webSocketDebuggerUrl);await wait(()=>panel.js('window.__panelReady===true'),'role ready');}
  async function stop(){const result=await command('stop');panel?.close();panel=null;check('role stop releases its runtime lease',result.closed===true&&(await command('view')).runtime.leaseHeld===false);}
  async function quit(){await command('exit-settings-probe');page.close();page=null;await Promise.race([exited,pause(10000)]);check('process exited normally',exit===0);}
  let report;
  try{
    await launch();await openLinks();
    check('links tab renders API-only service form before any role runs',await page.js("!!document.querySelector('[name=key]')&&!document.querySelector('[name=eventSecret]')&&!document.querySelector('[name=self]')&&!document.querySelector('[name=eventPort]')"));
    check('API form excludes robot protocol option',await page.js("![...document.querySelector('[name=type]').options].some(o=>o.value==='qq')"));
    const before=requests.length;
    await page.js(`(()=>{for(const [name,value]of Object.entries({name:'隔离全局 API',baseUrl:'http://127.0.0.1:${server.address().port}/v1',key:'synthetic-ui-key'}))document.querySelector('[name="'+name+'"]').value=value;document.querySelector('#global-settings-body form button[type=submit]').click();})()`);
    await wait(async()=>(await call('platform')).connections.length===1,'service saved');check('saving API service sends no requests',requests.length===before);
    await page.js("[...document.querySelectorAll('#global-settings-body button')].find(b=>b.textContent==='用途配置').click()");await wait(()=>page.js("!!document.querySelector('[name=chat-model]')"),'global purposes');
    check('all four model purposes exist globally without robot fields',await page.js("['chat','presentation','memory','image'].every(p=>document.querySelector('[name='+p+'-model]'))&&!document.querySelector('[name=qq-connection]')"));
    const core=await call('platform'),service=core.connections[0];
    const purposeDraftBefore=JSON.stringify(core),listBefore=listCount;
    await page.js(`(()=>{document.querySelector('[name=chat-connection]').value=${JSON.stringify(service.id)};document.querySelector('[name=chat-enabled]').checked=true;const box=document.querySelector('[name=chat-model]').closest('fieldset');[...box.querySelectorAll('button')].find(b=>b.textContent==='检索可用模型').click();})()`);
    await wait(()=>page.js("!!document.querySelector('[name=chat-model]').closest('fieldset').querySelector('.model-picker')"),'discovery before saving an empty enabled model');
    check('unsaved enabled purpose with empty model can retrieve from selected saved service',listCount>listBefore&&await page.js("document.querySelector('[name=chat-model]').value===''&&document.querySelector('[name=chat-enabled]').checked"));
    check('model discovery does not adopt API configuration or persist any draft',JSON.stringify(await call('platform'))===purposeDraftBefore);
    await page.js("(()=>{const picker=document.querySelector('[name=chat-model]').closest('fieldset').querySelector('.model-picker');picker.value='global-chat';picker.dispatchEvent(new Event('change',{bubbles:true}));})()");
    check('the first returned model is explicitly selectable',await page.js("document.querySelector('[name=chat-model]').value==='global-chat'"));
    listStatus=503;await page.js("[...document.querySelector('[name=chat-model]').closest('fieldset').querySelectorAll('button')].find(b=>b.textContent==='检索可用模型').click()");
    await wait(()=>page.js("document.querySelector('[name=chat-model]').closest('fieldset').querySelector('[role=status]').textContent.includes('503')"),'inline service error');
    check('failed discovery reports its error beside the model controls and preserves the draft',await page.js("document.querySelector('[name=chat-model]').value==='global-chat'&&document.querySelector('[name=chat-enabled]').checked"));listStatus=200;
    await page.js(`(()=>{for(const p of ['chat','presentation']){document.querySelector('[name='+p+'-connection]').value=${JSON.stringify(service.id)};document.querySelector('[name='+p+'-model]').value=p==='chat'?'global-chat':'global-presentation';document.querySelector('[name='+p+'-enabled]').checked=true;document.querySelector('[name='+p+'-tokens]').value=37;}document.querySelector('#global-settings-body form button[type=submit]').click();})()`);
    await wait(async()=>(await call('platform')).api.configured,'global models saved');check('saving global routes makes no model request',requests.length===before);
    await shot('01-global-api-purposes');
    await toggle('business.dialogue',false);await toggle('business.memory',false);
    await page.js("window.PlatformSettings.openPlatform('links')");
    check('API controls remain configurable with dialogue and memory plugins stopped',await page.js("!!document.querySelector('[name=chat-model]')&&!!document.querySelector('[name=memory-model]')"));
    const listed=await call('models-list',{purpose:'chat'});check('global model list works while no role or dialogue plugin runs',listed.models.models.includes('global-chat'));
    await call('model-test',{purpose:'chat',confirmed:true});check('global model test uses selected model and output limit',requests.at(-1).model==='global-chat'&&requests.at(-1).max_tokens===37);
    await toggle('business.dialogue',true);await toggle('business.memory',true);await toggle('base.routine',false);await toggle('base.interaction',false);
    const preview=await command('preview');await command('install',{token:preview.token});
    let view=await command('view');check('real ExampleCharacter and ExampleCharacterB packages are installed',view.items.some(i=>i.characterId==='example-work.bunji')&&view.items.some(i=>i.characterId==='example-work.tojiro'));
    const identity=id=>({characterId:id,version:view.items.find(i=>i.characterId===id).version});
    for(const id of ['example-work.bunji','example-work.tojiro']){
      await page.js(`window.PlatformSettings.openRole(${JSON.stringify(id)},${JSON.stringify(identity(id).version)},'models')`);
      check(id+' role has QQ controls but no model API controls',await page.js("!!document.querySelector('#role-settings-body [name=qq-connection]')&&!['chat','presentation','memory','image'].some(p=>document.querySelector('#role-settings-body [name='+p+'-model]'))"));
      const role=await call('role',identity(id)),denied=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity(id),profileId:role.profileId,revision:role.revision,platformRevision:role.platformRevision,section:'models',patch:{models:{chat:role.meta.models.chat}}})})`);
      check(id+' legacy model mutation is refused',!!denied.error);
      await start(identity(id));
      check(id+' old chat, presentation, memory and image API save endpoints are blocked',await panel.js("Promise.all([window.desket.saveAI({model:'blocked'}),window.desket.companion('route:save',{role:'presentation'}),window.desket.companion('route:save',{role:'memory'}),window.desket.companion('image:save',{})]).then(rows=>rows.every(r=>r.error?.includes('设置 → 链接')))"));
      const n=requests.length,reply=await panel.js("window.desket.chat('你好，坐一会儿。')");
      check(id+' chats using the same global model and limit',reply.ok&&requests.length>n&&requests.at(-1).model==='global-chat'&&requests.at(-1).max_tokens===37);
      check(id+' uses the shared presentation route',requests.slice(n).some(r=>r.model==='global-presentation'&&r.max_tokens===37));
      if(id==='example-work.tojiro'){
        check('ExampleCharacterB keeps its independent persona with shared API',JSON.stringify(requests.at(-1).messages).includes('示例角色B'));
        const current=await call('platform'),history=(await panel.js('window.desket.get()')).history;
        hold=true;await panel.js("window.__apiLate=null;window.desket.chat('等待配置变更').then(r=>window.__apiLate=r);true");await wait(async()=>!!release,'inflight request');
        const models=structuredClone(current.api.models);models.chat.model='global-after-change';await call('api-save',{revision:current.revision,models});hold=false;release();release=null;
        await wait(()=>panel.js('window.__apiLate!==null'),'late result cancelled');
        check('global model edit cancels old turn without recording history',!(await panel.js('window.__apiLate')).ok&&JSON.stringify((await panel.js('window.desket.get()')).history)===JSON.stringify(history));
        const fresh=await panel.js("window.desket.chat('现在继续说。')");check('next turn uses the new global model',fresh.ok&&requests.at(-1).model==='global-after-change');
        await panel.js("document.querySelector('[data-tab=settings]').click()");await wait(()=>page.js("!document.getElementById('page-role').hidden||!document.getElementById('page-settings').hidden"),'management opened');
      }
      await stop();await quit();await launch();view=await command('view');
    }
    const saved=await call('platform');await quit();await launch();const reopened=await call('platform');
    check('new process preserves global routes without any repeated role setup',reopened.api.models.chat.model==='global-after-change'&&reopened.api.models.chat.connectionId===saved.api.models.chat.connectionId);
    await openLinks();check('reopened global API page is editable',await page.js("!!document.querySelector('[name=key]')"));await shot('02-api-services-reopened');
    await quit();
    // Turn only this verifier's isolated profile into a pre-upgrade fixture.
    // Production files are never read and the two original QQ sections stay intact.
    const data=path.join(out,'smoke-data'),coreFile=path.join(data,'platform-settings.json'),oldCore=JSON.parse(fs.readFileSync(coreFile));delete oldCore.api;oldCore.version=1;fs.writeFileSync(coreFile,JSON.stringify(oldCore));
    const roleFiles=[path.join(data,'profile-settings.json'),path.join(data,'characters','example-work.tojiro','profile-settings.json')];
    for(const [i,file]of roleFiles.entries()){const meta=JSON.parse(fs.readFileSync(file));meta.models=structuredClone(saved.api.models);meta.models.chat.model=i?'old-tojiro':'old-bunji';fs.writeFileSync(file,JSON.stringify(meta));}
    const roleBytes=roleFiles.map(file=>fs.readFileSync(file,'utf8')),robotBefore=oldCore.connections.filter(c=>c.type==='qq'),migrationRequests=requests.length;
    await launch();await openLinks();await page.js("[...document.querySelectorAll('#global-settings-body button')].find(b=>b.textContent==='用途配置').click()");await wait(()=>page.js("!!document.querySelector('[name=api-migration]')"),'migration options');const pending=await call('platform');check('different legacy schemes are presented without automatic adoption',!pending.api.configured&&pending.api.candidates.length===2);
    const chosen=pending.api.candidates.find(c=>c.sources.some(s=>s.characterId==='example-work.tojiro'));
    await page.js(`(()=>{const p=document.querySelector('[name=api-migration]');p.value=${JSON.stringify(chosen.id)};p.dispatchEvent(new Event('change',{bubbles:true}));})()`);
    await wait(()=>page.js("document.querySelector('[name=chat-model]')?.value==='old-tojiro'"),'selected migration draft');
    check('migration preview leaves old configuration and credentials private',!(await call('platform')).api.configured&&await page.js("!document.querySelector('[name=key]')"));
    await page.js("document.querySelector('[name=chat-model]').value='global-migrated';document.querySelector('#global-settings-body form button[type=submit]').click()");
    await wait(async()=>(await call('platform')).api.configured,'migration confirmed');const adopted=await call('platform');
    check('migration allows edits and records both alternatives',adopted.api.models.chat.model==='global-migrated'&&adopted.api.migration.selected===chosen.id&&adopted.api.migration.sources.length===2);
    check('migration does not mutate old role files or QQ connections',roleFiles.every((file,i)=>fs.readFileSync(file,'utf8')===roleBytes[i])&&JSON.stringify(JSON.parse(fs.readFileSync(coreFile)).connections.filter(c=>c.type==='qq'))===JSON.stringify(robotBefore));
    check('migration confirmation sends no network requests',requests.length===migrationRequests);await shot('03-migration-confirmed');await quit();await launch();
    check('confirmed migration survives restart',(await call('platform')).api.models.chat.model==='global-migrated');
    check('no renderer exceptions',rendererErrors.length===0);await quit();report={ok:true,checks:checks.length,checksDetail:checks,requests:requests.map(r=>({model:r.model,maxOutputTokens:r.max_tokens})),rendererErrors};
  }catch(e){report={ok:false,checks:checks.length,checksDetail:checks,error:e.stack,rendererErrors};}
  finally{hold=false;release?.();page?.close();panel?.close();if(child&&exit===null){child.kill();await Promise.race([exited,pause(3000)]);}server.closeAllConnections();await new Promise(r=>server.close(r));fs.writeFileSync(path.join(out,'application.log'),log);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));}
  console.log(JSON.stringify(report));process.exitCode=report.ok?0:1;
})().catch(e=>{console.error(e);process.exitCode=1;});

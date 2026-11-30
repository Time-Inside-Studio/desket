// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
// Ordinary packaged application, explicit fresh profile, public renderer IPC.
// No smoke flags, model configuration, real credentials or QQ connection.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
if(fs.existsSync(out))throw Error('Verification directory already exists');fs.mkdirSync(out,{recursive:true});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),checks=[],errors=[],clients=[];
async function connect(url){
  const ws=new WebSocket(url),pending=new Map();let id=0;await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  ws.onmessage=e=>{const msg=JSON.parse(e.data);if(msg.method==='Runtime.exceptionThrown')errors.push(msg.params.exceptionDetails.text);if(msg.id){const p=pending.get(msg.id);if(p){pending.delete(msg.id);clearTimeout(p.timer);msg.error?p.reject(Error(msg.error.message)):p.resolve(msg.result);}}};
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Target closed'));}pending.clear();};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const key=++id,timer=setTimeout(()=>{pending.delete(key);reject(Error('CDP timeout'));},15000);pending.set(key,{resolve,reject,timer});ws.send(JSON.stringify({id:key,method,params}));});
  await send('Runtime.enable');const client={send,async js(expression){const result=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(result.exceptionDetails)throw Error(result.exceptionDetails.exception?.description||result.exceptionDetails.text);return result.result.value;},close:()=>ws.close()};clients.push(client);return client;
}
(async()=>{
  // Fetch follows Chromium's forbidden-port list. An OS-assigned listener can
  // otherwise be reachable by TCP while every diagnostic fetch rejects it.
  const forbidden=new Set([2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080]);let port;
  do{const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));port=server.address().port;await new Promise(r=>server.close(r));}while(port<1024||forbidden.has(port));
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;
  for(const [key,folder] of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(out,folder);fs.mkdirSync(env[key],{recursive:true});}
  const args=['--profile-root='+path.join(out,'profile'),'--remote-debugging-port='+port];
  const child=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let exit=null,ended=false,log='',report;
  const exited=new Promise(resolve=>{child.once('exit',code=>{ended=true;exit=code;resolve();});child.once('error',resolve);});
  child.stdout.on('data',data=>{log=(log+data).slice(-12000);});child.stderr.on('data',data=>{log=(log+data).slice(-12000);});
  fs.writeFileSync(path.join(out,'launch.json'),JSON.stringify({pid:child.pid,args,executable:exe},null,2));
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
  async function wait(fn,label,timeout=20000){const deadline=Date.now()+timeout;while(Date.now()<deadline){if(ended)throw Error('App exited: '+label);const result=await fn().catch(()=>null);if(result)return result;await delay(150);}throw Error('Timed out: '+label);}
  const targets=()=>fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
  try{
    const target=await wait(async()=>(await targets()).find(t=>t.url.endsWith('platform.html')),'platform'),page=await connect(target.webSocketDebuggerUrl);
    await wait(()=>page.js('window.__platformReady===true'),'platform ready');
    const view=await page.js("window.platform.command('view')"),identity={characterId:view.items[0].characterId,version:view.items[0].version};
    const role=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);
    const saved=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:role.profileId,revision:role.revision,platformRevision:role.platformRevision,section:'behavior',patch:{autoSleep:false,behaviorMode:'fixed'}})})`);check('ordinary EXE saves isolated awake settings',!saved.error);
    const launched=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);check('ordinary EXE starts the selected character',launched.ok===true);
    await page.js(`window.platform.settings('open-content',${JSON.stringify({...identity,tab:'memory'})})`);
    const panelTarget=await wait(async()=>(await targets()).find(t=>t.url.includes('panel.html')),'panel'),panel=await connect(panelTarget.webSocketDebuggerUrl);
    await wait(()=>panel.js('window.__companionReady===true'),'companion controls');
    await panel.js("document.querySelector('[data-tab=memory]').click();document.getElementById('event-options').open=true");
    const c=await panel.js("window.desket.companion('view')"),when=new Date(Date.now()+8*3600000-60000).toISOString().slice(0,16);
    const event=await panel.js(`window.desket.companion('event:save',${JSON.stringify({title:'普通EXE本地提醒验收',when,generate:false,enabled:true,reminderOwner:c.reminderOwner})})`);
    check('ordinary EXE saves a due local reminder with no model',!event.error&&event.eventItems.some(e=>e.title==='普通EXE本地提醒验收'&&e.generate===false));
    const receipt=await wait(()=>panel.js("window.desket.companion('view').then(v=>Object.values(v.occurrences).find(o=>o.delivered&&o.channels?.desktop?.status==='done'))"),'ordinary periodic reminder receipt',45000);
    check('ordinary periodic timer delivers and receives a real desktop receipt',receipt.delivered===true);
    const petTarget=await wait(async()=>(await targets()).find(t=>t.url.endsWith('pet.html')),'pet'),pet=await connect(petTarget.webSocketDebuggerUrl);
    const state=await pet.js('window.desket.get()');check('ordinary desktop actually presents the local reminder',state.lastSpeech?.text==='备忘：普通EXE本地提醒验收'&&state.lastSpeech?.source==='important-event');
    const plugins=await page.js("window.platform.settings('plugins')");const disabled=await page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id:'business.reminders',enabled:false,revision:plugins.revision})})`);
    check('ordinary EXE disables reminders without stopping the character',!disabled.error&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
    await wait(()=>panel.js("document.querySelector('#event-add button[type=submit]').disabled"),'ordinary disabled controls');
    const paused=await panel.js("window.desket.companion('view')");check('ordinary EXE preserves the successful delivery receipt while disabled',!paused.remindersEnabled&&Object.values(paused.occurrences).some(o=>o.delivered&&o.channels?.desktop?.status==='done'));
    await panel.js("document.getElementById('event-options').scrollIntoView({block:'start'})");const image=await panel.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,'ordinary-reminder-disabled.png'),Buffer.from(image.data,'base64'));
    check('ordinary reminder run has no renderer exceptions',errors.length===0);report={ok:true,checks,rendererErrors:errors,mode:'ordinary-exe',shutdown:'owned test process terminated after verification; not clean-exit evidence'};
  }catch(error){report={ok:false,checks,rendererErrors:errors,error:String(error.stack||error)};}
  finally{for(const client of clients)client.close();if(!ended)child.kill();await Promise.race([exited,delay(5000)]);fs.writeFileSync(path.join(out,'process.log'),log);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({...report,finalExitCode:exit,processAlive:!ended},null,2));}
  console.log(JSON.stringify(report));process.exitCode=report.ok?0:1;
})().catch(error=>{console.error(error);process.exitCode=1;});

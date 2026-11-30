// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
// Ordinary application care verification with an owned isolated profile.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),http=require('node:http'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]),exe=path.resolve(process.argv[3]);
if(fs.existsSync(out))throw Error('Choose a new verification directory');fs.mkdirSync(out,{recursive:true});
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms)),checks=[],errors=[],clients=[],requests=[],launches=[];
let child,exited,ended=true,log='',page,pet;
async function connect(url){
  const ws=new WebSocket(url),pending=new Map();let serial=0;await new Promise((resolve,reject)=>{ws.onopen=resolve;ws.onerror=reject;});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);if(m.id){const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}}};
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Target closed'));}pending.clear();};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout'));},20000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
  await send('Runtime.enable');const client={send,async js(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;},close:()=>ws.close()};clients.push(client);return client;
}
(async()=>{
  const server=http.createServer(async(req,res)=>{let text='';for await(const part of req)text+=part;requests.push(JSON.parse(text));res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'嗯，我听着。'}}]}));});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const forbidden=new Set([2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080]);let port;
  do{const s=net.createServer();await new Promise(resolve=>s.listen(0,'127.0.0.1',resolve));port=s.address().port;await new Promise(resolve=>s.close(resolve));}while(port<1024||forbidden.has(port));
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;
  for(const [key,folder] of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(out,folder);fs.mkdirSync(env[key],{recursive:true});}
  const profile=path.join(out,'profile'),args=[...(exe===require('electron')?['.']:[]),'--profile-root='+profile,'--remote-debugging-port='+port];
  const targets=()=>fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
  async function wait(fn,label,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(ended)throw Error('App exited: '+label);const result=await fn().catch(()=>null);if(result)return result;await delay(150);}throw Error('Timed out: '+label);}
  async function launch(){ended=false;child=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});launches.push({pid:child.pid,args,exe});fs.writeFileSync(path.join(out,'launches.json'),JSON.stringify(launches,null,2));exited=new Promise(resolve=>child.once('exit',code=>{ended=true;resolve(code);}));child.stdout.on('data',data=>log=(log+data).slice(-16000));child.stderr.on('data',data=>log=(log+data).slice(-16000));const target=await wait(async()=>(await targets()).find(t=>t.url.endsWith('platform.html')),'platform');page=await connect(target.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'ready');}
  async function terminate(){for(const client of clients.splice(0))client.close();if(!ended)child.kill();await Promise.race([exited,delay(5000)]);if(!ended)throw Error('Owned process did not terminate');}
  function findState(directory){for(const item of fs.readdirSync(directory,{withFileTypes:true})){if(item.isSymbolicLink())throw Error('Unexpected link in owned profile');const file=path.join(directory,item.name);if(item.isFile()&&item.name==='state.json')return file;if(item.isDirectory()&&!['session','logs','crashes','temp'].includes(item.name)){const found=findState(file);if(found)return found;}}}
  let report;
  try{
    await launch();const library=await page.js("window.platform.command('view')"),identity={characterId:library.items[0].characterId,version:library.items[0].version};
    const role=()=>page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);
    const toggle=async(enabled)=>{const v=await page.js("window.platform.settings('plugins')"),r=await page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id:'business.care',enabled,revision:v.revision})})`);if(r.error)throw Error(r.error);return r;};
    const save=async(section,patch)=>{const r=await role(),result=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section,patch})})`);if(result.error)throw Error(result.error);return result;};
    await save('behavior',{autoSleep:false,behaviorMode:'fixed',proactive:false,careMode:'standard'});
    await save('character',{character:{address:'养成隔离体验'}});
    async function start(){const r=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);if(!r.ok)throw Error(JSON.stringify(r));const target=await wait(async()=>(await targets()).find(t=>t.url.endsWith('pet.html')),'pet');pet=await connect(target.webSocketDebuggerUrl);return pet.js('window.desket.get()');}
    const initial=await start();check('ordinary role starts with independent care owner and standard mode',initial.careEnabled&&!!initial.careOwner&&initial.settings.careMode==='standard');
    await toggle(false);const off=await pet.js('window.desket.get()');check('ordinary disable keeps memory reminders and local interaction available',!off.careEnabled&&off.companion.memoryEnabled&&off.companion.remindersEnabled&&off.interactionEnabled);
    await wait(()=>pet.js('window.desket.get().then(s=>!s.interactionLocked)'),'idle action');
    const action=await pet.js("window.desket.action('feed')"),frozen=await pet.js('window.desket.get()');check('ordinary local action explicitly pauses its care effect',action.carePaused&&!action.applied&&frozen.hunger===off.hunger&&frozen.energy===off.energy&&frozen.cleanliness===off.cleanliness);
    await terminate();
    const file=findState(profile);if(!file)throw Error('Owned state not found');const resolved=fs.realpathSync(file);if(!resolved.startsWith(fs.realpathSync(out)+path.sep))throw Error('Synthetic fixture escaped owned output');
    function oldState(){const s=JSON.parse(fs.readFileSync(file,'utf8'));s.hunger=8;s.energy=5;s.cleanliness=3;s.lastUpdated=Date.now()-24*3600000;s.interactions={};fs.writeFileSync(file,JSON.stringify(s));}
    oldState();await launch();const disabled=await start();
    check('ordinary cold disabled load skips an entire simulated day of offline depletion',!disabled.careEnabled&&disabled.hunger===8&&disabled.energy===5&&disabled.cleanliness===3);
    check('ordinary restart preserves relationship preferences and original relationship premise',disabled.character.address==='养成隔离体验'&&!Object.hasOwn(disabled,'affection')&&!Object.hasOwn(disabled,'milestones'));
    await terminate();oldState();await launch();await toggle(true);const resumed=await start();
    check('offline reenable persists a resume boundary before role loading',resumed.careEnabled&&resumed.careOwner!==initial.careOwner&&Math.abs(resumed.hunger-8)<.1&&Math.abs(resumed.energy-5)<.1&&Math.abs(resumed.cleanliness-3)<.1);
    await wait(()=>pet.js('window.desket.get().then(s=>!s.interactionLocked)'),'resumed action');
    const fed=await pet.js("window.desket.action('feed')"),after=await pet.js('window.desket.get()');check('ordinary reenabled care grants one fresh feed reward',!fed.error&&!fed.carePaused&&after.hunger>27.8&&after.hunger<28.1);
    const status=await page.js(`window.platform.settings('care-preview',${JSON.stringify(identity)})`);check('ordinary care status exposes an active feed cooldown',status.enabled&&status.cooldowns.feed>0&&status.cooldowns.feed<=60000);
    check('ordinary care run makes no model requests and has no renderer errors',requests.length===0&&errors.length===0);
    report={ok:true,checks,rendererErrors:errors,modelRequests:requests.length,mode:exe===require('electron')?'ordinary-source':'ordinary-exe',shutdown:'owned processes terminated; not clean-exit evidence'};
  }catch(error){report={ok:false,checks,error:String(error.stack||error),rendererErrors:errors};}
  finally{await terminate().catch(error=>{report.ok=false;report.shutdownError=error.message;});server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.writeFileSync(path.join(out,'process.log'),log);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({...report,processAlive:!ended},null,2));}
  console.log(JSON.stringify(report));process.exitCode=report.ok?0:1;
})().catch(error=>{console.error(error);process.exitCode=1;});

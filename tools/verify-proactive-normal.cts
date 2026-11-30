// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
// Ordinary application, isolated synthetic profile and loopback model only.
// Seed a future opportunity while the owned process is stopped; use real timers.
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
  const profile=path.join(out,'profile'),args=['--profile-root='+profile,'--remote-debugging-port='+port];
  const targets=()=>fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json());
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
  async function wait(fn,label,timeout=20000){const end=Date.now()+timeout;while(Date.now()<end){if(ended)throw Error('App exited: '+label);const result=await fn().catch(()=>null);if(result)return result;await delay(150);}throw Error('Timed out: '+label);}
  async function launch(){ended=false;child=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});launches.push({pid:child.pid,args,exe});fs.writeFileSync(path.join(out,'launches.json'),JSON.stringify(launches,null,2));exited=new Promise(resolve=>child.once('exit',code=>{ended=true;resolve(code);}));child.stdout.on('data',data=>log=(log+data).slice(-16000));child.stderr.on('data',data=>log=(log+data).slice(-16000));const target=await wait(async()=>(await targets()).find(t=>t.url.endsWith('platform.html')),'platform');page=await connect(target.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'ready');}
  async function terminate(){for(const client of clients.splice(0))client.close();if(!ended)child.kill();await Promise.race([exited,delay(5000)]);if(!ended)throw Error('Owned process did not terminate');}
  function findCompanion(directory){for(const item of fs.readdirSync(directory,{withFileTypes:true})){if(item.isSymbolicLink())throw Error('Unexpected link in owned profile');const file=path.join(directory,item.name);if(item.isFile()&&item.name==='companion.json')return file;if(item.isDirectory()&&!['session','logs','crashes','temp'].includes(item.name)){const found=findCompanion(file);if(found)return found;}}}
  let report;
  try{
    await launch();const library=await page.js("window.platform.command('view')"),identity={characterId:library.items[0].characterId,version:library.items[0].version};
    const role=()=>page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);
    const save=async(section,patch)=>{const r=await role();const result=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section,patch})})`);if(result.error)throw Error(result.error);return result;};
    await save('behavior',{autoSleep:false,behaviorMode:'fixed',proactive:false});let core=await page.js("window.platform.settings('platform')");
    core=await page.js(`window.platform.settings('connection-save',${JSON.stringify({revision:core.revision,connection:{name:'普通主动关心隔离接口',type:'chat',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',key:''}})})`);if(core.error)throw Error(core.error);
    const first=await role(),models=structuredClone(first.meta.models);models.chat={...models.chat,enabled:true,connectionId:core.connections.at(-1).id,model:'mock-text',maxOutputTokens:17};await save('models',{models,qq:first.meta.qq});
    const hour=(new Date().getUTCHours()+8)%24;await save('proactive',{proactive:{...first.meta.proactive,enabled:true,channel:'desktop',minHours:0.5,maxHours:0.5,quietStart:(hour+2)%24,quietEnd:(hour+3)%24,maxOutputTokens:100001}});
    const started=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);check('ordinary EXE starts with explicit editable proactive settings',started.ok===true&&(await role()).meta.proactive.maxOutputTokens===100001);await terminate();
    const companion=findCompanion(profile);assert.ok(companion);assert.ok(path.resolve(companion).startsWith(path.resolve(profile)+path.sep));
    const data=JSON.parse(fs.readFileSync(companion,'utf8'));data.proactive.next=Date.now()+45000;data.proactive.lastChat=0;data.proactive.attempts=0;data.proactive.day='';fs.writeFileSync(companion,JSON.stringify(data,null,2));
    await launch();const second=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);check('ordinary process restarts the same isolated role',second.ok===true);
    const petTarget=await wait(async()=>(await targets()).find(t=>t.url.endsWith('pet.html')),'pet');pet=await connect(petTarget.webSocketDebuggerUrl);
    const delivered=await wait(()=>pet.js("window.desket.get().then(s=>s.companion?.proactiveStatus?.task?.status==='done'&&s)"),'real scheduled proactive receipt',90000);
    check('real periodic scheduler generates once with user token limit independent of chat',requests.length===1&&requests[0].max_tokens===100001);
    check('ordinary desktop presents proactive speech and acknowledges it',delivered.lastSpeech?.source==='proactive'&&delivered.companion.proactiveStatus.unanswered===1);
    const speechTarget=await wait(async()=>(await targets()).find(t=>t.url.endsWith('speech.html')),'speech'),speech=await connect(speechTarget.webSocketDebuggerUrl),image=await speech.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,'ordinary-proactive-speech.png'),Buffer.from(image.data,'base64'));
    const plugins=await page.js("window.platform.settings('plugins')"),off=await page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id:'business.proactive',enabled:false,revision:plugins.revision})})`);check('ordinary proactive stops while role and independent memory reminders continue',!off.error&&await pet.js("window.desket.get().then(s=>!s.companion.proactiveEnabled&&s.companion.memoryEnabled&&s.companion.remindersEnabled)"));
    const latest=await page.js("window.platform.settings('plugins')");await page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id:'business.proactive',enabled:true,revision:latest.revision})})`);await terminate();
    await launch();await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);const lastPet=await wait(async()=>(await targets()).find(t=>t.url.endsWith('pet.html')),'restored pet');pet=await connect(lastPet.webSocketDebuggerUrl);
    const restored=await pet.js('window.desket.get()');check('ordinary restart preserves unanswered count and never immediately resends old delivered work',restored.companion.proactiveStatus.unanswered===1&&restored.companion.proactiveStatus.task.status==='done'&&requests.length===1);
    check('ordinary restart preserves independently editable output limit',(await role()).meta.proactive.maxOutputTokens===100001&&(await role()).meta.models.chat.maxOutputTokens===17);
    check('ordinary proactive run has no renderer errors',errors.length===0);report={ok:true,checks,rendererErrors:errors,modelRequests:requests.length,outputLimit:requests[0]?.max_tokens,mode:'ordinary-exe',shutdown:'owned processes terminated; not clean-exit evidence'};
  }catch(error){report={ok:false,checks,error:String(error.stack||error),rendererErrors:errors};}
  finally{await terminate().catch(error=>{report.ok=false;report.shutdownError=error.message;});server.closeAllConnections();await new Promise(resolve=>server.close(resolve));fs.writeFileSync(path.join(out,'process.log'),log);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({...report,processAlive:!ended},null,2));}
  console.log(JSON.stringify(report));process.exitCode=report.ok?0:1;
})().catch(error=>{console.error(error);process.exitCode=1;});

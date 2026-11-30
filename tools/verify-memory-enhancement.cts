// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions, unicorn/no-useless-spread */
// Ordinary Electron, owned profile only. Diagnostic JS exercises production IPC;
// this is not native input or user desktop/fullscreen acceptance.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]),exe=process.argv[3]?path.resolve(process.argv[3]):require('electron');
if(fs.existsSync(out))throw Error('Choose a fresh output directory');fs.mkdirSync(out,{recursive:true});
const delay=ms=>new Promise(r=>setTimeout(r,ms)),checks=[],errors=[],clients=new Set(),launches=[];
let child,ended=true,exited,main,page,panel,identity,renderPort,log='';
const check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
async function port(){const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const n=server.address().port;await new Promise(r=>server.close(r));return n;}
async function wait(fn,label){for(let n=0;n<200;n++){if(ended)throw Error('Owned process exited: '+label);try{const value=await fn();if(value)return value;}catch(error){if(error.message.startsWith('Owned process'))throw error;}await delay(80);}throw Error('Timeout: '+label);}
async function connect(url){const ws=new WebSocket(url),pending=new Map();let id=0;await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}};
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Owned target closed'));}pending.clear();};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id,timer=setTimeout(()=>{pending.delete(n);reject(Error('CDP timeout: '+method));},20000);pending.set(n,{resolve,reject,timer});ws.send(JSON.stringify({id:n,method,params}));});
  await send('Runtime.enable');const c={send,async js(expression){const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description||r.exceptionDetails.text);return r.result.value;},close(){ws.close();clients.delete(c);}};clients.add(c);return c;
}
const view=()=>panel.js("window.desket.companion('view')");
async function command(name,input={}){const v=await view();return panel.js(`window.desket.companion(${JSON.stringify(name)},${JSON.stringify({memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,revision:v.revision,...input})})`);}
async function toggle(id,enabled){const v=await page.js("window.platform.settings('plugins')");return page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id,enabled,revision:v.revision})})`);}
async function screenshot(name,client=panel){const r=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));}
const invoke=expression=>main.js(expression),targets=()=>fetch('http://127.0.0.1:'+renderPort+'/json/list').then(r=>r.json());
async function launch(){
  renderPort=await port();const inspectPort=await port(),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;
  const args=[...(exe===require('electron')?['.']:[]),'--profile-root='+path.join(out,'profile'),'--inspect=127.0.0.1:'+inspectPort,'--remote-debugging-port='+renderPort];
  child=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});ended=false;
  const record={pid:child.pid,args};launches.push(record);exited=new Promise(resolve=>child.once('exit',(code,signal)=>{ended=true;record.code=code;record.signal=signal;resolve();}));
  child.stdout.on('data',b=>log=(log+b).slice(-24000));child.stderr.on('data',b=>log=(log+b).slice(-24000));
  const t=await wait(async()=>(await targets()).find(t=>t.url.endsWith('/platform.html')),'platform');page=await connect(t.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'platform ready');
  const mt=await fetch('http://127.0.0.1:'+inspectPort+'/json/list').then(r=>r.json());main=await connect(mt[0].webSocketDebuggerUrl);
  await invoke(`(()=>{const e=process.mainModule.require('electron'),path=process.mainModule.require('node:path'),fs=process.mainModule.require('node:fs');const Store=process.mainModule.require(path.join(e.app.getAppPath(),'dist/runtime/companion-store.cjs')).Store;
    const original=Store.prototype.explain,write=fs.writeFileSync;global.__memoryTest={hold:false,held:false,release:null,fallback:false,failSave:false};const t=global.__memoryTest;
    Store.prototype.explain=function(query){if(t.fallback)this.searchIndex.healthy=false;const result=original.call(this,query);if(t.hold){t.held=true;return new Promise(r=>t.release=()=>r(result));}return result;};
    fs.writeFileSync=function(file,...args){if(t.failSave&&String(file).endsWith('companion.json.tmp'))throw Error('Owned simulated disk failure');return write.call(this,file,...args);};return true;})()`);
  const state=await page.js("window.platform.command('view')");identity={characterId:state.items[0].characterId,version:state.items[0].version};
  const r=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);assert.ok(r.ok,JSON.stringify(r));
  await page.js(`window.platform.settings('open-content',${JSON.stringify({...identity,tab:'memory'})})`);
  const p=await wait(async()=>(await targets()).find(t=>t.url.includes('/panel.html')),'panel');panel=await connect(p.webSocketDebuggerUrl);await wait(()=>panel.js('window.__panelReady===true&&window.__companionReady===true'),'panel ready');
  await panel.js("document.querySelector('[data-tab=memory]').click();document.getElementById('memory-options').open=true");
}
async function stop(){await invoke("setImmediate(()=>process.mainModule.require('electron').app.quit());true");for(const c of [...clients])c.close();await Promise.race([exited,delay(8000)]);assert.ok(ended,'normal process exit');assert.equal(launches.at(-1).code,0);await delay(300);}
function locate(directory,name){for(const entry of fs.readdirSync(directory,{withFileTypes:true})){assert.ok(!entry.isSymbolicLink());const file=path.join(directory,entry.name);if(entry.isFile()&&entry.name===name)return file;if(entry.isDirectory()){const found=locate(file,name);if(found)return found;}}}
(async()=>{let report;try{
  await launch();check('ordinary process has explicit owned profile and no smoke flag',launches[0].args.some(a=>a.startsWith('--profile-root='))&&!launches[0].args.includes('--smoke-test'));
  const evidence=await require('./verify-memory-preview.cts')({panel,wait,check,toggle,screenshot});
  const file=locate(path.join(out,'profile'),'companion.json'),bytes=fs.readFileSync(file),initial=await view();
  const preview=await command('memory:preview',{query:'温水'});check('ordinary preview and source IDs survive IPC without file writes',preview.items.some(m=>m.id===evidence.id)&&fs.readFileSync(file).equals(bytes));
  check('preview leaves model request usage unchanged',JSON.stringify((await view()).usage)===JSON.stringify(initial.usage));
  check('preview rejects stale revision and cross-context requests',!!(await command('memory:preview',{query:'温水',revision:-1})).error&&!!(await command('memory:preview',{query:'温水',memoryContext:'another-role'})).error);
  await invoke('global.__memoryTest.fallback=true;true');const fallback=await command('memory:preview',{query:'温水'});check('real ordinary fallback is reported and keeps the selected original',fallback.fallback==='index-unavailable'&&fallback.items.some(m=>m.id===evidence.id));await invoke('global.__memoryTest.fallback=false;true');
  await invoke('global.__memoryTest.hold=true;true');
  await panel.js("window.__lateMemory=null;window.desket.companion('view').then(v=>window.desket.companion('memory:preview',{query:'温水',memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,revision:v.revision})).then(r=>window.__lateMemory=r);true");
  await wait(()=>invoke('global.__memoryTest.held'),'held preview');await command('memory:save',{id:evidence.id,text:'用户喜欢热茶'});
  await invoke('global.__memoryTest.hold=false;global.__memoryTest.release();true');await wait(()=>panel.js('!!window.__lateMemory'),'late rejection');check('late IPC result after an edit is rejected',!!(await panel.js('window.__lateMemory')).error);
  const beforeFailure=fs.readFileSync(file);await invoke('global.__memoryTest.failSave=true;true');check('failed edit surfaces an error',!!(await command('memory:save',{id:evidence.id,text:'不应保存的内容'})).error);await invoke('global.__memoryTest.failSave=false;true');check('failed edit preserves bytes and prior production recall',fs.readFileSync(file).equals(beforeFailure)&&(await command('memory:preview',{query:'热茶'})).items.some(m=>m.id===evidence.id&&m.text==='用户喜欢热茶'));
  for(let i=0;i<8;i++)await command('memory:save',{text:'合成限额记录 '+i+'。'.repeat(200)});
  const limited=await command('memory:preview',{query:'合成限额记录'});check('ordinary recall enforces six records and 1200 characters with truncation explanation',limited.items.length<=6&&limited.characters<=1200&&limited.omitted.characters+limited.omitted.count>0);
  for(const item of (await view()).memoryItems.filter(m=>m.text.startsWith('合成限额记录 ')))await command('memory:save',{id:item.id,pinned:false});
  const old=await view();await stop();check('first ordinary process saves and exits with code zero',true);
  await launch();const restored=await view();check('fresh process creates a different preview context and owner',restored.memoryContext!==old.memoryContext&&restored.memoryOwner!==old.memoryOwner);
  check('real process restart preserves edited records forgotten IDs and original storage version',restored.memoryItems.some(m=>m.id===evidence.id&&m.text==='用户喜欢热茶')&&!restored.memoryItems.some(m=>m.id===evidence.forgottenId)&&JSON.parse(fs.readFileSync(file,'utf8')).version===1);
  check('previous runtime preview cannot cross a real process restart',!!(await command('memory:preview',{query:'热茶',memoryOwner:old.memoryOwner,memoryContext:old.memoryContext,revision:old.revision})).error);
  const final=await command('memory:preview',{query:'热茶'});check('restarted provider can preview saved content',!final.error&&final.items.some(m=>m.id===evidence.id));
  await stop();check('second ordinary process exits with code zero',true);check('renderer exceptions remain zero',errors.length===0);
  report={ok:true,checks,rendererErrors:errors,launches,profileRoot:path.join(out,'profile'),dataVersion:1,queryHistoryPersisted:false};
}catch(error){report={ok:false,checks,error:error.stack,rendererErrors:errors,launches};}
finally{for(const c of [...clients])c.close();if(!ended){child.kill();await Promise.race([exited,delay(5000)]);}fs.writeFileSync(path.join(out,'process.log'),log);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({...report,processAlive:!ended},null,2));}
console.log(JSON.stringify(report));process.exitCode=report.ok?0:1;
})().catch(error=>{console.error(error);process.exitCode=1;});

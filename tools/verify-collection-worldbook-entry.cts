// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
// Exercise the final root CMD, including its nested candidate launcher.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.join(root,process.argv[2]||'qa/collection-worldbook-entry-20261114-02'),entry=path.resolve(root,process.argv[3]||'../启动集合世界书正式候选.cmd'),expected=Number(process.argv[4]||8);
fs.mkdirSync(out);const profile=path.join(out,'profile');let child,exit,client,log='',pid;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function wait(fn,label){for(let n=0;n<180;n++){try{const v=await fn();if(v)return v;}catch{}if(exit)throw Error('Entry exited before '+label);await delay(100);}throw Error('Timed out: '+label);}
async function run(){
 const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));
 const command='""'+entry+'" --inspect=127.0.0.1:'+port+'"';
 child=spawn(process.env.ComSpec,['/d','/s','/c',command],{cwd:root,env:{...process.env,BUNJI_CANDIDATE_QA_PROFILE:profile},windowsVerbatimArguments:true,windowsHide:true,stdio:['ignore','pipe','pipe']});
 child.once('exit',(code,signal)=>{exit={code,signal,pid:child.pid};});for(const stream of [child.stdout,child.stderr])stream.on('data',b=>log+=b);
 const target=await wait(()=>fetch('http://127.0.0.1:'+port+'/json/list').then(r=>r.json()),'inspector');
 const ws=new WebSocket(target[0].webSocketDebuggerUrl),pending=new Map();let serial=0;await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
 ws.onmessage=e=>{const m=JSON.parse(e.data),p=pending.get(m.id);if(!p)return;pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);};
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('Inspector timeout'));},10000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
 let evaluation=0;client={close:()=>ws.close(),js:expression=>require('./m3-cdp-evaluate.cts')(send,expression,'entry:'+ ++evaluation)};
 pid=await client.js('process.pid');
 await client.js(`(()=>{global.__entryErrors=[];process.getBuiltinModule('module').createRequire(process.execPath)('electron').dialog.showErrorBox=(title,message)=>global.__entryErrors.push(title+': '+message);return true;})()`);
 pid=await client.js('process.pid');
 const E="process.mainModule.require('electron')",platform=`${E}.BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/platform.html'))`;
 await wait(()=>client.js(`(async()=>{const w=${platform};return w&&!w.webContents.isLoadingMainFrame()&&await w.webContents.executeJavaScript('window.__platformReady===true')})()`),'real platform bridge');
 const data=await client.js(`${E}.app.getPath('userData')`);assert.ok(data.startsWith(profile+path.sep));
 const executable=await client.js('process.execPath');
 const packaged=await client.js(`${E}.app.isPackaged`);assert.equal(packaged,true);
 const view=await client.js(`(async()=>{const w=${platform};return w.webContents.executeJavaScript("window.platform.command('view')")})()`);assert.ok(Array.isArray(view.items),'real library view');
 const selection=view.items[0];const shared=await client.js(`(async()=>{const w=${platform};return w.webContents.executeJavaScript(${JSON.stringify('window.platform.settings(\'role\','+JSON.stringify({characterId:selection.characterId,version:selection.version})+')')})})()`);assert.equal(shared.collectionWorldbook.rows.length,expected);assert.equal(shared.collectionWorldbook.workspace.enabled,true);
 const startupErrors=await client.js('global.__entryErrors');assert.deepEqual(startupErrors,[]);
 await client.js(`setTimeout(()=>${E}.app.quit(),100);true`);client.close();client=null;
 for(let n=0;n<100&&!exit;n++)await delay(100);assert.equal(exit?.code,0);
 assert.equal(fs.existsSync(path.resolve(path.dirname(executable),'../local-profile')),false);
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:true,entry,packaged,platformReady:true,libraryReady:true,sharedEntries:shared.collectionWorldbook.rows.length,startupErrors,isolatedProfile:data,appPid:pid,exit,deliveredCandidateHasNoProfile:true},null,2));
}
run().catch(async error=>{let startupErrors;try{startupErrors=await client?.js('global.__entryErrors');}catch{}fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:false,error:error.stack,exit,appPid:pid,startupErrors},null,2));console.error(error.message);try{await client?.js("process.getBuiltinModule('module').createRequire(process.execPath)('electron').app.quit();true");}catch{}if(pid&&!exit)try{process.kill(pid);}catch{}if(child&&!exit)child.kill();process.exitCode=1;}).finally(()=>{client?.close();fs.writeFileSync(path.join(out,'startup.log'),log);});

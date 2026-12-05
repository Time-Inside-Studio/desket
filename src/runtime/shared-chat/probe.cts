'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(test,label){for(let attempt=0;attempt<150;attempt++){if(await test())return;await delay(100);}throw Error('等待超时：'+label);}
async function run(deps){
 const {app,host,multiChat,library,root,QA}=deps;
 try{
  assert.ok(process.argv.includes('--smoke-test')&&process.argv.includes('--multi-chat-probe'));
  assert.equal(path.resolve(root),path.join(path.resolve(QA),'smoke-data'));
  await app.whenReady();await deps.plugins.ready;
  const fixtures=process.argv.includes('--scenario-catalog-probe')&&process.env.BUNJI_SCENARIO_PROBE_FIXTURES || path.join(QA,'fixtures');
  if(!process.argv.includes('--verify-live-resume'))for(const entry of fs.readdirSync(fixtures,{withFileTypes:true})){
   if(!entry.isDirectory()||entry.name==='fourth')continue;
   const inspected=await library.preview(path.join(fixtures,entry.name));await library.install(inspected.token);
  }
  const checks=[],check=(name,value)=>{assert.ok(value,name);checks.push(name);console.log('PASS '+name);};
  await until(()=>host.window(),'platform window');
  const window=host.window(),js=source=>window.webContents.executeJavaScript(source,true),{BrowserWindow}=require('desket-host');
  await until(()=>js("!!document.querySelector('#multi-chat:enabled')"),'platform ready');
  const visible=()=>js("!document.querySelector('#page-runtime').hidden&&!!document.querySelector('#inline-chat')"),count=BrowserWindow.getAllWindows().length;
  check('chat is not expanded by default',!await visible());
  await js("void document.querySelector('#multi-chat').click()");
  await until(visible,'header chat action');
  check('header action opens inline chat without another window',BrowserWindow.getAllWindows().length===count);
  await js("void document.querySelector('#inline-chat button').click()");
  await until(async()=>!await visible(),'close chat panel');
  await host.openMultiChat();await until(visible,'native menu route');
  check('native menu route reuses the platform window',BrowserWindow.getAllWindows().length===count);
  check('platform chat bridge rejects retired commands',await js("window.platform.chat('show-platform').then(result=>!!result.error)"));
  fs.writeFileSync(path.join(QA,'integration-report.json'),JSON.stringify({pass:true,packaged:app.isPackaged,checks},null,2));
  const service=multiChat.service,realNow=service.now,realIdle=service.idle;let offset=0,idle=null;
  service.now=()=>realNow()+offset;service.idle=()=>idle??realIdle();
  await require('./probe-scenarios.cjs').run({...deps,...multiChat,window,errors:host.rendererErrors(),controller:host.controller,setClock:value=>{offset=value;},setIdle:value=>{idle=value;}});
 }catch(error){
  fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'integration-report.json'),JSON.stringify({pass:false,error:error.stack},null,2));console.error(error.stack);app.exit(1);
 }
}
module.exports={run};

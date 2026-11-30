// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions */
// Real source/EXE DOM + IPC verification with owned windows and external source
// fixtures. No real profile, remote provider, or QQ connection is touched.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||''),exe=process.argv[3]?path.resolve(process.argv[3]):require('electron');
assert.ok(out.startsWith(path.join(root,'qa')+path.sep)&&!fs.existsSync(out),'Choose a fresh QA folder');fs.mkdirSync(out,{recursive:true});
const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'pet-external-package-author-')),checks=[],errors=[],sessions=[],delay=ms=>new Promise(r=>setTimeout(r,ms));let child,exit=null,ended=false,log='',main,page,debug;
const check=(name,condition)=>{assert.ok(condition,name);checks.push(name);fs.writeFileSync(path.join(out,'checks.json'),JSON.stringify(checks,null,2));};
async function port(){const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const value=server.address().port;await new Promise(r=>server.close(r));return value;}
async function wait(fn,label){let last;for(let n=0;n<300;n++){if(ended)throw Error('App exited before '+label);try{const r=await fn();if(r)return r;}catch(e){last=e.message;}await delay(80);}throw Error('Timed out: '+label+' '+(last||''));}
async function connect(url){const ws=new WebSocket(url),pending=new Map();let serial=0;await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);const p=pending.get(m.id);if(p){pending.delete(m.id);clearTimeout(p.timer);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}};ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Owned diagnostic target closed'));}pending.clear();};
 const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('Diagnostic timeout'));},60000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
 const session={send,js:expression=>require('./m3-cdp-evaluate.cts')(send,expression,crypto.randomUUID()),close:()=>ws.close()};sessions.push(session);await send('Runtime.enable');return session;
}
const call=(command,input={})=>page.js(`window.platform.packages(${JSON.stringify(command)},${JSON.stringify(input)})`).then(r=>{if(r?.error)throw Error(r.error);return r;});
async function click(text){await page.js(`(()=>{const b=[...document.querySelectorAll('#package-manager button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b||b.disabled)throw Error('Unavailable button: '+${JSON.stringify(text)});b.click();return true;})()`);await delay(120);}
async function dialog(kind,file){await main.js(`global.__packageDialogs.${kind}.push(${JSON.stringify(Array.isArray(file)?file:[file])});true`);}
async function screenshot(name){await page.js('document.fonts.ready.then(()=>true)');const r=await page.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));}
async function fixtures(){
 const image=path.join(fixture,'image.png');fs.copyFileSync(path.join(root,'assets/icon.png'),image);const role=path.join(fixture,'role');require('./create-character-pack.cts').createStaticPack({root:role,image,characterId:'qa.companion',name:'资源测试伙伴'});
 const media=path.join(fixture,'media');fs.mkdirSync(media);fs.copyFileSync(image,path.join(media,'background.png'));
 const m={packageType:'asset-extension',packageId:'qa.media',publisherId:'qa.author',version:'1.0.0',name:'外部制包背景',license:'MIT',host:'*',dependencies:[{packageType:'character',packageId:'qa.companion',range:'1.0.0',optional:false}],contentKind:'media',target:{characterId:'qa.companion'}};
 const project=path.join(fixture,'project.json');fs.writeFileSync(project,JSON.stringify({format:'pet-package-manager-project',version:1,source:'media',manifest:m}));
 const pair=crypto.generateKeyPairSync('ed25519'),pub=path.join(fixture,'publisher.json');fs.writeFileSync(pub,JSON.stringify({keyId:'example.author.key',publisherId:'example.author',publicKey:pair.publicKey.export({format:'pem',type:'spki'})}));
 const plugins=[];for(const kind of ['counter','summary']){
  const example=path.join(root,'docs/package-examples',kind),source=path.join(fixture,kind);fs.mkdirSync(source);fs.copyFileSync(path.join(example,'payload/main.js'),path.join(source,'main.js'));const manifest=JSON.parse(fs.readFileSync(path.join(example,'manifest.json'))),id=manifest.packageId;
  const signing={keyId:'example.author.key',privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})},archive=path.join(fixture,id+'.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source,manifest,output:archive,signing});
  const plugin={id,archive,permissions:manifest.permissions.map(p=>p.id),upgrades:[]};
  if(kind==='counter')for(const version of ['1.1.0','1.2.0']){const upgraded=path.join(fixture,kind+'-'+version);fs.mkdirSync(upgraded);const code=version==='1.1.0'?fs.readFileSync(path.join(source,'main.js'),'utf8').replace('+ 1','+ 2'):'export function start(){throw Error("owned failed upgrade");}';fs.writeFileSync(path.join(upgraded,'main.js'),code);const output=path.join(fixture,id+'-'+version+'.petpkg');await require('../dist/runtime/platform/package-author.cjs').pack({source:upgraded,manifest:{...manifest,version},output,signing});plugin.upgrades.push({version,archive:output});}
  plugins.push(plugin);
 }
 return {role,project,pub,plugins,signing:{keyId:'example.author.key',privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})}};
}
async function run(){const f=await fixtures(),inspect=await port();debug=await port();const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;
 if(process.argv.includes('--role-media-ipc-probe'))await require('./verify-package-role-media-ipc.cts').prepare({fixture:f,out});
 for(const [key,folder]of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(out,folder);fs.mkdirSync(env[key],{recursive:true});}
 child=spawn(exe,[...(process.argv[3]?[]:['.']),'--profile-root='+path.join(out,'profile'),'--smoke-test','--platform-settings-probe','--platform-empty','--qa-dir='+out,'--remote-debugging-port='+debug,'--inspect=127.0.0.1:'+inspect],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});fs.writeFileSync(path.join(out,'owned-pid.json'),JSON.stringify({pid:child.pid,exe}));child.once('exit',(code,signal)=>{ended=true;exit={code,signal};});for(const stream of [child.stdout,child.stderr])stream.on('data',b=>log+=b);
 const diagnostic=await wait(async()=>(await(await fetch('http://127.0.0.1:'+inspect+'/json/list')).json())[0],'main inspector');main=await connect(diagnostic.webSocketDebuggerUrl);await wait(()=>main.js('!!process.mainModule'),'main module');
 await main.js(`(()=>{global.__packageDialogs={open:[],save:[]};const e=process.mainModule.require('electron');e.dialog.showOpenDialog=async()=>{const paths=global.__packageDialogs.open.shift();if(!paths)throw Error('No owned dialog fixture');return {canceled:false,filePaths:paths};};e.dialog.showSaveDialog=async()=>{const paths=global.__packageDialogs.save.shift();if(!paths)throw Error('No owned save fixture');return {canceled:false,filePath:paths[0]};};return true;})()`);
 const target=await wait(async()=>(await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json()).find(t=>t.url.endsWith('platform.html')),'management renderer');page=await connect(target.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'ready');await page.js('document.querySelector("[data-page=packages]").click();true');await wait(()=>page.js('!!document.querySelector("#package-manager")'),'package page');
 if(process.argv.includes('--owner-read-trace'))await main.js(`(()=>{const cache=Object.values(process.mainModule.require('node:module')._cache),m=cache.find(x=>x.filename.replace(/\\\\/g,'/').endsWith('/platform/update-files.cjs')),f=m.exports,original=f.openRead,stat=f.fs.lstatSync;let depth=0;global.__readTrace=[];global.__statTrace=[];f.fs.lstatSync=function(file){depth++;try{const s=stat.apply(this,arguments);global.__statTrace.push({file:String(file),depth,directory:s.isDirectory(),regular:s.isFile(),link:s.isSymbolicLink(),nlink:s.nlink});if(global.__statTrace.length>100)global.__statTrace.shift();return s;}finally{depth--;}};f.openRead=function(file){try{return original.apply(this,arguments);}catch(e){global.__readTrace.push({file,stack:e.stack,stats:[...global.__statTrace]});throw e;}};return true;})()`);
 check('host package page is available in an empty role library',true);const preview=await call('preview',{paths:[f.plugins[0].archive]}).catch(e=>({error:e.message}));check('unknown publisher cannot self-authorize',!!preview.error);
 await dialog('open',f.role);await click('导入旧资源文件夹');await wait(()=>page.js('!!document.querySelector("#packages-install")'),'role preview');await page.js('document.querySelector("#packages-install").click();true');await wait(async()=>(await call('view')).records.length===1,'role committed');check('old role directory installs through common confirmation',true);
 await click('制作包');await dialog('open',f.project);await click('打开制包工程');await click('检查工程');await wait(()=>page.js('!document.querySelector("#package-author-pack").disabled'),'author check');const archive=path.join(fixture,'gui-media.petpkg');await dialog('save',archive);await click('生成包');await wait(()=>Promise.resolve(fs.existsSync(archive)),'GUI archive');check('desktop author works with an external source project',true);
 await call('install',{token:(await call('preview',{paths:[archive]})).token});let view=await call('view'),media=view.records.find(r=>r.manifest.packageId==='qa.media');await call('activate',{hash:media.contentHash,generation:view.generation});check('managed role media activation is reflected in actual content provider',(await page.js('window.platform.settings("assets")')).items.some(r=>r.managed));
 const delivery=path.join(fixture,'delivery');fs.mkdirSync(delivery);await dialog('open',archive);await dialog('open',delivery);const sent=await call('deliver');await dialog('open',delivery);const received=await call('delivery-scan'),plan=await call('delivery-preview',{token:received.token,id:sent.id});await call('install',{token:plan.token});const replay=await call('delivery-preview',{token:received.token,id:sent.id});check('local delivery has receiver-owned idempotent receipt',replay.received===true&&(await call('install',{token:replay.token})).duplicate===true);
 await click('发布者与授权');await dialog('open',f.pub);await click('导入公钥并预览指纹');await wait(()=>page.js('!!document.querySelector(".package-fingerprint")'),'publisher dialog');check('publisher trust requires an explicit fingerprint preview',await page.js('document.querySelector(".package-fingerprint").textContent.length===64'));await page.js('[...document.querySelectorAll("[role=dialog] button")].find(b=>b.textContent==="确认信任").click();true');await wait(async()=>(await call('view')).plugin.publishers.length===1,'publisher trust');
 await call('install',{token:(await call('preview',{paths:f.plugins.map(p=>p.archive)})).token});await click('已安装');
 for(const plugin of f.plugins){let view=await call('view'),r=view.records.find(r=>r.manifest.packageId===plugin.id);const denied=await page.js(`window.platform.packages('activate',{hash:${JSON.stringify(r.contentHash)},generation:${view.generation}})`);check(plugin.id+' waits for permission before running',denied.code==='pkg-permission-required');
  await page.js(`(()=>{const card=document.querySelector('[data-package-id="${plugin.id}"]');[...card.querySelectorAll('button')].find(b=>b.textContent==='审核权限').click();return true;})()`);await wait(()=>page.js('!!document.querySelector(".package-permission")'),'permission choices');await page.js('document.querySelectorAll(".package-permission input").forEach(e=>e.click());true');if(plugin.id.endsWith('summary')){await wait(()=>page.js('!!document.querySelector("[role=dialog] fieldset")'),'scope selection');await page.js('document.querySelector("[role=dialog] fieldset input").click();true');}
  await page.js('[...document.querySelectorAll("[role=dialog] button")].find(b=>b.textContent==="保存所选授权").click();true');await wait(async()=>(await call('view')).plugin.grants.some(g=>g.contentHash===r.contentHash),'permission stored');view=await call('view');await call('activate',{hash:r.contentHash,generation:view.generation});
  const result=await call('plugin-command',{hash:r.contentHash,command:plugin.id+(plugin.id.endsWith('counter')?'.next':'.read')});check(plugin.id+' runs in actual packaged sandbox',plugin.id.endsWith('counter')?result.count===1:result.runningCount===0&&result.hostVersion==='0.3.0-preview.8');
 }
 await screenshot('packages-installed');check('two independently authored plugins run concurrently',(await call('view')).plugin.runtime.filter(r=>r.running).length===2);
 const counter=f.plugins.find(p=>p.id.endsWith('counter')),record=async version=>(await call('view')).records.find(r=>r.manifest.packageId===counter.id&&r.manifest.version===version),commandFor=hash=>call('plugin-command',{hash,command:'example.counter.next'});
 let upgraded;
 for(const variant of counter.upgrades){await call('install',{token:(await call('preview',{paths:[variant.archive]})).token});const r=await record(variant.version);let v=await call('view');
  const denied=await page.js(`window.platform.packages('activate',{hash:${JSON.stringify(r.contentHash)},generation:${v.generation}})`);check('counter '+variant.version+' requires fresh content-bound permission',denied.code==='pkg-permission-required');await call('grant',{hash:r.contentHash,permissions:counter.permissions,targets:[]});v=await call('view');
  if(variant.version==='1.1.0'){await call('activate',{hash:r.contentHash,generation:v.generation});upgraded=r;check('public SDK counter upgrades with its committed private data',(await commandFor(r.contentHash)).count===3);}
  else{const failure=await page.js(`window.platform.packages('activate',{hash:${JSON.stringify(r.contentHash)},generation:${v.generation}})`);check('failed public plugin upgrade leaves the old runtime and committed data usable',!!failure.error&&(await commandFor(upgraded.contentHash)).count===5&&(await call('view')).plugin.runtime.some(p=>p.contentHash===upgraded.contentHash&&p.running));}
 }
 let original=await record('1.0.0'),v=await call('view');await call('activate',{hash:original.contentHash,generation:v.generation});check('compatible public plugin rollback reads newer committed data',(await commandFor(original.contentHash)).count===6);
 v=await call('view');await call('deactivate',{hash:original.contentHash,generation:v.generation});v=await call('view');await call('uninstall',{hash:original.contentHash,generation:v.generation});check('public plugin uninstall removes registration and its process',(await call('view')).plugin.runtime.every(p=>p.packageId!==counter.id)&&!(await call('view')).records.some(r=>r.contentHash===original.contentHash));
 await call('install',{token:(await call('preview',{paths:[counter.archive]})).token});original=await record('1.0.0');await call('grant',{hash:original.contentHash,permissions:counter.permissions,targets:[]});v=await call('view');await call('activate',{hash:original.contentHash,generation:v.generation});check('public plugin reinstall retains private data after explicit local permission review',(await commandFor(original.contentHash)).count===7);

 if(process.argv.includes('--plugin-owner-probe'))await require('./verify-package-plugin-owner.cts')({fixture:f,call,check,page,dialog});
 if(process.argv.includes('--plugin-owner-recovery-probe'))await require('./verify-package-plugin-owner-recovery.cts')({fixture:f,call,check,page,dialog,main,wait});

 await require('./verify-package-stop-hook.cts')({fixture:f,call,check});
 if(process.argv.includes('--role-media-ipc-probe'))await require('./verify-package-role-media-ipc.cts').verify({fixture:f,call,check});
 if(process.argv.includes('--import-identity-probe'))await require('./verify-package-import-identity.cts')({fixture:f,main,check,out});
 if(process.argv.includes('--story-checkpoint-write-probe'))await require('./verify-story-checkpoint-write.cts')({fixture:f,main,check,out});
 if(process.argv.includes('--story-completion-invariant-probe'))await require('./verify-story-completion-invariant.cts')({fixture:f,main,check,out});
 if(process.argv.includes('--story-lock-consistency-probe'))await require('./verify-story-lock-consistency.cts')({main,check,out});
 if(process.argv.includes('--story-timeline-core-probe'))await require('./verify-story-timeline-core.cts')({main,check});
 if(process.argv.includes('--story-v2-managed-probe'))await require('./verify-story-v2-managed.cts')({main,check});
 if(process.argv.includes('--story-v2-library-ui-probe'))await require('./verify-story-v2-library-ui.cts')({main,connect,targets:async()=>await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json(),wait,check,out,fixture:f});
 if(process.argv.includes('--timeline-editor-ui-probe'))await require('./verify-timeline-editor-ui.cts')({main,connect,targets:async()=>await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json(),wait,check,out,fixture:f});
 if(process.argv.includes('--contact-pressure-release-probe'))await require('./verify-contact-pressure-release.cts')({main,check,out});
 if(process.argv.includes('--world-audio-lease-probe'))await require('./verify-world-audio-lease.cts')({main,check});
 if(process.argv.includes('--legacy-extension-enable-probe'))await require('./verify-legacy-extension-enable.cts')({fixture:f,main,check});
 if(process.argv.includes('--legacy-save-conflict-probe'))await require('./verify-legacy-save-conflict.cts')({main,check,out,fixture:f});
 if(process.argv.includes('--legacy-import-cancel-probe'))await require('./verify-legacy-import-cancel.cts')({main,check,out,fixture:f});
 if(process.argv.includes('--scoped-handle-invalidation-probe'))await require('./verify-scoped-handle-invalidation.cts')({main,check,out});
 if(process.argv.includes('--story-project-conflict-probe'))await require('./verify-story-project-conflict.cts')({main,connect,targets:async()=>await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json(),wait,check,out});
 if(process.argv.includes('--story-restore-collision-probe'))await require('./verify-story-restore-collision.cts')({fixture:f,main,check,out});
 if(process.argv.includes('--story-standalone-retry-probe'))await require('./verify-story-standalone-retry.cts')({fixture:f,main,connect,targets:async()=>await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json(),wait,check,out});
 if(process.argv.includes('--story-standalone-insert-probe'))await require('./verify-story-standalone-insert.cts')({fixture:f,main,connect,targets:async()=>await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json(),wait,check,out});
 if(process.argv.includes('--story-delete-card-probe'))await require('./verify-story-delete-card.cts')({fixture:f,main,connect,targets:async()=>await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json(),wait,check,out});
 if(process.argv.includes('--story-lease-type-probe'))await require('./verify-story-lease-type.cts')({fixture:f,main,check,out});
 if(process.argv.includes('--role-media-probe'))await require('./verify-package-role-media.cts')({fixture:f,main,check,out});
 if(process.argv.includes('--role-type-conflict-probe'))await require('./verify-package-role-type-conflict.cts')({fixture:f,call,page,main,check});
 if(process.argv.includes('--task-probe'))await require('./verify-package-task.cts')({fixture:f,call,check});
 if(process.argv.includes('--task-backup-runtime-probe'))await require('./verify-plugin-task-backup-runtime.cts')({fixture:f,call,check,page,dialog,main,wait});
 if(process.argv.includes('--network-probe'))await require('./verify-package-network.cts')({fixture:f,call,check});
 if(process.argv.includes('--menu-probe'))await require('./verify-package-menu.cts')({fixture:f,call,check,page,wait});
 if(process.argv.includes('--settings-probe'))await require('./verify-package-settings.cts')({fixture:f,call,check,page,wait});
 if(process.argv.includes('--preemption-probe'))await require('./verify-package-preemption.cts')({fixture:f,call,check});
 if(process.argv.includes('--provider-probe'))await require('./verify-package-provider.cts')({fixture:f,call,check});
 if(process.argv.includes('--capabilities-probe'))await require('./verify-package-capabilities.cts')({fixture:f,call,check});
 if(process.argv.includes('--scoped-storage-probe'))await require('./verify-package-scoped-storage.cts')({fixture:f,call,check,page,main,wait,out});
 if(process.argv.includes('--scoped-example-probe'))await require('./verify-package-scoped-example.cts')({fixture:f,call,check});
 if(process.argv.includes('--task-error-probe'))await require('./verify-package-task-error.cts')({fixture:f,call,check,page});
 if(process.argv.includes('--task-context-probe'))await require('./verify-package-task-context.cts')({fixture:f,call,check});
 if(process.argv.includes('--task-retry-probe'))await require('./verify-package-task-retry.cts')({fixture:f,call,check,page,wait});
 if(process.argv.includes('--task-revoke-race-probe'))await require('./verify-package-task-revoke-race.cts')({fixture:f,call,main});
 if(process.argv.includes('--activation-revoke-race-probe'))await require('./verify-package-activation-revoke-race.cts')({fixture:f,call,page,main,wait,check,out});
 if(process.argv.includes('--grant-recovery-probe'))await require('./verify-package-grant-recovery.cts')({fixture:f,call,page,main,check,out});
 if(process.argv.includes('--atomic-write-failure-probe'))await require('./verify-package-atomic-write-failure.cts')({fixture:f,call,page,main,check,out});
 if(process.argv.includes('--settings-collision-probe'))await require('./verify-settings-collision.cts')({page,main,check,out});
 if(process.argv.includes('--settings-backup-failure-probe'))await require('./verify-settings-backup-failure.cts')({page,main,check,out});
 if(process.argv.includes('--data-collision-probe'))await require('./verify-data-collision.cts')({main,check,out});
 if(process.argv.includes('--collection-backup-integrity-probe'))await require('./verify-collection-backup-integrity.cts')({main,check,out});
 if(process.argv.includes('--collection-save-conflict-probe'))await require('./verify-collection-save-conflict.cts')({main,check,out});
 if(process.argv.includes('--generic-release-cooldown-probe'))await require('./verify-generic-release-cooldown.cts')({main,check});
 if(process.argv.includes('--collection-snapshot-race-probe'))await require('./verify-collection-snapshot-race.cts')({main,check,out});
 if(process.argv.includes('--personal-worldbook-save-probe'))await require('./verify-personal-worldbook-save.cts')({main,check,out});
 if(process.argv.includes('--export-collision-probe'))await require('./verify-export-collision.cts')({main,check,out,fixture:f});
 if(process.argv.includes('--export-stream-failure-probe'))await require('./verify-export-stream-failure.cts')({main,check,out,fixture:f});
 if(process.argv.includes('--restore-stage-probe'))await require('./verify-restore-stage.cts')({main,check,out});
 if(process.argv.includes('--restore-target-probe'))await require('./verify-restore-target.cts')({main,check,out});
 if(process.argv.includes('--plugin-error-privacy-probe'))await require('./verify-package-error-privacy.cts')({fixture:f,call,page,check});
 if(!process.argv.includes('--plugin-stop-only')){
  await require('./verify-managed-role-lifecycle.cts')({fixture:{...f,selectFolder:folder=>dialog('open',folder)},call,page,check});
  await require('./verify-managed-media-lifecycle.cts')({fixture:f,call,page,main,check});
  await require('./verify-package-public-examples.cts')({fixture:f,call,page,check});
  await require('./verify-package-maintenance.cts')({fixture:f,call,page,main,check,click,dialog,wait,connect,targets:async()=>await(await fetch('http://127.0.0.1:'+debug+'/json/list')).json()});
 }
 await call('publisher-revoke',{keyId:'example.author.key'});check('revoking a publisher stops all affected plugin processes',(await call('view')).plugin.runtime.length===0);
 if(process.argv.includes('--task-revoke-race-probe')){const observation=await main.js('({fired:global.__taskRevokeProbe?.fired,remaining:global.__taskRevokeProbe?.remaining,unchanged:global.__taskRevokeProbe?.unchanged})');fs.writeFileSync(path.join(out,'task-revoke-observation.json'),JSON.stringify(observation,null,2));check('publisher revocation does not rearm an injected due task during sequential shutdown',observation.fired===true&&observation.remaining===0&&observation.unchanged===true);}
 await screenshot('packages-revoked');check('renderer reports no uncaught exceptions',errors.length===0);
 await page.js('window.platform.command("exit-settings-probe")');for(const session of sessions)session.close();for(let n=0;n<150&&!ended;n++)await delay(80);check('owned application exits normally',ended&&exit.code===0);
 fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:true,mode:process.argv.includes('--capabilities-probe')?'plugin-capabilities':process.argv.includes('--provider-probe')?'plugin-provider':process.argv.includes('--preemption-probe')?'plugin-preemption':process.argv.includes('--settings-probe')?'plugin-settings':process.argv.includes('--menu-probe')?'plugin-menu':process.argv.includes('--network-probe')?'plugin-network':process.argv.includes('--task-probe')?'plugin-task':process.argv.includes('--plugin-stop-only')?'plugin-stop-only':'full',checks,rendererErrors:errors,exit,externalFixtureRoot:fixture},null,2));
}
run().catch(async error=>{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:false,error:error.message,checks,rendererErrors:errors,exit},null,2));process.exitCode=1;}).finally(async()=>{if(child&&!ended){await main?.js("setImmediate(()=>process.mainModule.require('electron').app.quit());true").catch(()=>{});for(const session of sessions)session.close();for(let n=0;n<120&&!ended;n++)await delay(100);if(!ended)child.kill();}for(const session of sessions)session.close();fs.writeFileSync(path.join(out,'runtime.log'),log);const file=path.join(out,'report.json');if(fs.existsSync(file)){const report=JSON.parse(fs.readFileSync(file));fs.writeFileSync(file,JSON.stringify({...report,exit,processAlive:!ended},null,2));}});

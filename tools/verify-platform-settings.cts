// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions, eslint/no-unused-vars */
// Real Electron UI/IPC verification. Runs source or a packaged EXE with fresh,
// isolated profiles. Never connects to a real provider or sends QQ messages.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||'output/platform-settings-ui-'+Date.now()),exeArg=process.argv.slice(3).find(arg=>!arg.startsWith('--')),exe=exeArg?path.resolve(exeArg):require('electron'),minimalHost=process.argv.includes('--minimal-host');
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
  const checks=[],p=await port(),env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  for(const [key,folder] of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})){env[key]=path.join(out,folder);fs.mkdirSync(env[key],{recursive:true});}
  const args=[...(exeArg?[]:['.']),'--profile-root='+path.join(out,'profile'),'--smoke-test','--platform-settings-probe','--qa-dir='+out,'--remote-debugging-port='+p];
  const child=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let log='',exit=null,signal=null;
  fs.writeFileSync(path.join(out,'launch.json'),JSON.stringify({pid:child.pid,port:p,executable:exe},null,2));
  const exited=new Promise(resolve=>child.once('exit',(code,s)=>{exit=code;signal=s;resolve();}));
  child.stdout.on('data',b=>{log=(log+b).slice(-16000);});child.stderr.on('data',b=>{log=(log+b).slice(-16000);});
  let page,panel,scene,restarted,interactionEvidence,reminderEvidence,memoryEvidence,proactiveEvidence,dialogueEvidence,careEvidence;
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
  const toggle=async(id,enabled)=>{const v=await page.js("window.platform.settings('plugins')");return page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id,enabled,revision:v.revision})})`);};
  async function wait(fn,label){for(let i=0;i<250;i++){if(exit!==null)throw Error('App exited while waiting: '+label);const result=await fn().catch(()=>null);if(result)return result;await pause(60);}throw Error('Timed out: '+label);}
  const targets=()=>fetch('http://127.0.0.1:'+p+'/json/list').then(r=>r.json());
  const screenshot=async(name,client=page)=>{await client.js('document.fonts.ready.then(()=>Promise.allSettled(document.getAnimations().map(a=>a.finished)))');const r=await client.send('Page.captureScreenshot',{format:'png'});fs.writeFileSync(path.join(out,name+'.png'),Buffer.from(r.data,'base64'));};
  let report;
  try{
    const target=await wait(async()=>{const all=await targets();return all.find(t=>t.url.endsWith('platform.html'));},'platform target');page=await connect(target.webSocketDebuggerUrl);
    await wait(()=>page.js('window.__platformReady===true'),'platform ready');
    check('platform settings available before a role starts',await page.js("document.querySelector('[data-page=settings]')!==null"));
    await page.js("document.querySelector('[data-page=settings]').click()");await wait(()=>page.js("!document.getElementById('page-settings').hidden&&!!document.querySelector('#global-settings-body input[name=height]')"),'global settings');
    await screenshot('01-platform-defaults');
    const first=await page.js("window.platform.command('view')");check('single idle role in library',first.runtime.phase==='idle'&&first.items.length===1);
    const identity={characterId:first.items[0].characterId,version:first.items[0].version};
    check('bundled role is classified under its franchise',first.items[0].groupName==='示例作品');
    await page.js("document.querySelector('[data-page=library]').click()");await wait(()=>page.js("!document.getElementById('page-library').hidden&&document.querySelector('.collection-heading')?.textContent==='示例作品'"),'grouped library');await screenshot('05-grouped-character-library');
    await page.js("document.querySelector('[data-page=plugins]').click()");await wait(()=>page.js("!document.getElementById('page-plugins').hidden&&!!document.querySelector('#plugin-items button')"),'plugin library');await screenshot('06-plugin-library');
    let plugins=await page.js("window.platform.settings('plugins')");check('real built-in worldbook plugin is running',plugins.items[0].id==='core.worldbook'&&plugins.items[0].status==='running');
    if(minimalHost){
      check('bundled library presentation routine desktop and scene plugins are real running providers',['base.library','base.presentation','base.routine','base.interaction','base.desktop','base.scene'].every(id=>plugins.items.some(item=>item.id===id&&item.status==='running')));
      check('dependency removal is blocked with a readable reason',!!(await toggle('base.library',false)).error);
      check('presentation dependency cannot be removed while desktop and scene are enabled',!!(await toggle('base.presentation',false)).error);
      const off=await toggle('base.desktop',false);check('desktop provider can stop while platform and installed library stay usable',!off.error&&(await page.js("window.platform.command('view')")).items.length===1);
      const rejected=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);check('disabled desktop cannot launch or enter failed runtime',!!rejected.error&&(await page.js("window.platform.command('view')")).runtime.phase==='idle');
      check('desktop can be re-enabled before any role module is started',!(await toggle('base.desktop',true)).error);
      plugins=await page.js("window.platform.settings('plugins')");
    }
    plugins=await page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id:'core.worldbook',enabled:false,revision:plugins.revision})})`);check('plugin can be disabled through management IPC',plugins.items[0].status==='disabled');await page.js(`window.platform.settings('plugin-toggle',${JSON.stringify({id:'core.worldbook',enabled:true,revision:plugins.revision})})`);
    const fixture=path.join(out,'media-fixture');fs.mkdirSync(fixture);fs.copyFileSync(path.join(root,'assets/scenes/work.jpg'),path.join(fixture,'shared-scene.jpg'));
    const wave=Buffer.alloc(44+1600);wave.write('RIFF');wave.writeUInt32LE(wave.length-8,4);wave.write('WAVEfmt ',8);wave.writeUInt32LE(16,16);wave.writeUInt16LE(1,20);wave.writeUInt16LE(1,22);wave.writeUInt32LE(8000,24);wave.writeUInt32LE(16000,28);wave.writeUInt16LE(2,32);wave.writeUInt16LE(16,34);wave.write('data',36);wave.writeUInt32LE(1600,40);fs.writeFileSync(path.join(fixture,'shared-music.wav'),wave);
    const preview=await page.js(`window.platform.settings('asset-preview',${JSON.stringify({...identity,fixture,scope:'group',groupId:'example-work',name:'隔离共享场景音乐'})})`);check('shared media preview succeeds',preview.files===2);
    const assets=await page.js(`window.platform.settings('asset-install',${JSON.stringify({token:preview.token})})`),asset=assets.items.find(a=>a.name==='隔离共享场景音乐');check('shared media is installed once under franchise group',asset.scope==='group'&&asset.groupId==='example-work');
    await page.js("document.querySelector('[data-page=assets]').click()");await wait(()=>page.js("!document.getElementById('page-assets').hidden&&document.querySelectorAll('#asset-library-body article').length>0"),'asset library');await screenshot('07-material-library');
    let role=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);check('role is editable without launching runtime',!role.error&&role.sources.height==='platform');
    async function roleSave(section,patch){role=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:role.profileId,revision:role.revision,platformRevision:role.platformRevision,section,patch})})`);if(role.error)throw Error(role.error);return role;}
    await roleSave('behavior',{autoSleep:false,sleepStart:22,careMode:'standard'});await roleSave('desktop',{height:330,voiceVolume:15});await roleSave('character',{character:{address:'隔离体验'},appearance:{sceneAutoBody:false}});
    const reference=asset.id+'|shared-scene.jpg';await roleSave('content',{automaticMemory:true,content:{scenes:Object.fromEntries(['work','break','home','festival','bath'].map(key=>[key,reference])),music:asset.id+'|shared-music.wav'}});
    const book={...role.worldbook.book,entries:[{id:'probe',title:'测试约定',content:'这里只是隔离验证',keywords:['验证'],enabled:true,always:false,priority:0}]};
    const wb=await page.js(`window.platform.settings('worldbook-save',${JSON.stringify({...identity,profileId:role.profileId,revision:role.worldbook.revision,book})})`);check('offline worldbook save succeeds',wb.book?.entries.length===1);
    if(minimalHost){await require('./verify-ui-contributions.cts')({page,wait,check,toggle,identity,screenshot,phase:'offline'});role=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);}
    await page.js(`window.PlatformSettings.openRole(${JSON.stringify(identity.characterId)},${JSON.stringify(identity.version)},'character').then(()=>{document.querySelectorAll('.page').forEach(n=>n.hidden=n.id!=='page-role')})`);await screenshot('02-character-settings');
    const started=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);check('role starts after offline edits',started.ok===true);
    const panelTarget=await wait(async()=>{await page.js(`window.platform.settings('open-content',${JSON.stringify({...identity,tab:'memory'})})`);return (await targets()).find(t=>t.url.includes('panel.html'));},'companion panel');
    panel=await connect(panelTarget.webSocketDebuggerUrl);await wait(()=>panel.js('window.__panelReady===true'),'panel ready');
    const state=await panel.js('window.desket.get()');check('offline behavior and persona applied to running role',state.character.address==='隔离体验'&&state.settings.careMode==='standard'&&state.settings.sleepStart===22);check('role desktop override applied',state.settings.height===330&&state.settings.voiceVolume===15);
    if(minimalHost){
      await require('./verify-ui-contributions.cts')({page,wait,check,toggle,identity,screenshot,phase:'running'});
      reminderEvidence=await require('./verify-reminders-plugin.cts')({page,panel,wait,check,toggle,screenshot});
      memoryEvidence=await require('./verify-memory-plugin.cts')({page,panel,wait,check,toggle,screenshot});
      proactiveEvidence=await require('./verify-proactive-plugin.cts')({page,panel,wait,check,toggle,screenshot,identity});
      dialogueEvidence=await require('./verify-dialogue-plugin.cts')({page,panel,wait,check,toggle,screenshot,identity,targets,connect});
      careEvidence=await require('./verify-care-plugin.cts')({page,panel,wait,check,toggle,screenshot,identity});
      role=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);
    }
    if(minimalHost){
      const hour=new Date().getHours();await roleSave('behavior',{autoSleep:true,sleepStart:hour,sleepEnd:(hour+1)%24,behaviorMode:'free'});
      check('automatic sleep is applied by the running routine provider',(await panel.js('window.desket.get()')).sleeping===true);
      check('routine can stop while desktop role keeps running',!(await toggle('base.routine',false)).error&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
      check('stopping routine disables automatic sleep without overwriting saved preferences',await panel.js('window.desket.get().then(s=>!s.sleeping&&s.settings.autoSleep&&s.settings.behaviorMode==="free")'));
      await panel.js("window.desket.action('rest')");check('manual rest still works with routine disabled',(await panel.js('window.desket.get()')).sleeping===true);
      await panel.js("window.desket.action('schedule')");check('manual schedule reset does not enable disabled automatic policy',(await panel.js('window.desket.get()')).sleeping===false);
      check('reenabling routine restores saved automatic sleep',!(await toggle('base.routine',true)).error&&(await panel.js('window.desket.get()')).sleeping===true);
      role=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);
      await roleSave('behavior',{autoSleep:false,sleepStart:22,behaviorMode:'fixed'});
    }
    check('legacy preference UI is inert and unavailable for editing',await panel.js("window.desket.platformManaged&&document.getElementById('settings').inert&&document.getElementById('settings').hidden&&document.getElementById('ba-settings').inert"));
    const manifest=await panel.js("window.desket.characterResource('appearance')");check('shared scene and music are resolved into role resources',manifest.scenes.work.file.startsWith('desket-asset://content/')&&manifest.sceneMusic.startsWith('desket-asset://content/'));
    await panel.js("window.desket.part('crown')");const sceneTarget=await wait(async()=>(await targets()).find(t=>t.url.endsWith('scene.html')),'scene target');scene=await connect(sceneTarget.webSocketDebuggerUrl);await wait(()=>scene.js('window.__sceneReady===true'),'shared scene rendering');check('selected shared scene actually renders',await scene.js("document.getElementById('stage').style.backgroundImage.includes('desket-asset://content/')"));await screenshot('08-shared-scene',scene);
    if(minimalHost){
      check('story can stop before disabling its scene dependency',!(await toggle('business.story',false)).error);
      check('stopping scene plugin closes real scene and releases its contribution',!(await toggle('base.scene',false)).error);
      await wait(async()=>!(await targets()).some(t=>t.url.endsWith('scene.html')),'scene stopped');
      check('scene stop restores desktop state without stopping role',!(await panel.js('window.desket.get()')).sceneState&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
      check('disabled scene cannot open from old interaction entry',!!(await panel.js("window.desket.part('crown')")).error);
      check('scene can be enabled again in the running process',!(await toggle('base.scene',true)).error);
    }else await scene.js('window.desket.closeScene()');scene.close();scene=null;
    if(minimalHost)interactionEvidence=await require('./verify-local-interaction.cts')({page,panel,check,toggle,wait,targets,connect,screenshot,identity});
    if(minimalHost){
      await panel.js('window.desket.openLongChat()');const chatTarget=await wait(async()=>(await targets()).find(t=>t.url.endsWith('long-chat.html')),'long chat memory controls'),chat=await connect(chatTarget.webSocketDebuggerUrl);
      try{
        await wait(()=>chat.js('window.__longChatReady===true'),'long chat ready');
        check('long chat exposes remember for saved user messages',await chat.js("document.querySelectorAll('.entry.user button').length>0&&[...document.querySelectorAll('.entry.user button')].every(b=>!b.disabled)"));
        await toggle('business.memory',false);await toggle('business.proactive',false);await wait(()=>chat.js("[...document.querySelectorAll('.entry.user button')].every(b=>b.disabled)"),'remember disabled');check('memory stop disables remember inside an already open long chat',await chat.js("[...document.querySelectorAll('.entry.user button')].every(b=>b.disabled)"));
        await toggle('business.memory',true);await toggle('business.proactive',true);await wait(()=>chat.js("[...document.querySelectorAll('.entry.user button')].every(b=>!b.disabled)"),'remember restored');check('memory reenable refreshes remember controls in the same long chat',await chat.js("[...document.querySelectorAll('.entry.user button')].every(b=>!b.disabled)"));
        await chat.js('window.desket.closeLongChat()');
      }finally{chat.close();}
    }
    await panel.js("window.desket.openManagement({page:'role',section:'models'})");await wait(()=>page.js("!document.getElementById('page-role').hidden&&!!document.querySelector('[name=chat-connection]')"),'role deep link');await screenshot('03-models-and-channels');
    let platform=await page.js("window.platform.settings('platform')");await page.js(`window.platform.settings('defaults',${JSON.stringify({revision:platform.revision,patch:{height:420,cursorScale:135}})})`);
    const after=await panel.js('window.desket.get()');check('global edit applies live only to inherited settings',after.settings.height===330&&after.settings.cursorScale===135);
    await page.js("window.platform.command('hide-settings-probe')"); // native window close must hide, not stop the role
    await pause(150);check('closing manager leaves character alive',exit===null&&!!(await panel.js('window.desket.get()')).characterPack);
    await panel.js("window.desket.openManagement({page:'settings'})");await wait(()=>page.js("!document.getElementById('page-settings').hidden"),'reopened manager');await screenshot('04-running-global-settings');
    if(minimalHost){
      const stopped=await toggle('base.desktop',false);check('disabling a used desktop plugin first saves stops and releases the role',!stopped.error&&stopped.restarting===true&&stopped.items.find(i=>i.id==='base.desktop').status==='disabled');
      await toggle('business.story',false);await toggle('base.scene',false);await toggle('base.interaction',false);await toggle('business.reminders',false);await toggle('business.memory',false);await toggle('business.proactive',false);await toggle('business.dialogue',false);await toggle('business.care',false);check('presentation can stop after dependent windows and role are released',!(await toggle('base.presentation',false)).error);await toggle('base.routine',false);await toggle('core.worldbook',false);await toggle('business.relationship-graph',false);const off=await toggle('base.library',false);
      check('all plugins can be off without losing the platform',!off.error&&off.items.every(item=>item.status==='disabled'));
    }else{const stopped=await page.js("window.platform.command('stop')");check('save and stop complete',stopped.closed===true);}
    const runtime=await page.js("window.platform.command('view')");check('writer lease released on save and stop',runtime.runtime.leaseHeld===false);
    await page.js("window.platform.command('exit-settings-probe')").catch(()=>{});await Promise.race([exited,pause(5000)]);check('application exits cleanly',exit===0&&signal===null);
    page.close();panel.close();
    restarted=spawn(exe,args,{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});let secondExit=null;const secondExited=new Promise(resolve=>restarted.once('exit',code=>{secondExit=code;resolve();}));restarted.stdout.on('data',b=>{log=(log+b).slice(-16000);});restarted.stderr.on('data',b=>{log=(log+b).slice(-16000);});
    async function secondWait(fn,label){for(let i=0;i<250;i++){if(secondExit!==null)throw Error('Restarted app exited: '+label);const result=await fn().catch(()=>null);if(result)return result;await pause(60);}throw Error('Restart timed out: '+label);}
    const again=await secondWait(async()=>(await targets()).find(t=>t.url.endsWith('platform.html')),'platform');page=await connect(again.webSocketDebuggerUrl);await secondWait(()=>page.js('window.__platformReady===true'),'ready');
    if(minimalHost){
      const noFeatures=await page.js("window.platform.command('view')");check('fresh process with all plugins disabled still boots into the management shell',noFeatures.items.length===0&&noFeatures.canLaunch===false&&noFeatures.runtime.phase==='idle');
      await require('./verify-ui-contributions.cts')({page,wait:secondWait,check,toggle,identity,screenshot,phase:'empty'});
      const inspected=await page.js("window.platform.command('inspect-settings-probe')");check('disabled features stay cold across process restart',inspected.roleModulesLoaded===false&&inspected.libraryModulesLoaded===false&&inspected.sceneModuleLoaded===false&&inspected.presentationModuleLoaded===false&&inspected.routineModuleLoaded===false&&inspected.interactionModuleLoaded===false);
      await page.js("document.querySelector('[data-page=assets]').click()");await secondWait(()=>page.js("!document.getElementById('page-assets').hidden&&document.getElementById('asset-library-body').textContent.includes('已停用')"),'disabled asset page');await screenshot('10-disabled-feature-management');
      check('platform connections and defaults still available with no resource plugin',!(await page.js("window.platform.settings('platform')")).error);
      await page.js("document.querySelector('[data-page=plugins]').click()");await secondWait(()=>page.js("!document.getElementById('page-plugins').hidden&&document.querySelectorAll('#plugin-items article').length===14"),'plugins without features');await screenshot('11-no-plugins-restart');
      const enabled=await toggle('base.desktop',true);check('enabling desktop automatically restores library and presentation dependencies',!enabled.error&&['base.library','base.presentation','base.desktop'].every(id=>enabled.items.find(i=>i.id===id).status==='running'));
      await toggle('base.routine',true);await toggle('base.interaction',true);await toggle('base.scene',true);await toggle('core.worldbook',true);await toggle('business.reminders',true);await toggle('business.memory',true);await toggle('business.proactive',true);await toggle('business.dialogue',true);await toggle('business.care',true);await toggle('business.story',true);await toggle('business.relationship-graph',true);
    }
    const persisted=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);check('real process restart preserves role settings and shared material binding',persisted.meta.character.address==='隔离体验'&&persisted.effective.height===330&&persisted.effective.cursorScale===135&&persisted.meta.content.music===asset.id+'|shared-music.wav');
    const restartedRole=await page.js(`window.platform.command('start',${JSON.stringify(identity)})`);check('saved role starts in a fresh process',restartedRole.ok===true);
    await page.js(`window.platform.settings('open-content',${JSON.stringify({...identity,tab:'memory'})})`);const againPanel=await secondWait(async()=>(await targets()).find(t=>t.url.includes('panel.html')),'panel');panel=await connect(againPanel.webSocketDebuggerUrl);await secondWait(()=>panel.js('window.__panelReady===true'),'panel ready');
    const restored=await panel.js('window.desket.get()');check('fresh role runtime restores effective defaults and overrides',restored.character.address==='隔离体验'&&restored.settings.height===330&&restored.settings.cursorScale===135);
    if(dialogueEvidence)check('real restart restores dialogue provider and the committed conversation',restored.dialogueEnabled&&restored.history.some(row=>row.role==='assistant'&&row.content===dialogueEvidence.text));
    if(proactiveEvidence)check('process restart preserves freely edited proactive tokens independently of chat',persisted.meta.proactive.maxOutputTokens===proactiveEvidence.tokens&&persisted.meta.models.chat.maxOutputTokens!==proactiveEvidence.tokens);
    if(memoryEvidence){const memory=await panel.js("window.desket.companion('view')");check('real process restart preserves memory edits forgetting and provider',memory.memoryEnabled&&memory.memoryItems.some(m=>m.id===memoryEvidence.id&&m.text===memoryEvidence.text)&&!memory.memoryItems.some(m=>m.id===memoryEvidence.forgottenId));}
    if(reminderEvidence){const reminders=await panel.js("window.desket.companion('view')");check('real process restart preserves saved reminders and restores the provider',reminders.remindersEnabled&&reminders.eventItems.some(e=>e.id===reminderEvidence.id&&e.title===reminderEvidence.title));}
    if(interactionEvidence){const bank=await panel.js('window.desket.libraryList()');check('process restart preserves the consumed special line and completed bath reward',bank.rows.some(row=>row.textId===interactionEvidence.textId&&row.consumed)&&Math.abs(restored.cleanliness-interactionEvidence.expectedCleanliness)<.1);}
    await panel.js("window.desket.openManagement({page:'role',section:'content'})");await secondWait(()=>page.js("!document.getElementById('page-role').hidden&&!!document.querySelector('[name=music-binding]')"),'role materials');await screenshot('09-restarted-role-materials');
    check('no renderer exceptions',rendererErrors.length===0);await page.js("window.platform.command('stop')");await page.js("window.platform.command('exit-settings-probe')").catch(()=>{});await Promise.race([secondExited,pause(5000)]);check('restarted process also exits cleanly',secondExit===0);
    report={ok:true,checks,rendererErrors,exitCode:exit,restartExitCode:secondExit,processAlive:false};
  }catch(error){let diagnostic;try{diagnostic=await page?.js("({status:document.getElementById('status')?.textContent,ready:window.__platformReady,groupBy:typeof Map.groupBy,userAgent:navigator.userAgent})");}catch{}report={ok:false,checks,error:String(error.stack||error),diagnostic,rendererErrors,exitCode:exit,processAlive:exit===null};}
  finally{page?.close();panel?.close();scene?.close();if(restarted&&restarted.exitCode===null)restarted.kill();if(exit===null){child.kill();await exited;}fs.writeFileSync(path.join(out,'process.log'),log);fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({...report,finalExitCode:exit},null,2));}
  console.log(JSON.stringify(report));process.exitCode=report.ok?0:1;
})().catch(error=>{console.error(error);process.exitCode=1;});

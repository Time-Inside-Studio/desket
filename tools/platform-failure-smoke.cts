// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable typescript/no-this-alias */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {BrowserWindow,Tray,ipcMain,screen,powerMonitor,protocol}=require('electron');
const {captureProbe}=require('../dist/runtime/platform/probe-capture.cjs');
module.exports=async function({app,characterLibrary,controller,QA,window,errors,plugins}){
  const stageFile=path.join(QA,'failure-stage.json'),reportFile=path.join(QA,'failure-report.json');
  const previous=fs.existsSync(stageFile)?JSON.parse(fs.readFileSync(stageFile,'utf8')):null;
  const mode=process.argv.find(arg=>arg.startsWith('--failure-mode='))?.slice(15);
  const checks=previous?[...previous.checks]:[],js=code=>window.webContents.executeJavaScript(code);
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  const fail=error=>{fs.writeFileSync(reportFile,JSON.stringify({ok:false,mode,checks,runtime:controller.view().runtime,error:String(error?.stack||error),rendererErrors:errors},null,2));app.exit(1);};
  process.once('uncaughtException',fail);process.once('unhandledRejection',fail);
  const watchdog=setTimeout(()=>fail(Error('Isolated failure stage timed out')),35000);
  async function wait(fn,label,ms=8000){const deadline=Date.now()+ms;while(Date.now()<deadline){if(await fn())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error('Timed out: '+label);}
  const selection={characterId:'test.failure',version:'1.0.0'};
  const snapshot=()=>({listeners:[...['display-added','display-removed','display-metrics-changed'].map(e=>screen.listenerCount(e)),...['suspend','lock-screen','resume','unlock-screen'].map(e=>powerMonitor.listenerCount(e)),ipcMain.listenerCount('pet:rendered')],handlers:[...ipcMain._invokeHandlers.keys()].sort(),windows:BrowserWindow.getAllWindows().map(w=>w.id)});
  try{
    assert.ok(['native','startup','frame'].includes(mode));
    await wait(()=>js('window.__platformReady===true'),'platform ready');
    check((previous?'second':'first')+' process starts idle with role modules dormant',controller.view().runtime.phase==='idle'&&!Object.keys(require.cache).some(f=>/[\\/]dist[\\/]runtime[\\/](?:state|canon|story-runtime)\.cjs$/.test(f)));
    if(previous){
      fs.writeFileSync(stageFile,JSON.stringify({...previous,restartedPid:process.pid},null,2));
      check('failed role returns through a different main process',process.pid!==previous.pid);
      check('installed package and primary profile survive restart',characterLibrary.resolve(selection.characterId,selection.version)&&new (require('../dist/runtime/platform/profile-repository.cjs').ProfileRepository)(app.getPath('userData')).findPrimary(selection.characterId).profile.profileId===previous.profileId);
      const result=await js('window.platform.command("start",'+JSON.stringify(selection)+')');
      check('explicit selection recovers the same profile as a new instance',result.ok&&controller.view().runtime.phase==='running'&&controller.view().runtime.profileId===previous.profileId&&controller.view().runtime.instanceId!==previous.instanceId);
      const pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/pet.html'));
      const state=await pet.webContents.executeJavaScript('window.desket.get()');
      check('previous profile state survives failed startup and restart',state.settings.height===339&&state.character.notes==='合成启动失败保留资料');
      const closed=await controller.stop({relaunch:false});
      check('recovered role saves and releases on normal exit',closed.closed&&controller.view().runtime.leaseHeld===false&&BrowserWindow.getAllWindows().length===1&&!await protocol.isProtocolHandled('bunji'));
      check('no unexpected renderer errors',errors.length===0);
      clearTimeout(watchdog);
      app.once('will-quit',()=>fs.writeFileSync(reportFile,JSON.stringify({ok:true,mode,checks,processes:[previous.pid,process.pid],rendererErrors:errors.length,before:previous.before,acquired:previous.acquired,after:previous.after,resources:previous.resources,tasks:previous.tasks,trayDestroyed:previous.trayDestroyed,limitations:'AI/QQ login and real external services are not exercised; one controlled Companion job is drained.'},null,2)));
      app.quit();return;
    }
    check('fixture starts without bundled or installed roles',characterLibrary.builtin===null&&characterLibrary.view().items.length===0);
    const image=path.join(QA,'fixture.png'),folder=path.join(QA,'fixture');
    const png=await js('(()=>{const c=document.createElement("canvas");c.width=96;c.height=160;const x=c.getContext("2d");x.fillStyle="#88b6ac";x.fillRect(16,16,64,128);return c.toDataURL("image/png").split(",")[1];})()');
    fs.writeFileSync(image,Buffer.from(png,'base64'));
    require('./create-character-pack.cts').createStaticPack({root:folder,image,characterId:selection.characterId,name:'失败恢复验证伙伴'});
    controller.install(controller.preview(folder).token);
    const {ProfileRepository}=require('../dist/runtime/platform/profile-repository.cjs'),bind=ProfileRepository.prototype.bindPrimary,S=require('../dist/runtime/state.cjs');
    let profile,stateFile,originalState;
    // Seed through the repository already held by main, preserving its stale
    // snapshot guard rather than racing it with a second repository writer.
    ProfileRepository.prototype.bindPrimary=function(...args){profile=bind.apply(this,args);stateFile=path.join(profile.dataRoot,'state.json');const initial=S.defaults();initial.settings.height=339;initial.character.notes='合成启动失败保留资料';S.save(stateFile,initial);originalState=fs.readFileSync(stateFile);return profile;};
    const before=snapshot(),bridge=require('../dist/runtime/platform/legacy-host.cjs'),createResources=bridge.createRuntimeResources;
    let resources,scope,ownedTimers=0,activeTimers=0,pet,receipt,receipts=0,stoppedCompanion,lateSettled=false,stops=0,tray,acquired;
    const native=require('../dist/runtime/native-window.cjs'),createNative=native.create,onPower=powerMonitor.on,emit=ipcMain.emit,tooltip=Tray.prototype.setToolTip;
    const {Companion}=require('../dist/runtime/companion-runtime.cjs'),stop=Companion.prototype.stop;
    bridge.createRuntimeResources=s=>{scope=s;resources=createResources(s);const interval=resources.interval;resources.interval=(fn,ms)=>{ownedTimers++;interval(fn,ms);};return resources;};
    Tray.prototype.setToolTip=function(...args){tray=this;return tooltip.apply(this,args);};
    Companion.prototype.stop=function(){
      stops++;stoppedCompanion=this;
      if(!this.stopped)this.job('failure-drain',async()=>{await new Promise(resolve=>setTimeout(resolve,120));this.change(d=>d.automaticMemory=false);lateSettled=true;}).catch(()=>{});
      return stop.call(this);
    };
    const captureAcquired=()=>({native:snapshot(),owned:resources.inspect(),trayAlive:!!tray&&!tray.isDestroyed()});
    if(mode==='native')native.create=()=>{pet=BrowserWindow.getAllWindows().find(w=>w!==window);acquired=captureAcquired();throw Error('isolated-native-initialization-fault');};
    if(mode==='startup')powerMonitor.on=function(event,fn){if(event==='unlock-screen'){pet=BrowserWindow.getAllWindows().find(w=>w!==window);receipt=ipcMain.listeners('pet:rendered').at(-1);activeTimers=ownedTimers;acquired=captureAcquired();throw Error('isolated-late-startup-fault');}return onPower.call(this,event,fn);};
    if(mode==='frame')ipcMain.emit=function(event,...args){if(event==='pet:rendered'){receipts++;pet=BrowserWindow.getAllWindows().find(w=>w!==window&&w.webContents===args[0].sender);receipt=ipcMain.listeners(event).at(-1);activeTimers=ownedTimers;acquired=captureAcquired();return false;}return emit.call(this,event,...args);};
    let result;
    try{result=await js('window.platform.command("start",'+JSON.stringify(selection)+')');}
    finally{ProfileRepository.prototype.bindPrimary=bind;bridge.createRuntimeResources=createResources;native.create=createNative;powerMonitor.on=onPower;ipcMain.emit=emit;Companion.prototype.stop=stop;Tray.prototype.setToolTip=tooltip;}
    const failed=controller.view().runtime,after=snapshot();
    check('real startup fault is visible and releases its writer lease',!!result.error&&failed.phase==='failed'&&failed.leaseHeld===false);
    check('failure cause is classified without leaking raw injected errors',failed.reasonCode===(mode==='frame'?'startup-timeout':'startup-failed')&&!result.error.includes('isolated-'));
    check('an acquired real pet window is destroyed',pet&&pet.isDestroyed());
    check('screen, power, pet IPC and management handlers return to baseline',JSON.stringify(before.listeners)===JSON.stringify(after.listeners)&&JSON.stringify(before.handlers)===JSON.stringify(after.handlers)&&JSON.stringify(before.windows)===JSON.stringify(after.windows));
    check('owned resources and media protocol are fully released',resources.inspect().paused&&resources.inspect().windows===0&&resources.inspect().inputs===0&&resources.inspect().timers===0&&resources.inspect().releases===0&&!await protocol.isProtocolHandled('bunji'));
    check('startup failure releases all local interaction contexts',plugins.get('character.interaction','interaction').view().contexts===0);
    check('started Companion work drains and rejects its late write',lateSettled&&stoppedCompanion.pendingJobs.size===0&&stoppedCompanion.stopped&&stoppedCompanion.store.data.automaticMemory===true);
    check('failure does not rewrite previous state or primary identity',fs.readFileSync(stateFile).equals(originalState)&&failed.profileId===profile.binding.profile.profileId);
    if(mode==='frame')check('first-frame deadline runs after real rendering and timers start',receipts>0&&activeTimers===2);
    if(mode==='startup')check('late startup fault occurs after timers, IPC and screen listeners are acquired',activeTimers===2&&receipt);
    if(mode!=='native')check('the actual acquired native tray is destroyed',acquired.trayAlive&&tray.isDestroyed());
    assert.throws(()=>scope.commit(()=>fs.writeFileSync(stateFile,'invalid')),{code:'scope-stopped'});
    if(receipt)await receipt({sender:{},senderFrame:{}});
    await new Promise(resolve=>setTimeout(resolve,180));
    check('late completion cannot revive a window or publish running',controller.view().runtime.phase==='failed'&&BrowserWindow.getAllWindows().length===1&&fs.readFileSync(stateFile).equals(originalState));
    await js('document.querySelector("[data-page=runtime]").click()');
    await wait(()=>js('document.getElementById("runtime-phase").textContent==="启动失败"&&!document.getElementById("restart-platform").hidden&&!document.getElementById("restart-platform").disabled'),'failure recovery UI');
    check('platform management remains available after role failure',(await js('window.platform.command("view")')).runtime.phase==='failed'&&await js('document.getElementById("show-character").disabled'));
    fs.writeFileSync(path.join(QA,'failure.png'),await captureProbe(window));
    const metadata={pid:process.pid,profileId:failed.profileId,instanceId:failed.instanceId,checks,before,acquired,after,resources:resources.inspect(),tasks:{controlled:true,settled:lateSettled,pending:stoppedCompanion.pendingJobs.size},trayDestroyed:tray?tray.isDestroyed():null};
    fs.writeFileSync(stageFile,JSON.stringify(metadata,null,2));
    clearTimeout(watchdog);
    const relaunch=app.relaunch,stopsBeforeRestart=stops;let attempts=0;
    app.relaunch=()=>{attempts++;throw Error('isolated-relaunch-fault');};
    try{await js('document.getElementById("restart-platform").click()');await wait(()=>controller.view().runtime.phase==='restart-failed','restart retry state');}
    finally{app.relaunch=relaunch;}
    check('return failure offers retry without acquiring a lease or rerunning cleanup',attempts===1&&controller.view().runtime.leaseHeld===false&&stops===stopsBeforeRestart);
    await wait(()=>js('!document.getElementById("stop-character").disabled&&document.getElementById("stop-character").textContent==="重试返回平台"'),'retry action');
    fs.writeFileSync(stageFile,JSON.stringify({...metadata,checks},null,2));
    await js('document.getElementById("stop-character").click()');
  }catch(error){clearTimeout(watchdog);fail(error);}
};

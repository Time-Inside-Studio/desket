// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable typescript/no-this-alias */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {BrowserWindow,ipcMain,screen,powerMonitor,protocol,dialog}=require('electron');
const {captureProbe}=require('../dist/runtime/platform/probe-capture.cjs');
module.exports=async function({app,characterLibrary,controller,QA,window,errors}){
  const checks=[],js=code=>window.webContents.executeJavaScript(code);
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  async function wait(fn,label){for(let i=0;i<200;i++){if(await fn())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error('Timed out: '+label);}
  const screenshot=async name=>fs.writeFileSync(path.join(QA,name),await captureProbe(window));
  // Fail automated probes instead of leaving Electron's native exception modal
  // on the user's desktop. Production startup keeps its normal error boundary.
  const fatal=error=>{
    fs.mkdirSync(QA,{recursive:true});
    fs.writeFileSync(path.join(QA,'platform-report.json'),JSON.stringify({ok:false,checks,error:String(error?.stack||error),rendererErrors:errors},null,2));
    console.error(error);app.exit(1);
  };
  process.once('uncaughtException',fatal);process.once('unhandledRejection',fatal);
  try{
    fs.mkdirSync(QA,{recursive:true});
    await wait(()=>js('window.__platformReady === true'),'platform ready');
    check('platform starts with no bundled or installed character',characterLibrary.builtin===null&&characterLibrary.view().items.length===0);
    check('zero-character startup does not initialize role state or canon',!Object.keys(require.cache).some(file=>/[\\/]dist[\\/]runtime[\\/](?:state|canon)\.cjs$/.test(file)));
    check('zero-character startup does not create role save files',!fs.existsSync(path.join(app.getPath('userData'),'state.json'))&&!fs.existsSync(path.join(app.getPath('userData'),'characters')));
    const {ProfileRepository,FILE}=require('../dist/runtime/platform/profile-repository.cjs');
    check('empty platform does not create a profile identity index',!fs.existsSync(path.join(app.getPath('userData'),FILE)));
    const subscriptions=()=>[...['display-added','display-removed','display-metrics-changed'].map(event=>screen.listenerCount(event)),...['suspend','lock-screen','resume','unlock-screen'].map(event=>powerMonitor.listenerCount(event)),ipcMain.listenerCount('pet:rendered')];
    const baseline=subscriptions();
    await js('document.fonts.ready.then(()=>true)');await screenshot('platform-empty.png');
    window.setContentSize(780,640);
    await wait(()=>js('innerWidth < 900'),'compact viewport');
    check('compact platform has no horizontal overflow ('+(await js('innerWidth'))+' CSS px)',await js('document.documentElement.scrollWidth <= innerWidth'));
    await screenshot('platform-compact.png');window.setSize(1160,820);
    await js('document.querySelector("[data-page=library]").click()');
    check('empty library offers a visible import action',await js('!!document.querySelector("#library-characters .empty-state")&&!document.getElementById("import").disabled'));
    const folder=process.argv.find(arg=>arg.startsWith('--character-import-root='))?.slice(24);assert.ok(folder,'Test fixture directory must be supplied');
    const png=await js('(()=>{const c=document.createElement("canvas");c.width=128;c.height=192;const x=c.getContext("2d");x.fillStyle="#8dbbad";x.fillRect(30,58,68,112);x.fillStyle="#395f65";x.fillRect(28,22,72,64);x.fillStyle="#fff";x.fillRect(42,45,10,12);x.fillRect(76,45,10,12);return c.toDataURL("image/png").split(",")[1];})()');
    const image=path.join(QA,'fixture.png');fs.writeFileSync(image,Buffer.from(png,'base64'));
    require('./create-character-pack.cts').createStaticPack({root:folder,image,name:'青禾',characterId:'test.qinghe'});
    const attacker=new BrowserWindow({show:false,webPreferences:{preload:path.resolve(__dirname,'../dist/electron/platform-preload.cjs'),contextIsolation:true,sandbox:true}});
    try{
      await attacker.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage('platform.html'));
      const denied=await attacker.webContents.executeJavaScript('window.platform.command("start",{characterId:"test.qinghe",version:"1.0.0"})');
      check('a different window cannot invoke platform commands',!!denied.error&&controller.view().runtime.phase==='idle');
      const deniedGraph=await attacker.webContents.executeJavaScript('window.platform.graph("initialize")');
      check('graph IPC requires the platform window',!!deniedGraph.error);
    }finally{attacker.destroy();}
    const choose=dialog.showOpenDialog;dialog.showOpenDialog=async()=>({canceled:false,filePaths:[folder]});
    try{
      await js('document.getElementById("import").click()');await wait(()=>js('!!document.getElementById("preview-dialog")'),'preview dialog');
      check('preview identifies the external role without installing it',await js('document.getElementById("preview-title").textContent==="青禾"')&&characterLibrary.view().items.length===0);
      await screenshot('platform-preview.png');await js('document.getElementById("cancel-import").click()');
      await wait(()=>js('!document.getElementById("preview-dialog")'),'cancel preview');
      check('cancelled preview does not write the registry or a role save',!fs.existsSync(characterLibrary.file)&&!fs.existsSync(path.join(app.getPath('userData'),'characters')));
      await js('document.getElementById("import").click()');await wait(()=>js('!!document.getElementById("preview-dialog")'),'second preview');
      await js('document.getElementById("install").click()');await wait(()=>js('!document.getElementById("preview-dialog")&&!document.getElementById("import").disabled'),'install');
    }finally{dialog.showOpenDialog=choose;}
    check('imported role is listed without a ExampleCharacter fallback',characterLibrary.view().items.length===1&&characterLibrary.view().items[0].characterId==='test.qinghe'&&!characterLibrary.builtin);
    await screenshot('platform-library.png');
    await js('(()=>{const e=document.getElementById("search");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,"not-present");e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await wait(()=>js('document.querySelectorAll("#library-characters .character-card").length===0'),'empty search');
    check('role search shows an honest empty result',await js('document.querySelectorAll("#library-characters .character-card").length===0'));
    await js('(()=>{const e=document.getElementById("search");Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,"青禾");e.dispatchEvent(new Event("input",{bubbles:true}));})()');
    await wait(()=>js('document.querySelectorAll("#library-characters .character-card").length===1'),'matching search');
    check('role search finds the imported identity',await js('document.querySelectorAll("#library-characters .character-card").length===1'));
    if(process.argv.includes('--platform-cancel-start-probe')){
      const {Journal}=require('../dist/runtime/journal.cjs'),migrate=Journal.prototype.migrate;let migrating=false,finishMigration;
      Journal.prototype.migrate=async function(...args){migrating=true;await new Promise(resolve=>finishMigration=resolve);return migrate.apply(this,args);};
      try{
        await js('document.querySelector("#library-characters .character-card button").click()');await wait(()=>migrating,'migration in startup');
        await wait(()=>js('!document.getElementById("stop-character").disabled&&document.getElementById("stop-character").textContent==="取消启动"'),'startup cancellation action');
        check('platform allows cancelling startup while its start action is pending',await js('!document.getElementById("stop-character").disabled&&document.getElementById("stop-character").textContent==="取消启动"'));
        await js('document.getElementById("stop-character").click()');await wait(()=>controller.view().runtime.phase==='stopping','cancellation requested');finishMigration();
        await wait(()=>controller.view().runtime.phase==='restarting','cancelled startup shutdown');
        check('cancelling real startup does not publish a late running state',controller.view().runtime.phase==='restarting');
        check('startup cancellation releases its profile lease and creates no pet window',controller.view().runtime.leaseHeld===false&&!BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().endsWith('/pet.html')));
        check('startup cancellation restores owned subscriptions and does not register media protocol',JSON.stringify(subscriptions())===JSON.stringify(baseline)&&!await protocol.isProtocolHandled('bunji'));
        check('startup cancellation keeps the persistent profile mapping',!!new ProfileRepository(app.getPath('userData')).findPrimary('test.qinghe'));
      }finally{Journal.prototype.migrate=migrate;}
      fs.writeFileSync(path.join(QA,'platform-report.json'),JSON.stringify({ok:true,checks,rendererErrors:errors},null,2));console.log(JSON.stringify({ok:true,checks},null,2));app.exit(0);return;
    }
    await js('document.querySelector("#library-characters .character-card button").click()');
    await wait(()=>controller.view().runtime.phase==='running','real character first rendered frame');
    const pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/pet.html'));
    check('the selected external role really renders through the legacy adapter',pet&&await pet.webContents.executeJavaScript('window.__petReady === true'));
    const identity=await pet.webContents.executeJavaScript('window.desket.characterPack()');
    check('loaded identity belongs to the imported role',identity.characterId==='test.qinghe'&&identity.name==='青禾');
    const running=controller.view().runtime,primary=new ProfileRepository(app.getPath('userData')).findPrimary('test.qinghe');
    check('real role runtime uses its persisted primary profile binding',running.profileId===primary.profile.profileId&&require('../dist/runtime/platform/contracts.cjs').is('uuid',running.instanceId));
    await wait(()=>js('document.getElementById("runtime-phase").textContent==="运行中"'),'runtime view');await screenshot('platform-running.png');
    await pet.webContents.executeJavaScript('window.desket.openPanel("workshop")');
    await wait(()=>BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().includes('/panel.html')),'panel for close confirmation');
    const panel=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/panel.html'));
    await wait(()=>panel.webContents.executeJavaScript('!!window.DesketWorkshop'),'workshop ready');
    await panel.webContents.executeJavaScript('window.__originalWorkshop=window.DesketWorkshop;window.DesketWorkshop={hasUnsavedChanges:()=>true,isBusy:()=>true};true');
    const execute=panel.webContents.executeJavaScript;let confirming=false,finishConfirmation,cancelled;
    panel.webContents.executeJavaScript=function(code,...args){
      if(code.includes('dirty:!!window.DesketWorkshop')){confirming=true;return new Promise(resolve=>finishConfirmation=()=>resolve({dirty:true,busy:true}));}
      return execute.call(this,code,...args);
    };
    try{
      const closing=js('window.platform.command("stop")');await wait(()=>confirming,'close confirmation');
      for(let i=0;i<5;i++)ipcMain.emit('pet:rendered',{sender:pet.webContents,senderFrame:pet.webContents.mainFrame});
      finishConfirmation();cancelled=await closing;
      check('late renderer receipts during confirmation do not escape as main-process exceptions',controller.view().runtime.phase==='running');
    }finally{panel.webContents.executeJavaScript=execute;}
    check('cancelled close leaves actual pet, input and writer lease running',cancelled.cancelled&&controller.view().runtime.phase==='running'&&controller.view().runtime.leaseHeld===true&&!pet.isDestroyed());
    await panel.webContents.executeJavaScript('window.DesketWorkshop=window.__originalWorkshop;true');
    await pet.webContents.executeJavaScript('window.desket.settings({height:341})');
    const {Companion}=require('../dist/runtime/companion-runtime.cjs'),stop=Companion.prototype.stop,S=require('../dist/runtime/state.cjs'),save=S.save;
    let stoppedCompanion,lateCompleted=false,jobFinished=false;
    Companion.prototype.stop=function(){
      if(!stoppedCompanion){stoppedCompanion=this;this.job('adapter-qa',async()=>{await new Promise(resolve=>setTimeout(resolve,120));this.change(data=>data.automaticMemory=false);lateCompleted=true;}).catch(()=>{}).finally(()=>jobFinished=true);}
      return stop.call(this);
    };
    S.save=(file,...args)=>{if(file===path.join(app.getPath('userData'),'characters/test.qinghe/state.json'))throw Error('isolated-save-fault');return save(file,...args);};
    const quitProbe=process.argv.includes('--platform-quit-probe'),originalQuit=app.quit;
    let failed,quitCalls=0,quitPrevented=false;
    if(quitProbe)app.quit=()=>quitCalls++;
    try{
      if(quitProbe){app.emit('before-quit',{preventDefault:()=>quitPrevented=true});await wait(()=>controller.view().runtime.phase==='save-failed','quit save failure');failed={error:controller.view().runtime.error};}
      else failed=await js('window.platform.command("stop")');
    }finally{S.save=save;Companion.prototype.stop=stop;}
    if(quitProbe)check('application quit is prevented when necessary saving fails',quitPrevented&&quitCalls===0);
    check('actual save failure stays paused, holds writer lease and waits for late work',!!failed.error&&controller.view().runtime.phase==='save-failed'&&controller.view().runtime.leaseHeld===true&&lateCompleted&&jobFinished&&!pet.isDestroyed()&&!pet.isVisible());
    check('stopped companion rejects late profile changes',stoppedCompanion.store.data.automaticMemory===true);
    await wait(()=>js('document.getElementById("runtime-phase").textContent.includes("保存失败")'),'paused error view');
    check('platform offers save retry and disables role display while paused',await js('document.getElementById("show-character").disabled&&!document.getElementById("stop-character").disabled&&document.getElementById("stop-character").textContent.includes("重试")'));
    await screenshot('platform-save-failed.png');
    let result;
    if(quitProbe){
      app.emit('before-quit',{preventDefault(){}});await wait(()=>quitCalls===1,'saved quit');
      check('application quit retries saving and closes without scheduling a relaunch',controller.view().runtime.phase==='idle'&&controller.view().runtime.leaseHeld===false);
      app.quit=originalQuit;result={closed:true};
    }else result=await js('window.platform.command("stop")');
    check('save and stop returns the platform to an idle state',result.closed===true&&controller.view().runtime.phase==='idle');
    const saved=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'characters/test.qinghe/state.json'),'utf8'));
    check('return preserves the imported role settings in its existing namespace',saved.settings.height===341);
    check('successful retry destroys real role windows and releases its writer lease',pet.isDestroyed()&&panel.isDestroyed()&&controller.view().runtime.leaseHeld===false);
    check('successful retry removes role subscriptions and media protocol, leaving platform input',JSON.stringify(subscriptions())===JSON.stringify(baseline)&&!await protocol.isProtocolHandled('bunji')&&(await js('window.platform.command("view")')).runtime.phase==='idle');
    const reopened=new ProfileRepository(app.getPath('userData')).bindPrimary({schemaVersion:1,characterId:'test.qinghe',packageVersion:'2.0.0'},{worldId:require('node:crypto').randomUUID()});
    check('profile identity survives reopen and a new version without changing the role save directory',reopened.binding.profile.profileId===running.profileId&&reopened.binding.instance.instanceId!==running.instanceId&&reopened.dataRoot===primary.dataRoot);
    check('platform renderer has no errors',errors.length===0);
    if(process.argv.includes('--frontend-bundles-probe')){
      const result=await js('window.platform.command("creative-studio",{mode:"author"})');
      check('creative workbench entry has moved out of the platform',!!result.error);
      const windowsBeforeGraph=BrowserWindow.getAllWindows().length;
      const graph=await js('(async()=>{const view=await window.platform.command("view");return window.platform.command("graph",{uiRevision:view.ui.revision});})()');assert.ok(!graph.error,graph.error);
      await wait(()=>js('!!document.querySelector("#page-graph")&&!!window.RelationshipGraphVendor?.Graph'),'relationship graph in platform');
      check('relationship graph loads in the existing platform window',BrowserWindow.getAllWindows().length===windowsBeforeGraph);
      await js('document.querySelector("[data-page=home]").click()');
      await wait(()=>js('!document.querySelector("#page-graph")'),'leave relationship graph');
    }
    fs.writeFileSync(path.join(QA,'platform-report.json'),JSON.stringify({ok:true,checks,rendererErrors:errors},null,2));console.log(JSON.stringify({ok:true,checks},null,2));app.exit(0);
  }catch(error){
    fs.writeFileSync(path.join(QA,'platform-report.json'),JSON.stringify({ok:false,checks,error:String(error.stack),rendererErrors:errors},null,2));console.error(error);app.exit(1);
  }
};

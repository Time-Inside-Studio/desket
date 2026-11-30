// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable typescript/no-this-alias */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {BrowserWindow}=require('electron');
module.exports=async function({app,characterLibrary,controller,QA,window,errors}){
  const checks=[],js=code=>window.webContents.executeJavaScript(code),reportFile=path.join(QA,'resources-report.json');
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  const Packs=require('../dist/runtime/character-pack.cjs'),W=require('./legacy-workshop.cts'),Labels=require('../dist/runtime/expression-label-store.cjs'),active=Packs.active,OriginalWorkshop=W.Workshop,OriginalLabels=Labels.ExpressionLabelStore;
  let store,labels,globalReads=0,disposals=0;
  const fail=error=>{Packs.active=active;W.Workshop=OriginalWorkshop;Labels.ExpressionLabelStore=OriginalLabels;fs.writeFileSync(reportFile,JSON.stringify({ok:false,pid:process.pid,checks,error:String(error?.stack||error),rendererErrors:errors},null,2));app.exit(1);};
  process.once('uncaughtException',fail);process.once('unhandledRejection',fail);
  const watchdog=setTimeout(()=>fail(Error('Isolated resources stage timed out')),25000);
  async function wait(fn,label){for(let n=0;n<200;n++){if(await fn())return;await new Promise(resolve=>setTimeout(resolve,30));}throw Error('Timed out: '+label);}
  try{
    await wait(()=>js('window.__platformReady===true'),'platform ready');
    check('empty platform leaves role resource modules dormant',controller.view().runtime.phase==='idle'&&!Object.keys(require.cache).some(file=>/[\\/]dist[\\/]runtime[\\/]resource-presets(?:-factory)?\.cjs$/.test(file)));
    const image=path.join(QA,'fixture.png'),folder=path.join(QA,'fixture'),body='user-'+'2'.repeat(32),selection={characterId:'test.resources',version:'1.0.0'};
    const png=await js('(()=>{const c=document.createElement("canvas");c.width=96;c.height=160;const x=c.getContext("2d");x.fillStyle="#88b6ac";x.fillRect(16,16,64,128);return c.toDataURL("image/png").split(",")[1];})()');
    fs.writeFileSync(image,Buffer.from(png,'base64'));require('./create-character-pack.cts').createStaticPack({root:folder,image,characterId:selection.characterId,name:'外观资源验证伙伴'});
    const file=path.join(folder,'appearance.json'),appearance=JSON.parse(fs.readFileSync(file,'utf8'));
    appearance.composition.assets={[body]:appearance.composition.assets.body};appearance.composition.poses.standing.bodies.base.default=body;fs.writeFileSync(file,JSON.stringify(appearance));
    const installed=controller.install(controller.preview(folder).token);check('resource package installs through the real library',!!installed&&characterLibrary.view().items.length===1);
    W.Workshop=class extends OriginalWorkshop{constructor(...args){super(...args);store=this;}};
    Labels.ExpressionLabelStore=class extends OriginalLabels{constructor(...args){super(...args);labels=this;}};
    let started;try{started=await js('window.platform.command("start",'+JSON.stringify(selection)+')');}finally{W.Workshop=OriginalWorkshop;Labels.ExpressionLabelStore=OriginalLabels;}
    check('explicit selected role reaches the actual first rendered frame',started.ok&&controller.view().runtime.phase==='running');
    await wait(()=>store&&labels,'bound appearance stores');
    const pack=characterLibrary.resolve(selection.characterId,selection.version),pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/pet.html'));
    check('workshop and labels share the selected appearance rather than a fallback',store.manifest===labels.manifest&&!!store.manifest.composition.assets[body]&&!store.presetFatal);
    check('workshop has an explicit composition context',store.composition!==require('../dist/runtime/composition.js')&&store.composition.outfitNames.base==='默认外观');
    Packs.active=()=>{globalReads++;throw Error('isolated-implicit-active-lookup');};
    check('bound builtin image resolves inside the selected installed pack',store.file(body)===pack.file('body.png'));
    await pet.webContents.executeJavaScript('window.desket.openPanel("workshop")');
    await wait(()=>BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().includes('/panel.html')),'workshop panel');
    const panel=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/panel.html'));
    await wait(()=>panel.webContents.executeJavaScript('!!window.DesketWorkshop'),'workshop UI');
    const loaded=await panel.webContents.executeJavaScript('window.desket.workshop("preset:load",{outfit:"base",pose:"standing"})');
    check('real workshop IPC loads a preset while active lookup is unavailable',!loaded.error&&loaded.project.states[0].layers.some(layer=>layer.frames.includes(body)));
    const renamed=await panel.webContents.executeJavaScript('window.desket.workshop("expression:rename",{kind:"presets",id:"amused",name:"合成微笑名称"})');
    check('real expression rename stays in the selected profile',renamed.expressionLabels?.presets.amused==='合成微笑名称'&&labels.file.startsWith(path.join(app.getPath('userData'),'characters',selection.characterId)+path.sep));
    const snapshot=await pet.webContents.executeJavaScript('window.desket.get()'),resource=await pet.webContents.executeJavaScript('window.desket.characterResource("appearance")');
    check('renderer resource IPC and labels retain selected identity',snapshot.characterPack.characterId===selection.characterId&&snapshot.expressionLabels.presets.amused==='合成微笑名称'&&!!resource.composition.assets[body]);
    check('tested runtime resource operations never consult active lookup',globalReads===0);
    const dispose=store.composition.dispose;store.composition.dispose=()=>{disposals++;return dispose();};
    const closed=await controller.stop({relaunch:false});
    check('normal save releases the owned workshop composition once',closed.closed&&disposals===1&&controller.view().runtime.leaseHeld===false&&BrowserWindow.getAllWindows().length===1);
    assert.throws(()=>store.composition.configure({}),/已释放/);check('released appearance context rejects reconfiguration',true);
    check('saved label file and primary profile remain intact',JSON.parse(fs.readFileSync(labels.file,'utf8')).presets.amused==='合成微笑名称'&&!!new (require('../dist/runtime/platform/profile-repository.cjs').ProfileRepository)(app.getPath('userData')).findPrimary(selection.characterId));
    check('no unexpected renderer errors or implicit lookups',errors.length===0&&globalReads===0);
    Packs.active=active;clearTimeout(watchdog);
    app.once('will-quit',()=>fs.writeFileSync(reportFile,JSON.stringify({ok:true,pid:process.pid,checks,rendererErrors:errors.length,globalReads,disposals,limitations:'One actual selected role only. Unit A/B resource tests do not establish two simultaneous role runtimes; state/dialogue/CharacterSession retain legacy dependencies.'},null,2)));app.quit();
  }catch(error){clearTimeout(watchdog);fail(error);}
};

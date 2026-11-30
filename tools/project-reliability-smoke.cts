// @ts-nocheck — Existing JavaScript contracts need explicit types.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
module.exports=async h=>{
  const checks=[],delay=ms=>new Promise(r=>setTimeout(r,ms)),report={ok:false,checks,errors:[]};
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  const wait=async fn=>{for(let i=0;i<150;i++){if(await fn())return;await delay(60);}throw Error('Window readiness timed out');};
  try{
    h.dismiss();h.setSettings({autoSleep:false,behaviorMode:'fixed'});await delay(300);
    h.speak({id:'exclusive-reminder-test',source:'pose-repeat-easter-egg',text:'先等我说完，这段本地独占台词没有结束。'});
    check('exclusive playback defers reminders', (await h.deliverReminder({id:'deferred-test',text:'等待展示',channel:'desktop'})).status==='deferred');
    h.clearGuard();h.dismiss();h.hidePet();
    check('hidden desktop defers reminders',(await h.deliverReminder({id:'hidden-test',text:'隐藏时保留',channel:'desktop'})).status==='deferred');
    h.showPet();await delay(300);
    check('visible desktop acknowledges actual reminder rendering',(await h.deliverReminder({id:'shown-test',text:'现在确实展示了这条本地提醒。',channel:'desktop'})).status==='presented');
    h.dismiss();h.openPanel('settings');await wait(()=>h.panel()?.webContents.executeJavaScript('window.__panelReady===true'));
    check('backup controls are present in preferences',await h.panel().webContents.executeJavaScript('!!document.querySelector("#data-options #data-preview")'));
    const context=require('../dist/runtime/role-context.cjs').effective(h.state,null);
    check('work clothes alone do not imply construction activity',context.scene==='home'&&!context.activity);
    h.openScene('crown');await wait(()=>h.sceneWindow()?.webContents.executeJavaScript('window.__sceneReady===true'));
    check('appearance overview exposes current state and controls',await h.sceneWindow().webContents.executeJavaScript('document.querySelector(".appearance-overview").textContent.includes("调整外观与锁定")'));
    check('busy scene defers without queuing a late reminder',(await h.deliverReminder({id:'busy-scene',text:'场景忙碌时暂缓。',channel:'desktop'})).status==='deferred');
    await h.sceneWindow().webContents.executeJavaScript('for(let i=0;i<20;i++)document.querySelector("#stage").click()');await delay(150);
    check('scene acknowledges its own visible reminder',(await h.deliverReminder({id:'scene-reminder',text:'场景中的可见提醒。',channel:'desktop'})).status==='presented');
    fs.mkdirSync(h.qa,{recursive:true});fs.writeFileSync(path.join(h.qa,'appearance-overview.png'),(await h.sceneWindow().webContents.capturePage()).toPNG());
    check('no renderer errors',h.errors.length===0);report.ok=true;
  }catch(error){report.errors.push(error.stack);}
  finally{report.errors.push(...h.errors);fs.mkdirSync(h.qa,{recursive:true});fs.writeFileSync(path.join(h.qa,'project-reliability-report.json'),JSON.stringify(report,null,2));h.finish(report.ok?0:1);}
};

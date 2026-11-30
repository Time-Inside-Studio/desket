// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Actual main/renderer pipeline, isolated --smoke-test saves and localhost models. */
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function run(h){
  const checks=[],requests=[];let action={signal:'explicit',basis:'present',timing:'start'},dialogue=null,server,plannerTimeout=false,plannerIntent='respond';
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async(fn,label)=>{for(let i=0;i<240;i++){if(await fn())return;await delay(50);}throw Error('Timed out: '+label);};
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  const js=(w,code)=>w.webContents.executeJavaScript(code);
  try{
    server=http.createServer(async(req,res)=>{
      let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);requests.push(body);
      if(plannerTimeout&&body.model==='appearance-planner')return;
      const content=body.model==='appearance-planner'?{expressions:['neutral'],intent:plannerIntent,interest:'topic',engagement:'normal',appearance:action}:dialogue||{segments:[{text:'先坐。',emotion:'neutral'},{text:'衣服换好了。',emotion:'neutral'}],appearanceSegment:1};
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(content)},finish_reason:'stop'}]}));
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));const url=`http://127.0.0.1:${server.address().port}/v1`;
    h.state.ai={...h.state.ai,baseUrl:url,model:'appearance-dialogue'};h.state.history=[];
    await h.companion.command('route:save',{role:'presentation',enabled:true,provider:'chat',baseUrl:url,model:'appearance-planner'});
    h.setSettings({autoSleep:false,behaviorMode:'fixed',mode:'original',outfit:'casual',pose:'standing',adultMode:true,sceneAutoBody:true,outfitSubstates:{casual:{standing:'original'}}});
    const before=requests.length,result=await h.sendChat('今天怎么样？');check('desktop turn succeeds',result.ok);
    await wait(()=>h.desktop()?.body.arousal==='aroused','desktop appearance commit');
    await wait(()=>js(h.pet(),"document.querySelector('#pet').dataset.outfit==='casual' && window.__petReady"),'desktop painted');
    check('exactly one expression request and one dialogue request',requests.length===before+2);
    check('dialogue receives approved body plan',requests.at(-1).messages.some(m=>m.content?.includes?.('本地已批准的表现计划')));
    const selected=h.desktop().settings.outfitSubstates.casual.standing;
    const saved=JSON.parse(fs.readFileSync(path.join(h.qa,'smoke-data/state.json'),'utf8'));
    check('temporary body substate is never persisted',saved.settings.outfitSubstates.casual.standing!==selected);
    await fs.promises.mkdir(h.qa,{recursive:true});await fs.promises.writeFile(path.join(h.qa,'appearance-desktop.png'),(await h.pet().webContents.capturePage()).toPNG());
    const prior=h.desktop().revision;
    action={signal:'neutral',basis:'present',timing:'start'};await h.sendChat('接着说吧。');await wait(()=>h.desktop().revision>prior,'neutral commit');
    check('neutral follow-up preserves body state',h.desktop().body.arousal==='aroused'&&h.desktop().settings.outfitSubstates.casual.standing===selected);
    action={signal:'ended',basis:'present',timing:'start'};await h.sendChat('先休息吧。');await wait(()=>h.desktop().body.arousal==='normal','desktop normal');
    const States=require('../dist/runtime/substate-catalog.cjs'),presets=require('../dist/runtime/resource-presets.cjs');
    const selectedState=()=>States.current(presets,h.desktop().settings);
    const semantic=(operation,extra={})=>({signal:'neutral',basis:'instruction',timing:'after-action',meaning:{actor:'character',mode:'request',operation},...extra});
    action=semantic('remove-upper');let semanticBefore=requests.length;
    await h.sendChat('上面那件先拿掉吧');await wait(()=>selectedState()?.traits.wear==='shirtless','natural upper removal');
    check('natural semantic request uses one planner and one dialogue call and preserves clothing family',requests.length===semanticBefore+2&&h.desktop().settings.outfit==='casual');
    action=semantic('restore-upper');await h.sendChat('给他披回去');await wait(()=>selectedState()?.traits.wear==='full','natural upper restoration');
    check('natural restoration returns to full wear',selectedState()?.traits.wear==='full');
    action=semantic('remove-pants',{outfit:'zenra'});semanticBefore=requests.length;const semanticState=JSON.stringify(h.desktop().view());
    const semanticHeld=await h.sendChat('下边那件也拿掉');
    check('semantic unsupported operation holds exactly and skips fictitious dialogue',semanticHeld.ok&&requests.length===semanticBefore+1&&JSON.stringify(h.desktop().view())===semanticState&&semanticHeld.notice.includes('没有单独'));
    await wait(()=>js(h.speech(),"document.querySelector('#text').textContent.length>0"),'failure speech visible');
    const manualResult=await js(h.pet(),"window.desket.appearanceManual({wear:'shirtless'})");
    check('manual selection clears the old failure diagnostic',manualResult.ok&&h.desktop().lastPreparation===null);
    await wait(()=>js(h.speech(),"document.querySelector('#text').textContent===''") ,'old failure speech cleared after manual selection');
    check('manual selection clears the obsolete failure bubble',true);
    await js(h.pet(),"window.desket.appearanceManual({wear:'full'})");
    action=semantic('remove-upper');await h.sendChat('先把上衣脱下来');await wait(()=>selectedState()?.traits.wear==='shirtless','shirtless before removing trousers');
    action=semantic('remove-pants');const underwearBefore=requests.length;
    const pantsResult=await h.sendChat('继续把裤子脱掉');await wait(()=>h.desktop().settings.outfit==='underwear','shirtless to underwear');
    await wait(()=>js(h.pet(),"document.querySelector('#pet').dataset.outfit==='underwear'&&window.__petReady"),'underwear rendered');
    check('continued trousers removal reaches real underwear artwork using the existing two calls',pantsResult.ok&&requests.length===underwearBefore+2&&h.desktop().settings.pose==='standing'&&selectedState().traits.opening==='closed');
    await fs.promises.writeFile(path.join(h.qa,'shirtless-to-underwear.png'),(await h.pet().webContents.capturePage()).toPNG());
    action=semantic('restore-pants');await h.sendChat('把原先那条裤子穿回去');await wait(()=>h.desktop().settings.outfit==='casual'&&selectedState()?.traits.wear==='shirtless','restore original trousers');
    check('restoring pants keeps the original clothing family and shirtless wear',selectedState().traits.wear==='shirtless'&&!h.desktop().settings.pantsReturn);
    action=semantic('restore-upper');await h.sendChat('再穿回上衣');await wait(()=>selectedState()?.traits.wear==='full','complete clothing round trip');
    check('upper restoration completes the clothing round trip',h.desktop().settings.outfit==='casual');
    h.setSettings({outfit:'casual',pose:'standing',wear:'full',outfitSubstates:{casual:{standing:'original'}}});
    action=null;dialogue={segments:[{text:'好了。',emotion:'surprised'}]};
    const actual=async(text,opening,arousal)=>{
      const before=requests.length,result=await h.sendChat({action:text,dialogue:''});check('actual action succeeds: '+text,result.ok);
      await wait(()=>selectedState()?.traits.opening===opening&&h.desktop().body.arousal===arousal,'actual '+text);
      check('local action shares existing two requests: '+text,requests.length===before+2);
    };
    await actual('（偷偷拉开示例角色的裤链，并让他勃起）','open','aroused');
    await wait(()=>js(h.pet(),"window.__faceState?.emotion==='surprised'"),'expression matches approved reply');
    check('explicit opening and body cause select the complete aroused substate with the reply expression',selectedState().name==='张开（勃起）');
    const appliedLog=JSON.parse(fs.readFileSync(path.join(h.qa,'smoke-data/model-logs.json'),'utf8')).rows.findLast(r=>r.role==='appearance-validation'&&r.diagnostic?.status==='applied')?.diagnostic;
    check('compound action logs the actual changed substate rather than a successful hold',appliedLog?.changed===true&&appliedLog.local===true&&appliedLog.opening==='open'&&appliedLog.substate==='张开（勃起）'&&appliedLog.body.arousal==='aroused');
    await actual('拉上他的裤链','closed','aroused');
    await actual('切换成正常状态','closed','normal');
    await actual('拉下裤链','open','normal');
    check('opening without a stated body cause stays normal',selectedState().name==='张开（正常）');
    await actual('切换到“张开（勃起）”','open','aroused');
    await actual('使示例角色恢复常态','open','normal');
    check('causal restoration changes the body once without closing the selected opening',selectedState().name==='张开（正常）');
    await actual('拉上他的裤链','closed','normal');
    await actual('切换成勃起','closed','aroused');
    await actual('拉下他的裤链','open','aroused');
    await actual('拉上他的裤链','closed','aroused');
    await actual('切换成正常状态','closed','normal');
    dialogue={segments:[{text:'打开了。',emotion:'surprised'},{text:'合好了。',emotion:'neutral'}],appearanceSegments:[0,1]};
    const tripleRevision=h.desktop().revision;
    await h.sendChat({action:'拉下裤链，并让他勃起，拉上裤链',dialogue:''});
    await wait(()=>h.desktop().revision===tripleRevision+1&&selectedState().name==='张开（勃起）','compound first event');
    check('three explicit changes retain the first complete state until the second reply segment',h.desktop().body.arousal==='aroused');
    await wait(()=>h.desktop().revision===tripleRevision+2&&selectedState().traits.opening==='closed','compound final event');
    check('later repeated opening dimension is applied in order rather than merged away',h.desktop().body.arousal==='aroused');
    await actual('切换成正常状态','closed','normal');
    const chainRevision=h.desktop().revision;
    await h.sendChat({action:'拉下他的裤链；拉上他的裤链',dialogue:''});
    await wait(()=>h.desktop().revision===chainRevision+1&&selectedState().traits.opening==='open','first action only');
    check('later action does not execute before its reply segment',h.desktop().revision===chainRevision+1);
    await wait(()=>h.desktop().revision===chainRevision+2&&selectedState().traits.opening==='closed','second action boundary');
    check('multiple actions commit in order at reply boundaries',h.desktop().body.arousal==='normal');
    const cancelRevision=h.desktop().revision;
    await h.sendChat({action:'拉下他的裤链；拉上他的裤链',dialogue:''});
    await wait(()=>h.desktop().revision===cancelRevision+1,'cancel first action');
    const unseen=[...h.desktop().pending.values()][0];
    await js(h.speech(),"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await wait(()=>h.desktop().pending.size===0,'close discards future action');
    const late=await js(h.pet(),`window.desket.appearanceCommit(${JSON.stringify({sessionId:unseen.sessionId,id:unseen.id,revision:unseen.revision})})`);
    check('closing reply discards unseen actions and rejects late commits',late.ok===false&&h.desktop().revision===cancelRevision+1&&selectedState().traits.opening==='open');
    await actual('拉上他的裤链','closed','normal');
    dialogue={segments:[{text:'先保持原样。',emotion:'neutral'}]};
    await js(h.pet(),"window.__savedAppearancePrepare=DesketAppearancePlayback.prepare;DesketAppearancePlayback.prepare=async()=>{throw Error('QA image unavailable')};true");
    const failureRevision=h.desktop().revision;
    try{
      const failedBefore=requests.length,failed=await h.sendChat({action:'拉下他的裤链',dialogue:''});
      check('image preload failure supplies a local held reply without generating a completion',failed.ok&&requests.length===failedBefore+1&&failed.notice.includes('未能完整加载'));
      check('failed images preserve current state and leave no deferred action',h.desktop().revision===failureRevision&&selectedState().traits.opening==='closed'&&h.desktop().pending.size===0);
    }finally{await js(h.pet(),"DesketAppearancePlayback.prepare=window.__savedAppearancePrepare;delete window.__savedAppearancePrepare");}
    dialogue=null;
    const revision=h.desktop().revision;action={signal:'explicit',basis:'present',timing:'start'};await h.sendChat('QQ 测试',{channel:'qq'});await delay(150);
    check('QQ never mutates local appearance',h.desktop().revision===revision&&h.desktop().body.arousal==='normal');
    const qqPlan=requests.at(-2);check('QQ planner receives no local body candidates',!qqPlan.messages.at(-1).content.includes('appearanceContext'));
    await js(h.speech(),"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await wait(()=>js(h.pet(),"window.desket.get().then(s=>!s.bodyInteractionBlocked)"),'desktop reply released before opening scene');
    h.openScene('crown');await wait(()=>h.sceneWindow()&&js(h.sceneWindow(),'window.__sceneReady===true'),'scene ready');
    action={signal:'explicit',basis:'present',timing:'start'};const scene=h.sceneWindow();
    const sceneTurn=await js(scene,"window.desket.chat('今天在家休息。')");check('scene chat succeeds',sceneTurn.ok);
    await wait(()=>h.scene()?.body.arousal==='aroused','scene appearance commit');
    await wait(()=>js(scene,'window.__appearanceControlsReady===true'),'scene appearance controls');
    await wait(()=>js(scene,"getComputedStyle(document.querySelector('#figure')).opacity==='1'"),'appearance fade complete');
    check('scene body changes remain isolated',h.desktop().body.arousal==='normal');
    await fs.promises.writeFile(path.join(h.qa,'appearance-scene.png'),(await scene.webContents.capturePage()).toPNG());
    action={signal:'neutral',basis:'action',timing:'start'};
    const actionBefore=requests.length;
    await js(scene,"document.querySelector('#action').value='给示例角色递一杯水。';document.querySelector('#message').value='喝点水吧。';document.querySelector('#form').requestSubmit()");
    await wait(()=>requests.length===actionBefore+2&&js(scene,"!document.querySelector('#send').disabled&&document.querySelector('#action').value===''"),'combined action turn');
    check('action and dialogue use the same planner and dialogue requests',requests.length===actionBefore+2);
    const current=JSON.parse(requests[actionBefore].messages.at(-1).content).currentInput;
    check('planner receives separate actual action and spoken words',current.action==='给示例角色递一杯水。'&&current.dialogue==='喝点水吧。');
    check('dialogue receives actual action semantics and the approved appearance plan',requests[actionBefore+1].messages.some(m=>m.content?.includes?.('实际行动描述当前发生'))&&requests[actionBefore+1].messages.some(m=>m.role==='user'&&m.content?.includes?.('【实际行动】\n给示例角色递一杯水。')));
    const actionOnlyBefore=requests.length;
    await js(scene,"document.querySelector('#action').value='把水杯放回桌上。';document.querySelector('#form').requestSubmit()");
    await wait(()=>requests.length===actionOnlyBefore+2&&js(scene,"!document.querySelector('#send').disabled&&document.querySelector('#action').value===''"),'action only turn');
    check('action-only input succeeds without invented dialogue',JSON.parse(requests[actionOnlyBefore].messages.at(-1).content).currentInput.dialogue==='');
    await js(scene,"document.querySelector('#pause-body').click()");
    await wait(()=>h.scene().body.arousal==='normal'&&js(scene,"document.getElementById('appearance').getAttribute('aria-busy')==='false'"),'body reset complete');
    check('resetting body restores normal without locking',!h.scene().locks.body);
    await js(scene,"document.querySelector('#lock-body').click()");await wait(()=>h.scene().locks.body,'explicit body lock');
    await js(scene,"window.desket.chat('继续聊聊今天。')");await delay(350);check('manual body lock wins over planner',h.scene().body.arousal==='normal');
    await js(scene,"window.desket.appearanceManual({unlock:'all'})");
    action={signal:'neutral',basis:'action',timing:'after-action',outfit:'work'};
    scene.webContents.sendInputEvent({type:'mouseMove',x:0,y:0});
    await js(scene,"window.desket.chat('换上工作服吧。')");
    check('after-action change does not run on response receipt',h.scene().settings.outfit==='casual');
    await wait(()=>h.scene().settings.outfit==='work','after-action clothing');
    check('clothing change preserves scene location',h.scene().location==='home');
    await wait(()=>js(scene,"window.__sceneReady && window.__scenePortrait.rig.bundle.settings.outfit==='work'"),'scene new portrait');
    const count=await js(scene,'window.__sceneSpeechState().queued.length');
    check('automatic change does not insert a touch line',count===0);
    action=null;dialogue={segments:[{text:'好了。',emotion:'surprised'}]};
    const sceneActual=await js(scene,"window.desket.chat({action:'拉下裤链',dialogue:''})");check('scene accepts the short actual action phrase',sceneActual.ok);
    await wait(()=>States.current(presets,h.scene().settings)?.name==='张开（正常）','scene open normal');
    await wait(()=>js(scene,"document.querySelector('#figure').dataset.emotion==='surprised'&&!document.querySelector('#bubble').hidden&&document.querySelector('#line').textContent==='好了。'"),'scene expression and reply');
    check('scene state, expression and generated reply agree',h.scene().body.arousal==='normal');
    await js(scene,"window.desket.chat({action:'拉上他的裤链',dialogue:''})");
    await wait(()=>States.current(presets,h.scene().settings)?.traits.opening==='closed','scene close');dialogue=null;
    action=semantic('remove-upper');
    await js(scene,"window.desket.chat('上面那件先拿掉吧，裤子保持。')");
    const C=require('../dist/runtime/composition.js');
    await wait(()=>C.wearing(presets,h.scene().settings)==='shirtless','working shirt removal');
    await wait(()=>js(scene,"document.getElementById('scene-wear').value==='shirtless'&&document.getElementById('scene-substate').selectedOptions[0]?.textContent==='常态'"),'independent wear control');
    check('shirt removal stays in the working clothes family and scene',h.scene().settings.outfit==='work'&&h.scene().location==='home');
    check('appearance selector exposes shirt removal under work',await js(scene,"document.getElementById('scene-outfit').value==='work'&&!Array.from(document.getElementById('scene-outfit').options).some(o=>o.value==='hanra')"));
    await wait(()=>js(scene,"getComputedStyle(document.querySelector('#figure')).opacity==='1'"),'shirtless fade complete');
    await js(scene,"document.getElementById('appearance').open=true");
    await js(scene,"new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))");
    await fs.promises.writeFile(path.join(h.qa,'clothing-work-shirtless.png'),(await scene.webContents.capturePage()).toPNG());
    await js(scene,"document.getElementById('scene-wear').value='full';document.getElementById('scene-wear').dispatchEvent(new Event('change'))");
    await wait(()=>C.wearing(presets,h.scene().settings)==='full','manual normal dress');
    await wait(()=>js(scene,"document.getElementById('appearance').getAttribute('aria-busy')==='false'"),'manual wear saved');
    await js(scene,"document.getElementById('scene-wear').value='shirtless';document.getElementById('scene-wear').dispatchEvent(new Event('change'))");
    await wait(()=>C.wearing(presets,h.scene().settings)==='shirtless','manual shirt removal');
    check('manual wear selection leaves all locks disabled',Object.values(h.scene().locks).every(v=>!v));
    await wait(()=>js(scene,"document.getElementById('appearance').getAttribute('aria-busy')==='false'"),'scene wear save complete');
    const sceneClothing=JSON.stringify(h.scene().settings);
    await js(scene,"document.querySelector('#lock-body').click()");await wait(()=>h.scene().locks.body,'explicit scene body lock');
    check('scene body lock does not change the selected appearance or lock clothes',JSON.stringify(h.scene().settings)===sceneClothing&&!h.scene().locks.outfit);
    await wait(()=>js(scene,"document.getElementById('appearance').getAttribute('aria-busy')==='false'"),'scene lock save complete');
    await js(scene,"document.querySelector('#lock-body').click()");await wait(()=>!h.scene().locks.body,'scene body unlock');
    scene.close();await wait(()=>!h.sceneWindow(),'scene close');
    check('completed clothes return to desktop; temporary body does not',h.state.settings.outfit==='work'&&h.desktop().body.arousal==='normal');
    check('completed shirt removal returns to desktop in its original family',C.wearing(presets,h.desktop().settings)==='shirtless'&&h.desktop().settings.outfit==='work');
    await h.companion.command('route:save',{role:'presentation',enabled:false});const n=requests.length;
    await h.sendChat('说句话吧。');check('disabled planner makes only original dialogue request',requests.length===n+1&&h.desktop().body.arousal==='normal');
    h.openPanel('interaction');await wait(()=>h.panel()&&js(h.panel(),'window.__appearanceControlsReady===true'),'desktop appearance controls');
    await js(h.panel(),"document.querySelector('#appearance summary').scrollIntoView({block:'center'})");await delay(150);
    await fs.promises.writeFile(path.join(h.qa,'appearance-entry.png'),(await h.panel().webContents.capturePage()).toPNG());
    await js(h.panel(),"document.querySelector('#scene-outfit').value='casual';document.querySelector('#scene-outfit').dispatchEvent(new Event('change'))");
    await wait(()=>h.desktop().settings.outfit==='casual','manual desktop clothes');
    check('desktop appearance selector applies clothes without locking',h.state.settings.outfit==='casual'&&Object.values(h.desktop().locks).every(v=>!v));
    await wait(()=>js(h.panel(),"document.querySelector('#appearance').getAttribute('aria-busy')==='false'"),'desktop control save complete');
    const desktopClothing=JSON.stringify(h.desktop().settings);
    await js(h.panel(),"document.querySelector('#lock-outfit').click()");await wait(()=>h.desktop().locks.outfit,'explicit desktop clothing lock');
    check('desktop lock checkbox only locks the selected dimension without changing clothes',!h.desktop().locks.body&&!h.desktop().locks.pose&&JSON.stringify(h.desktop().settings)===desktopClothing);
    await wait(()=>js(h.panel(),"document.querySelector('#appearance').getAttribute('aria-busy')==='false' && !document.querySelector('#resume-auto').disabled"),'desktop lock control save complete');
    await js(h.panel(),"document.querySelector('#appearance').open=true;document.querySelector('.appearance-locks').scrollIntoView({block:'center'})");
    await delay(150);
    check('independent lock controls remain visible inside the viewport',await js(h.panel(),"(()=>{const r=document.querySelector('.appearance-locks').getBoundingClientRect();return r.width>0&&r.top>=0&&r.bottom<=innerHeight})()"));
    await fs.promises.writeFile(path.join(h.qa,'independent-appearance-locks.png'),(await h.panel().webContents.capturePage()).toPNG());
    await js(h.panel(),"document.querySelector('#resume-auto').click()");await wait(()=>!h.desktop().locks.outfit,'resume automatic desktop');
    check('desktop unlock-all control releases explicit locks and preserves clothing',!h.desktop().locks.outfit&&JSON.stringify(h.desktop().settings)===desktopClothing);
    dialogue={segments:[{text:'好了。',emotion:'neutral'}]};const disabledBefore=requests.length;
    const disabledActual=await h.sendChat({action:'拉下他的裤链',dialogue:''});
    await wait(()=>selectedState()?.name==='张开（正常）','local action with planner disabled');
    check('explicit action works with planner disabled using only the dialogue request',disabledActual.ok&&requests.length===disabledBefore+1);
    await h.sendChat({action:'拉上裤链',dialogue:''});
    await wait(()=>selectedState()?.traits.opening==='closed','close before garment fallback');
    const topBefore=requests.length;
    const localTop=await h.sendChat({action:'脱下示例角色的上衣',dialogue:''});
    await wait(()=>C.wearing(presets,h.desktop().settings)==='shirtless','local top removal without planner');
    check('actual upper garment changes commit with the planner disabled',localTop.ok&&requests.length===topBefore+1);
    await h.sendChat({action:'穿回上衣',dialogue:''});
    await wait(()=>C.wearing(presets,h.desktop().settings)==='full','local top restoration');
    await h.companion.command('route:save',{role:'presentation',enabled:true,timeoutMs:1000});plannerTimeout=true;
    const timeoutBefore=requests.length,timeoutResult=await h.sendChat({action:'脱下示例角色的上衣',dialogue:''});
    await wait(()=>C.wearing(presets,h.desktop().settings)==='shirtless','local top after actual planning timeout');
    check('a real planning timeout still executes the supported local action without retry',timeoutResult.ok&&requests.length===timeoutBefore+2&&h.companion.store.data.usage.presentation.lastError);
    plannerTimeout=false;await h.companion.command('route:save',{role:'presentation',enabled:false});
    await h.sendChat({action:'穿回上衣',dialogue:''});await wait(()=>C.wearing(presets,h.desktop().settings)==='full','restore after timeout');
    const pantsBefore=requests.length,unchangedDesktop=JSON.stringify(h.desktop().view());
    const unsupportedPants=await h.sendChat({action:'脱下示例角色的裤子',dialogue:''});
    check('unsupported trouser removal keeps desktop appearance and never requests invented completion text',unsupportedPants.ok&&requests.length===pantsBefore&&JSON.stringify(h.desktop().view())===unchangedDesktop&&unsupportedPants.notice.includes('没有单独')&&!unsupportedPants.spokenText.includes('已经完成'));
    await js(h.pet(),'window.desket.openMini()');
    const miniWindow=()=>require('electron').BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/mini.html'));
    await wait(()=>miniWindow()&&js(miniWindow(),'window.__miniReady'),'mini ready for failure notice');
    await js(miniWindow(),"document.querySelector('#action').value='脱下裤子';document.querySelector('#form').requestSubmit()");
    await wait(()=>js(miniWindow(),"document.querySelector('#status').textContent.includes('没有单独')"),'mini failure notice visible');
    await js(h.pet(),"window.desket.appearanceManual({wear:'shirtless'})");
    await wait(()=>js(miniWindow(),"!document.querySelector('#status').textContent.includes('没有单独')"),'mini failure notice cleared');
    check('manual clothing changes clear the cached desktop composer notice',true);
    await js(miniWindow(),'window.desket.closeMini()');
    await js(h.pet(),"window.desket.appearanceManual({wear:'full'})");
    h.setSettings({sceneAutoBody:false});const disabledAutomaticBefore=requests.length;
    const disabledAutomatic=await h.sendChat({action:'脱下上衣',dialogue:''});
    check('disabled automatic appearance reports the held action without a model completion request',disabledAutomatic.ok&&requests.length===disabledAutomaticBefore&&disabledAutomatic.notice.includes('已关闭')&&C.wearing(presets,h.desktop().settings)==='full');
    h.setSettings({sceneAutoBody:true});
    await js(h.speech(),"document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape'}))");
    await wait(()=>js(h.pet(),"window.desket.get().then(s=>!s.bodyInteractionBlocked)"),'unsupported reply released before scene');
    h.openScene('crown');await wait(()=>h.sceneWindow()&&js(h.sceneWindow(),'window.__sceneReady'),'unsupported scene ready');
    const unchangedScene=JSON.stringify(h.scene().view()),scenePantsBefore=requests.length;
    await js(h.sceneWindow(),"document.querySelector('#action').value='脱下示例角色的裤子';document.querySelector('#form').requestSubmit()");
    await wait(()=>js(h.sceneWindow(),"!document.querySelector('#send').disabled&&document.querySelector('#chat-status').textContent.includes('没有单独')"),'visible unsupported scene notice');
    check('unsupported scene actions retain appearance and show a visible composer notice',requests.length===scenePantsBefore&&JSON.stringify(h.scene().view())===unchangedScene);
    await js(h.sceneWindow(),"window.desket.appearanceManual({wear:'shirtless'})");
    await wait(()=>js(h.sceneWindow(),"document.querySelector('#chat-status').textContent===''&&document.querySelector('#appearance-error').textContent===''&&document.querySelector('#bubble').hidden"),'stale scene failure notice and bubble cleared');
    check('manual clothing changes clear the scene composer notice and failure bubble',true);
    h.sceneWindow().close();await wait(()=>!h.sceneWindow(),'unsupported scene closed');
    await h.companion.command('route:save',{role:'presentation',enabled:true,provider:'chat',baseUrl:url,model:'appearance-planner'});
    action=null;dialogue={segments:[{text:'好了。',emotion:'neutral'}]};
    for(const outfit of ['work','casual','shirt','suit']){
      h.setSettings({sceneAutoBody:true});
      const setup=await js(h.pet(),`window.desket.appearanceManual(${JSON.stringify({outfit,pose:'standing',shoes:false,resetBody:true,wear:'full'})})`);
      check('manual UI selects '+outfit+' before clothing regression: '+JSON.stringify(setup),setup.ok&&h.desktop().settings.outfit===outfit);
      if(C.separatesWear(outfit)){await actual('脱下上衣','closed','normal');await wait(()=>selectedState().traits.wear==='shirtless',outfit+' upper garment actually committed');}
      await actual('拉下裤链','open','normal');await actual('让他勃起','open','aroused');await actual('拉上裤链','closed','aroused');
      check(outfit+' keeps its clothing family through the actual open/reaction/close pipeline',h.desktop().settings.outfit===outfit&&selectedState().traits.wear===(C.separatesWear(outfit)?'shirtless':'full'));
    }
    await js(h.pet(),"window.desket.appearanceManual({outfit:'work',pose:'standing',shoes:false,resetBody:true,wear:'full'})");
    plannerIntent='decline';action=null;dialogue={segments:[{text:'等会儿再说。',emotion:'neutral'}]};
    for(let i=0;i<2;i++){await h.sendChat('请脱掉上衣');check('appearance request refusal '+(i+1)+' keeps clothing unchanged',selectedState().traits.wear==='full');}
    const thirdBefore=requests.length;await h.sendChat('请脱掉上衣');await wait(()=>selectedState().traits.wear==='shirtless','third request accepted and rendered');
    check('third continued request accepts with preloaded art and no extra dialogue call',requests.length===thirdBefore+1);
    await js(h.pet(),"window.desket.appearanceManual({wear:'full',resetBody:true})");
    await h.companion.command('route:save',{role:'presentation',enabled:false});
    for(let i=0;i<2;i++)await h.sendChat('请脱掉上衣');
    const disabledThird=requests.length;await h.sendChat('请脱掉上衣');await wait(()=>selectedState().traits.wear==='shirtless','third local request commits without a planner');
    check('bounded local acceptance also commits with the planner disabled and no external request',requests.length===disabledThird);
    plannerIntent='respond';dialogue=null;
    await js(h.pet(),"window.desket.appearanceManual({wear:'full',resetBody:true})");
    await h.companion.command('route:save',{role:'presentation',enabled:true,provider:'chat',baseUrl:url,model:'appearance-planner'});
    h.setSettings({adultMode:false});action=null;
    const gatedBefore=requests.length,gated=await h.sendChat('把上衣脱了');
    check('private-gated upper request reports its blocker without generating fictitious completion',gated.ok&&gated.notice.includes('私人素材')&&selectedState().traits.wear==='full'&&requests.length===gatedBefore+1);
    h.setSettings({adultMode:true});await h.sendChat('现在就脱');await wait(()=>selectedState().traits.wear==='shirtless','short continuation commits after private assets are enabled');
    check('short continuation after enabling private assets commits through the actual desktop renderer',selectedState().traits.wear==='shirtless');
    const renderCoverage=await js(h.pet(),`(async()=>{
      const state=await window.desket.get(),manifest=await fetch('../assets/manifest.json').then(r=>r.json()),C=DesketComposition;
      const rig=new C.Rig(manifest,file=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src='../assets/'+file;}));
      const failures=[];let count=0;
      try{for(const scope of Object.keys(state.appearanceEdits.substates)){
        const [pose,outfit]=scope.split(':'),rows=C.appearanceOptions(state.appearanceEdits,outfit,pose);
        if(state.appearanceEdits.entries[scope])rows.push({id:'default'});
        for(const row of rows){
          const settings={...state.settings,mode:'original',outfit,pose,adultMode:true,shoes:false,outfitSubstates:{[outfit]:{[pose]:row.id}}};
          await rig.update({...state,sleeping:false,settings,renderPose:pose});count++;
          if(!rig.bundle||rig.bundle.fallback||rig.bundle.failed.length||rig.error||row.id!=='original'&&!rig.bundle.edit)failures.push({scope,id:row.id,name:row.name});
        }
      }}finally{rig.dispose();}return {count,failures};
    })()`);
    check('all 480 built-in, original and default states load through the real image renderer',renderCoverage.count===480&&!renderCoverage.failures.length);
    fs.writeFileSync(path.join(h.qa,'substate-render.json'),JSON.stringify(renderCoverage,null,2));
    check('no renderer errors',h.errors.length===0);
    fs.writeFileSync(path.join(h.qa,'appearance-report.json'),JSON.stringify({ok:true,checks,requestCount:requests.length,errors:h.errors},null,2));
    console.log(JSON.stringify({ok:true,checks},null,2));server.closeAllConnections();server.close();h.finish(0);
  }catch(error){
    const scene=h.sceneWindow(),debug={desktop:h.desktop()?.view(),session:h.scene()?.view(),pending:h.scene()&&[...h.scene().pending.values()]};
    debug.desktopPending=h.desktop()&&[...h.desktop().pending.values()].map(event=>({id:event.id,revision:event.revision,replyId:event.replyId}));
    if(h.pet()&&!h.pet().isDestroyed())debug.pet=await js(h.pet(),'(async()=>{const s=await window.desket.get();return {hidden:document.hidden,ready:window.__petReady,notice:document.querySelector("#system-status")?.textContent,lastSpeech:s.lastSpeech,desktop:s.desktopAppearance};})()').catch(e=>({error:e.message}));
    if(scene&&!scene.isDestroyed())debug.renderer=await js(scene,'({bubble:window.__sceneBubbleState(),appearance:window.__sceneAppearanceState()})').catch(()=>null);
    fs.mkdirSync(h.qa,{recursive:true});fs.writeFileSync(path.join(h.qa,'appearance-report.json'),JSON.stringify({ok:false,checks,error:String(error.stack),errors:h.errors,debug},null,2));
    console.error(error);server?.closeAllConnections();server?.close();h.finish(1);
  }
};

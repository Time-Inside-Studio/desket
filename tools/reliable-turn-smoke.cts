// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Isolated window acceptance, no real provider or personal saves. */
module.exports=async function(h){
  const {state,companion,S,stateFile,fs,path,QA,art,dataDir,journal,smokeConsoleErrors,openPanel,setSettings,setRenderActivity,sendChat,openLongChat,openScene,dismissChatForDrag}=h;
  const report={checks:[],requests:[],errors:[]};
  const check=(name,ok)=>{report.checks.push({name,ok:!!ok});if(!ok)throw Error(name);};
  const delay=ms=>new Promise(r=>setTimeout(r,ms));
  const wait=async(fn,limit=320)=>{for(let i=0;i<limit;i++){if(await fn())return;await delay(25);}throw Error('Timed out: '+fn.toString());};
  let server,restoreSpeech,held=null,parts=[{text:'谢了，你在就好。',emotion:'amused'}],legacyText=null,planned=['surprised','amused'],planFinish='stop';
  try{
    await wait(()=>h.hit()&&h.speech()?.__ready);
    setSettings({autoSleep:false,behaviorMode:'fixed',pose:'standing',outfit:'work',expression:'lookingRight'});
    state.sleepOverride={value:false,until:Date.now()+600000};
    companion.change(d=>{d.automaticMemory=false;d.routes.presentation.enabled=false;});
    server=require('node:http').createServer(async(req,res)=>{
      let bytes='';for await(const b of req)bytes+=b;const body=JSON.parse(bytes);report.requests.push({model:body.model,max_tokens:body.max_tokens});
      const content=body.model==='planner'?JSON.stringify({expressions:planned,intent:'respond',interest:'user',engagement:'normal'}):legacyText??JSON.stringify({segments:parts});
      res.end(JSON.stringify({choices:[{finish_reason:body.model==='planner'?planFinish:'stop',message:{content}}]}));
    });
    await new Promise(r=>server.listen(0,'127.0.0.1',r));
    const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
    state.ai={...state.ai,baseUrl,model:'dialogue'};h.setKey('local-test');
    companion.change(d=>{d.routes.presentation={enabled:true,provider:'chat',baseUrl,model:'planner'};});
    openPanel('settings');await wait(()=>h.panel()?.webContents.executeJavaScript('window.__panelReady&&window.__companionReady'));
    await h.panel().webContents.executeJavaScript('document.querySelector("[data-tab=settings]").click();document.querySelector("#companion-options").open=true');
    await wait(()=>h.panel().webContents.executeJavaScript('document.querySelector("form[data-role=presentation]").elements.model.value==="planner"'));
    check('planning controls load migrated defaults',await h.panel().webContents.executeJavaScript('(()=>{const f=document.querySelector("form[data-role=presentation]");return f.elements.maxOutputTokens.value==="10000"&&f.elements.timeoutSeconds.value==="12";})()'));
    check('dialogue default is 20k and both token inputs have no fixed maximum',await h.panel().webContents.executeJavaScript('(()=>{const a=document.querySelector("#maxOutputTokens"),b=document.querySelector("form[data-role=presentation]").elements.maxOutputTokens;return a.value==="20000"&&a.min==="1"&&b.min==="1"&&!a.hasAttribute("max")&&!b.hasAttribute("max");})()'));
    await h.panel().webContents.executeJavaScript('(()=>{const f=document.querySelector("form[data-role=presentation]");f.elements.maxOutputTokens.value="65536";f.elements.timeoutSeconds.value="18.5";f.elements.maxOutputTokens.dispatchEvent(new Event("input",{bubbles:true}));f.requestSubmit();})()');
    await wait(()=>companion.store.data.routes.presentation.maxOutputTokens===65536);
    check('planning custom budget and timeout persist through the actual form',companion.store.data.routes.presentation.timeoutMs===18500&&report.requests.length===0);
    await h.panel().webContents.executeJavaScript('document.querySelector("#chat-options").open=true;document.querySelector("#maxOutputTokens").value="100000";document.querySelector("#ai-form").requestSubmit()');
    await wait(()=>state.ai.maxOutputTokens===100000);
    check('dialogue accepts an independent custom budget without generating',companion.store.data.routes.presentation.maxOutputTokens===65536&&report.requests.length===0);
    check('custom ceilings survive disk reload',S.load(stateFile).ai.maxOutputTokens===100000&&JSON.parse(fs.readFileSync(companion.store.file,'utf8')).routes.presentation.maxOutputTokens===65536);
    const invalidPlanning=await h.panel().webContents.executeJavaScript('window.desket.companion("route:save",{role:"presentation",maxOutputTokens:0})');
    check('invalid custom budget leaves saved planning settings intact',!!invalidPlanning.error&&companion.store.data.routes.presentation.maxOutputTokens===65536);
    await h.panel().webContents.executeJavaScript('document.querySelector("form[data-role=presentation]").scrollIntoView({block:"start"})');await delay(100);
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'planning-settings.png'),(await h.panel().webContents.capturePage()).toPNG());
    h.panel().hide();setRenderActivity();
    await h.pet().webContents.executeJavaScript(`(()=>{const proto=DesketComposition.Rig.prototype,draw=proto.draw;proto.draw=function(...a){draw.apply(this,a);const b=a[7]||this.bundle;if(b)window.__drawnReliable={ids:[...b.face],loaded:b.face.every(id=>!id||!!b.images[id])};};})()`);
    const send=h.speech().webContents.send.bind(h.speech().webContents);
    restoreSpeech=()=>{h.speech().webContents.send=send;};
    h.speech().webContents.send=(channel,...args)=>{if(channel==='pet:speech'){held=args[0];return;}return send(channel,...args);};
    const result=await sendChat('今天好吗？');
    check('exactly one planner and one dialogue request',result.ok&&report.requests.length===2);
    check('saved planning ceiling reaches the actual request',report.requests[0].max_tokens===65536&&report.requests[1].max_tokens===512);
    check('structured text and expression publish atomically',h.lastSpeech().text===parts[0].text&&h.lastSpeech().presentation.length===1&&h.lastSpeech().presentation[0].emotion==='amused');
    await delay(200);
    check('waiting for text surface keeps manual idle face',await h.pet().webContents.executeJavaScript("window.__faceState?.emotion==='lookingRight'&&!window.__faceState.active"));
    restoreSpeech();restoreSpeech=null;send('pet:speech',held);
    await wait(()=>h.pet().webContents.executeJavaScript(`window.__faceState?.emotion==='amused'&&window.__drawnReliable?.loaded&&window.__drawnReliable.ids.includes(${JSON.stringify(art.poses.standing.runtimeEyes.happy)})`));
    check('visible text activates loaded happy eyes',await h.pet().webContents.executeJavaScript(`window.__drawnReliable.ids.includes(${JSON.stringify(art.poses.standing.runtimeEyes.happy)})`));
    h.speech().hide();setRenderActivity();await delay(100);
    const paused=await h.speech().webContents.executeJavaScript('window.__speechState().progress');
    await delay(250);
    const still=await h.speech().webContents.executeJavaScript('window.__speechState().progress');
    check('hidden speech freezes elapsed time and offset',paused.elapsed===still.elapsed&&paused.offset===still.offset);
    check('hidden speech stops mouth animation',await h.pet().webContents.executeJavaScript('!window.__faceState.speaking'));
    h.speech().showInactive();setRenderActivity();
    await wait(async()=>{const next=await h.speech().webContents.executeJavaScript('window.__speechState().progress');return next.elapsed>still.elapsed;});
    check('resume continues the same message',h.lastSpeech().id===result.id);
    await h.speech().webContents.executeJavaScript('document.querySelector("#line").click()');await delay(100);
    check('full-text click stops mouth but preserves reading expression',await h.pet().webContents.executeJavaScript("window.__faceState.emotion==='amused'&&!window.__faceState.speaking"));
    await wait(()=>h.pet().webContents.executeJavaScript("window.__faceState?.emotion==='lookingRight'&&!window.__faceState.active"));
    check('reading end restores selected idle face',true);
    for(const pose of ['standing','sitting']){
      setSettings({pose,expression:'custom',expressionEyes:Object.keys(art.poses[pose].expressionEyes)[0],expressionMouth:Object.keys(art.poses[pose].expressionMouths)[0]});
      const before=report.requests.length;await sendChat('陪我坐一会儿好吗？');
      await wait(()=>h.pet().webContents.executeJavaScript(`document.querySelector('#pet').dataset.pose===${JSON.stringify(pose)}&&window.__faceState?.emotion==='amused'&&window.__drawnReliable?.loaded&&window.__drawnReliable.ids.includes(${JSON.stringify(art.poses[pose].runtimeEyes.happy)})`));
      check(pose+' draws semantic eyes over custom idle with two calls',report.requests.length===before+2);
    }
    parts=[{text:'你现在安全了吗？',emotion:'comic'}];
    await sendChat('我被别人揍了');check('harm context corrects a valid but inappropriate expression',h.lastSpeech().presentation.every(s=>s.emotion==='concern'));
    parts=[{text:'我听着。',emotion:'unknown'}];
    await sendChat('说说今天吧');check('invalid label retains valid dialogue and valid current plan',h.lastSpeech().text==='我听着。'&&h.lastSpeech().presentation[0].emotion==='surprised');
    planned=['shy','wry'];planFinish='length';legacyText='坐吧，我听着。';const beforeLegacy=report.requests.length;
    await sendChat('示例角色，你好可爱。');
    check('complete plan at length limit keeps shyness with exactly two requests',report.requests.length===beforeLegacy+2&&h.lastSpeech().presentation[0].emotion==='shy');legacyText=null;planFinish='stop';
    parts=[{text:'别这么夸我，',emotion:'shy'},{text:'我听着。',emotion:'neutral'}];
    setSettings({expression:'auto',pose:'standing'});await sendChat('示例角色，你好可爱。');
    await wait(()=>h.speech().webContents.executeJavaScript('window.__speechState().progress?.holding'));
    await wait(()=>h.pet().webContents.executeJavaScript("window.__faceState.emotion==='shy'&&!window.__faceState.speaking"));
    const hold=await h.speech().webContents.executeJavaScript('window.__speechState().progress');
    check('desktop semantic hold stops revealing next fragment and mouth',hold.offset===parts[0].text.length&&!hold.speaking&&await h.pet().webContents.executeJavaScript("window.__faceState.emotion==='shy'&&!window.__faceState.speaking"));
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'emotion-desktop-hold.png'),(await h.pet().webContents.capturePage()).toPNG());
    await wait(()=>h.speech().webContents.executeJavaScript(`window.__speechState().progress?.offset>${parts[0].text.length}`));
    const afterHold=await h.speech().webContents.executeJavaScript('window.__speechState().progress');report.desktopStage={start:hold.stageStarted,nextStage:afterHold.stageStarted,duration:afterHold.stageStarted-hold.stageStarted};
    check('actual desktop stage lasts at least 800 active ms',report.desktopStage.duration>=800);
    openLongChat();await wait(()=>h.longChat()?.isVisible());await wait(()=>h.longChat().webContents.executeJavaScript('window.__longChatReady===true'));
    await sendChat('示例角色，你好可爱。');
    await wait(()=>h.longChat().webContents.executeJavaScript('window.__longChatHead.player.clock?.holding'));
    await wait(()=>h.longChat().webContents.executeJavaScript("(()=>{const a=window.__longChatHead,b=a.rig.bundle;return a.face.emotion==='shy'&&a.face.blush&&!a.face.speaking&&b.face.includes(b.info.runtimeEyes.shy)&&b.face.includes(b.info.runtimeBlush)&&b.face.every(id=>!id||!!b.images[id]);})()"));
    check('chat avatar holds shy eyes blush and closed mouth',await h.longChat().webContents.executeJavaScript("(()=>{const a=window.__longChatHead,b=a.rig.bundle;return a.face.emotion==='shy'&&a.face.blush&&!a.face.speaking&&b.face.includes(b.info.runtimeEyes.shy)&&b.face.includes(b.info.runtimeBlush)&&b.face.every(id=>!id||!!b.images[id]);})()"));
    fs.writeFileSync(path.join(QA,'emotion-chat-avatar.png'),(await h.longChat().webContents.capturePage()).toPNG());
    const avatarBefore=await h.longChat().webContents.executeJavaScript('(()=>{const a=window.__longChatHead;a.pause();return a.player.clock.remainingHold;})()');await delay(150);
    check('avatar pause freezes hold',await h.longChat().webContents.executeJavaScript(`window.__longChatHead.player.clock.remainingHold===${avatarBefore}`));
    await h.longChat().webContents.executeJavaScript('window.__longChatHead.resume()');
    await wait(()=>h.longChat().webContents.executeJavaScript("document.querySelector('#chat-head').dataset.emotion==='neutral'"));check('avatar resumes into next semantic stage',true);
    h.longChat().close();await delay(100);
    dismissChatForDrag();openScene('crown');await wait(()=>h.sceneWindow()?.isVisible());await wait(()=>h.sceneWindow().webContents.executeJavaScript('window.__sceneReady===true'));
    await h.sceneWindow().webContents.executeJavaScript('for(let i=0;i<20;i++)document.querySelector("#stage").click()');
    parts=[{text:'谢了。',emotion:'amused'},{text:'小心脚下。',emotion:'concern'}];
    await sendChat('陪我说说话',h.sceneOptions());
    await wait(()=>h.sceneWindow().webContents.executeJavaScript("window.__scenePortrait.face?.emotion==='amused'"));
    await h.sceneWindow().webContents.executeJavaScript('document.querySelector("#stage").click()');
    await wait(()=>h.sceneWindow().webContents.executeJavaScript("(()=>{const p=window.__scenePortrait,b=p.rig.bundle;return p.face?.emotion==='concern'&&b.face.includes(b.info.runtimeEyes.sad)&&b.face.every(id=>!id||!!b.images[id]);})()"));
    check('scene advances to exact sentence offsets',true);
    fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'reliable-turn-scene.png'),(await h.sceneWindow().webContents.capturePage()).toPNG());
    await h.sceneWindow().webContents.executeJavaScript('for(let i=0;i<20;i++)document.querySelector("#stage").click()');
    parts=[{text:'别这么夸我，',emotion:'flushed'},{text:'我听着。',emotion:'neutral'}];await sendChat('示例角色，你好可爱。',h.sceneOptions());
    await wait(()=>h.sceneWindow().webContents.executeJavaScript('window.__sceneSpeechState().playback?.holding'));
    await wait(()=>h.sceneWindow().webContents.executeJavaScript("(()=>{const p=window.__scenePortrait,b=p.rig.bundle;return p.face.emotion==='flushed'&&!p.face.speaking&&b.face.includes(b.info.runtimeEyes.shy)&&b.face.includes(b.info.expressionBlush['脸红'])&&b.face.every(id=>!id||!!b.images[id]);})()"));
    check('scene draws flushed blush with closed mouth during hold',await h.sceneWindow().webContents.executeJavaScript("(()=>{const p=window.__scenePortrait,b=p.rig.bundle;return p.face.emotion==='flushed'&&!p.face.speaking&&b.face.includes(b.info.runtimeEyes.shy)&&b.face.includes(b.info.expressionBlush['脸红'])&&b.face.every(id=>!id||!!b.images[id]);})()"));
    fs.writeFileSync(path.join(QA,'emotion-scene-hold.png'),(await h.sceneWindow().webContents.capturePage()).toPNG());
    const sceneBefore=await h.sceneWindow().webContents.executeJavaScript('document.querySelector("#bubble").dispatchEvent(new Event("pointerenter"));window.__sceneSpeechState().playback.elapsed');await delay(150);
    check('scene hover freezes hold',await h.sceneWindow().webContents.executeJavaScript(`window.__sceneSpeechState().playback.elapsed===${sceneBefore}`));
    await h.sceneWindow().webContents.executeJavaScript('document.querySelector("#bubble").dispatchEvent(new Event("pointerleave"))');
    await wait(()=>h.sceneWindow().webContents.executeJavaScript("window.__scenePortrait.face.emotion==='neutral'"));check('scene resumes into next semantic stage',true);
    check('no renderer console errors',smokeConsoleErrors.length===0);
    report.ok=true;
  }catch(error){report.ok=false;report.error=error.stack;}
  finally{
    restoreSpeech?.();server?.closeAllConnections();server?.close();
    report.errors=smokeConsoleErrors;report.dataDir=dataDir;
    await journal?.flush();fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'reliable-turn-report.json'),JSON.stringify(report,null,2));h.finish(report.ok?0:1);
  }
}

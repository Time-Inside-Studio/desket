// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Real main/renderer IPC, isolated saves and one localhost dialogue request. */
const http=require('node:http'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function run(h){
  const checks=[],requests=[];let server;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const js=(window,code)=>window.webContents.executeJavaScript(code);
  const wait=async(fn,label)=>{for(let i=0;i<240;i++){if(await fn())return;await delay(50);}throw Error('Timed out: '+label);};
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  try{
    server=http.createServer(async(req,res)=>{
      let raw='';for await(const bytes of req)raw+=bytes;requests.push(JSON.parse(raw));
      res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({segments:[{text:'谢了。',emotion:'amused'},{text:'小心脚下。',emotion:'concern'}]})},finish_reason:'stop'}]}));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    h.setSettings({autoSleep:false,behaviorMode:'fixed',mode:'original',expression:'auto',focusMode:false,clickThrough:false});
    Object.assign(h.state.ai,{baseUrl:'http://127.0.0.1:'+server.address().port,model:'sentence-output-mock'});
    h.companion.change(d=>{d.routes.presentation.enabled=false;d.automaticMemory=false;});
    await wait(()=>h.speech()&&js(h.speech(),'window.__speechReady===true'),'speech ready');
    const before=h.state.history.length;
    const result=await h.sendChat('给你拿了东西，接着吧。');check('one reply uses one dialogue request',result.ok&&requests.length===1);
    check('history stores one full user/assistant turn',h.state.history.length===before+2&&h.state.history.at(-1).content==='谢了。小心脚下。');
    const speech=h.speech(),pet=h.pet();
    await js(speech,"document.body.dispatchEvent(new PointerEvent('pointerleave'))");
    await wait(()=>js(speech,"window.__speechState().page===0&&window.__speechState().complete"),'first sentence');
    check('desktop displays only the first sentence',await js(speech,"document.querySelector('#text').textContent==='谢了。'&&window.__speechState().pages.length===2"));
    await wait(()=>js(pet,"window.__faceState?.emotion==='amused'"),'first original-art expression');
    await js(speech,"document.body.dispatchEvent(new PointerEvent('pointerenter'))");
    const paused=await js(speech,'window.__speechState().progress');await delay(250);
    check('hover freezes text and shared face progress',await js(speech,`window.__speechState().progress.elapsed===${paused.elapsed}&&window.__speechState().page===0`));
    await js(speech,"document.body.dispatchEvent(new PointerEvent('pointerleave'))");
    await wait(()=>js(speech,'window.__speechState().page===1&&window.__speechState().complete'),'second sentence auto advance');
    check('desktop second sentence replaces the first',await js(speech,"document.querySelector('#text').textContent==='小心脚下。'"));
    const second=await js(speech,'window.__speechState().progress');check('production IPC accepts monotonic whole-reply progress',second.offset===8&&second.seq>paused.seq&&second.elapsed>=paused.elapsed);
    check('short desktop sentences flow without the final-card reading timeout',second.elapsed<2500);
    check('desktop idle progress does not broadcast at display frame rate',second.seq<45);
    await wait(()=>js(pet,"window.__faceState?.emotion==='concern'"),'second original-art expression');
    await fs.promises.writeFile(path.join(h.qa,'desktop-second-sentence.png'),(await speech.webContents.capturePage()).toPNG());
    await js(speech,"document.querySelector('#line').click()");
    await wait(()=>js(pet,'window.__faceState?.active===false'),'final release');
    check('splitting creates no additional model calls',requests.length===1);
    h.openScene('crown');await wait(()=>h.scene()&&js(h.scene(),'window.__sceneReady===true'),'scene ready');
    const scene=h.scene();
    await js(scene,"while(!window.__sceneBubbleState().done)document.querySelector('#stage').click()");
    const turn=await js(scene,"window.desket.chat('给你拿了东西，接着吧。')");check('scene reply uses one additional request',turn.ok&&requests.length===2);
    await wait(()=>js(scene,"document.querySelector('#line').textContent==='谢了。'"),'scene first sentence');
    check('scene shares complete-sentence segmentation',await js(scene,"window.__sceneBubbleState().sentences.join('|')==='谢了。|小心脚下。'"));
    await js(scene,"document.querySelector('#stage').click()");
    check('scene manual advance shows exactly the second sentence',await js(scene,"document.querySelector('#line').textContent==='小心脚下。'"));
    check('renderers report no console errors',h.errors.length===0);
    await fs.promises.writeFile(path.join(h.qa,'sentence-output-report.json'),JSON.stringify({ok:true,checks,requests:requests.length},null,2));
    console.log(JSON.stringify({ok:true,checks,requests:requests.length}));h.finish(0);
  }catch(error){
    const report={ok:false,checks,error:String(error.stack||error),consoleErrors:h.errors};
    await fs.promises.writeFile(path.join(h.qa,'sentence-output-report.json'),JSON.stringify(report,null,2));console.error(report.error);h.finish(1);
  }finally{server?.closeAllConnections();server?.close();}
};

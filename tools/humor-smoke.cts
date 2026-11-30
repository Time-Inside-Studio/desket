// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
module.exports=async function(h){
  const checks=[],requests=[];let server,emotion='comic',text='';
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const js=(w,code)=>w.webContents.executeJavaScript(code);
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  async function wait(fn,label){for(let i=0;i<200;i++){if(await fn())return;await delay(40);}throw Error('Timed out: '+label);}
  const input='今天的示例角色含量不足，申请补充！';
  const reply='我还能跑哪儿去，不就在你面前。想补充就过来，别光嘴上说含量不足。';
  const art=require('../assets/manifest.json').composition.poses.standing;
  try{
    server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);requests.push(body);
      const result=body.model==='humor-planner'?JSON.stringify({expressions:[emotion],intent:'tease',interest:'user',engagement:'normal',happiness:0,desktopAction:'none',appearance:null}):text;
      res.end(JSON.stringify({choices:[{message:{content:result},finish_reason:'stop'}]}));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const baseUrl=`http://127.0.0.1:${server.address().port}/v1`;
    h.state.ai={...h.state.ai,baseUrl,model:'humor-dialogue'};h.state.history=[];
    await h.companion.command('route:save',{role:'presentation',enabled:true,provider:'chat',baseUrl,model:'humor-planner'});
    h.setSettings({autoSleep:false,behaviorMode:'fixed',outfit:'casual',pose:'standing',expression:'auto',sceneAutoBody:true});
    await js(h.pet(),`(()=>{const proto=DesketComposition.Rig.prototype,draw=proto.draw;proto.draw=function(...a){draw.apply(this,a);const b=a[7]||this.bundle;if(b)window.__humorDraw={ids:[...b.face],loaded:b.face.every(id=>!id||!!b.images[id])};};})()`);
    for(const item of [{emotion:'comic',input,text:reply},{emotion:'comicCry',input:'最后一口点心我拿走咯，开玩笑的。',text:'谢了，连我的点心都吃光了啊。'},{emotion:'amused',input,text:reply},{emotion:'comic',input:'我刚才被别人揍了',text:'先看看伤口。',expected:'concern'}]){
      h.dismiss();emotion=item.emotion;text=item.text;const before=requests.length,result=await h.sendChat(item.input),expected=item.expected||emotion;
      check('desktop '+expected+' uses one planner and one dialogue request',result.ok&&requests.length===before+2);
      check('desktop '+expected+' publishes the matching presentation',h.lastSpeech().presentation.every(s=>s.emotion===expected));
      const eyes=art.runtimeEyes[require('../dist/runtime/expression.js').profiles[expected].eyes];
      await wait(()=>js(h.pet(),`window.__faceState?.emotion===${JSON.stringify(expected)}&&window.__humorDraw?.loaded&&window.__humorDraw.ids.includes(${JSON.stringify(eyes)})`),'desktop '+expected+' painted');
      check('desktop '+expected+' paints loaded original eye artwork',true);
      fs.writeFileSync(path.join(h.qa,'desktop-'+expected+'.png'),(await h.pet().webContents.capturePage()).toPNG());
    }
    for(const selected of ['comic','comicCry']){
      h.dismiss();emotion=selected;text=selected==='comic'?reply:'谢了，连我的点心都吃光了啊。';h.openScene('crown');
      await wait(()=>h.sceneWindow()&&js(h.sceneWindow(),'window.__sceneReady===true'),'scene ready');const scene=h.sceneWindow();
      await js(scene,'for(let i=0;i<10;i++)document.querySelector("#bubble").click()');
      const before=requests.length,result=await js(scene,`window.desket.chat(${JSON.stringify(selected==='comic'?input:'最后一口点心我拿走咯，开玩笑的。')})`);
      check('scene '+selected+' uses the existing two requests',result.ok&&requests.length===before+2);
      await wait(()=>js(scene,`(()=>{const p=window.__scenePortrait;return p.face?.emotion===${JSON.stringify(selected)}&&p.rig.bundle.face.includes(${JSON.stringify(art.runtimeEyes[selected])})&&p.rig.bundle.face.every(id=>!id||!!p.rig.bundle.images[id]);})()`),'scene '+selected+' painted');
      check('scene '+selected+' paints loaded original eye artwork',true);
      fs.writeFileSync(path.join(h.qa,'scene-'+selected+'.png'),(await scene.webContents.capturePage()).toPNG());
      scene.close();await wait(()=>!h.sceneWindow(),'scene closed');
    }
    check('no renderer errors',h.errors.length===0);
    fs.writeFileSync(path.join(h.qa,'report.json'),JSON.stringify({ok:true,checks,requests:requests.length,errors:h.errors},null,2));h.finish(0);
  }catch(error){fs.writeFileSync(path.join(h.qa,'report.json'),JSON.stringify({ok:false,checks,error:String(error.stack),errors:h.errors},null,2));h.finish(1);}
  finally{server?.closeAllConnections();server?.close();}
};

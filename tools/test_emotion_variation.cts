// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..');
const root=path.resolve(process.argv.find(a=>a.startsWith('--app-root='))?.slice(11)||source);
const out=path.join(source,'qa','emotion-variation',root===source?'source':'packaged');
const E=require(path.join(root,'dist/runtime/expression.js')),Mood=require(path.join(root,'dist/runtime/mood-plan.cjs'));
const {decode}=require(path.join(root,'dist/runtime/dialogue-result.cjs')),{Clock}=require(path.join(root,'dist/runtime/playback.js'));
const manifest=require('../assets/manifest.json'),S=require('../dist/runtime/state.cjs');
const report={ok:false,ruleVersion:E.ruleVersion,rendererChecks:[],scenarios:[],errors:[]};
const plan={expressions:['shy','wry'],intent:'respond',interest:'user',engagement:'normal'};
const options={text:'示例角色，你好可爱。',stats:{energy:80}};
let state={...S.defaults(),sleeping:false,settings:{...S.defaults().settings,expression:'auto',pose:'standing',outfit:'work',autoSleep:false}};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const wait=async(fn)=>{for(let i=0;i<100;i++){if(await fn())return;await delay(25);}throw Error('Renderer wait timed out');};
function evaluate(name,raw,turnPlan=plan){
  const diagnostic=Mood.reconcile(turnPlan,options,turnPlan?'model':'planner-failed').diagnostic;
  const generated=decode(typeof raw==='string'?raw:JSON.stringify(raw));
  const result=Mood.complete(generated.text,turnPlan,diagnostic,options,generated);
  report.scenarios.push({name,input:options.text,text:result.text,planned:turnPlan?.expressions||[],actual:result.presentation.map(s=>s.emotion),association:result.diagnostic.association,corrections:result.diagnostic.corrections});
  return result;
}
app.setPath('userData',path.join(out,'electron-profile'));
app.commandLine.appendSwitch('disable-gpu');
ipcMain.handle('state:get',()=>state);
ipcMain.on('pet:notice',(_e,text)=>report.errors.push(text));
app.whenReady().then(async()=>{
  let w;
  try{
    const structured=evaluate('structured-shy',{segments:[{text:'别这么夸我，怪不好意思的。',emotion:'shy'}]});
    const legacy=evaluate('legacy-shy-plan','别这么夸我，怪不好意思的。');
    const legacyFlushed=evaluate('legacy-flushed-plan','你这样盯着，我脸都红了。',{...plan,expressions:['flushed']});
    const planOnly=evaluate('legacy-no-keywords','坐吧，我听着。');
    evaluate('legacy-planner-failed','别这么夸我，怪不好意思的。',null);
    const flushed=evaluate('structured-flushed',{segments:[{text:'你这样盯着，我脸都红了。',emotion:'flushed'}]},{...plan,expressions:['flushed']});
    assert.equal(structured.presentation[0].emotion,'shy');
    assert.equal(flushed.presentation[0].emotion,'flushed');
    report.legacyLosesPlannedShyness=!legacy.presentation.some(s=>['shy','flushed'].includes(s.emotion));
    assert.equal(report.legacyLosesPlannedShyness,false);assert.equal(planOnly.presentation[0].emotion,'shy');assert.equal(legacyFlushed.presentation[0].emotion,'flushed');
    const fleeting=evaluate('short-shy-stage',{segments:[{text:'别这么夸我。',emotion:'shy'},{text:'坐吧，我听着。',emotion:'neutral'}]});
    const fleetingLine={id:'timing',source:'chat',...fleeting};
    const clock=new Clock(fleetingLine),player=new E.Player(),durations={};player.prepare(fleetingLine);
    for(let i=0;i<2000&&!clock.ended;i++){clock.advance(10);player.progress(clock.packet(clock.ended?'end':'play'));const emotion=player.sample(clock.elapsed).emotion;durations[emotion]=(durations[emotion]||0)+10;}
    report.shortStageDurationMs=durations;
    assert.ok(durations.shy>=800);assert.ok(clock.ended);
    w=new BrowserWindow({width:440,height:660,show:false,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
    w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)report.errors.push(d.message);});
    await w.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage('pet.html'));
    await wait(()=>w.webContents.executeJavaScript('window.__petReady===true'));
    await w.webContents.executeJavaScript(`(()=>{const p=DesketComposition.Rig.prototype,d=p.draw;p.draw=function(...a){d.apply(this,a);const b=a[7]||this.bundle;if(b)window.__variationDraw={ids:[...b.face],loaded:b.face.every(id=>!id||!!b.images[id])};};})()`);
    let serial=0;
    for(const pose of ['standing','sitting']){
      state={...state,settings:{...state.settings,pose}};w.webContents.send('state:update',state);
      await wait(()=>w.webContents.executeJavaScript(`window.__petReady&&document.querySelector('#pet').dataset.pose===${JSON.stringify(pose)}`));
      for(const [emotion,result] of [['shy',structured],['flushed',flushed]]){
        const line={...result,id:'variation-'+(++serial),source:'chat',playbackVersion:1};
        w.webContents.send('pet:speech',line);
        w.webContents.send('speech:page',{id:line.id,version:1,seq:1,elapsed:300,offset:3,phase:'play',speaking:false});
        const info=manifest.composition.poses[pose];
        const eye=info.runtimeEyes.shy,blush=emotion==='flushed'?info.expressionBlush['脸红']:info.runtimeBlush;
        await wait(()=>w.webContents.executeJavaScript(`window.__faceState?.emotion===${JSON.stringify(emotion)}&&window.__faceState.blush&&window.__variationDraw?.loaded&&window.__variationDraw.ids.includes(${JSON.stringify(eye)})&&window.__variationDraw.ids.includes(${JSON.stringify(blush)})`));
        const mouth=await w.webContents.executeJavaScript('window.__faceState.mouth');assert.equal(mouth,'mouth-neutral');
        report.rendererChecks.push({pose,emotion,eyes:true,blush:true,mouth,loaded:true});
        fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,pose+'-'+emotion+'.png'),(await w.webContents.capturePage()).toPNG());
      }
    }
    report.ok=report.errors.length===0;
  }catch(error){report.error=error.stack;}
  finally{fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));w?.destroy();app.exit(report.ok?0:1);}
});

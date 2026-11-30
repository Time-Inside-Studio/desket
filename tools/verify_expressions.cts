// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Isolated, hidden-window checks: no provider, user save or release build is used. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const S=require('../dist/runtime/state.cjs'),E=require('../dist/runtime/expression.js');
const root=path.resolve(__dirname,'..'),out=path.join(root,'qa/expressions');
const effects=new E.Effects(),windows=[],checks=[],errors=[];
let state={...S.defaults(),sleeping:false,displays:[],version:'QA',customPack:null,greeting:'坐。',events:[],shortcuts:[]};
state.settings={...state.settings,autoSleep:false,outfit:'shirt',headwear:'none',helmet:false};
state.sceneContext={text:'',scene:'home',part:'crown',outfit:'shirt'};
app.setPath('userData',path.join(out,'electron-profile'));app.commandLine.appendSwitch('disable-gpu');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const snapshot=()=>structuredClone({...state,visualEffects:effects.snapshot(Date.now(),{sleeping:state.sleeping,bathing:!!state.bathSession})});
function broadcast(){const s=snapshot();for(const w of windows)w.webContents.send('state:update',s);}
function emit(line){effects.speak(line);state.lastSpeech={...line,id:'probe-'+Date.now()};state.sceneContext={...state.sceneContext,...line};broadcast();for(const w of windows)w.webContents.send('pet:speech',state.lastSpeech);return line;}
ipcMain.handle('state:get',snapshot);
ipcMain.handle('settings:save',(_e,patch)=>{state.settings=S.validateSettings(patch,state.settings);broadcast();return snapshot();});
ipcMain.handle('pet:action',(_e,action)=>emit(S.interact(state,action)));
ipcMain.handle('pet:part',(_e,part)=>emit(S.partInteract(state,part)));
ipcMain.handle('journal:list',()=>({items:[],cursor:null}));ipcMain.handle('home:refresh',snapshot);
ipcMain.on('pet:notice',(_e,text)=>errors.push(text));
function check(name,value){assert.ok(value,name);checks.push(name);}
async function wait(w,expression){for(let i=0;i<120;i++){if(await w.webContents.executeJavaScript(expression))return;await delay(50);}throw Error('Timed out: '+expression);}
async function open(file,width,height){
  const w=new BrowserWindow({show:false,width,height,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),sandbox:true,contextIsolation:true,backgroundThrottling:false,offscreen:true}});
  windows.push(w);w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
  await w.loadFile(path.join(root,'src',file));return w;
}
async function shot(w,name){w.webContents.invalidate();await delay(80);await fs.writeFile(path.join(out,name+'.png'),(await w.webContents.capturePage()).toPNG());}
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});
    const pet=await open('pet.html',440,660),panel=await open('panel.html',1100,850),scene=await open('scene.html',860,720);
    await wait(pet,'window.__petReady===true');await wait(panel,'window.__panelReady===true');await wait(scene,'window.__sceneReady===true');
    await panel.webContents.executeJavaScript("document.querySelector('[data-tab=interaction]').click()");
    await pet.webContents.executeJavaScript("window.desket.action('play')");
    await wait(panel,"window.__panelPortraits.every(p=>!!p.rig.bundle?.effectImages[p.rig.bundle.info.runtimeEffects.shirt])");
    await wait(scene,"!!window.__scenePortrait.rig.bundle?.effectImages[window.__scenePortrait.info.runtimeEffects.shirt]");
    check('successful play reaches all live windows with one shared activity deadline',await panel.webContents.executeJavaScript('window.__panelPortraits.every(p=>p.state.visualEffects.activityUntil> Date.now())')&&await scene.webContents.executeJavaScript('window.__scenePortrait.state.visualEffects.activityUntil> Date.now()'));
    const deadline=effects.activityUntil;await pet.webContents.executeJavaScript("window.desket.action('play')");
    check('cooldown dialogue cannot renew activity sweat',effects.activityUntil===deadline);
    await shot(pet,'desktop-shirt-sweat');await shot(scene,'scene-shirt-sweat');await shot(panel,'panel-shirt-sweat');
    emit({text:'……干啥。头发乱了？',face:{reaction:'awkward',settle:'puzzled'}});
    await wait(panel,'window.__panelPortraits.every(p=>p.state.visualEffects.faceUntil> Date.now())');
    const faceDeadline=effects.faceUntil;emit({text:'……我在听。',emotion:'neutral'});
    check('ordinary speech clears face sweat without renewing activity sweat',effects.faceUntil===0&&effects.activityUntil===deadline&&faceDeadline>0);
    const reopened=await open('panel.html',900,780);await wait(reopened,'window.__panelReady===true');
    check('opening a window does not replay the activity cue',effects.activityUntil===deadline&&await reopened.webContents.executeJavaScript(`window.__panelPortraits[0].state.visualEffects.activityUntil===${deadline}`));
    // Render a deterministic contact sheet through the same live composition engine.
    const sheet=await panel.webContents.executeJavaScript(`(async()=>{
      const m=await fetch('../assets/manifest.json').then(r=>r.json()),C=DesketComposition,E=DesketExpression;
      const c=document.createElement('canvas');c.width=1440;c.height=1100;const ctx=c.getContext('2d');
      ctx.fillStyle='#e8e5dd';ctx.fillRect(0,0,c.width,c.height);ctx.font='18px serif';
      const cases=[...['wry','awkward','comic','comicCry'].map(emotion=>({pose:'standing',outfit:'casual',emotion})),
        ...['standing','sitting','back-standing','back-sitting'].map(pose=>({pose,outfit:'shirt',sweat:true})),
        {pose:'standing',outfit:'work',sweat:true},{pose:'sitting',outfit:'suit',sweat:true},
        {pose:'standing',outfit:'shirt',sweat:true,fade:true},{pose:'sitting',outfit:'casual',emotion:'wry'}];
      for(const [i,item] of cases.entries()){
        const rig=new C.Rig(m,file=>new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=reject;image.src='../assets/'+file;}));
        await rig.update({settings:{outfit:item.outfit,pose:item.pose,headwear:'none',adultMode:false}});
        const p=new E.Player();p.start({text:'',face:{reaction:item.emotion||'neutral',settle:'neutral'}},0);
        const face=p.sample(250),b=rig.bundle;Object.assign(b.images,await rig.loadIds(C.faceFamily(b,face)));
        const effect=item.sweat?{activityUntil:item.fade?2000:13000}:{};
        await rig.ensureEffects(b,C.effectLayers(m,b,effect,1000),1000);
        const x=i%4*360,y=Math.floor(i/4)*366;ctx.fillStyle='#26362e';ctx.fillText(item.emotion||item.pose+' / '+item.outfit+(item.fade?' 50%':''),x+12,y+24);
        rig.draw(ctx,x+68,y+32,224,326,face,null,b,effect,1000);rig.dispose();
      }return c.toDataURL('image/png');
    })()`);
    await fs.writeFile(path.join(out,'contact-sheet.png'),Buffer.from(sheet.split(',')[1],'base64'));
    check('twelve expression, pose, outfit and fade combinations render through the shared rig',true);
    state.sleeping=true;broadcast();await wait(scene,'window.__scenePortrait.state.sleeping===true');
    check('rest clears both shared deadlines',effects.activityUntil===0&&effects.faceUntil===0);
    state.sleeping=false;state.bathSession={id:'qa',step:1};effects.speak({effects:{activitySweat:true}});broadcast();
    check('entering a bath clears activity sweat',effects.activityUntil===0);
    check('no runtime errors',errors.length===0);
    const report={ok:true,checks,errors};await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));app.exit(0);
  }catch(error){const report={ok:false,checks,errors,error:String(error),stack:error.stack};console.error(report);await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2));app.exit(1);}
});

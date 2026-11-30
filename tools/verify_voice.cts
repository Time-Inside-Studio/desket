// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Isolated renderer checks exercise the original Ogg and real Web Audio playback. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const out=path.join(source,'qa/voice'),checks=[],errors=[],windows=[];
const S=require(path.join(root,'dist/runtime/state.cjs'));
let state={...S.defaults(),sleeping:false,displays:[],lastSpeech:null};state.settings.autoSleep=false;
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
ipcMain.handle('state:get',()=>state);
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function check(name,value){assert.ok(value,name);checks.push(name);}
const js=(w,code)=>w.webContents.executeJavaScript(code);
async function wait(w,code){for(let i=0;i<120;i++){if(await js(w,code))return;await delay(50);}throw Error('Timed out: '+code);}
async function open(name){
  const w=new BrowserWindow({show:false,width:1000,height:800,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,offscreen:true,backgroundThrottling:false,autoplayPolicy:'no-user-gesture-required'}});
  windows.push(w);w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});await w.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage(name+'.html'));return w;
}
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});
    const speech=await open('speech');await wait(speech,'window.__voice?.buffer');
    check('original Vorbis clip decodes to 0.33 seconds',await js(speech,'Math.abs(window.__voice.buffer.duration-.332336)<.01'));
    const line={id:'voice-live',playbackVersion:1,text:'今天的工作都顺利结束了，先坐下来慢慢说吧。',emotion:'amused'};
    state.lastSpeech=line;speech.webContents.send('state:update',state);speech.webContents.send('pet:speech',line);speech.webContents.send('pet:activity',{active:true});
    await wait(speech,'window.__voice.stats.played>0');
    check('actual desktop clock starts original audio',await js(speech,'window.__voice.stats.speech>0 && window.__voice.context.state==="running"'));
    speech.webContents.send('pet:activity',{active:false});await delay(60);
    const paused=await js(speech,'window.__voice.stats.played');await delay(500);
    check('hidden desktop pauses audio without queued syllables',await js(speech,'!window.__voice.node && window.__voice.stats.played==='+paused));
    const hug={id:'hug-live',text:'过来，抱一会儿。',emotion:'amused',source:'desktop-hug',playbackVersion:1};
    state.lastSpeech=hug;speech.webContents.send('state:update',state);speech.webContents.send('pet:speech',hug);speech.webContents.send('pet:activity',{active:true});await delay(90);
    const event={id:hug.id,type:'hug',token:1,start:Date.now(),duration:2000};speech.webContents.send('desktop:interaction',event);speech.webContents.send('desktop:interaction',event);
    await wait(speech,'window.__voice.stats.hug===1');
    check('hug event plays once despite duplicate delivery',await js(speech,'window.__voice.stats.hug===1'));
    state.settings.voiceSound=false;speech.webContents.send('state:update',state);await delay(80);
    check('muting stops the active source',await js(speech,'!window.__voice.node'));
    state.settings.voiceSound=true;state.lastSpeech=null;
    state.sceneContext={...S.partInteract(state,'crown'),id:'scene-voice',scene:'work',text:'今天工作辛苦了。先坐下喝口水，再慢慢说吧。'};
    const scene=await open('scene');await wait(scene,'window.__sceneReady');await wait(scene,'window.__voice.stats.played>0');
    check('scene clock shares the original sound player',await js(scene,'window.__voice.stats.speech>0'));
    await js(scene,'document.querySelector("#bubble").dispatchEvent(new Event("pointerenter"))');await delay(40);
    const count=await js(scene,'window.__voice.stats.played');await delay(450);
    check('scene hover pauses voice and prevents bursts',await js(scene,'!window.__voice.node && window.__voice.stats.played==='+count));
    check('no renderer errors',errors.length===0);
    const report={ok:true,root,checks,errors};await fs.writeFile(path.join(out,root===source?'source.json':'packaged.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));app.exit(0);
  }catch(error){await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({checks,errors,error:String(error)},null,2));console.error(error);app.exit(1);}
});

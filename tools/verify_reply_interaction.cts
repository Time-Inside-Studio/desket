// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Real desktop renderer input with isolated state and no model requests. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const {ReplyInteractionGuard}=require(path.join(root,'dist/runtime/reply-interaction.cjs'));
const S=require(path.join(root,'dist/runtime/state.cjs')),guard=new ReplyInteractionGuard();
const out=path.join(source,'qa/reply-interaction'),checks=[],errors=[],calls=[];
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed',()=>{});
let state,w,point;
const delay=ms=>new Promise(r=>setTimeout(r,ms)),snapshot=()=>({...state,bodyInteractionBlocked:guard.blocked(state.busy)});
const js=code=>w.webContents.executeJavaScript(code);
function check(name,value){assert.ok(value,name);checks.push(name);}
async function wait(code){for(let i=0;i<120;i++){if(await js(code))return;await delay(50);}throw Error('Timed out: '+code);}
async function update(){w.webContents.send('state:update',snapshot());await delay(70);}
async function tap(count=1){for(let i=0;i<count;i++){
  w.webContents.sendInputEvent({type:'mouseMove',...point});
  w.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});
  w.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});await delay(35);
}}
async function key(){await js("document.querySelector('#pet').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");}
ipcMain.handle('state:get',snapshot);
ipcMain.handle('drag:end',()=>({moved:false,distance:0}));
for(const channel of ['pet:touch','pet:part'])ipcMain.handle(channel,(_e,part)=>calls.push({channel,part}));
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});
    state={...S.defaults(),busy:false,sleeping:false,displays:[],customPack:null,lastSpeech:null,events:[],shortcuts:[]};
    state.settings.autoSleep=false;
    w=new BrowserWindow({show:false,width:440,height:650,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:true}});
    w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
    await w.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage('pet.html'));await wait('window.__petReady===true');
    point=await js("(()=>{const c=document.querySelector('#pet'),r=c.getBoundingClientRect(),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let y=c.height*.4|0;y<c.height*.65;y+=2)for(let x=c.width*.4|0;x<c.width*.6;x+=2)if(d[(y*c.width+x)*4+3]>240)return {x:Math.round(r.x+x/c.width*r.width),y:Math.round(r.y+y/c.height*r.height)};})()");
    check('opaque desktop body input point found',!!point);
    await tap();state.busy=true;await update();await delay(330);
    check('starting a request cancels a pending delayed single click',calls.length===0);
    await tap();await tap(2);await key();await delay(330);
    check('pending requests suppress single, double and keyboard interactions',calls.length===0);
    const reply={id:'model-reply',source:'chat',text:'First sentence. Second sentence.',playbackVersion:1};
    state.busy=false;state.lastSpeech=reply;guard.begin('desktop',reply);await update();w.webContents.send('pet:speech',reply);
    for(const [phase,offset] of [['play',3],['complete',15],['pause',15],['resume',15],['complete',reply.text.length]]){
      guard.progress('desktop',{id:reply.id,version:1,phase,offset});await update();
      await tap(2);await key();await delay(300);
      check(phase+' at offset '+offset+' cannot invoke a body interaction',calls.length===0&&state.lastSpeech.id===reply.id);
    }
    guard.progress('desktop',{id:reply.id,version:1,phase:'end',offset:reply.text.length});await update();
    await key();await delay(60);check('keyboard interaction resumes while completed message remains visible',calls.length===1&&state.lastSpeech===reply);
    await tap();await delay(350);check('first post-reply single click works without replaying blocked clicks',calls.length===2);
    await tap(2);await delay(100);check('post-reply double click works',calls.length===3&&calls.at(-1).channel==='pet:part');
    for(const source of ['interaction','touch-api','local-edited']){
      const line={id:'body-'+source,source,text:'先听我说完。再继续。',bodyInteraction:true,playbackVersion:1},before=calls.length;
      state.lastSpeech=line;guard.begin('desktop',line);await update();
      await tap(8);await key();await delay(330);
      check(source+' ignores rapid body clicks and keyboard input',calls.length===before);
      guard.progress('desktop',{id:line.id,version:1,phase:'end',offset:6});await update();await key();
      check(source+' remains blocked between sentences',calls.length===before);
      guard.progress('desktop',{id:line.id,version:1,phase:'end',offset:line.text.length});await update();await key();await delay(60);
      check(source+' accepts exactly one new interaction after final completion',calls.length===before+1);
    }
    const beforeHeldPress=calls.length;
    state.busy=true;await update();w.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});await delay(60);
    state.busy=false;await update();w.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});await delay(350);
    check('a press begun during a reply is ignored even when released after completion',calls.length===beforeHeldPress);
    w.destroy();
    const {CharacterSession}=require(path.join(root,'dist/runtime/character-state.cjs'));
    state.sceneState=new CharacterSession(state.settings,'home').view();state.lastSpeech=null;
    const touch={id:'scene-touch-first',source:'touch-api',bodyInteraction:true,part:'crown',scene:'home',outfit:state.settings.outfit,pose:state.settings.pose,text:'听我说完。然后再来。',playbackVersion:1};
    state.sceneContext=touch;guard.begin('scene',touch);
    ipcMain.on('reply:playback-end',(_e,id)=>{if(guard.finish('scene',id))w.webContents.send('state:update',snapshot());});
    w=new BrowserWindow({show:false,width:800,height:700,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:true}});
    w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
    await w.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage('scene.html'));await wait('window.__sceneReady===true');
    const sceneKey=()=>js("for(let i=0;i<8;i++)document.querySelector('#figure').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
    const sceneBefore=calls.length;await sceneKey();await delay(70);
    check('scene rapid body inputs never queue another reply',calls.length===sceneBefore&&(await js('window.__sceneBubbleState().queued'))===0);
    await js("document.querySelector('#stage').click()");await sceneKey();await delay(70);
    check('scene body stays blocked between sentences',calls.length===sceneBefore&&guard.blocked());
    await js("document.querySelector('#stage').click()");await wait('window.__sceneBubbleState().done===true');await delay(70);
    check('scene final completion releases the original interaction ID',!guard.blocked());
    await js("document.querySelector('#figure').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");await delay(70);
    check('scene accepts the first new body input after completion',calls.length===sceneBefore+1);
    check('renderer console clean',errors.length===0);
    await fs.writeFile(path.join(out,root===source?'desktop.json':'packaged-desktop.json'),JSON.stringify({ok:true,checks,errors},null,2));
    console.log('Desktop reply protection passed '+checks.length+' checks');app.exit(0);
  }catch(error){await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'failure.json'),JSON.stringify({ok:false,checks,errors,error:String(error)},null,2));console.error(error);app.exit(1);}
});

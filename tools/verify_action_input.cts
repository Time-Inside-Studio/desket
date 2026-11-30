// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Isolated renderer acceptance: no user saves or model services. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const out=path.join(source,'qa/action-input-ui',root===source?'source':'packaged');
const Input=require(path.join(root,'dist/runtime/chat-input.js')),S=require(path.join(root,'dist/runtime/state.cjs'));
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed',()=>{});
const windows=[],checks=[],errors=[],sent=[];let state,mode='ok',release;
const delay=ms=>new Promise(r=>setTimeout(r,ms)),js=(w,code)=>w.webContents.executeJavaScript(code);
async function wait(w,code){for(let i=0;i<180;i++){if(await js(w,code))return;await delay(30);}throw Error('Timed out: '+code);}
function check(name,value){assert.ok(value,name);checks.push(name);}
ipcMain.handle('state:get',()=>structuredClone(state));
ipcMain.handle('long-chat:session',()=>({rows:[],revision:0}));
ipcMain.handle('appearance:read-through',()=>({ok:true}));
ipcMain.on('composer:ready',()=>{});
ipcMain.on('composer:size',(e,size)=>{const w=BrowserWindow.fromWebContents(e.sender);w.setSize(w.getSize()[0],Math.ceil(size.height));});
ipcMain.on('composer:draft',(_e,value)=>{state.composerDraft=value.dialogue;state.composerActionDraft=value.action;});
ipcMain.on('chat:cancel',()=>release?.({error:'已取消这次对话。'}));
ipcMain.handle('chat:send',async(_e,value)=>{
  sent.push(Input.normalize(value));if(mode==='slow')return new Promise(r=>release=r);
  return mode==='error'?{error:'模拟连接失败'}:{ok:true};
});
app.whenReady().then(async()=>{
  try{
    fs.mkdirSync(out,{recursive:true});state={...S.defaults(),busy:false,sleeping:false,composerDraft:'',composerActionDraft:'',chatClearRevision:0,chatRevision:0};
    state.ai={baseUrl:'http://127.0.0.1/unused',model:'mock'};state.settings.autoSleep=false;
    state.sceneContext={part:'crown',text:'',outfit:'work',scene:'home',pose:'standing'};
    for(const [name,width,height,ready] of [['scene',860,720,'__sceneReady'],['long-chat',780,720,'__longChatReady'],['mini',340,90,'__miniReady']]){
      mode='ok';const w=new BrowserWindow({show:false,width,height,frame:false,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),sandbox:true,contextIsolation:true,offscreen:true,backgroundThrottling:false}});windows.push(w);
      w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
      await w.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage(name+'.html'));await wait(w,'window.'+ready+'===true');await js(w,'document.fonts.ready');
      const layout=()=>js(w,"(()=>{const a=document.querySelector('#message').getBoundingClientRect(),b=document.querySelector('#action').getBoundingClientRect(),s=document.querySelector('#send').getBoundingClientRect();return {ok:a.width>90&&b.width>90&&a.bottom<=b.top&&Math.abs(a.left-b.left)<3&&s.right<=innerWidth&&s.bottom<=innerHeight&&b.bottom<=innerHeight,overflow:document.documentElement.scrollWidth>innerWidth}})()");
      check(name+': dialogue is above action with both fields fully visible', (await layout()).ok);
      check(name+': no horizontal page overflow',!(await layout()).overflow);
      await js(w,"document.querySelector('#message').value='喝点水吧。';document.querySelector('#action').value='递给示例角色一杯水。';document.querySelector('#form').requestSubmit()");
      await wait(w,"document.querySelector('#message').value===''&&document.querySelector('#action').value===''");
      check(name+': mixed input sends exactly as two distinct fields',sent.at(-1).dialogue==='喝点水吧。'&&sent.at(-1).action==='递给示例角色一杯水。');
      await js(w,"document.querySelector('#action').value='把杯子放回桌上。';document.querySelector('#form').requestSubmit()");
      await wait(w,"document.querySelector('#action').value===''");check(name+': action-only submission works',sent.at(-1).dialogue==='');
      mode='error';await js(w,"document.querySelector('#message').value='失败的对白';document.querySelector('#action').value='失败的动作';document.querySelector('#form').requestSubmit()");
      await wait(w,"[...document.querySelectorAll('[role=status]')].some(e=>e.textContent.includes('模拟连接失败'))");
      check(name+': failure preserves both drafts',await js(w,"document.querySelector('#message').value==='失败的对白'&&document.querySelector('#action').value==='失败的动作'"));
      mode='slow';release=null;await js(w,"document.querySelector('#form').requestSubmit()");for(let i=0;i<100&&!release;i++)await delay(20);assert.ok(release);
      await js(w,"document.querySelector('#action').value='等待时的新动作'");release({ok:true});
      await wait(w,"document.querySelector('#message').value===''");
      check(name+': typing while waiting preserves the new action',await js(w,"document.querySelector('#action').value==='等待时的新动作'"));
      if(name==='scene'){w.setSize(520,480);await delay(120);check('scene: minimum window keeps both fields and send button accessible',(await layout()).ok);}
      await fs.promises.writeFile(path.join(out,name+'.png'),(await w.webContents.capturePage()).toPNG());
      if(name==='mini'){w.setSize(240,w.getSize()[1]);await delay(120);check('mini: narrow edge layout keeps two usable inputs',(await layout()).ok);await fs.promises.writeFile(path.join(out,'mini-narrow.png'),(await w.webContents.capturePage()).toPNG());}
      w.destroy();
    }
    check('no renderer errors',errors.length===0);
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:true,checks,errors},null,2));console.log(JSON.stringify({ok:true,checks},null,2));app.exit(0);
  }catch(error){fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:false,checks,errors,error:String(error.stack)},null,2));console.error(error);app.exit(1);}
});

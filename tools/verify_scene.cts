// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Isolated, offscreen scene checks. No external AI requests or user saves. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const S=require(path.join(root,'dist/runtime/state.cjs'));
const out=path.join(source,'qa/scene-chat'),reportName=root===source?'report.json':'packaged-report.json',checks=[],errors=[];
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
let w,state,mode='ok',controller,requests=0,lastText='',partRequests=0;
const replyEnds=[];ipcMain.on('reply:playback-end',(_e,id)=>replyEnds.push(id));
const delay=ms=>new Promise(r=>setTimeout(r,ms));
const js=code=>w.webContents.executeJavaScript(code);
function check(name,value){assert.ok(value,name);checks.push(name);}
async function wait(code){for(let i=0;i<160;i++){if(await js(code))return;await delay(50);}throw new Error('Timed out: '+code);}
function broadcast(){w.webContents.send('state:update',state);}
ipcMain.handle('state:get',()=>state);
ipcMain.handle('appearance:read-through',()=>({ok:true}));
ipcMain.handle('pet:part',()=>{partRequests++;});
ipcMain.handle('chat:send',async(_e,text)=>{
  requests++;lastText=text;if(state.busy)return {error:'等待中'};
  controller=new AbortController();state.busy=true;broadcast();
  await new Promise(r=>{const timer=setTimeout(r,mode==='slow'?3000:80);controller.signal.addEventListener('abort',()=>{clearTimeout(timer);r();},{once:true});});
  const cancelled=controller.signal.aborted;state.busy=false;broadcast();
  if(cancelled)return {error:'已取消这次对话。'};
  if(mode==='error')return {error:'测试连接失败。'};
  w.webContents.send('pet:speech',{id:String(requests),text:'先坐。喝口水。',source:'chat'});return {ok:true};
});
ipcMain.on('chat:cancel',()=>controller?.abort());
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});state={...S.defaults(),busy:false,sleeping:false};state.settings.autoSleep=false;state.settings.outfit='matsuri';state.settings.headwear='none';
    state.sceneContext={...S.partInteract(state,'crown'),scene:'festival',text:'刚吃过。你也吃好了？'};
    state.ai={baseUrl:'http://127.0.0.1/mock',model:'fake'};
    w=new BrowserWindow({show:false,width:1060,height:850,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:true}});
    w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
    await w.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage('scene.html'));await wait('window.__sceneReady===true');
    check('only composer remains at bottom, no interaction picker or transcript',await js("!!document.querySelector('#composer #message') && !document.querySelector('#dialogue, #part-buttons, #conversation, [data-part]')"));
    check('one bubble shows exactly the first sentence',await js("document.querySelectorAll('#bubble').length===1 && document.querySelector('#line').textContent==='刚吃过。' && !document.querySelector('#bubble').hidden"));
    check('bubble contains only dialogue with no name or page counter',await js("!document.querySelector('.bubble-heading, #sentence-count') && document.querySelector('#bubble').textContent==='刚吃过。'"));
    check('original game font and matching bold fallback are used for dialogue and input',await js("document.fonts.check('700 20px ExampleCharacterGame') && ['#line','#message'].every(s=>{const f=getComputedStyle(document.querySelector(s));return f.fontFamily.startsWith('ExampleCharacterGame') && f.fontWeight==='700';})"));
    check('short sentence uses a compact content-sized bubble',await js("(()=>{const b=document.querySelector('#bubble').getBoundingClientRect();return b.width<180 && b.height<74;})()"));
    check('stripe decoration spans upper and lower borders',await js("!!document.querySelector('#bubble-hatching') && document.querySelector('#bubble-stripes').getAttribute('d').split(' Z').length===3"));
    await js("document.querySelector('#bubble').dispatchEvent(new Event('pointerenter'))");await delay(4500);
    check('hover pauses sentence playback',await js("document.querySelector('#line').textContent==='刚吃过。'"));
    const noOverlap="(()=>{const b=document.querySelector('#bubble').getBoundingClientRect(),p=window.__scenePortrait,c=p.canvas,r=c.getBoundingClientRect(),sx=c.width/r.width,sy=c.height/r.height,x=Math.max(0,Math.floor((b.left-12-r.left)*sx)),y=Math.max(0,Math.floor((b.top-4-r.top)*sy)),right=Math.min(c.width,Math.ceil((b.right+12-r.left)*sx)),bottom=Math.min(c.height,Math.ceil((b.bottom+4-r.top)*sy));if(right<=x||bottom<=y)return true;return !p.ctx.getImageData(x,y,right-x,bottom-y).data.some((v,i)=>i%4===3&&v>20);})()";
    const pointsToHead="(()=>{const d=document.querySelector('#bubble').dataset,dx=d.tailTipX-d.tailBaseX,dy=d.tailTipY-d.tailBaseY,hx=d.headX-d.tailBaseX,hy=d.headY-d.tailBaseY;return Math.abs(dx*hy-dy*hx)<.01 && dx*hx+dy*hy>0;})()";
    check('desktop bubble and tail never cover the portrait',await js(noOverlap));
    check('bubble approaches visible head instead of transparent image margins',await js("(()=>{const b=document.querySelector('#bubble'),r=b.getBoundingClientRect(),p=window.__scenePortrait.box;return b.dataset.side==='left'?r.right>p.x:r.left<p.x+p.width;})()"));
    check('vector pointer aims at the standing head',await js(pointsToHead));
    await fs.writeFile(path.join(out,'festival-desktop.png'),(await w.webContents.capturePage()).toPNG());
    state.renderPose='sitting';broadcast();await wait("window.__sceneReady && window.__scenePortrait.pose==='sitting'");
    check('pointer follows seated head without covering portrait',await js(pointsToHead)&&await js(noOverlap));
    await fs.writeFile(path.join(out,'festival-sitting.png'),(await w.webContents.capturePage()).toPNG());
    delete state.renderPose;broadcast();await wait("window.__sceneReady && window.__scenePortrait.pose==='standing'");
    await js("document.querySelector('#bubble').dispatchEvent(new Event('pointerleave'))");
    await wait("document.querySelector('#line').textContent==='你也吃好了？'");
    check('next sentence regenerates bubble automatically',await js("window.__sceneBubbleState().index===1"));
    await wait("document.querySelector('#bubble').hidden");check('final sentence clears after reading time',true);
    await js("document.querySelector('#message').value='今天祭典真热闹';document.querySelector('#form').requestSubmit()");
    await wait("document.querySelector('#message').value==='' && !document.querySelector('#send').disabled");
    check('scene sends chat and displays reply as a single sentence',lastText==='今天祭典真热闹'&&await js("document.querySelector('#line').textContent==='先坐。'"));
    await js("document.querySelector('#message').value='第二次聊天';document.querySelector('#form').requestSubmit()");
    await wait("document.querySelector('#message').value===''");
    check('sending a follow-up marks the previous reply read and starts the next reply once',await js("window.__sceneBubbleState().queued===0 && document.querySelector('#line').textContent==='先坐。'"));
    await js("document.querySelector('#message').value='输入法确认';document.querySelector('#message').dispatchEvent(new CompositionEvent('compositionstart'));document.querySelector('#message').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");await delay(100);
    check('IME confirmation never submits a message',requests===2);
    await js("document.querySelector('#message').dispatchEvent(new CompositionEvent('compositionend'))");await delay(30);
    mode='error';await js("document.querySelector('#form').requestSubmit()");await wait("document.querySelector('#chat-status').textContent.includes('失败')");
    check('failed requests retain draft for retry',await js("document.querySelector('#message').value==='输入法确认' && !document.querySelector('#send').disabled"));
    mode='slow';await js("document.querySelector('#form').requestSubmit()");await wait("!document.querySelector('#cancel').hidden");await js("document.querySelector('#cancel').click()");await wait("document.querySelector('#chat-status').textContent.includes('取消')");
    check('cancel restores composer and keeps draft',await js("document.querySelector('#message').value==='输入法确认' && !document.querySelector('#send').disabled"));
    w.webContents.send('pet:speech',{id:'small-window-layout',text:'先坐。喝口水。',source:'chat'});
    await wait("!document.querySelector('#bubble').hidden");
    w.setSize(520,480);await delay(180);
    check('minimum window size has no horizontal overflow',await js('document.documentElement.scrollWidth<=innerWidth'));
    check('bubble stays inside stage',await js("(()=>{const b=document.querySelector('#bubble').getBoundingClientRect(),s=document.querySelector('#stage').getBoundingClientRect();return b.left>=s.left && b.right<=s.right && b.top>=s.top && b.bottom<=s.bottom;})()"));
    check('small-window bubble and tail never cover the portrait',await js(noOverlap));
    check('small-window vector pointer still aims at head',await js(pointsToHead));
    await fs.writeFile(path.join(out,'festival-small.png'),(await w.webContents.capturePage()).toPNG());
    await js("document.querySelector('#bubble').dispatchEvent(new Event('pointerenter'));for(let i=0;i<20&&!window.__sceneBubbleState().done;i++)document.querySelector('#stage').click()");
    w.webContents.send('pet:speech',{id:'click-test',text:'第一句。第二句。第三句。',source:'chat'});
    w.webContents.send('pet:speech',{id:'click-queued',text:'排队回应。',source:'chat'});
    await wait("window.__sceneBubbleState().text==='第一句。' && window.__sceneBubbleState().queued===1");
    await js("document.querySelector('#message').click();document.querySelector('#scene-title').click()");
    check('composer and header clicks do not advance scene dialogue',await js("window.__sceneBubbleState().text==='第一句。'"));
    await js("document.querySelector('#stage').click()");
    check('background click advances exactly one sentence even while hover-paused',await js("window.__sceneBubbleState().text==='第二句。' && window.__sceneBubbleState().index===1"));
    await js("document.querySelector('#figure').click()");
    check('portrait click leaves the model sentence and index unchanged',partRequests===0&&await js("window.__sceneBubbleState().text==='第二句。' && window.__sceneBubbleState().index===1"));
    await js("document.querySelector('#figure').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}));document.querySelector('#figure').dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true}))");await delay(50);
    check('keyboard body interaction cannot interrupt a model reply',partRequests===0&&await js("window.__sceneBubbleState().index===1"));
    await js("document.querySelector('#line').click()");
    check('bubble click still advances to the third sentence',await js("window.__sceneBubbleState().text==='第三句。'"));
    await js("document.querySelector('#line').click()");
    check('bubble click moves from the final sentence to the next queued reply once',await js("window.__sceneBubbleState().text==='排队回应。' && window.__sceneBubbleState().queued===0"));
    await js("document.querySelector('#stage').click();document.querySelector('#stage').click()");
    check('final click hides dialogue and idle background clicks are harmless',await js("window.__sceneBubbleState().done && document.querySelector('#bubble').hidden"));
    check('scene notifies completion for each whole reply',replyEnds.includes('click-test')&&replyEnds.includes('click-queued'));
    state.busy=true;broadcast();await delay(60);
    await js("document.querySelector('#figure').click();document.querySelector('#figure').dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");await delay(50);
    check('pending model request blocks mouse and keyboard body interactions',partRequests===0);
    state.busy=false;broadcast();await delay(60);
    w.webContents.send('pet:speech',{id:'fallback-protection',text:'连接没有完成。稍后再试。',source:'local-fallback'});
    await wait("window.__sceneBubbleState().text==='连接没有完成。'");
    await js("document.querySelector('#figure').click()");
    check('fallback reply is also protected from body clicks',await js("window.__sceneBubbleState().index===0"));
    state.chatClearRevision=1;broadcast();await wait("window.__sceneBubbleState().done");
    check('clearing chat releases fallback playback',replyEnds.includes('fallback-protection'));

    await js("window.__scenePortrait.partAt=()=> 'crown';document.querySelector('#figure').click()");
    await delay(50);
    check('idle portrait clicks retain body interactions',partRequests===1);
    state.ai={baseUrl:'',model:''};broadcast();await wait("!document.querySelector('#settings').hidden");
    check('unconfigured chat exposes settings and keeps local scene available',await js("document.querySelector('#chat-status').textContent.length>0 && window.__sceneReady===true"));
    check('no renderer errors',errors.length===0);
    const report={ok:true,root,checks,errors};await fs.writeFile(path.join(out,reportName),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));app.exit(0);
  }catch(error){console.error(error);await fs.writeFile(path.join(out,reportName),JSON.stringify({ok:false,checks,errors,error:String(error)},null,2)).catch(()=>{});app.exit(1);}
});

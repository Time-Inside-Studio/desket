// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Real renderer checks with isolated fixtures; no user saves or provider calls. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const scale=process.argv.find(a=>a.startsWith('--force-device-scale-factor='))?.split('=')[1]||'native';
const profileDrag=process.argv.includes('--profile-drag');
const out=path.join(source,profileDrag?'qa/drag-smoothness':'qa/edge-polish',scale,root===source?'source':'packaged'),checks=[],errors=[],windows=[],toolbarEvents=[];
const dragProfiles=[];
const delay=ms=>new Promise(r=>setTimeout(r,ms)),js=(w,code)=>w.webContents.executeJavaScript(code);
let state,mini,miniHeight=58,sizeEvents=0,opens=0,touches=[];
app.setPath('userData',path.join(out,root===source?'source-profile':'packaged-profile'));app.commandLine.appendSwitch('disable-gpu');
function check(name,ok){checks.push({name,ok:!!ok});}
async function wait(w,code){for(let i=0;i<120;i++){if(await js(w,code))return;await delay(40);}throw Error('Timed out: '+code);}
async function create(file,width,height){
  const w=new BrowserWindow({show:false,width,height,frame:false,transparent:true,resizable:false,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,offscreen:true,backgroundThrottling:false}});windows.push(w);
  w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});await w.loadFile(path.join(root,'src',file));await js(w,'document.fonts.ready.then(()=>true)');return w;
}
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});state={...require(path.join(root,'dist/runtime/state.cjs')).defaults(),sleeping:false,composerDraft:'',busy:false};state.settings.toolbarAutoHide=true;
    ipcMain.handle('state:get',()=>structuredClone(state));ipcMain.on('toolbar:show',(_e,value)=>toolbarEvents.push(value));
    ipcMain.on('composer:size',(e,size)=>{sizeEvents++;miniHeight=size.height;const w=BrowserWindow.fromWebContents(e.sender);w.setBounds({...w.getBounds(),height:Math.ceil(size.height)});});
    ipcMain.on('composer:draft',(_e,value)=>{state.composerDraft=typeof value==='string'?value:value.dialogue;state.composerActionDraft=typeof value==='string'?'':value.action;});
    ipcMain.on('mini:open',()=>{opens++;});
    ipcMain.handle('drag:end',()=>({moved:false,distance:0}));
    ipcMain.handle('pet:touch',(_e,part)=>{touches.push(part);return {};});
    ipcMain.handle('pet:part',()=>({}));
    const pet=await create('pet.html',440,515);await wait(pet,'window.__petReady===true');
    // Hidden offscreen windows otherwise never match :focus, even after Tab.
    pet.webContents.debugger.attach('1.3');await pet.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
    const key=keyCode=>{pet.webContents.sendInputEvent({type:'keyDown',keyCode});pet.webContents.sendInputEvent({type:'keyUp',keyCode});};
    pet.webContents.focus();key('Tab');await delay(50);
    check('Tab focuses the accessible pet canvas',await js(pet,'document.activeElement===document.querySelector("#pet")'));
    const focusStyle=await js(pet,'({keyboard:document.body.classList.contains("keyboard-navigation"),focused:document.hasFocus(),matches:document.querySelector("#pet").matches(":focus"),outline:getComputedStyle(document.querySelector("#pet")).outlineStyle,filter:getComputedStyle(document.querySelector("#pet")).filter})');
    check('keyboard focus uses a silhouette glow, not a rectangle',focusStyle.keyboard&&focusStyle.outline==='none'&&focusStyle.filter.includes('184, 212, 186'));
    console.log('Keyboard focus style: '+JSON.stringify(focusStyle));
    key('Enter');key('Space');await delay(50);check('Enter and Space retain keyboard interaction',touches.length===2&&touches.every(p=>p==='crown'));
    await fs.writeFile(path.join(out,'keyboard-focus.png'),(await pet.webContents.capturePage()).toPNG());
    const point=await js(pet,'(()=>{const c=document.querySelector("#pet"),r=c.getBoundingClientRect(),a=c.getContext("2d").getImageData(0,0,c.width,c.height).data;const y=Math.floor(c.height/2);for(let x=Math.floor(c.width/2);x<c.width;x++)if(a[(y*c.width+x)*4+3]>20)return {x:Math.round(r.x+x/c.width*r.width),y:Math.round(r.y+y/c.height*r.height)};throw Error("No opaque point");})()');
    pet.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});pet.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});await delay(80);
    check('mouse click removes keyboard-only glow and yellow canvas outline',await js(pet,'!document.body.classList.contains("keyboard-navigation")&&getComputedStyle(document.querySelector("#pet")).outlineStyle==="none"&&!getComputedStyle(document.querySelector("#pet")).filter.includes("184, 212, 186")'));
    await fs.writeFile(path.join(out,'mouse-focus.png'),(await pet.webContents.capturePage()).toPNG());
    pet.webContents.send('pet:activity',{active:true,quiet:false});
    if(profileDrag){
      await delay(300);
      await js(pet,`(()=>{
        const original=DesketComposition.Rig.prototype.draw,stats={paints:0,frames:0,times:[],running:true};window.__dragPaintStats=stats;
        DesketComposition.Rig.prototype.draw=function(...args){const start=performance.now();try{return original.apply(this,args);}finally{stats.paints++;stats.times.push(performance.now()-start);}};
        requestAnimationFrame(function tick(){if(stats.running){stats.frames++;requestAnimationFrame(tick);}});
        window.__finishDragPaintStats=()=>{stats.running=false;DesketComposition.Rig.prototype.draw=original;return stats;};
      })()`);
      for(let i=0;i<100;i++){
        pet.webContents.send('pet:motion',{pose:'standing',walking:false,direction:1,speed:0,dragging:true,edge:{x:.01+i/10000,y:0,horizontal:'left',vertical:null},viewport:{left:i%30,right:440,top:0,bottom:515}});
        await delay(8);
      }
      const stats=await js(pet,'window.__finishDragPaintStats()');dragProfiles.push(stats);
      check('rapid drag updates paint at most once per animation frame',stats.frames>=10&&stats.paints<=stats.frames+3);
      pet.webContents.send('pet:motion',{pose:'standing',walking:false,direction:1,speed:0,dragging:false,edge:null});await delay(300);
    }
    for(const side of ['left','right','top']){
      const axis=side==='top'?'y':'x',edge={x:axis==='x'?.03:0,y:axis==='y'?.03:0,horizontal:axis==='x'?side:null,vertical:axis==='y'?side:null};
      const motion={pose:'standing',walking:false,direction:1,speed:0,dragging:true,edge};
      pet.webContents.send('pet:motion',motion);await delay(240);
      check(side+' renderer reaches three percent squeeze',await js(pet,`Math.abs(window.__edgeFeedback.${axis}-.03)<.00001`));
      await fs.writeFile(path.join(out,side+'-squeezed.png'),(await pet.webContents.capturePage()).toPNG());
      pet.webContents.send('pet:motion',{...motion,dragging:false,edge:null});await delay(95);
      check(side+' release eases back rather than snapping',await js(pet,`window.__edgeFeedback.${axis}>0&&window.__edgeFeedback.${axis}<.03`));
      pet.webContents.send('pet:motion',{...motion,dragging:false,edge:undefined,phase:'idle'});
      await delay(165);check(side+' feedback clears after 220ms including cancelled drag',await js(pet,'window.__edgeFeedback.x===0&&window.__edgeFeedback.y===0'));
    }
    const bottomMotion={pose:'standing',walking:false,direction:1,speed:0,dragging:true,edge:{x:0,y:.06,horizontal:null,vertical:'bottom'}};
    pet.webContents.send('pet:motion',bottomMotion);await delay(240);
    check('bottom renderer retains six percent maximum squeeze',await js(pet,'window.__edgeFeedback.y===.06'));
    pet.webContents.send('pet:motion',{...bottomMotion,dragging:false,edge:null});await delay(210);
    check('bottom renderer retains its original 180ms release',await js(pet,'window.__edgeFeedback.y===0'));
    toolbarEvents.length=0;pet.webContents.send('pet:hover',true);await delay(80);
    check('hover immediately requests toolbar',toolbarEvents.at(-1)===true);
    pet.webContents.send('pet:hover',false);await delay(180);pet.webContents.send('state:update',structuredClone(state));await delay(650);
    check('unrelated state refresh cannot swallow toolbar leave timeout',toolbarEvents.at(-1)===false);
    pet.webContents.send('pet:hover',true);await delay(60);const before=toolbarEvents.length;
    // The separate toolbar may hide without changing the pet renderer's local flag.
    pet.webContents.send('pet:hover',true);await delay(60);
    check('new hover resynchronizes an independently hidden toolbar',toolbarEvents.length>before&&toolbarEvents.at(-1)===true);
    pet.webContents.send('pet:hover',false);await delay(100);pet.webContents.send('pet:hover',true);await delay(750);
    check('quick reentry cancels stale hide',toolbarEvents.at(-1)===true);
    state.settings.focusMode=true;pet.webContents.send('state:update',structuredClone(state));await delay(50);check('focus mode still hides toolbar',toolbarEvents.at(-1)===false);
    state.settings.focusMode=false;state.settings.toolbarAutoHide=false;pet.webContents.send('state:update',structuredClone(state));await delay(50);check('always-visible setting immediately reveals toolbar',toolbarEvents.at(-1)===true);
    const toolbar=await create('toolbar.html',284,48);await wait(toolbar,'window.__toolbarReady===true');await js(toolbar,'document.querySelector("#chat").click()');await delay(40);check('chat control immediately dispatches open',opens===1);
    mini=await create('mini.html',340,58);await wait(mini,'window.__miniReady===true');await delay(150);
    await js(mini,'(()=>{const e=document.querySelector("#message");e.value="输入框在屏幕边缘调整宽度后应该立即自动换行";e.dispatchEvent(new Event("input"));})()');await delay(220);
    const wide=await js(mini,'({width:innerWidth,height:document.querySelector("#message").clientHeight,text:document.querySelector("#message").value})'),count=sizeEvents;
    mini.setBounds({...mini.getBounds(),width:240,height:miniHeight});await delay(250);
    const narrow=await js(mini,'({width:innerWidth,height:document.querySelector("#message").clientHeight,text:document.querySelector("#message").value,bottom:document.querySelector("#form").getBoundingClientRect().bottom,window:innerHeight})');
    check('edge width change remeasures textarea without typing or state refresh',narrow.height>wide.height&&sizeEvents>count);
    check('narrow composer resizes native height immediately',narrow.bottom<=narrow.window+1);
    check('layout changes preserve draft and input value',narrow.text===wide.text&&state.composerDraft===wide.text);
    mini.webContents.send('composer:focus');await delay(50);check('reopening focuses input',await js(mini,'document.activeElement===document.querySelector("#message")'));
    await fs.writeFile(path.join(out,'narrow.png'),(await mini.webContents.capturePage()).toPNG());
    mini.setBounds({...mini.getBounds(),width:340,height:miniHeight});await delay(250);check('expanding width shrinks wrapped text without waiting',await js(mini,`document.querySelector('#message').clientHeight===${wide.height}`));
    state.busy=true;mini.webContents.send('state:update',structuredClone(state));await delay(80);check('busy state immediately swaps send and cancel',await js(mini,'document.querySelector("#send").hidden&&!document.querySelector("#cancel").hidden'));
    state.busy=false;mini.webContents.send('state:update',structuredClone(state));await delay(80);check('idle state immediately restores send',await js(mini,'!document.querySelector("#send").hidden&&document.querySelector("#cancel").hidden'));
    check('resize observation settles without a feedback loop',sizeEvents<20);
    check('no renderer errors',errors.length===0);
  }catch(e){errors.push(e.stack);}
  const report={ok:errors.length===0&&checks.every(c=>c.ok),root,checks,errors,dragProfiles};await fs.writeFile(path.join(out,root===source?'source-report.json':'packaged-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));for(const w of windows)w.destroy();app.exit(report.ok?0:1);
});

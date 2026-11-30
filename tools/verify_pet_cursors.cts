// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Hidden renderer checks with isolated state and no external services. */
const {app,BrowserWindow,ipcMain,nativeImage}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const scale=process.argv.find(a=>a.startsWith('--scale='))?.slice(8)||'1';
const out=path.join(source,'qa/pet-cursors');
app.setPath('userData',path.join(out,'profile-'+scale));
app.commandLine.appendSwitch('force-device-scale-factor',scale);app.commandLine.appendSwitch('disable-gpu');
app.on('window-all-closed',()=>{});
const S=require(path.join(root,'dist/runtime/state.cjs'));let state,w,parts=0;
const checks=[],errors=[],delay=ms=>new Promise(r=>setTimeout(r,ms));
const js=code=>w.webContents.executeJavaScript(code);
const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
async function wait(code){for(let i=0;i<120;i++){if(await js(code))return;await delay(50);}throw Error('Timed out: '+code);}
ipcMain.handle('state:get',()=>state);
ipcMain.handle('pet:part',()=>{parts++;});ipcMain.handle('pet:touch',()=>{});
ipcMain.handle('drag:end',()=>({moved:false,distance:0}));
ipcMain.handle('appearance:read-through',()=>({ok:true}));
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});
    for(const name of ['pet-hand','pet-grip']){
      const image=nativeImage.createFromPath(path.join(root,'assets/ui',name+'.png'));
      check(name+' is a native 64px cursor',!image.isEmpty()&&image.getSize().width===64&&image.getSize().height===64);
    }
    for(const surface of ['pet','scene']){
      state={...S.defaults(),sleeping:false,displays:[],version:'QA',customPack:null,events:[],shortcuts:[]};
      state.settings.autoSleep=false;state.settings.lockPosition=true;
      state.sceneContext={...S.partInteract(state,'crown'),scene:'home',text:''};
      w=new BrowserWindow({show:false,width:surface==='pet'?440:1060,height:850,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:true}});
      w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
      await w.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage(surface+'.html'));
      const id=surface==='pet'?'pet':'figure';
      await wait(surface==='pet'?'window.__petReady===true':'window.__sceneReady===true');
      for(const pose of ['standing','sitting']){
        state.settings.pose=pose;state.renderPose=pose;w.webContents.send('state:update',state);
        await wait(surface==='pet'?`window.__petReady && document.querySelector('#pet').dataset.pose==='${pose}'`:`window.__sceneReady && window.__scenePortrait.pose==='${pose}'`);
        await delay(350);
        const points=await js(`(()=>{const c=document.querySelector('#${id}'),r=c.getBoundingClientRect(),ctx=c.getContext('2d'),data=ctx.getImageData(0,0,c.width,c.height).data;let body,blank;for(let y=4;y<r.height-4;y+=4)for(let x=4;x<r.width-4;x+=4){const px=Math.floor(x*c.width/r.width),py=Math.floor(y*c.height/r.height),p={x:Math.round(r.x+x),y:Math.round(r.y+y)};if(document.elementFromPoint(p.x,p.y)!==c)continue;const a=data[(py*c.width+px)*4+3];if(a>240&&!body&&[[-5,0],[5,0],[0,-5],[0,5]].every(([dx,dy])=>{const xx=Math.floor((p.x+dx-r.x)*c.width/r.width),yy=Math.floor((p.y+dy-r.y)*c.height/r.height);return xx>=0&&yy>=0&&xx<c.width&&yy<c.height&&data[(yy*c.width+xx)*4+3]>240;}))body=p;if(a===0&&!blank)blank=p;}return {body,blank};})()`);
        check(surface+' '+pose+' has body and transparent test points',points.body&&points.blank);
        const move=async(point,held=false)=>{w.webContents.sendInputEvent({type:'mouseMove',...point,modifiers:held?['leftButtonDown']:[]});await delay(80);};
        const current=()=>js(`document.querySelector('#${id}').dataset.petCursor`);
        await move(points.body);check(surface+' '+pose+' hover hand',await current()==='hand');
        check(surface+' '+pose+' uses original image and common hotspot',await js(`getComputedStyle(document.querySelector('#${id}')).cursor.includes('pet-hand.png') && getComputedStyle(document.querySelector('#${id}')).cursor.includes('18 16')`));
        for(const cursorScale of [50,137,200,100]){
          state.settings.cursorScale=cursorScale;w.webContents.send('state:update',state);
          await wait(`(()=>{const c=document.querySelector('#${id}');return ${cursorScale===100?"!c.style.getPropertyValue('--pet-hand-cursor')":`c.style.getPropertyValue('--pet-hand-cursor').endsWith(' ${Math.round(18*cursorScale/100)} ${Math.round(16*cursorScale/100)}')`};})()`);
          if(cursorScale===100){check(surface+' '+pose+' restores original cursor',await js(`getComputedStyle(document.querySelector('#${id}')).cursor.includes('pet-hand.png')`));continue;}
          const cursors=await js(`['hand','grip'].map(name=>document.querySelector('#${id}').style.getPropertyValue('--pet-'+name+'-cursor'))`);
          for(const [index,name] of ['hand','grip'].entries()){
            const data=cursors[index].match(/url\("([^"]+)"\)/)?.[1],image=data&&nativeImage.createFromDataURL(data),size=Math.round(64*cursorScale/100);
            check(surface+' '+pose+' '+name+' at '+cursorScale+'%',image&&!image.isEmpty()&&image.getSize().width===size&&image.getSize().height===size&&cursors[index].endsWith(` ${Math.round(18*cursorScale/100)} ${Math.round(16*cursorScale/100)}`));
          }
          check(surface+' '+pose+' scaled image applies to CSS',await js(`getComputedStyle(document.querySelector('#${id}')).cursor.includes('data:image/png;base64,')`));
        }
        state.settings.cursorScale=150;w.webContents.send('state:update',state);
        await wait(`document.querySelector('#${id}').style.getPropertyValue('--pet-grip-cursor').endsWith(' 27 24')`);
        w.webContents.sendInputEvent({type:'mouseDown',...points.body,button:'left',clickCount:1});await delay(60);
        check(surface+' '+pose+' pressed grip',await current()==='grip');
        check(surface+' '+pose+' scaled grip applies while pressed',await js(`getComputedStyle(document.querySelector('#${id}')).cursor.endsWith('27 24, grabbing')`));
        await move(points.blank,true);check(surface+' '+pose+' held outside silhouette',await current()==='grip');
        w.webContents.sendInputEvent({type:'mouseUp',...points.blank,button:'left',clickCount:1});await delay(100);
        check(surface+' '+pose+' transparent release restores default',await current()==='default');
        await move(points.body);
        await js("window.dispatchEvent(new Event('blur'))");check(surface+' '+pose+' blur clears hand',await current()==='default');
        state.settings.cursorScale=100;w.webContents.send('state:update',state);
        await wait(`!document.querySelector('#${id}').style.getPropertyValue('--pet-hand-cursor')`);
      }
      if(surface==='scene'){
        const before=parts;
        const clicked=await js("(()=>{const p=window.__scenePortrait,b=p.box;for(let y=Math.ceil(b.y);y<b.y+b.height;y+=5)for(let x=Math.ceil(b.x);x<b.x+b.width;x+=5)if(document.elementFromPoint(x,y)===p.canvas&&p.partAt(x,y)){p.canvas.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:x,clientY:y}));return {x,y,part:p.partAt(x,y),speech:window.__sceneBubbleState()};}return {missing:true,box:b};})()");
        await delay(80);check('scene body interaction is preserved '+JSON.stringify({before,parts,clicked}),parts===before+1);
        check('text input keeps text cursor',await js("getComputedStyle(document.querySelector('#message')).cursor==='text'"));
      }
      w.destroy();w=null;
    }
    check('renderer console clean',errors.length===0);
    await fs.writeFile(path.join(out,(root===source?'source':'packaged')+'-'+scale+'.json'),JSON.stringify({ok:true,scale,checks,errors},null,2));
    console.log('Cursor checks passed: '+checks.length+' at scale '+scale);app.exit(0);
  }catch(error){errors.push(error.stack);await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'failure-'+scale+'.json'),JSON.stringify({ok:false,checks,errors},null,2));console.error(error);app.exit(1);}
});

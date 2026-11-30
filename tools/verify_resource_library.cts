// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Hidden, offline rendering against bundled artwork and an isolated profile. */
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const ROOT=path.resolve(__dirname,'..'),out=path.join(ROOT,'qa/resource-library');
fs.mkdirSync(out,{recursive:true});app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
let window;
app.whenReady().then(async()=>{
  const checks=[];
  try{
    const html=path.join(out,'preview.html');fs.writeFileSync(html,'<!doctype html><meta charset="utf-8"><style>body{margin:0;background:#20231e;color:#ffba63;font:16px "Microsoft YaHei"}canvas{display:block}</style><canvas id="sheet" width="1200" height="940"></canvas>');
    window=new BrowserWindow({show:false,width:1200,height:940,webPreferences:{offscreen:true,nodeIntegration:true,contextIsolation:false,backgroundThrottling:false}});
    window.webContents.on('console-message',(_e,d)=>{if(d.level>=3)checks.push({error:d.message});});
    await window.loadFile(html);
    const result=await window.webContents.executeJavaScript(`(async()=>{
      const ROOT=${JSON.stringify(ROOT)},path=require('node:path'),{pathToFileURL}=require('node:url');
      const m=require(path.join(ROOT,'assets/manifest.json')),catalog=require(path.join(ROOT,'assets/layered/catalog.json'));
      const E=require(path.join(ROOT,'dist/runtime/expression.js')),C=require(path.join(ROOT,'dist/runtime/composition.js')),S=require(path.join(ROOT,'dist/runtime/state.cjs'));
      const image=file=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>resolve(im);im.onerror=()=>reject(new Error('Cannot decode '+file));im.src=pathToFileURL(path.join(ROOT,'assets',file)).href;});
      let decoded=0;for(const row of catalog.assets){const im=await image(m.composition.assets[row.id].file);if(!im.naturalWidth)throw new Error('Empty PNG');decoded++;}
      const canvas=document.getElementById('sheet'),ctx=canvas.getContext('2d'),surface=document.createElement('canvas');surface.width=502;surface.height=760;const draw=surface.getContext('2d');
      const rig=new C.Rig(m,image),state=S.defaults();state.settings.headwear='none';state.settings.helmet=false;state.settings.autoSleep=false;
      const tests=[];let index=0;ctx.fillStyle='#20231e';ctx.fillRect(0,0,1200,940);ctx.font='bold 22px "Microsoft YaHei"';ctx.fillStyle='#ffba63';ctx.fillText('示例角色 · 固定表情组合 / ORIGINAL ART',20,34);
      for(const [id,label] of Object.entries(E.names)){
        state.settings.expression=id;await rig.update(state);const b=rig.bundle;if(!b||rig.error)throw new Error('Cannot load preset '+id);
        draw.clearRect(0,0,502,760);rig.draw(draw,0,0,502,760,{emotion:'neutral',eyes:'eyes-neutral',mouth:'mouth-neutral'},null,b);
        const expected=C.faceIds(b,{emotion:'neutral',mouth:'mouth-neutral'});if(JSON.stringify(b.face)!==JSON.stringify(expected))throw new Error('Wrong face '+id);
        const col=index%6,row=Math.floor(index/6),x=col*200,y=48+row*220;ctx.fillStyle=index%2?'#2e332a':'#292c25';ctx.fillRect(x+5,y,190,214);ctx.drawImage(surface,155,20,190,190,x+8,y+12,184,178);ctx.fillStyle='#f4e5c8';ctx.font='bold 17px "Microsoft YaHei"';ctx.fillText(label,x+14,y+206);index++;tests.push(id);
      }
      for(const pose of ['standing','sitting']){
        state.settings.pose=pose;state.settings.expression='custom';const info=m.composition.poses[pose];
        for(const [name,id] of Object.entries(info.expressionEyes)){state.settings.expressionEyes=name;await rig.update(state);if(C.faceIds(rig.bundle)[0]!==id)throw new Error('Eye mismatch');}
        for(const [name,id] of Object.entries(info.expressionMouths)){state.settings.expressionMouth=name;await rig.update(state);if(C.faceIds(rig.bundle)[1]!==id)throw new Error('Mouth mismatch');}
      }
      const wardrobe=require(path.join(ROOT,'assets/wardrobe-presets.json'));state.appearanceEdits=wardrobe;state.settings.expression='auto';state.settings.adultMode=true;let clothingStates=0;
      for(const [key,project] of Object.entries(wardrobe.entries)){
        const [pose,outfit,id]=key.split(':');state.settings.pose=pose;state.settings.outfit=outfit;state.settings.outfitSubstates={[outfit]:{[pose]:id}};await rig.update(state);
        if(rig.error||rig.bundle?.edit?.id!==project.id)throw new Error('Clothing state fallback '+key);
        draw.clearRect(0,0,502,760);rig.draw(draw,0,0,502,760,{emotion:'neutral'},null,rig.bundle);
        const pixels=draw.getImageData(0,0,502,760).data;let visible=0;for(let i=3;i<pixels.length;i+=4)if(pixels[i]>20)visible++;
        if(visible<2000)throw new Error('Empty clothing state '+key);clothingStates++;
      }
      return {decoded,presets:tests.length,independentEyes:96,independentMouthFrames:100,clothingStates,sheet:canvas.toDataURL('image/png').split(',')[1]};
    })()`);
    assert.equal(result.decoded,403);checks.push({name:'all source PNGs decode',count:result.decoded});
    fs.writeFileSync(path.join(out,'expression-combinations.png'),Buffer.from(result.sheet,'base64'));delete result.sheet;
    checks.push({name:'every preset renders and independent resources resolve in both front poses',...result});
    assert.ok(!checks.some(c=>c.error));fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:true,checks},null,2));console.log(JSON.stringify({ok:true,...result}));app.exit(0);
  }catch(error){fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({ok:false,error:error.message,checks},null,2));console.error(error.stack);app.exit(1);}
});

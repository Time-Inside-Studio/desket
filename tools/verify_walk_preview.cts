// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Verify only the local art-review page; does not launch or alter the desktop pet.
const {app,BrowserWindow}=require('electron');
const path=require('node:path');
const fs=require('node:fs/promises');
const root=path.resolve(__dirname,'..');
const output=path.join(root,'qa','art-review');
app.setPath('userData',path.join(output,'electron-profile'));
app.commandLine.appendSwitch('disable-gpu');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
  await fs.mkdir(output,{recursive:true});
  const win=new BrowserWindow({show:false,width:1160,height:1200,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
  const errors=[];
  win.webContents.on('console-message',(_event,details)=>{if(details.level==='error')errors.push(details.message);});
  try{
    await win.loadFile(path.join(root,'output','imagegen','行走素材预览.html'));
    let ready=false;
    for(let i=0;i<100;i++){
      const state=await win.webContents.executeJavaScript('document.documentElement.dataset.ready');
      if(state==='error')throw new Error(await win.webContents.executeJavaScript('document.getElementById("error").textContent'));
      if(state==='true'){ready=true;break;}
      await delay(100);
    }
    if(!ready)throw new Error('Preview timed out while loading local art.');
    await win.webContents.executeJavaScript('document.getElementById("blink").checked=false;document.getElementById("guides").checked=false;');
    await delay(100);
    const upperMatches=await win.webContents.executeJavaScript(`(()=>{const a=document.getElementById('reference').getContext('2d').getImageData(0,0,502,438).data,b=document.getElementById('draft').getContext('2d').getImageData(0,0,502,438).data;return a.every((v,i)=>v===b[i]);})()`);
    if(!upperMatches)throw new Error('Original head and shoulders changed in K01 preview.');
    const k01=await win.webContents.capturePage();await fs.writeFile(path.join(output,'k01-preview.png'),k01.toPNG());
    await win.webContents.executeJavaScript('document.getElementById("frame").value=2;document.getElementById("expression").value="happy";document.getElementById("helmet").checked=true;document.getElementById("talk").checked=true;');
    await delay(100);
    const label=await win.webContents.executeJavaScript('document.getElementById("pose-name").textContent');
    if(!label.includes('K02'))throw new Error('K02 selection did not update.');
    const k02=await win.webContents.capturePage();await fs.writeFile(path.join(output,'k02-helmet-preview.png'),k02.toPNG());
    // Use a known elapsed time: capturePage can temporarily change hidden-window
    // visibility, and the review page intentionally pauses when it is hidden.
    const playedFrame=await win.webContents.executeJavaScript('document.getElementById("play").click();render(started+701);document.getElementById("frame").value;');
    if(playedFrame!=='0')throw new Error('Time-based pose playback did not advance.');
    await win.webContents.executeJavaScript('document.getElementById("frame").value=1;document.getElementById("frame").dispatchEvent(new Event("input"));');
    await delay(100);
    const stopped=await win.webContents.executeJavaScript('document.getElementById("play").textContent');
    if(stopped!=='逐姿势播放')throw new Error('Manual pose selection did not pause playback.');
    const report={ok:true,localAssetsLoaded:true,originalHeadAndShouldersMatch:true,helmetExpressionAndMouthLoaded:true,timeDrivenPlayback:true,manualSelectionPauses:true,errors};
    if(errors.length)throw new Error(errors.join('\n'));
    await fs.writeFile(path.join(output,'preview-check.json'),JSON.stringify(report,null,2)+'\n');
    console.log(JSON.stringify(report));
    app.exit(0);
  }catch(error){await fs.writeFile(path.join(output,'preview-check.json'),JSON.stringify({ok:false,error:String(error),errors},null,2)+'\n');console.error(error);app.exit(1);}
});

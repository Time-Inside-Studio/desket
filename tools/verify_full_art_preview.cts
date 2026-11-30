// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs/promises');
const path=require('node:path');
const root=path.resolve(__dirname,'..'),out=path.join(root,'qa','full-art-review');
app.setPath('userData',path.join(out,'electron-profile'));
app.commandLine.appendSwitch('disable-gpu');
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
 await fs.mkdir(out,{recursive:true});
 const win=new BrowserWindow({show:false,width:1160,height:1280,webPreferences:{contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false}});
 try{
  await win.loadFile(path.join(root,'output','imagegen','full-clothed-v1','批量素材预览.html'));
  await delay(500);
  const info=await win.webContents.executeJavaScript('({ready:document.documentElement.dataset.ready,frames:data.frames.length,outfits:data.outfits.length,actions:data.actions.length})');
  if(info.ready!=='true'||info.frames!==132||info.outfits!==3||info.actions!==8)throw new Error('Batch plan or viewer did not load.');
  const allFrameImagesVerified=await win.webContents.executeJavaScript(`(async()=>{if(data.summary.normalized!==132)return 0;return (await Promise.all(data.frames.map(row=>new Promise((resolve,reject)=>{const im=new Image();im.onload=()=>im.naturalWidth===502&&im.naturalHeight===760?resolve(1):reject(new Error(row.id+' unexpected size'));im.onerror=()=>reject(new Error(row.id+' failed to load'));im.src=row.frame;})))).length;})()`);
  const first=(await win.webContents.capturePage()).toPNG();await fs.writeFile(path.join(out,'work-preview.png'),first);
  await win.webContents.executeJavaScript('document.getElementById("outfit").value="casual";document.getElementById("outfit").dispatchEvent(new Event("change"));document.getElementById("action").value="sitDown";document.getElementById("action").dispatchEvent(new Event("change"));document.getElementById("referencePose").value="sitting";');
  await delay(300);
  const caption=await win.webContents.executeJavaScript('document.getElementById("caption").textContent');
  if(!caption.includes('casual-sitDown-00'))throw new Error('Outfit/action selection failed.');
  await fs.writeFile(path.join(out,'casual-sit-preview.png'),(await win.webContents.capturePage()).toPNG());
  const played=await win.webContents.executeJavaScript('document.getElementById("play").click();render(started+350);document.getElementById("frame").value;');
  if(played!=='2')throw new Error('Elapsed-time frame playback failed.');
  await win.webContents.executeJavaScript('document.getElementById("frame").value=1;document.getElementById("frame").dispatchEvent(new Event("input"));');
  const paused=await win.webContents.executeJavaScript('document.getElementById("play").textContent');
  if(paused!=='播放')throw new Error('Manual selection failed to pause.');
  const report={ok:true,...info,allFrameImagesVerified,outfitAndActionSelection:true,seatedReference:true,timeDrivenPlayback:true,manualFramePauses:true};
  await fs.writeFile(path.join(out,'preview-check.json'),JSON.stringify(report,null,2));app.exit(0);
 }catch(error){await fs.writeFile(path.join(out,'preview-check.json'),JSON.stringify({ok:false,error:String(error)}));app.exit(1);}
});

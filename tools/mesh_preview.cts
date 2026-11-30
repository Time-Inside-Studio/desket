// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {app,BrowserWindow}=require('electron');
const path=require('node:path'),fs=require('node:fs/promises'),os=require('node:os');
const root=path.resolve(__dirname,'..'),verify=process.argv.includes('--verify'),out=path.join(root,'qa','mesh-rig');
// This viewer never loads the pet main process, personal save or credentials.
app.setPath('userData',path.join(os.tmpdir(),verify?'ExampleCharacterMeshRigQA':'ExampleCharacterMeshRigPreview'));
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.on('window-all-closed',()=>app.quit());
app.whenReady().then(async()=>{
  const win=new BrowserWindow({show:!verify,width:1280,height:980,title:'示例角色 · 原立绘网格试作',autoHideMenuBar:true,webPreferences:{nodeIntegration:false,contextIsolation:true,sandbox:true,backgroundThrottling:false,offscreen:verify}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  const errors=[];win.webContents.on('console-message',event=>{if(event.level==='error')errors.push(event.message);});
  const js=code=>win.webContents.executeJavaScript(code);
  try{
    await win.loadFile(path.join(__dirname,'mesh-preview.html'));
    if(!verify)return;
    await fs.mkdir(out,{recursive:true});let ready=false;
    for(let i=0;i<100;i++){const state=await js('document.documentElement.dataset.ready');if(state==='error')throw new Error(await js('document.getElementById("error").textContent'));if(state==='true'){ready=true;break;}await delay(100);}
    if(!ready)throw new Error('Preview resource load timed out');
    await js('window.__meshPreview.setPaused(true)');
    const exact=await js('window.__meshPreview.neutralDifference()');if(exact!==0)throw new Error('Neutral pixels changed: '+exact);
    await js('document.getElementById("mode").value="walk"; window.__meshPreview.setPaused(false); for(let i=0;i<18;i++)window.__meshPreview.advance(.05); window.__meshPreview.setPaused(true);');
    const before=await js('window.__meshPreview.snapshot()');
    await js('window.__meshPreview.advance(.1)');
    const after=await js('window.__meshPreview.snapshot()');
    if(before.phase!==after.phase||before.time!==after.time||before.offset!==after.offset)throw new Error('Pause did not freeze the shared clock');
    if(!before.phase||!before.offset)throw new Error('Simulated distance did not advance phase');
    const scrubBefore=await js('window.__meshPreview.snapshot().time');
    await js('document.getElementById("contacts").checked=true;window.__meshPreview.setPhase(.5);');
    const scrub=await js('window.__meshPreview.snapshot()');
    if(!scrub.scrub||Math.abs(scrub.phase-.5)>.002||scrub.time!==scrubBefore)throw new Error('Phase scrub did not freeze the clock');
    await delay(200);await fs.writeFile(path.join(out,'work-mesh-contact-phase.png'),(await win.webContents.capturePage()).toPNG());
    await js('window.__meshPreview.setBoneOverride("head",{x:4,y:-2,angle:.02});');
    const edited=await js('window.__meshPreview.snapshot()');
    if(edited.manual.head.x!==4||edited.manual.head.y!==-2||edited.manual.head.angle!==.02)throw new Error('Manual bone override did not round-trip');
    await js('window.__meshPreview.clearBoneOverride("head");');
    await js('window.__meshPreview.setPhase(.75);window.__meshPreview.setBoneOverride("leftShin",{angle:.04});');
    const rigidSegments=await js('window.__meshPreview.rigidSegmentError()');
    if(!rigidSegments.triangles||rigidSegments.maxEdgeLengthError>1e-8)throw new Error('Rigid calf/foot triangles stretched: '+JSON.stringify(rigidSegments));
    await js('window.__meshPreview.clearBoneOverride("leftShin");');
    const faceError=await js('window.__meshPreview.faceError()');if(faceError>1e-8)throw new Error('Face detached from rigid head');
    const coverage=await js('window.__meshPreview.coverageRange()');if(coverage.min<254)throw new Error('Internal mesh coverage cracked: '+coverage.min);
    const alpha=await js('window.__meshPreview.coverageRange(true)');if(alpha.min<126||alpha.max>130)throw new Error('Semitransparent texture was overpainted: '+JSON.stringify(alpha));
    const perf=await js('(()=>{const p=[];for(let i=0;i<30;i++)p.push(window.__meshPreview.benchmark());return p.sort((a,b)=>a-b);})()');
    await delay(200);await fs.writeFile(path.join(out,'work-mesh-light.png'),(await win.webContents.capturePage()).toPNG());
    await js('window.__meshPreview.setPhase(.25);document.getElementById("guides").checked=true;window.__meshPreview.render();');
    await delay(200);await fs.writeFile(path.join(out,'work-mesh-right-leg.png'),(await win.webContents.capturePage()).toPNG());
    await js('window.__meshPreview.setPhase(.75);');
    await js('document.getElementById("guides").checked=true;document.getElementById("helmet").checked=true;document.getElementById("talk").checked=true;document.getElementById("background").value="dark";document.getElementById("background").dispatchEvent(new Event("change"));window.__meshPreview.render();');
    await delay(200);await fs.writeFile(path.join(out,'work-mesh-guides-dark.png'),(await win.webContents.capturePage()).toPNG());
    await js('document.getElementById("guides").checked=false;window.__meshPreview.render();');
    await delay(200);await fs.writeFile(path.join(out,'work-mesh-dark.png'),(await win.webContents.capturePage()).toPNG());
    await js('document.getElementById("mode").value="idle";document.getElementById("contacts").checked=false;window.__meshPreview.setPaused(false);for(let i=0;i<10;i++)window.__meshPreview.advance(.1);window.__meshPreview.setPaused(true);');
    const clips=[];
    for(const [id,phase,duration] of [['tail-gentle',.2,3.6],['tail-happy',.125,1.8],['nod',.35,1.6]]){
      await js(`window.__meshPreview.setClip(${JSON.stringify(id)},${phase});`);
      const a=await js('window.__meshPreview.snapshot()');await js('window.__meshPreview.advance(.1)');const b=await js('window.__meshPreview.snapshot()');
      if(a.clip.time!==b.clip.time||a.time!==b.time)throw new Error('Clip pause did not freeze: '+id);
      const clipAlpha=await js(`window.__meshPreview.coverageRange(true,${JSON.stringify(id)},${phase*duration})`);
      if(clipAlpha.min<126||clipAlpha.max>130)throw new Error('Clip alpha coverage failed: '+id);
      const face=await js('window.__meshPreview.faceError()'),legs=await js('window.__meshPreview.rigidSegmentError()');
      if(face>1e-8||legs.maxEdgeLengthError>1e-8)throw new Error('Clip distorted rigid regions: '+id);
      await delay(150);await fs.writeFile(path.join(out,'work-'+id+'.png'),(await win.webContents.capturePage()).toPNG());
      clips.push({id,phase,pauseFreezesClock:true,translucentAlpha:clipAlpha,rigidFaceError:face,rigidSegments:legs});
    }
    await js('window.__meshPreview.setClip("none");');
    const media=await js('window.matchMedia("(max-width:720px)").matches');
    win.setSize(560,980);await delay(100);
    const mobile=await js('document.documentElement.scrollWidth <= innerWidth');if(!mobile)throw new Error('Narrow preview overflows horizontally');
    await fs.writeFile(path.join(out,'work-mesh-narrow.png'),(await win.webContents.capturePage()).toPNG());
    const warning=await js('window.__meshPreview.snapshot().warning');if(warning||errors.length)throw new Error(warning||errors.join('\n'));
    const report={ok:true,scope:'isolated prototype only; not installed in pet runtime',neutralPixelDifferences:exact,pauseFreezesClock:true,distanceAdvancesPhase:true,phaseScrubFreezesClock:true,manualBoneOverrideRoundTrip:true,rigidSegments,clips,rigidFaceError:faceError,opaqueInteriorMinimumAlpha:coverage.min,translucentInteriorAlpha:alpha,originalDesktopLayout:!media,narrowLayoutFits:mobile,frameWithReadbackMs:{median:perf[15],p95:perf[28],samples:perf.length,note:'Full preview draw plus synchronous canvas readback; not a GPU timer or desktop-runtime benchmark.'},visualApproved:false,footSlidingValidated:false,runtimeInstalled:false,imageGenerationCalls:0,errors};
    await fs.writeFile(path.join(out,'report.json'),JSON.stringify(report,null,2)+'\n');console.log(JSON.stringify(report));app.exit(0);
  }catch(error){
    if(verify){await fs.mkdir(out,{recursive:true});await fs.writeFile(path.join(out,'report.json'),JSON.stringify({ok:false,error:String(error),errors},null,2)+'\n');console.error(error);app.exit(1);}
    else{console.error(error);app.quit();}
  }
}).catch(error=>{console.error(error);app.exit(1);});

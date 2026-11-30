// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.resolve(__dirname,'..'),qa=path.join(root,'qa/docs-mdx-capture');
const reader=path.resolve(process.argv.find(a=>a.startsWith('--reader='))?.slice(9)||path.join(root,'docs/guide/index.html'));
app.setPath('userData',path.join(qa,'reader-profile'));app.commandLine.appendSwitch('disable-gpu');
app.whenReady().then(async()=>{
  try{
    const errors=[],checks=[];
    const w=new BrowserWindow({show:false,width:1440,height:1000,webPreferences:{offscreen:true,backgroundThrottling:false}});
    w.webContents.on('console-message',(_e,d)=>{if(d.level>=3)errors.push(d.message);});
    await w.loadFile(reader);await w.webContents.executeJavaScript('document.fonts.ready');
    await w.webContents.executeJavaScript('Promise.all([...document.images].map(im=>im.complete?Promise.resolve():new Promise(r=>{im.onload=im.onerror=r})))');
    const inspect=()=>w.webContents.executeJavaScript(`(()=>({articles:document.querySelectorAll('article').length,images:[...document.images].map(im=>({ok:im.complete&&im.naturalWidth>0,src:im.getAttribute('src')})),brokenAnchors:[...document.querySelectorAll('a[href^="#"]')].filter(a=>!document.getElementById(a.hash.slice(1))).map(a=>a.hash),overflow:document.documentElement.scrollWidth>innerWidth}))()`);
    const desktop=await inspect();assert.equal(desktop.articles,15);assert.ok(desktop.images.every(i=>i.ok));assert.equal(desktop.brokenAnchors.length,0);assert.equal(desktop.overflow,false);checks.push('15 pages, every image and internal anchor work offline; desktop has no horizontal overflow');
    fs.writeFileSync(path.join(qa,'reader-desktop.png'),(await w.webContents.capturePage()).toPNG());
    await w.webContents.executeJavaScript("document.getElementById('napcat').scrollIntoView({behavior:'instant'})");await new Promise(r=>setTimeout(r,100));
    assert.ok(await w.webContents.executeJavaScript("Math.abs(document.getElementById('napcat').getBoundingClientRect().top)<60"));checks.push('NapCat section opens at its heading');
    fs.writeFileSync(path.join(qa,'reader-napcat.png'),(await w.webContents.capturePage()).toPNG());
    w.setSize(390,844);await new Promise(r=>setTimeout(r,350));const mobile=await inspect();assert.equal(mobile.overflow,false);checks.push('390px viewport has no horizontal overflow');
    fs.writeFileSync(path.join(qa,'reader-mobile.png'),(await w.webContents.capturePage()).toPNG());
    assert.equal(errors.length,0);checks.push('no browser errors');
    fs.writeFileSync(path.join(qa,'reader-check.json'),JSON.stringify({ok:true,reader,checks,images:desktop.images.length,errors},null,2));console.log(JSON.stringify({ok:true,checks}));app.exit(0);
  }catch(e){console.error(e.message);app.exit(1);}
});

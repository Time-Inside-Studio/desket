// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function probe(c){
  const checks=[],samples=[],errors=c.errors,out=path.join(c.qa,'pose-repeat.json');
  const originalCursor=c.screen.getCursorScreenPoint;
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  try{
    c.poseRepeat.random=()=>0;
    c.dismissChatForDrag();
    await wait(500);
    c.setSettings({autoSleep:false,behaviorMode:'fixed',pose:'standing'});
    await wait(400);c.poseRepeat.reset();
    for(let i=0;i<4;i++){
      c.setSettings({pose:i%2?'standing':'sitting'});
      await wait(400);
    }
    check('menu switches trigger a real easter egg',c.snapshot().lastSpeech?.source==='pose-repeat-easter-egg');
    for(let i=0;i<12;i++){
      const dom=await c.pet().webContents.executeJavaScript("({ready:window.__petReady,pose:document.querySelector('#pet').dataset.pose,face:window.__faceState})");
      samples.push({dom,bounds:c.pet().getBounds(),blocked:c.snapshot().bodyInteractionBlocked});await wait(40);
    }
    check('easter egg never locks body interactions',samples.every(s=>!s.blocked));
    check('pose stays standing during playback',samples.every(s=>s.dom.pose==='standing'));
    const point=await c.pet().webContents.executeJavaScript("(()=>{const c=document.querySelector('#pet'),r=c.getBoundingClientRect(),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;for(let y=c.height*.4|0;y<c.height*.65;y+=2)for(let x=c.width*.4|0;x<c.width*.6;x+=2)if(d[(y*c.width+x)*4+3]>240)return {x:Math.round(r.x+x/c.width*r.width),y:Math.round(r.y+y/c.height*r.height)}})()");
    const before=c.snapshot().lastSpeech.id,w=c.pet();
    w.webContents.sendInputEvent({type:'mouseMove',...point});
    w.webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});
    w.webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});
    await wait(700);
    check('single click interrupts the easter egg before playback ends',c.snapshot().lastSpeech?.id!==before);
    c.dismissChatForDrag();c.setSettings({height:540,pose:'sitting'});await wait(400);
    const G=require('../dist/runtime/geometry.cjs'),b=c.pet().getBounds(),area=c.areaFor(b),v=G.silhouette(c.hit(),b);
    c.movePet(b.x,area.y+area.height-v.y-v.height);await wait(200);
    c.poseRepeat.reset();c.poseRepeat.lastTrigger=-Infinity;
    let cursor;c.screen.getCursorScreenPoint=()=>cursor||originalCursor();
    for(let i=0;i<4;i++){
      const pinned=c.pet().getBounds(),pv=G.silhouette(c.hit(),pinned),pa=c.areaFor(pinned);
      c.movePet(pinned.x,pa.y+pa.height-pv.y-pv.height);await wait(80);
      const w=c.pet(),b=w.getBounds(),v=G.silhouette(c.hit(),b),pose=c.snapshot().settings.pose;
      const client={x:v.x+v.width/2,y:v.y+v.height/2};cursor={x:b.x+client.x,y:b.y+client.y};
      c.ipcMain.emit('drag:start',{sender:w.webContents,senderFrame:w.webContents.mainFrame},{pose,client});
      cursor={...cursor,y:cursor.y+(pose==='sitting'?-36:36)};c.updateDrag(cursor);
      await wait(300);c.endDrag();await wait(100);
      samples.push({stage:'drop-'+i,bounds:w.getBounds(),pose:c.snapshot().settings.pose,blocked:c.snapshot().bodyInteractionBlocked,drag:!!c.drag()});
      check('drag '+i+' finishes its pose change',!c.drag()&&c.snapshot().settings.pose!==(pose));
    }
    check('drag switches trigger the easter egg',c.snapshot().lastSpeech?.source==='pose-repeat-easter-egg');
    const w2=c.pet(),b2=w2.getBounds(),v2=G.silhouette(c.hit(),b2);
    cursor={x:b2.x+v2.x+v2.width/2,y:b2.y+v2.y+v2.height*.65};await wait(100);
    check('body accepts real mouse hits during the easter egg',!c.ignored());
    check('renderer console clean',errors.length===0);
    await fs.mkdir(c.qa,{recursive:true});await fs.writeFile(out,JSON.stringify({ok:true,checks,samples,errors},null,2));
    console.log('Pose repeat smoke passed '+checks.length+' checks');c.finish(0);
  }catch(error){await fs.mkdir(c.qa,{recursive:true});await fs.writeFile(out,JSON.stringify({ok:false,checks,samples,errors,error:String(error)},null,2));console.error(error);c.finish(1);}
  finally{c.screen.getCursorScreenPoint=originalCursor;}
};

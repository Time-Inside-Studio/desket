// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs/promises'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function(c){
  const checks=[],samples=[],out=path.join(c.qa,'report.json');
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const js=code=>c.pet().webContents.executeJavaScript(code);
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  async function wait(fn,label){for(let i=0;i<160;i++){if(await fn())return;await delay(25);}throw Error('Timed out: '+label);}
  async function ready(){await wait(()=>js('window.__petReady===true'),'pet ready');await delay(160);}
  function clear(){c.dismissChatForDrag();}
  function planned(happiness=3,desktopAction='none',text='今天很开心。',presentation=[{start:0,end:text.length,emotion:'amused',sweat:'none',tail:'happy'}]){
    c.speak({text,source:'chat',channel:'desktop',presentation,moodDiagnostic:{reason:'model',finalPlan:{expressions:presentation.map(s=>s.emotion),intent:'share',interest:'user',engagement:'normal',happiness,desktopAction}}});
  }
  async function started(type){await wait(()=>c.desktopInteraction.active?.type===type,type+' starts');return {...c.desktopInteraction.active};}
  async function sample(name,event){
    await delay(Math.max(0,event.start+410-Date.now()));
    const drawn=await js('window.__desktopInteraction');
    const bubble=await c.speech().webContents.executeJavaScript('window.__desktopInteraction');
    samples.push({name,drawn,bubble,bounds:c.pet().getBounds()});
    await fs.writeFile(path.join(c.qa,name+'.png'),(await c.pet().webContents.capturePage()).toPNG());
    return drawn;
  }
  try{
    await fs.mkdir(c.qa,{recursive:true});clear();c.setSettings({autoSleep:false,focusMode:false,clickThrough:false,behaviorMode:'fixed',pose:'standing',expression:'auto'});await ready();
    const initial=c.pet().getBounds(),a=c.areaFor(initial);
    c.movePet(Math.round(a.x+(a.width-initial.width)/2),Math.round(a.y+(a.height-initial.height)/2));await delay(160);
    const before=c.pet().getBounds(),saved=JSON.stringify(c.state.bounds);
    c.setSettings({voiceSound:false});check('muted short voice button explains unavailable sound',!!c.doAction('voice').error);
    c.setSettings({voiceSound:true,voiceVolume:45});check('independent short voice requires no model',c.doAction('voice').ok);
    await wait(async()=>c.speech()&&await c.speech().webContents.executeJavaScript('window.__voice?.stats.speech>0'),'manual voice audio');
    check('short voice button rejects rapid repeat clicks',!!c.doAction('voice').error);
    await wait(()=>js("window.__faceState?.dialogueActive&&window.__faceState.emotion==='amused'"),'short voice face reaches the renderer');
    check('short voice is paired with a rendered happy face',true);
    clear();
    check('manual hug requires no model configuration',c.doAction('hug').ok);
    const first=await started('hug'),drawn=await sample('standing-hug',first);
    check('real hug action plays one original audio cue',await c.speech().webContents.executeJavaScript('window.__voice.stats.hug===1'));
    check('standing character approaches the viewer',drawn.transform.scale>1.03&&drawn.transform.scale<=1.08);
    const bubble=samples.at(-1).bubble,expected=require('../dist/runtime/desktop-interaction.js').shake(first,bubble.time);
    check('bubble uses the same contact clock and bounded shake',bubble.event.id===first.id&&bubble.event.start===first.start&&bubble.shake.x===expected.x&&bubble.shake.y===expected.y&&Math.abs(bubble.shake.x)<=2);
    check('duplicate manual hug is rejected',!!c.doAction('hug').error);
    await wait(()=>!c.desktopInteraction.active,'hug finishes');
    check('hug does not resize or move native windows',JSON.stringify(c.pet().getBounds())===JSON.stringify(before));
    check('hug does not write animated bounds into saved state',JSON.stringify(c.state.bounds)===saved);
    await delay(50);check('hug restores the identity transform',(await js('window.__desktopInteraction.transform.scale'))===1);

    clear();planned(2);await delay(650);check('ordinary happiness does not jump',!c.desktopInteraction.active&&!c.desktopInteraction.pending);
    check('chat reply keeps manual hug protected',!!c.doAction('hug').error);clear();
    const text='先听我说。今天很开心。',cut=5;
    planned(3,'none',text,[{start:0,end:cut,emotion:'concern',sweat:'none',tail:'concern'},{start:cut,end:text.length,emotion:'amused',sweat:'none',tail:'happy'}]);
    await wait(()=>js("window.__faceState?.dialogueActive&&window.__faceState.emotion==='concern'"),'concern visible');
    check('high happiness waits through a concern phase',!c.desktopInteraction.active&&!!c.desktopInteraction.pending);
    await c.speech().webContents.executeJavaScript("document.querySelector('#line').click();document.querySelector('#line').click()");
    const jump=await started('jump');await sample('happy-jump',jump);
    check('jump starts only with a rendered happy face',await js("window.__faceState.emotion==='amused'"));
    await wait(()=>!c.desktopInteraction.active,'jump ends');clear();planned(3);await delay(550);
    check('jump cooldown prevents repeated replies bouncing',!c.desktopInteraction.active&&!c.desktopInteraction.pending);clear();

    c.desktopInteraction.last.hug=-Infinity;planned(3,'hug');
    const auto=await started('hug');check('autonomous hug takes priority over jumping',auto.type==='hug');
    const point=await js("(()=>{const canvas=document.querySelector('#pet'),r=canvas.getBoundingClientRect(),data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;for(let y=canvas.height*.4|0;y<canvas.height*.8;y+=2)for(let x=canvas.width*.35|0;x<canvas.width*.65;x+=2)if(data[(y*canvas.width+x)*4+3]>240)return {x:Math.round(r.x+x/canvas.width*r.width),y:Math.round(r.y+y/canvas.height*r.height)};})()");
    check('animated character has an opaque input point',!!point);
    const originalCursor=c.screen.getCursorScreenPoint,beforeDrag=c.pet().getBounds();
    c.screen.getCursorScreenPoint=()=>({x:beforeDrag.x+point.x,y:beforeDrag.y+point.y});
    try{
      c.pet().webContents.sendInputEvent({type:'mouseDown',...point,button:'left',clickCount:1});await delay(60);
      c.pet().webContents.sendInputEvent({type:'mouseUp',...point,button:'left',clickCount:1});
      await wait(()=>!c.desktopInteraction.active&&!c.desktopInteraction.pending,'pointer cancels hug');await delay(100);
    }finally{c.screen.getCursorScreenPoint=originalCursor;}
    check('pointer interrupts and resets the effect',await js('window.__desktopInteraction.transform.scale===1'));
    clear();planned(0,'hug');await delay(550);check('automatic hug cooldown drops the cue',!c.desktopInteraction.active&&!c.desktopInteraction.pending);clear();

    c.setSettings({pose:'sitting'});await ready();check('manual hug bypasses automatic cooldown',c.doAction('hug').ok);
    await sample('sitting-hug',await started('hug'));clear();
    c.setSettings({pose:'standing'});await ready();
    const image=await js("document.querySelector('#pet').toDataURL('image/png')");
    c.setPack({id:'desktop-interaction-smoke',name:'Smoke',fps:8,states:{idle:[image],sit:[image]}});c.setSettings({mode:'custom'});await ready();
    c.doAction('hug');const custom=await sample('custom-hug',await started('hug'));
    check('custom frames share the complete-character effect',custom.transform.scale>1&&await js("document.querySelector('#pet').dataset.renderMode==='custom'"));clear();
    c.setSettings({mode:'original'});await ready();
    for(const factor of [1.25,1.5]){
      c.pet().webContents.setZoomFactor(factor);await ready();const bounds=c.pet().getBounds();c.doAction('hug');await sample('scale-'+factor,await started('hug'));clear();
      check('zoom '+factor+' retains native bounds',JSON.stringify(c.pet().getBounds())===JSON.stringify(bounds));
    }
    c.pet().webContents.setZoomFactor(1);await ready();
    const b=c.pet().getBounds();c.movePet(a.x-b.width/4|0,a.y);await delay(150);c.doAction('hug');
    const edge=await sample('edge-hug',await started('hug'));check('edge amplitude stays bounded',edge.transform.scale>=1&&edge.transform.scale<=1.08);clear();c.movePet(before.x,before.y);
    c.doAction('hug');await started('hug');c.setSettings({focusMode:true});await delay(150);
    check('focus mode cancels active effects',!c.desktopInteraction.active&&!c.desktopInteraction.pending);check('focus mode explains disabled hugs',!!c.snapshot().hugUnavailable);c.setSettings({focusMode:false});clear();
    c.doAction('hug');await started('hug');c.hidePet();await delay(150);check('hiding cancels active effects',!c.desktopInteraction.active&&!c.desktopInteraction.pending);
    planned(3,'hug');c.showPet();await delay(550);check('showing does not replay hidden cues',!c.desktopInteraction.active&&!c.desktopInteraction.pending);clear();
    c.doAction('hug');await started('hug');c.state.sleepOverride={value:true,until:Date.now()+60000};await delay(150);
    check('sleep cancels active effects',!c.desktopInteraction.active&&!c.desktopInteraction.pending);c.state.sleepOverride=null;clear();
    c.openScene('crown');await wait(()=>!!c.scene()?.isVisible(),'scene opens');planned(3,'hug');await delay(250);
    check('scene excludes desktop actions',!c.desktopInteraction.active&&!c.desktopInteraction.pending);c.scene().close();await wait(()=>!c.scene(),'scene closes');clear();
    c.startBath();await delay(250);check('bath excludes desktop actions',!!c.snapshot().hugUnavailable&&!c.desktopInteraction.pending);c.bath().close();clear();
    check('no renderer console errors',c.errors.length===0);
    await fs.writeFile(out,JSON.stringify({ok:true,checks,samples,errors:c.errors},null,2));console.log(JSON.stringify({ok:true,checks:checks.length,report:out}));c.finish(0);
  }catch(error){await fs.mkdir(c.qa,{recursive:true});await fs.writeFile(out,JSON.stringify({ok:false,error:error.stack,checks,samples,errors:c.errors},null,2));console.error(error.stack);c.finish(1);}
};

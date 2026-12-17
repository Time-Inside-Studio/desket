// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Explicit smoke entry only. Drives production IPC and actual renderers in a
// fresh profile; never opens daily data or substitutes the MVP role coordinator.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),http=require('node:http');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,ms=20000){const end=Date.now()+ms;while(Date.now()<end){const value=await fn();if(value)return value;await wait(75);}throw Error('Timed out: '+label);}
async function run({app,host,library,settings,plugins,root,ROOT: _ROOT,QA}){

 const {BrowserWindow}=require('desket-host'),checks=[],errors=[],requests=[];let server;
 const check=(name,value)=>{assert.ok(value,name);checks.push(name);console.log('PASS '+name);};
 const js=(window,code)=>window.webContents.executeJavaScript(code);
 const call=(window,method,arg)=>js(window,`window.desket.${method}(${JSON.stringify(arg)})`);
 const snap=window=>call(window,'get');
 const capture=async(window,file)=>{await wait(100);fs.writeFileSync(path.join(QA,file),(await window.webContents.capturePage()).toPNG());};
 app.on('web-contents-created',(_e,contents)=>contents.on('console-message',(_event,level,message)=>{if(level===3)errors.push(message);}));
 try{
  assert.ok(process.argv.includes('--smoke-test')&&process.argv.includes('--appearance-adaptation-probe'));
  assert.equal(path.resolve(root),path.join(path.resolve(QA),'smoke-data'));
  await app.whenReady();await plugins.ready;
  for(const folder of ['tojiro','kumade']){const preview=await library.preview(path.join(QA,'fixtures',folder));await library.install(preview.token);}
  server=http.createServer(async(req,res)=>{
   let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);requests.push(body);
   const result=body.model==='appearance-probe-planner'?{expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',appearance:{signal:'neutral',basis:'instruction',timing:'after-action',outfit:'casual'}}:{segments:[{text:'好，换上私服。',emotion:'neutral'}],appearanceSegment:0};
   res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify(result)},finish_reason:'stop'}]}));
  });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  settings.saveConnection({name:'外观本机验收',type:'chat',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1'},settings.core().revision);
  const connection=settings.core().data.connections[0].id,models=require('./platform/global-api-settings.cjs').defaults();
  for(const purpose of ['chat','presentation'])Object.assign(models[purpose],{enabled:true,connectionId:connection,model:purpose==='chat'?'appearance-probe-dialogue':'appearance-probe-planner',timeoutMs:25000});
  settings.saveApi({revision:settings.core().revision,candidateId:'new',models});
  const selection=[['example-work.bunji','bundled'],['example-work.tojiro','1.2.0'],['example-work.kumade','1.1.0']],roles=[];
  for(const [id,version]of selection){
   const result=await host.controller.start({characterId:id,version});assert.ok(result.ok,JSON.stringify(result));
   const live=await until(()=>settings.liveRoles.get(result.instanceId),'live '+id),pet=live.sharedChat.windows().pet;
   await until(()=>js(pet,'window.__petReady===true'),'pet ready '+id);
   roles.push({id,version,instanceId:result.instanceId,pet});
   await call(pet,'settings',{autoSleep:false,behaviorMode:'fixed',adultMode:false,sceneSound:false,sceneAutoBody:true,proactive:false,height:300});
  }
  check('three production role runtimes are simultaneously running',host.controller.view().instances.filter(r=>r.phase==='running').length===3);
  for(const [index,role]of roles.entries()){
   const {pet,id}=role,prefix=id.split('.').at(-1);
   const initial=await snap(pet);check(prefix+' starts with its own package',initial.characterPack.characterId===id);
   const _manifest=await call(pet,'characterResource','appearance'),cap=await call(pet,'characterResource','appearanceCapabilities');

   check(prefix+' UI receives declared abilities',cap.current.status==='executable'&&cap.transitions.status==='declared');
   const start=Date.now();const selected=await call(pet,'appearanceManual',{outfit:'casual'});console.log('CLOTHES '+JSON.stringify({id,elapsed:Date.now()-start,selected,visible:pet.isVisible(),minimized:pet.isMinimized(),state:(await snap(pet)).appearanceDiagnostic,trace:await js(pet,'window.__appearancePlayer.trace.slice(-5)')}));
   check(prefix+' natural clothing route commits after its dwell',selected.ok&&Date.now()-start>=1200);
   await until(()=>js(pet,"window.__petReady&&document.querySelector('#pet').dataset.outfit==='casual'"),'paint casual');
   await capture(pet,prefix+'-casual.png');
   const beforeOthers=await Promise.all(roles.filter(r=>r!==role).map(r=>snap(r.pet).then(s=>({outfit:s.settings.outfit,pose:s.settings.pose,epoch:s.desktopAppearance?.epoch}))));
   await js(pet,"window.__qaResult=null;window.desket.appearanceManual({outfit:'work'}).then(r=>window.__qaResult=r);true");
   await until(()=>js(pet,"document.querySelector('#pet').dataset.transition==='covered'"),'private-off cover');
   check(prefix+' private-off intermediate loads only opaque cover',await js(pet,'window.__appearancePlayer.run.ready.previews.every(p=>p.cover===true)'));
   await js(pet,"[...document.querySelectorAll('#clothing-transition-controls button')].find(b=>b.textContent==='取消换装').click()");
   await until(()=>js(pet,'window.__qaResult'),'cancel result');
   check(prefix+' cancellation preserves the stable outfit',(await snap(pet)).settings.outfit==='casual');
   await js(pet,"window.__qaResult=null;window.desket.appearanceManual({outfit:'work'}).then(r=>window.__qaResult=r);true");
   await until(()=>js(pet,'!!window.__appearancePlayer.run?.ready'),'immediate route');
   await js(pet,"[...document.querySelectorAll('#clothing-transition-controls button')].find(b=>b.textContent==='立即完成').click()");
   await until(()=>js(pet,'window.__qaResult?.ok'),'finish result');
   check(prefix+' immediate finish commits final clothes',(await snap(pet)).settings.outfit==='work');
   await js(pet,"window.__qaOld=null;window.desket.appearanceManual({outfit:'casual'}).then(r=>window.__qaOld=r);true");
   await until(()=>js(pet,'!!window.__appearancePlayer.run?.ready'),'old running');
   await call(pet,'appearanceManual',{headwear:'none'});
   const newResult=await call(pet,'appearanceManual',{outfit:'casual'});
   check(prefix+' new selection preempts old busy task',newResult.ok&&(await js(pet,'!!window.__qaOld?.error')));
   const afterOthers=await Promise.all(roles.filter(r=>r!==role).map(r=>snap(r.pet).then(s=>({outfit:s.settings.outfit,pose:s.settings.pose,epoch:s.desktopAppearance?.epoch}))));
   check(prefix+' does not modify another role',JSON.stringify(beforeOthers)===JSON.stringify(afterOthers));
   await call(pet,'appearanceManual',{lock:'outfit'});await call(pet,'appearanceManual',{outfit:'work'});
   check(prefix+' manual clothing retains explicit lock',(await snap(pet)).desktopAppearance.locks.outfit);
   await call(pet,'appearanceManual',{unlock:'all'});
   const chat=await call(pet,'chat','请换上私服');check(prefix+' loopback chat request succeeds',chat.ok);
   await until(async()=>(await snap(pet)).settings.outfit==='casual','chat outfit',30000);
   await until(()=>js(pet,"window.__petReady&&document.querySelector('#pet').dataset.outfit==='casual'"),'chat painted');
   check(prefix+' chat and canvas show the same clothing',true);
   await until(async()=>!(await snap(pet)).interactionLocked,'reply end',25000);
   await call(pet,'action','rest');await until(async()=>(await snap(pet)).sleeping,'sleep');
   await call(pet,'appearanceManual',{pose:'back-standing',headwear:'none'});
   await call(pet,'action','rest');await until(async()=>!(await snap(pet)).sleeping,'wake');
   await until(()=>js(pet,"window.__petReady&&document.querySelector('#pet').dataset.pose==='back-standing'"),'actual wake pose');
   check(prefix+' wake preserves newer manual pose and accessories',(await snap(pet)).settings.headwear==='none');
   await capture(pet,prefix+'-wake.png');
   const missing=await call(pet,'appearanceManual',{outfit:'suit'});check(prefix+' back suit stays unsupported',!!missing.error&&(await snap(pet)).settings.pose==='back-standing');
   await call(pet,'appearanceManual',{pose:'standing'});
   await call(pet,'appearanceManual',{outfit:'work'});
   await until(async()=>!(await snap(pet)).interactionLocked,'before bath');
   await call(pet,'action','bath');
   const bath=await until(()=>BrowserWindow.getAllWindows().find(w=>w.getTitle()===initial.characterPack.name+' · 洗澡'),'bath window');
   await until(()=>js(bath,'window.__bathReady===true'),'bath ready');
   const bathId=(await snap(pet)).bathSession.id;
   await call(bath,'bathNext',bathId);await until(()=>js(bath,'window.__bathReady===true'),'wash paint');
   if(index){check(prefix+' own portrait is decoded during bath',await js(bath,`document.querySelector('#stage').style.backgroundImage==='none'&&document.querySelector('#mode').textContent.includes('头像模式')&&!document.querySelector('#head').hidden&&document.querySelector('#head').naturalWidth>0&&document.querySelector('#head').src.includes(${JSON.stringify(encodeURIComponent(id))})`));}
   else check('bunji uses its existing safe bath body',await js(bath,"!document.querySelector('#figure').hidden&&window.__bathView==='foam'"));
   await capture(bath,prefix+'-bath.png');
   const accessory=await call(pet,'appearanceManual',{headwear:'helmet'});assert.ok(accessory.ok,JSON.stringify(accessory));await call(bath,'closeBath');
   await until(async()=>!(await snap(pet)).bathSession,'bath closed');
   check(prefix+' interrupted bath retains newer accessory',(await snap(pet)).settings.headwear==='helmet');
   await call(pet,'action','bath');
   const completedBath=await until(()=>BrowserWindow.getAllWindows().find(w=>w.getTitle()===initial.characterPack.name+' · 洗澡'),'completion bath');
   await until(()=>js(completedBath,'window.__bathReady===true'),'completion bath ready');
   const completedId=(await snap(pet)).bathSession.id;
   for(let n=0;n<3;n++)await call(completedBath,'bathNext',completedId);
   const settled=await snap(pet),stamp=settled.interactions.bath;
   const duplicate=await call(completedBath,'bathNext',completedId);
   check(prefix+' real bath settles once and preserves clothing',settled.bathSession.completed&&!!stamp&&duplicate.error&&(await snap(pet)).interactions.bath===stamp&&settled.settings.outfit==='work');
   await call(completedBath,'closeBath');await until(async()=>!(await snap(pet)).bathSession,'completed bath close');
   await until(async()=>{const s=await snap(pet);return !s.bodyInteractionBlocked&&!s.busy;},'before scene',35000);
   const sceneOpen=await call(pet,'part','crown');console.log('SCENE '+JSON.stringify(sceneOpen));
   const scene=await until(()=>BrowserWindow.getAllWindows().find(w=>w.getTitle()===initial.characterPack.name+' · 情景互动'),'scene window');
   await until(()=>js(scene,'window.__sceneReady===true'),'scene ready');
   if(index)check(prefix+' missing scene art uses neutral background',await js(scene,"!document.querySelector('#scene-title').textContent.includes('示例角色')&&document.querySelector('#stage').style.backgroundImage==='none'&&document.querySelector('#status').textContent.includes('通用底色')"));
   await call(scene,'appearanceManual',{pose:'back-sitting',headwear:'none'});
   await call(scene,'appearanceManual',{lock:'pose'});await call(scene,'appearanceManual',{lock:'body'});
   await until(()=>js(scene,"window.__sceneReady&&window.__scenePortrait.rig.bundle.pose==='back-sitting'"),'scene actual pose');
   await capture(scene,prefix+'-scene.png');await call(scene,'closeScene');
   await until(async()=>!(await snap(pet)).sceneState,'scene closed');
   const after=await snap(pet);check(prefix+' scene exit transfers exact pose accessories and locks',after.settings.pose==='back-sitting'&&after.settings.headwear==='none'&&after.desktopAppearance.locks.pose&&after.desktopAppearance.locks.body);
   await call(pet,'appearanceManual',{unlock:'all'});
   await call(pet,'appearanceManual',{pose:'standing'});
   await call(pet,'settings',{adultMode:true,sceneAutoBody:false});
   const current=await snap(pet),view=await call(pet,'characterResource','appearanceCapabilities');
   const row=view.pairs.find(p=>p.outfit===current.settings.outfit).substates.find(r=>r.status==='executable'&&r.traits.arousal==='aroused'&&r.traits.wear==='full'&&r.traits.surface==='dry'&&!r.traits.shoes&&r.traits.opening==='closed');assert.ok(row);
   const explicit=await call(pet,'appearanceManual',{outfitSubstates:{[current.settings.outfit]:{[current.settings.pose]:row.id}}});
   check(prefix+' auto-off retains a new manual body through broadcasts',explicit.ok&&(await snap(pet)).desktopAppearance.body.arousal==='aroused');
   await call(pet,'appearanceManual',{resetBody:true});await call(pet,'settings',{adultMode:false,sceneAutoBody:true});
  }
  check('local model handled all three role requests',requests.filter(r=>r.model==='appearance-probe-planner').length>=3&&requests.every(r=>r.model.startsWith('appearance-probe-')));
  check('renderers reported no console errors',errors.length===0);
  const result={pass:true,packaged:app.isPackaged,checks,errors,requests:requests.map(r=>({model:r.model})),roles:await Promise.all(roles.map(async r=>({characterId:r.id,version:r.version,final:(await snap(r.pet)).desktopAppearance})))};
  fs.writeFileSync(path.join(QA,'report.json'),JSON.stringify(result,null,2));
 }catch(error){fs.mkdirSync(QA,{recursive:true});fs.writeFileSync(path.join(QA,'report.json'),JSON.stringify({pass:false,packaged:app.isPackaged,checks,errors,error:error.stack},null,2));console.error(error.stack);}
 finally{
  server?.closeAllConnections();server?.close();
  const stopped=await host.controller.stopAll({preserveRoster:false});
  fs.writeFileSync(path.join(QA,'shutdown.json'),JSON.stringify(stopped,null,2));
  const closed=await host.closeForQuit();if(!closed.closed)app.exit(1);else app.quit();
 }
}
module.exports={run};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-expressions, eslint/no-unused-vars */
// Owned ordinary application only. Production IPC plus explicitly labelled
// diagnostic placement; no connection to user profiles or pre-existing ports.
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict'),{spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]),exe=process.argv[3]&&!process.argv[3].startsWith('--')?path.resolve(process.argv[3]):require('electron');
assert.ok(out.startsWith(path.join(root,'qa')+path.sep));if(fs.existsSync(out))throw Error('Choose a fresh QA directory');fs.mkdirSync(out,{recursive:true});
const profile=path.join(out,'profile'),checks=[],errors=[],clients=[];let child,ended=false,page,main,log='',ports,recording;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
async function wait(run,label,ms=18000){const start=Date.now();while(Date.now()-start<ms){if(ended)throw Error('Owned app exited: '+label);try{const v=await run();if(v)return v;}catch(e){if(e.message.includes('Owned app'))throw e;}await delay(80);}throw Error('Timed out: '+label);}
const check=(name,pass)=>{assert.ok(pass,name);checks.push({name});fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
async function connect(url){const ws=new WebSocket(url),pending=new Map();let serial=0;await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
  ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.exception?.description||m.params.exceptionDetails.text);const p=pending.get(m.id);if(p){clearTimeout(p.timer);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}};
  ws.onclose=()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(Error('Owned target closed'));}pending.clear();};
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++serial,timer=setTimeout(()=>{pending.delete(id);reject(Error('CDP timeout'));},30000);pending.set(id,{resolve,reject,timer});ws.send(JSON.stringify({id,method,params}));});
  const key=require('node:crypto').randomUUID();let counter=0;await send('Runtime.enable');const c={send,js:code=>require('./m3-cdp-evaluate.cts')(send,code,key+':'+(++counter)),close:()=>ws.close()};clients.push(c);return c;
}
const invoke=code=>main.js(code),command=(name,input={})=>page.js(`window.platform.command(${JSON.stringify(name)},${JSON.stringify(input)})`);
async function cmd(name,input){const result=await command(name,input);if(result?.error)throw Error(result.error);return result;}
const inspect=()=>invoke(`(()=>{const q=global.__m4;return {world:q.world.view(),rows:[...q.adapters].map(([id,a])=>({...a.read(),id})),mainErrors:q.errors};})()`);
async function setup(){
  ports={renderer:await freePort(),inspector:await freePort()};const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
  child=spawn(exe,[...(exe===require('electron')?['.']:[]),'--profile-root='+profile,'--remote-debugging-port='+ports.renderer,'--inspect=127.0.0.1:'+ports.inspector],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.once('exit',(code,signal)=>{ended=true;fs.writeFileSync(path.join(out,'exit.json'),JSON.stringify({pid:child.pid,code,signal}));});for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log=(log+b).slice(-50000);});
  const targets=()=>fetch('http://127.0.0.1:'+ports.renderer+'/json/list').then(r=>r.json());
  const target=await wait(async()=>(await targets()).find(t=>t.url.endsWith('/platform.html')),'platform window');page=await connect(target.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'platform ready');
  main=await connect((await fetch('http://127.0.0.1:'+ports.inspector+'/json/list').then(r=>r.json()))[0].webSocketDebuggerUrl);
  const data=await invoke("process.mainModule.require('electron').app.getPath('userData')");assert.ok(data.startsWith(profile+path.sep),'owned profile');
  fs.writeFileSync(path.join(out,'owned-target.json'),JSON.stringify({pid:child.pid,profile,ports,exe},null,2));
  await invoke(`(()=>{const e=process.mainModule.require('electron'),p=process.mainModule.require('node:path'),W=process.mainModule.require(p.join(e.app.getAppPath(),'dist/runtime/platform/world-coordinator.cjs')).WorldCoordinator;global.__m4={adapters:new Map(),handles:new Map(),world:null,errors:[],speech:[]};process.on('uncaughtExceptionMonitor',error=>global.__m4.errors.push(error.stack));const register=W.prototype.register;W.prototype.register=function(id,adapter){const say=adapter.say;adapter.say=value=>{global.__m4.speech.push({speaker:id,text:value.text,sourceId:value.sourceId||null,at:Date.now()});return say(value);};global.__m4.world=this;global.__m4.adapters.set(id,adapter);const handle=register.call(this,id,adapter);global.__m4.handles.set(id,handle);return handle;};return true;})()`);
  return targets;
}
async function petClient(targets,name){const windows=await invoke(`(()=>{const e=process.mainModule.require('electron');return e.BrowserWindow.getAllWindows().filter(w=>w.getTitle()===${JSON.stringify(name+'桌宠')}).map(w=>w.webContents.getURL());})()`);const targetsList=await targets();for(const target of targetsList.filter(t=>t.url===windows[0])){const c=await connect(target.webSocketDebuggerUrl);if((await c.js('window.desket.get()')).characterPack.name===name)return c;c.close();}throw Error('Pet target unavailable '+name);}
async function clearSpeech(){await invoke(`(()=>{for(const a of global.__m4.adapters.values())a.control({token:'qa-prepare',direction:1});return true;})()`);await delay(500);}
async function finishSessions(){await invoke(`(()=>{for(const s of [...global.__m4.world.sessions.values()])global.__m4.world.cancel(s.id);return true;})()`);await delay(120);}
async function runMenu(){
  const targets=await setup(),entries=[];
  for(const name of ['示例角色B','示例角色C']){const imported=await cmd('identify',{path:path.resolve(root,'..','角色包',name+'-1.1.0')});await cmd('install',{token:imported.token});}
  const library=await cmd('view');
  for(const name of ['示例角色','示例角色B','示例角色C']){
    const item=library.items.find(entry=>entry.name===name),role=await cmd('start',{characterId:item.characterId,version:item.version});
    entries.push({...role,name,pet:await wait(()=>petClient(targets,name),name+' renderer')});
  }
  const [upper,blocker,lower]=entries,ids=entries.map(entry=>entry.instanceId),role=id=>invoke(`global.__m4.world.read(${JSON.stringify(id)})`);
  const tuple=JSON.stringify(ids);
  await invoke(`(()=>{const e=process.mainModule.require('electron'),q=global.__m4;e.screen.getCursorScreenPoint=()=>({x:-10000,y:-10000});e.Menu.prototype.popup=function(opts){q.lastMenu=this;opts.callback?.();};q.travel=[];const adapter=q.adapters.get(${JSON.stringify(upper.instanceId)}),apply=adapter.apply;adapter.apply=(bounds,options)=>{apply(bounds,options);const view=q.handles.get(${JSON.stringify(upper.instanceId)}).view();if(view.seat?.phase==='approaching'){const [rider,obstacle,target]=${tuple}.map(id=>q.world.read(id));q.travel.push({rider,obstacle,target});}};return true;})()`);
  const menu=async(entry,labels,click=false)=>{
    await invoke('global.__m4.lastMenu=null');await entry.pet.js('window.desket.menu();true');await wait(()=>invoke('!!global.__m4.lastMenu'),'production menu');
    return invoke(`(()=>{let menu=global.__m4.lastMenu,item;for(const label of ${JSON.stringify(labels)}){item=menu?.items.find(row=>row.label===label);menu=item?.submenu;}if(!item)return null;if(item.enabled&&${click})item.click();return {enabled:item.enabled};})()`);
  };
  const route=['与其他角色互动','动作互动','骑','示例角色C'],bodyAt=require('../dist/runtime/platform/world-geometry.cjs').bodyAt;
  for(const pose of ['standing','sitting']){
    for(const entry of entries){const selected=entry===blocker?'standing':pose;await entry.pet.js(`window.desket.settings({height:220,pose:${JSON.stringify(selected)},proactive:false,behaviorMode:'fixed',activityArea:'screen',autoSleep:false,voiceSound:false})`);await wait(async()=>{const row=await role(entry.instanceId);return row.pose===selected&&row.poseReady;},entry.name+' pose resources');}
    for(const target of (await targets()).filter(row=>row.url.endsWith('/speech.html'))){const client=await connect(target.webSocketDebuggerUrl);await client.js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true");client.close();}
    await delay(250);
    const before=await invoke(`(()=>{const q=global.__m4,ids=${tuple},rows=ids.map(id=>q.world.read(id)),area=rows[0].area,base=area.y+Math.floor(area.height*.88);for(const [index,row] of rows.entries())q.adapters.get(ids[index]).apply({...row.bounds,x:area.x+Math.floor(area.width*(index+1)/4-row.shape.width/2)-row.shape.x,y:base-row.shape.y-(index===1?rows[2].shape.height+48:row.shape.height)},{source:'qa-placement'});q.travel=[];return ids.map(id=>q.world.read(id));})()`);
    const selection=await menu(upper,route,true);
    if(!selection?.enabled)fs.writeFileSync(path.join(out,'unavailable.json'),JSON.stringify({before,selection,debug:await invoke(`(()=>{const q=global.__m4,labels=menu=>menu.items.map(item=>({label:item.label,enabled:item.enabled,items:item.submenu&&labels(item.submenu)}));return {plan:q.world.seats.planRide(...[${JSON.stringify(upper.instanceId)},${JSON.stringify(lower.instanceId)}]),menu:labels(q.lastMenu)};})()`)},null,2));
    check(pose+' production menu enables the bear beyond the obstacle',selection?.enabled);
    await wait(async()=>{const phase=(await upper.pet.js('window.desket.get()')).worldInteraction.seat?.phase;return phase==='approaching'&&(await upper.pet.js('document.querySelector("#pet").dataset.pose'))===pose;},pose+' approach renderer');
    await wait(()=>invoke(`global.__m4.handles.get(${JSON.stringify(upper.instanceId)}).view().seat?.phase==='seated'`),pose+' seating');
    await wait(()=>upper.pet.js('document.querySelector("#pet").dataset.pose==="sitting"'),pose+' sitting renderer');
    const travel=await invoke('global.__m4.travel');
    check(pose+' travels in its original pose',travel.length>3&&travel.every(sample=>sample.rider.pose===pose&&sample.target.pose===pose));
    check(pose+' passes above stationary obstacle',travel.some(sample=>{const rider=bodyAt(sample.rider),obstacle=bodyAt(sample.obstacle);return rider.x<obstacle.x+obstacle.width&&rider.x+rider.width>obstacle.x&&rider.y+rider.height<=obstacle.y;})&&travel.every(sample=>sample.obstacle.bounds.x===before[1].bounds.x&&sample.obstacle.bounds.y===before[1].bounds.y));
    check(pose+' lower stays in its starting pose',(await role(lower.instanceId)).pose===pose);
    check(pose+' target can release the ride',(await menu(lower,['解除骑乘'],true))?.enabled);
    await wait(async()=>{const row=await role(upper.instanceId);return row.pose===pose&&row.poseReady;},pose+' restored pose');
    check(pose+' initiator returns to the starting position',JSON.stringify((await role(upper.instanceId)).bounds)===JSON.stringify(before[0].bounds));
  }
  for(const id of ids)await cmd('stop',{instanceId:id});
  check('ordinary app reports no main process errors',(await inspect()).mainErrors.length===0&&errors.length===0);
  await cmd('quit');for(const client of clients)client.close();await waitExit();check('owned candidate exits normally',JSON.parse(fs.readFileSync(path.join(out,'exit.json'))).code===0);
}
async function run(){
  if(process.argv.includes('--ride-menu'))return runMenu();
  const targets=await setup(),bearLower=process.argv.includes('--bear-lower'),bearUpper=process.argv.includes('--bear-upper');let library=await cmd('view');
  if(bearLower||bearUpper){const imported=await cmd('identify',{path:path.resolve(root,'..','角色包','示例角色C-1.1.0')});await cmd('install',{token:imported.token});library=await cmd('view');}
  const bunji=library.items.find(r=>r.characterId===(bearLower?'example-work.kumade':'example-work.bunji'));
  if(!bearUpper){const imported=await cmd('identify',{path:path.resolve(root,'..','角色包','示例角色B-1.1.0')});await cmd('install',{token:imported.token});}
  const tojiro=(await cmd('view')).items.find(r=>r.characterId===(bearUpper?'example-work.kumade':'example-work.tojiro'));
  if(!bearLower&&!bearUpper)for(const [a,b]of [[bunji,tojiro],[tojiro,bunji]]){const series=await cmd('series',{characterId:a.characterId,version:a.version}),r=series.relations.find(r=>r.name.includes(b.characterId.endsWith('bunji')?'示例角色':'示例角色B'));if(!r.declared)await cmd('series-bind',{characterId:a.characterId,version:a.version,revision:series.revision,relationId:r.id,targetCharacterId:b.characterId,targetVersion:b.version});}
  const lower=await cmd('start',{characterId:bunji.characterId,version:bunji.version}),upper=await cmd('start',{characterId:tojiro.characterId,version:tojiro.version});
  const pets={};for(const target of (await targets()).filter(t=>t.url.endsWith('/pet.html'))){const c=await connect(target.webSocketDebuggerUrl);const s=await c.js('window.desket.get()');pets[s.characterPack.characterId]=c;await c.js(`window.desket.settings({height:${bearLower||bearUpper?420:260},pose:'standing',proactive:false,behaviorMode:'fixed',activityArea:'screen',autoSleep:false,voiceSound:false,displayId:${JSON.stringify(s.displays[0].id)}})`);}
  const tiger=pets[tojiro.characterId],wolf=pets[bunji.characterId];for(const pet of Object.values(pets))await wait(()=>pet.js("window.__petReady&&document.querySelector('#pet').dataset.pose==='standing'"),'initial standing resources');await delay(600);
  for(const t of (await targets()).filter(t=>t.url.endsWith('/speech.html'))){const c=await connect(t.webSocketDebuggerUrl);await c.js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true");}
  await delay(400);
  await invoke("(()=>{const e=process.mainModule.require('electron');global.__m4.realCursor=e.screen.getCursorScreenPoint;global.__m4.cursor={x:-10000,y:-10000};e.screen.getCursorScreenPoint=()=>({...global.__m4.cursor});return true;})()");
  const role=async id=>(await inspect()).rows.find(r=>r.id===id);
  const setCursor=point=>invoke(`global.__m4.cursor=${JSON.stringify(point)};true`);
  async function closeCards(){for(const t of (await targets()).filter(t=>t.url.endsWith('/speech.html'))){const c=await connect(t.webSocketDebuggerUrl);await c.js("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true");}}
  async function placePair(){await invoke(`(()=>{const q=global.__m4;for(const [i,id]of [${JSON.stringify(lower.instanceId)},${JSON.stringify(upper.instanceId)}].entries()){q.handles.get(id).interrupt('QA重新放置');const a=q.adapters.get(id),r=a.read();a.apply({...r.bounds,x:r.area.x+350+i*400-r.shape.x,y:r.area.y+(i===0?650:300)-r.shape.y},{source:'qa-placement'});}return true;})()`);await closeCards();await delay(200);}
  async function begin(id,pet){const r=await role(id),p={x:r.bounds.x+r.shape.x+r.shape.width/2,y:r.bounds.y+r.shape.y+r.shape.height*.45};await setCursor(p);await pet.js(`window.desket.dragStart({pose:${JSON.stringify(r.pose)},client:{x:${p.x-r.bounds.x},y:${p.y-r.bounds.y}}});true`);await delay(60);return p;}
  async function finish(pet){await pet.js('window.desket.dragEnd({});');await delay(250);}
  async function shot(name,pet){fs.writeFileSync(path.join(out,name+'.png'),Buffer.from((await pet.send('Page.captureScreenshot',{format:'png'})).data,'base64'));}
  const seatView=()=>invoke(`global.__m4.handles.get(${JSON.stringify(upper.instanceId)}).view()`);
  async function verifyLowerBubble(pose){
    const bubble=await wait(()=>invoke(`process.mainModule.require('electron').BrowserWindow.getAllWindows().find(w=>w.isVisible()&&w.getTitle()===${JSON.stringify(bunji.name+' · 当前台词')})?.getBounds()`),'visible lower speech window');
    const rider=await role(upper.instanceId),geometry=require('../dist/runtime/platform/world-geometry.cjs'),body=geometry.bodyAt(rider);
    fs.writeFileSync(path.join(out,'lower-bubble-'+pose+'.json'),JSON.stringify({bubble,body},null,2));
    check(pose+' lower: speech window does not overlap the rider',!geometry.overlaps(bubble,body));
  }
  async function verifySpeechStack(){
    const stack=await invoke(`(()=>{
      const load=name=>process.mainModule.require(name),electron=load('electron'),ffi=load(load('node:path').join(electron.app.getAppPath(),'node_modules/koffi')),native=ffi.load('user32.dll');
      const getWindow=native.func('uintptr_t __stdcall GetWindow(uintptr_t,uint32_t)'),foreground=native.func('uintptr_t __stdcall GetForegroundWindow()');
      const handle=window=>{const raw=window.getNativeWindowHandle();return raw.length===8?raw.readBigUInt64LE():raw.readUInt32LE();};
      const windows=electron.BrowserWindow.getAllWindows(),bubble=windows.find(window=>window.isVisible()&&window.getTitle()===${JSON.stringify(bunji.name+' · 当前台词')}),rider=windows.find(window=>window.getTitle()===${JSON.stringify(tojiro.name+'桌宠')});
      const row=global.__m4.world.read(${JSON.stringify(upper.instanceId)});
      if(!bubble||!rider)throw Error('Expected owned windows');
      const bubbleRect=bubble.getBounds(),topmost=bubble.isAlwaysOnTop();
      bubble.setPosition(row.bounds.x+row.shape.x+10,row.bounds.y+row.shape.y+20);rider.moveTop();
      const above=()=>{const target=String(handle(bubble));for(let previous=getWindow(handle(rider),3);previous;previous=getWindow(previous,3))if(String(previous)===target)return true;return false;};
      const before=above(),active=String(foreground());rider.emit('focus');
      const result={before,after:above(),focusUnchanged:active===String(foreground()),topmostUnchanged:topmost===bubble.isAlwaysOnTop()};bubble.setBounds(bubbleRect);return result;
    })()`);
    fs.writeFileSync(path.join(out,'speech-native-stack.json'),JSON.stringify(stack,null,2));
    check('forced overlap: lower speech is restored above a raised rider without stealing focus',!stack.before&&stack.after&&stack.focusUnchanged&&stack.topmostUnchanged);
  }
  let from;
  for(const pose of bearLower||bearUpper?['sitting']:['standing','sitting']){
    await wolf.js(`window.desket.settings({pose:${JSON.stringify(pose)}})`);
    await wait(()=>wolf.js(`document.querySelector('#pet').dataset.pose===${JSON.stringify(pose)}`),'lower '+pose+' resources');await delay(350);
    await placePair();
    await invoke(`(()=>{const q=global.__m4,a=q.adapters.get(${JSON.stringify(upper.instanceId)}),b=q.adapters.get(${JSON.stringify(lower.instanceId)}),u=a.read(),l=b.read(),head=l.anchors?.head||{x:l.bounds.x+l.shape.x+l.shape.width/2,y:l.bounds.y+l.shape.y},foot=u.anchors?.feet||{x:u.bounds.x+u.shape.x+u.shape.width/2,y:u.bounds.y+u.shape.y+u.shape.height};q.speech.length=0;if(${bearLower}){const y=u.area.y+u.shape.height+12;b.apply({...l.bounds,y:l.bounds.y+y-head.y},{source:'qa-placement'});a.apply({...u.bounds,x:u.bounds.x+head.x-foot.x,y:u.area.y+5-u.shape.y},{source:'qa-placement'});}else a.apply({...u.bounds,x:u.bounds.x+head.x-foot.x,y:l.bounds.y+l.shape.y-u.shape.y-u.shape.height-35},{source:'qa-placement'});return true;})()`);
    from=await begin(upper.instanceId,tiger);await setCursor({x:from.x,y:from.y+(bearLower?-70:70)});await delay(300);
    const preview=await seatView();fs.writeFileSync(path.join(out,'seat-'+pose+'-preview.json'),JSON.stringify({preview,...await inspect()},null,2));
    check(pose+' lower: head-top preview becomes ready during the drag loop',!!preview.seatPreview?.ready);
    await finish(tiger);
    if(bearLower||bearUpper){
      const dropped=await tiger.js('window.desket.get()');fs.writeFileSync(path.join(out,'edge-drop.json'),JSON.stringify({speechSource:dropped.lastSpeech?.source,speechEvent:dropped.lastSpeech?.event,seat:await seatView()},null,2));
      await wait(async()=>(await seatView()).seat?.phase==='seated','sitting lower supports the rider');
      check('sitting lower holds its pose and rider stays out of edge peek',(await role(lower.instanceId)).pose==='sitting'&&!(await role(upper.instanceId)).peek);
      await verifyLowerBubble(pose);
      if(bearUpper&&process.platform==='win32')await verifySpeechStack();
      from=await begin(lower.instanceId,wolf);await setCursor({x:from.x-65,y:from.y});await delay(120);await finish(wolf);check('dragging the sitting lower role releases the seat',!(await seatView()).seat);break;
    }
    await wait(()=>invoke('global.__m4.speech.some(r=>r.sourceId)'),pose+' lower: attributed seat dialogue');
    check(pose+' lower: first line is the attributed original line',(await invoke('global.__m4.speech.filter(r=>r.sourceId)'))[0].sourceId==='Message_16_3_0_32');
    await verifyLowerBubble(pose);
    await wait(()=>invoke('global.__m4.speech.filter(r=>r.sourceId).length>=2'),pose+' lower: both original lines');
    check(pose+' lower: support persists and both real render poses are preserved',(await seatView()).seat?.phase==='seated'&&(await tiger.js("document.querySelector('#pet').dataset.pose"))==='sitting'&&(await wolf.js("document.querySelector('#pet').dataset.pose"))===pose);await shot('01-head-seated-'+pose,tiger);
    await wait(()=>invoke(`!global.__m4.world.locks.has(${JSON.stringify(upper.instanceId)})`),pose+' lower: dialogue completed');
    check(pose+' lower: support and lower pose persist after dialogue',(await seatView()).seat?.phase==='seated'&&(await role(lower.instanceId)).pose===pose);await shot('01-lower-'+pose,wolf);
    from=await begin(lower.instanceId,wolf);await setCursor({x:from.x-65,y:from.y});await delay(120);await finish(wolf);check(pose+' lower: dragging it releases head support',!(await seatView()).seat);
  }
  if(!bearLower&&!bearUpper&&!process.argv.includes('--seat-only')){
  await wolf.js("window.desket.settings({pose:'standing'})");await wait(()=>wolf.js("document.querySelector('#pet').dataset.pose==='standing'"),'lower standing resources for edge checks');
  for(const side of ['left','right','bottom'])for(const mode of side==='bottom'?['horizontal']:['horizontal','upward']){
    await placePair();await tiger.js(`window.desket.settings({edgePeekMode:${JSON.stringify(mode)},pose:${JSON.stringify(side==='bottom'?'sitting':'standing')}})`);await delay(300);await closeCards();
    const r=await role(upper.instanceId),a=r.area;from=await begin(upper.instanceId,tiger);
    const to={x:side==='left'?a.x+1:side==='right'?a.x+a.width-1:from.x,y:side==='bottom'?a.y+a.height-1:from.y};await setCursor(to);await delay(220);await finish(tiger);
    await wait(()=>tiger.js(`!!window.__edgePeek&&window.__edgePeek.progress===1&&window.__edgePeek.side===${JSON.stringify(side)}&&window.__edgePeek.mode===${JSON.stringify(mode)}`),'persistent '+side+' '+mode);
    let t=await tiger.js('window.__edgePeek');check(side+' '+mode+' has exact final orientation',Math.abs(Math.abs(t.angle)-(side==='bottom'?0:mode==='horizontal'?Math.PI/2:Math.PI/12))<.001);await shot('02-'+side+'-'+mode,tiger);
    let current=await role(upper.instanceId),grab={x:current.bounds.x+t.tx,y:current.bounds.y+t.ty};await setCursor(grab);await tiger.js(`window.desket.dragStart({pose:${JSON.stringify(side==='bottom'?'sitting':'standing')},client:{x:${t.tx},y:${t.ty}}});true`);await delay(80);
    const target={x:grab.x+(side==='bottom'?-45:0),y:grab.y+(side==='bottom'?0:-45)};await setCursor(target);await delay(100);await finish(tiger);
    let after=await tiger.js('window.__edgePeek'),row=await role(upper.instanceId);check(side+' '+mode+' can slide while hidden',Math.abs((side==='bottom'?row.bounds.x+after.tx-grab.x:row.bounds.y+after.ty-grab.y)+45)<3);
    const at={x:row.bounds.x+after.tx,y:row.bounds.y+after.ty};await setCursor(at);await tiger.js(`window.desket.dragStart({client:{x:${after.tx},y:${after.ty}}});true`);await delay(60);await setCursor({x:at.x+(side==='left'?350:side==='right'?-350:0),y:at.y+(side==='bottom'?-350:0)});await delay(150);await finish(tiger);
    check(side+' '+mode+' pulls fully back through the real main loop',!(await role(upper.instanceId)).peek);await shot('03-recovered-'+side+'-'+mode,tiger);
  }
  const monitors=await invoke("process.mainModule.require('electron').screen.getAllDisplays().map(d=>({id:String(d.id),workArea:d.workArea,bounds:d.bounds}))");
  if(monitors.length>1){await placePair();await tiger.js("window.desket.settings({displayId:'auto',pose:'standing'});");await delay(200);const initial=await role(upper.instanceId),other=monitors.find(d=>d.id!==initial.displayId);from=await begin(upper.instanceId,tiger);await setCursor({x:other.workArea.x+other.workArea.width/2,y:other.workArea.y+other.workArea.height/2});await delay(250);await finish(tiger);const crossed=await role(upper.instanceId);check('actual multi-monitor drag crosses the internal seam without peeking',crossed.displayId===other.id&&!crossed.peek);await tiger.js(`window.desket.settings({displayId:${JSON.stringify(initial.displayId)}})`);await delay(250);}
  await tiger.js("window.desket.settings({edgePeekMode:'upward'});");const saved=await page.js(`window.platform.settings('role',${JSON.stringify({characterId:tojiro.characterId,version:tojiro.version})})`);check('per-character side-angle preference is saved',saved.effective.edgePeekMode==='upward');
  if(!process.argv.includes('--native-checkpoint')){
  await cmd('stop',{instanceId:upper.instanceId});const restarted=await cmd('start',{characterId:tojiro.characterId,version:tojiro.version});upper.instanceId=restarted.instanceId;
  let restartedPet;for(const t of (await targets()).filter(t=>t.url.endsWith('/pet.html'))){const candidate=await connect(t.webSocketDebuggerUrl);if((await candidate.js('window.desket.get()')).characterPack.characterId===tojiro.characterId){restartedPet=candidate;break;}}
  check('restarting a real role preserves its angle preference and clears temporary interactions',!!restartedPet&&(await restartedPet.js('window.desket.get()')).settings.edgePeekMode==='upward'&&!(await role(upper.instanceId)).peek&&!(await invoke(`global.__m4.handles.get(${JSON.stringify(upper.instanceId)}).view()`)).seat);
  }
  if(process.argv.includes('--native-checkpoint')){await placePair();await tiger.js("window.desket.settings({edgePeekMode:'horizontal',pose:'standing'})");await delay(250);await closeCards();from=await begin(upper.instanceId,tiger);const edgeRow=await role(upper.instanceId);await setCursor({x:edgeRow.area.x+1,y:from.y});await delay(220);await finish(tiger);await wait(()=>tiger.js("window.__edgePeek?.progress===1&&window.__edgePeek.side==='left'"),'native head ready');const nativeView=await tiger.js('window.__edgePeek');await invoke(`(()=>{const q=global.__m4,e=process.mainModule.require('electron'),a=q.adapters.get(${JSON.stringify(upper.instanceId)}),r=a.read();q.nativeBefore=r;q.armHover=true;e.screen.getCursorScreenPoint=()=>q.armHover?{x:r.bounds.x+${nativeView.tx},y:r.bounds.y+${nativeView.ty}}:q.realCursor();e.ipcMain.once('drag:start',()=>{q.armHover=false;e.screen.getCursorScreenPoint=q.realCursor;});return true;})()`);fs.writeFileSync(path.join(out,'native-ready.json'),JSON.stringify({pid:child.pid,ports,rows:(await inspect()).rows},null,2));await wait(()=>fs.existsSync(path.join(out,'native-release.json')),'native checkpoint',600000);check('native mouse pull restores the real role',!(await role(upper.instanceId)).peek);}
  if(!process.argv.includes('--native-checkpoint')){
    const preview=await cmd('identify',{path:path.resolve(root,'..','角色包','示例角色C-1.0.0')});await cmd('install',{token:preview.token});const item=(await cmd('view')).items.find(r=>r.characterId==='example-work.kumade'),kumade=await cmd('start',{characterId:item.characterId,version:item.version});
    let bear;for(const t of (await targets()).filter(t=>t.url.endsWith('/pet.html'))){const c=await connect(t.webSocketDebuggerUrl);if((await c.js('window.desket.get()')).characterPack.characterId===item.characterId){bear=c;break;}}
    await bear.js(`window.desket.settings({height:260,behaviorMode:'fixed',activityArea:'screen',autoSleep:false,voiceSound:false,pose:'sitting',displayId:${JSON.stringify(monitors[0].id)}})`);await delay(350);await closeCards();
    await invoke(`(()=>{const q=global.__m4,a=q.adapters.get(${JSON.stringify(kumade.instanceId)}),r=a.read();a.apply({...r.bounds,x:r.area.x+1350-r.shape.x,y:r.area.y+350-r.shape.y},{source:'qa-placement'});return true;})()`);
    from=await begin(kumade.instanceId,bear);const r=await role(kumade.instanceId),samples=[],began=Date.now();await setCursor({x:from.x,y:r.area.y+r.area.height-1});await delay(40);await bear.js('window.desket.dragEnd({});');
    await wait(async()=>{const t=await bear.js('window.__edgePeek');if(t)samples.push({ms:Date.now()-began,progress:t.progress,angle:t.angle});return t?.progress===1;},'ExampleCharacterC slow autonomous bottom entry',6000);fs.writeFileSync(path.join(out,'kumade-motion.json'),JSON.stringify(samples,null,2));
    check('real ExampleCharacterC art enters autonomously using the slow profile',samples.length>4&&samples.at(-1).ms>=1500&&samples.at(-1).progress===1);await shot('04-kumade-bottom',bear);
    const b=await role(kumade.instanceId);await setCursor({x:b.bounds.x+100,y:b.bounds.y+300});await bear.js('window.desket.settings({pose:"standing"})');await delay(250);check('a user pose change exits the held edge state',!(await role(kumade.instanceId)).peek);await cmd('stop',{instanceId:kumade.instanceId});
  }
  }
  const result=await inspect();check('no main process or renderer exceptions',errors.length===0&&result.mainErrors.length===0);fs.writeFileSync(path.join(out,'final.json'),JSON.stringify(result,null,2));
  await cmd('stop',{instanceId:upper.instanceId});await cmd('stop',{instanceId:lower.instanceId});check('all temporary world state is released',(await inspect()).world.roles===0);await cmd('quit');for(const c of clients)c.close();await waitExit();check('owned candidate exits normally',ended&&JSON.parse(fs.readFileSync(path.join(out,'exit.json'))).code===0);
}
async function waitExit(){for(let n=0;n<120&&!ended;n++)await delay(100);assert.ok(ended,'owned process exited');}
run().then(()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:true,method:process.argv.includes('--ride-menu')?'Production menu IPC and menu item callbacks with diagnostic placement and real renderers':'Production drag IPC and real renderer with diagnostic placement and cursor samples'+(process.argv.includes('--native-checkpoint')?'; also includes the native edge pull checkpoint':''),exe,checks,errors},null,2))).catch(async error=>{
  try{fs.writeFileSync(path.join(out,'failure-state.json'),JSON.stringify(await inspect(),null,2));}catch{}fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:false,checks,errors,error:error.stack},null,2));console.error(error.stack);try{if(main&&!ended)await invoke("setImmediate(()=>process.mainModule.require('electron').app.quit());true");}catch{}for(const c of clients)c.close();if(child&&!ended){await delay(1500);if(!ended)child.kill();}process.exitCode=1;
}).finally(()=>fs.writeFileSync(path.join(out,'application.log'),log));

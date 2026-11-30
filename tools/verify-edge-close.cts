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
const inspect=()=>invoke(`(()=>{const q=global.__toolbarQA;return {world:q.world.view(),rows:[...q.adapters].map(([id,a])=>({...a.read(),id})),mainErrors:q.errors};})()`);
async function setup(){
  ports={renderer:await freePort(),inspector:await freePort()};const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const key of ['APPDATA','LOCALAPPDATA','TEMP','TMP']){env[key]=path.join(out,key.toLowerCase());fs.mkdirSync(env[key],{recursive:true});}
  child=spawn(exe,[...(exe===require('electron')?['.']:[]),'--profile-root='+profile,'--remote-debugging-port='+ports.renderer,'--inspect=127.0.0.1:'+ports.inspector],{cwd:root,env,windowsHide:true,stdio:['ignore','pipe','pipe']});child.once('exit',(code,signal)=>{ended=true;fs.writeFileSync(path.join(out,'exit.json'),JSON.stringify({pid:child.pid,code,signal}));});for(const stream of [child.stdout,child.stderr])stream.on('data',b=>{log=(log+b).slice(-50000);});
  const targets=()=>fetch('http://127.0.0.1:'+ports.renderer+'/json/list').then(r=>r.json());
  const target=await wait(async()=>(await targets()).find(t=>t.url.endsWith('/platform.html')),'platform window');page=await connect(target.webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'platform ready');
  main=await connect((await fetch('http://127.0.0.1:'+ports.inspector+'/json/list').then(r=>r.json()))[0].webSocketDebuggerUrl);
  const data=await invoke("process.mainModule.require('electron').app.getPath('userData')");assert.ok(data.startsWith(profile+path.sep),'owned profile');
  fs.writeFileSync(path.join(out,'owned-target.json'),JSON.stringify({pid:child.pid,profile,ports,exe},null,2));
  await invoke(`(()=>{const e=process.mainModule.require('electron'),p=process.mainModule.require('node:path'),W=process.mainModule.require(p.join(e.app.getAppPath(),'dist/runtime/platform/world-coordinator.cjs')).WorldCoordinator;global.__toolbarQA={adapters:new Map(),handles:new Map(),world:null,errors:[],speech:[],menus:new Map()};process.on('uncaughtExceptionMonitor',error=>global.__toolbarQA.errors.push(error.stack));const register=W.prototype.register;W.prototype.register=function(id,adapter){const say=adapter.say;adapter.say=value=>{global.__toolbarQA.speech.push({speaker:id,text:value.text,sourceId:value.sourceId||null,at:Date.now()});return say(value);};global.__toolbarQA.world=this;global.__toolbarQA.adapters.set(id,adapter);const handle=register.call(this,id,adapter);global.__toolbarQA.handles.set(id,handle);return handle;};return true;})()`);
  return targets;
}
async function waitExit(){for(let n=0;n<150&&!ended;n++)await delay(100);assert.ok(ended,'owned process exited');}
async function run(){
 const targets=await setup();
 await invoke(`(()=>{const e=process.mainModule.require('electron'),p=process.mainModule.require('node:path'),R=process.mainModule.require(p.join(e.app.getAppPath(),'dist/runtime/toolbar-layout.cjs')).Runtime,compute=R.prototype.compute,q=global.__toolbarQA;R.prototype.compute=function(...args){q.menus.set(this.id,this);return compute.apply(this,args);};q.cursor={x:-10000,y:-10000};e.screen.getCursorScreenPoint=()=>({...q.cursor});return true;})()`);
 for(const folder of ['示例角色B-1.1.0','示例角色C-1.0.0']){const r=await cmd('identify',{path:path.resolve(root,'../角色包',folder)});await cmd('install',{token:r.token});}
 const library=await cmd('view'),painted=[];
 for(const id of ['bunji','tojiro','kumade']){
  const item=library.items.find(i=>i.characterId==='example-work.'+id),instance=await cmd('start',{characterId:item.characterId,version:item.version});
  let pet=await wait(async()=>{for(const t of (await targets()).filter(t=>t.url.endsWith('/pet.html'))){const c=await connect(t.webSocketDebuggerUrl);if((await c.js('window.desket.get()')).characterPack.characterId===item.characterId)return c;c.close();}return null;},'role '+id);
  await wait(()=>pet.js('window.__petReady'),'pet ready');
  check(id+' new profile defaults to approved light tilt',(await pet.js('window.desket.get()')).settings.edgePeekMode==='upward');
  for(const pose of ['standing','sitting'])for(const side of ['left','right']){
   await invoke(`global.__toolbarQA.handles.get(${JSON.stringify(instance.instanceId)}).interrupt('QA重置');true`);
   const settings=await pet.js(`(async()=>window.desket.settings({height:400,pose:${JSON.stringify(pose)},edgePeekMode:'upward',behaviorMode:'fixed',toolbarAutoHide:false,autoSleep:false,voiceSound:false,displayId:String((await window.desket.get()).displays[0].id)}))()`);if(settings?.error)throw Error(settings.error);
   await delay(700);await wait(()=>pet.js(`window.__petReady&&document.querySelector('#pet').dataset.pose===${JSON.stringify(pose)}`),'settled pose');
   const row=await invoke(`(()=>{const a=global.__toolbarQA.adapters.get(${JSON.stringify(instance.instanceId)}),r=a.read(),v=r.area;a.apply({...r.bounds,x:v.x+v.width/2-r.shape.x-r.shape.width/2,y:v.y+v.height*.32-r.shape.y},{source:'qa-placement'});return a.read();})()`);
   const from={x:row.bounds.x+row.shape.x+row.shape.width/2,y:row.bounds.y+row.shape.y+row.shape.height*.45};
   await invoke(`global.__toolbarQA.cursor=${JSON.stringify(from)};true`);
   await pet.js(`window.desket.dragStart({pose:${JSON.stringify(pose)},client:{x:${from.x-row.bounds.x},y:${from.y-row.bounds.y}}});true`);await delay(80);
   await invoke(`global.__toolbarQA.cursor={x:${side==='left'?row.area.x+1:row.area.x+row.area.width-1},y:${from.y}};true`);await delay(220);await pet.js('window.desket.dragEnd({});true');
   await wait(()=>pet.js(`window.__edgePeek?.side===${JSON.stringify(side)}&&window.__edgePeek.progress===1`),'actual drag edge');await delay(300);
   const t=await pet.js('window.__edgePeek');check(id+' '+pose+' '+side+' settles at mirrored 15 degrees',Math.abs(t.angle-(side==='left'?1:-1)*Math.PI/12)<1e-8&&!!t.flipX===(side==='right'));
   const g=await invoke(`global.__toolbarQA.menus.get(${JSON.stringify(item.characterId)}).geometry`),gap=g.side==='left'?g.body.x-g.badge.x-g.badge.width:g.badge.x-g.body.x-g.body.width;
   check(id+' '+pose+' '+side+' badge remains four DIP away',Math.abs(gap-4)<=1);
   const pixels=await pet.js(`(()=>{const c=document.querySelector('#pet'),d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let x0=c.width,x1=0,y0=c.height,y1=0,count=0;const rows=[];for(let y=0;y<c.height;y++){let n=0;for(let x=0;x<c.width;x++)if(d[(y*c.width+x)*4+3]>20){n++;count++;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);}rows.push(n);}return {width:x1-x0+1,height:y1-y0+1,count,rows:rows.slice(y0,y1+1)};})()`);painted.push({id,pose,side,...pixels});
   fs.writeFileSync(path.join(out,id+'-'+pose+'-'+side+'.png'),Buffer.from((await pet.send('Page.captureScreenshot',{format:'png'})).data,'base64'));
   // Pull from the reflected pivot through the actual production drag IPC.
   const native=await invoke(`global.__toolbarQA.adapters.get(${JSON.stringify(instance.instanceId)}).read()`),point={x:native.bounds.x+t.tx,y:native.bounds.y+t.ty};
   await invoke(`global.__toolbarQA.cursor=${JSON.stringify(point)};true`);await pet.js(`window.desket.dragStart({pose:${JSON.stringify(pose)},client:{x:${t.tx},y:${t.ty}}});true`);await delay(80);
   await invoke(`global.__toolbarQA.cursor={x:${point.x+(side==='left'?1:-1)*600},y:${point.y}};true`);await delay(200);await pet.js('window.desket.dragEnd({});true');
   fs.writeFileSync(path.join(out,id+'-'+pose+'-'+side+'.json'),JSON.stringify({t,native,g},null,2));
   check(id+' '+pose+' '+side+' actual pullback restores character',!(await invoke(`global.__toolbarQA.adapters.get(${JSON.stringify(instance.instanceId)}).read()`)).peek);
  }
  await cmd('stop',{instanceId:instance.instanceId});
 }
 fs.writeFileSync(path.join(out,'painted-symmetry.json'),JSON.stringify(painted,null,2));
 for(const id of ['bunji','tojiro','kumade'])for(const pose of ['standing','sitting']){
  const l=painted.find(r=>r.id===id&&r.pose===pose&&r.side==='left'),r=painted.find(r=>r.id===id&&r.pose===pose&&r.side==='right');
  check(id+' '+pose+' actual painted extents match',Math.abs(l.width-r.width)<=2&&Math.abs(l.height-r.height)<=2);
  check(id+' '+pose+' actual painted area matches',Math.abs(l.count-r.count)/Math.max(l.count,r.count)<.01);
  check(id+' '+pose+' actual painted row profile matches',l.rows.reduce((n,v,i)=>n+Math.abs(v-(r.rows[i]||0)),0)/Math.max(l.count,r.count)<.02);
 }
 check('no main or renderer exceptions',errors.length===0&&(await inspect()).mainErrors.length===0);await cmd('quit');for(const c of clients)c.close();await waitExit();check('owned app exits normally',JSON.parse(fs.readFileSync(path.join(out,'exit.json'))).code===0);
}
run().then(()=>fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:true,exe,checks,errors,method:'Unmodified production entry, assets and IPC. Diagnostic placement and screen cursor; real drag entry/pullback and painted-alpha measurements. No prototype transformation or physical mouse acceptance.'},null,2))).catch(async error=>{fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({pass:false,checks,errors,error:error.stack},null,2));console.error(error.stack);try{if(main&&!ended)await invoke("setImmediate(()=>process.mainModule.require('electron').app.quit());true");}catch{}for(const c of clients)c.close();if(child&&!ended){await delay(1000);if(!ended)child.kill();}process.exitCode=1;}).finally(()=>fs.writeFileSync(path.join(out,'application.log'),log));

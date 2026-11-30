// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable typescript/no-this-alias */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {BrowserWindow,protocol}=require('electron');
module.exports=async function({app,characterLibrary,controller,QA,window,errors}){
  const checks=[],js=code=>window.webContents.executeJavaScript(code),reportFile=path.join(QA,'connections-report.json');
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  let server,upload,releaseChat,releaseInspection,qq,manager,launches=0,requests=0,journalCalls=0;
  const report=extra=>fs.writeFileSync(reportFile,JSON.stringify({pid:process.pid,checks,rendererErrors:errors,...extra},null,2));
  const fail=error=>{releaseChat?.({ok:true,text:'late'});releaseInspection?.([]);upload?.destroy();server?.closeAllConnections();server?.close();report({ok:false,runtime:controller.view().runtime,error:String(error?.stack||error)});app.exit(1);};
  process.once('uncaughtException',fail);process.once('unhandledRejection',fail);
  const watchdog=setTimeout(()=>fail(Error('Isolated connection stage timed out')),30000);
  async function wait(fn,label){for(let i=0;i<200;i++){if(await fn())return;await new Promise(resolve=>setTimeout(resolve,30));}throw Error('Timed out: '+label);}
  const QQ=require('../dist/runtime/qq-runtime.cjs'),Admin=require('../dist/runtime/napcat-admin.cjs'),OriginalQQ=QQ.QQRuntime,OriginalAdmin=Admin.NapcatAdmin;
  try{
    await wait(()=>js('window.__platformReady===true'),'platform ready');
    check('platform opens idle without a bundled character',controller.view().runtime.phase==='idle'&&!characterLibrary.builtin&&characterLibrary.view().items.length===0);
    const image=path.join(QA,'fixture.png'),folder=path.join(QA,'fixture'),selection={characterId:'test.connections',version:'1.0.0'};
    const png=await js('(()=>{const c=document.createElement("canvas");c.width=96;c.height=160;const x=c.getContext("2d");x.fillStyle="#88b6ac";x.fillRect(16,16,64,128);return c.toDataURL("image/png").split(",")[1];})()');
    fs.writeFileSync(image,Buffer.from(png,'base64'));require('./create-character-pack.cts').createStaticPack({root:folder,image,characterId:selection.characterId,name:'连接退出验证伙伴'});
    controller.install(controller.preview(folder).token);
    const inspection=new Promise(resolve=>releaseInspection=resolve);
    QQ.QQRuntime=class extends OriginalQQ{constructor(...args){super(...args);qq=this;}};
    Admin.NapcatAdmin=class extends OriginalAdmin{constructor(options){super({...options,processes:()=>inspection,checkURL:async()=>({reachable:false}),startProcess:async()=>launches++});manager=this;}};
    let started;try{started=await js('window.platform.command("start",'+JSON.stringify(selection)+')');}finally{QQ.QQRuntime=OriginalQQ;Admin.NapcatAdmin=OriginalAdmin;}
    check('real selected role renders with actual QQ and management objects',started.ok&&qq instanceof OriginalQQ&&manager instanceof OriginalAdmin&&controller.view().runtime.phase==='running');
    const pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/pet.html'));
    await pet.webContents.executeJavaScript('window.desket.settings({height:339})');
    const stateFile=path.join(app.getPath('userData'),'characters',selection.characterId,'state.json'),savedBefore=fs.readFileSync(stateFile);
    server=http.createServer(()=>{requests++;});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const reserve=http.createServer();await new Promise(resolve=>reserve.listen(0,'127.0.0.1',resolve));const port=reserve.address().port;await new Promise(resolve=>reserve.close(resolve));
    const c=qq.c,OneBot=require('../dist/runtime/onebot.cjs');
    c.secrets.set('qq-events','isolated-connection-secret');c.change(d=>{Object.assign(d.qq,{enabled:true,player:'123456',self:'654321',eventPort:port,baseUrl:'http://127.0.0.1:'+server.address().port});d.qq.binding=OneBot.fingerprint(d.qq,'','isolated-connection-secret');});
    qq.available=()=>false;await qq.start();const receiver=qq.receiver,nativeReceiver=receiver.server;
    check('actual OneBot receiver listens on the isolated loopback port',nativeReceiver.listening&&nativeReceiver.address().port===port);
    upload=http.request({hostname:'127.0.0.1',port,path:'/onebot/events',method:'POST',headers:{'Content-Length':200}});upload.on('error',()=>{});upload.write('{');await wait(()=>receiver.pending.size===1,'incomplete incoming upload');
    const health=qq.health(),direct=qq.request('get_login_info',{}).catch(()=>{}),adminTask=manager.start().catch(()=>{});
    await wait(()=>requests>=2,'in-flight health and direct requests');
    const originalJournal=qq.onJournal;qq.onJournal=(...args)=>{journalCalls++;return originalJournal(...args);};
    qq.chat=()=>new Promise(resolve=>releaseChat=resolve);qq.available=()=>true;
    await qq.receive({post_type:'message',message_type:'private',self_id:654321,user_id:123456,message_id:1,time:Math.floor(Date.now()/1000),message:[{type:'text',data:{text:'合成连接退出验证'}}]});await wait(()=>qq.processing&&releaseChat,'in-flight inbox processing');
    const before={requests,pending:qq.pending.size,controllers:qq.controllers.size,receiverPending:receiver.pending.size,receiverListening:nativeReceiver.listening,adminStarting:!!manager.startTask,journalCalls};
    const closing=controller.stop({relaunch:false});await wait(()=>c.stopped,'quiesce');
    await new Promise(resolve=>setTimeout(resolve,150));
    check('shutdown retains the writer while inbox and management inspection remain pending',controller.view().runtime.phase==='stopping'&&controller.view().runtime.leaseHeld===true&&!pet.isDestroyed());
    check('shutdown does not save the role before external work settles',fs.readFileSync(stateFile).equals(savedBefore));
    await wait(()=>qq.controllers.size===0&&!nativeReceiver.listening&&receiver.pending.size===0,'HTTP cancellation and listener release');
    check('real network operations abort and the partial event is not accepted',qq.controllers.size===0&&!nativeReceiver.listening&&receiver.pending.size===0&&c.store.data.qqInbox.length===1);
    const stoppedStore=fs.readFileSync(c.store.file),stoppedJournal=journalCalls;
    releaseChat({ok:true,text:'停止后不得送达的合成回复'});releaseInspection([]);
    const closed=await closing;await Promise.all([health,direct,adminTask]);
    check('late inbox and inspection results cannot write, journal or launch a process',fs.readFileSync(c.store.file).equals(stoppedStore)&&journalCalls===stoppedJournal&&launches===0&&c.store.data.outbox.length===0);
    check('all owned external tasks drain before writer and windows release',closed.closed&&controller.view().runtime.leaseHeld===false&&qq.pending.size===0&&qq.controllers.size===0&&!manager.startTask&&!manager.checkTask&&pet.isDestroyed()&&BrowserWindow.getAllWindows().length===1);
    check('role media protocol releases alongside external resources',!await protocol.isProtocolHandled('bunji'));
    const reuse=http.createServer();await new Promise((resolve,reject)=>{reuse.once('error',reject);reuse.listen(port,'127.0.0.1',resolve);});await new Promise(resolve=>reuse.close(resolve));check('the exact receiver port can be rebound after completion',true);
    await assert.rejects(qq.request('get_login_info',{}),/停止/);await assert.rejects(manager.command('save',{autoStart:false}),/停止/);
    check('stopped connections reject new requests and management writes',true);
    const priorJournal=journalCalls;await qq.stop();await qq.drain();check('repeated external stop is idempotent',qq.pending.size===0&&journalCalls===priorJournal);
    check('profile identity and existing state remain recoverable',JSON.parse(fs.readFileSync(stateFile,'utf8')).settings.height===339&&!!new (require('../dist/runtime/platform/profile-repository.cjs').ProfileRepository)(app.getPath('userData')).findPrimary(selection.characterId));
    check('no unexpected renderer errors',errors.length===0);
    upload.destroy();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));clearTimeout(watchdog);
    const after={pending:qq.pending.size,controllers:qq.controllers.size,receiverPending:receiver.pending.size,receiverListening:nativeReceiver.listening,adminStarting:!!manager.startTask,journalCalls,launches,leaseHeld:controller.view().runtime.leaseHeld};
    app.once('will-quit',()=>report({ok:true,rendererErrors:errors.length,before,after,limitations:'Real loopback HTTP, OneBot receiver and Electron role lifecycle; inbox generation and NapCat process inspection/launch are controlled substitutes. No real QQ login, AI call or NapCat process.'}));app.quit();
  }catch(error){QQ.QQRuntime=OriginalQQ;Admin.NapcatAdmin=OriginalAdmin;clearTimeout(watchdog);fail(error);}
};

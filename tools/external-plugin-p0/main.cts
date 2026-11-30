// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {app,BrowserWindow,session,protocol,ipcMain}=require('electron');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),net=require('node:net'),assert=require('node:assert/strict');
const {ExternalPluginRPC}=require('../../dist/runtime/platform/external-plugin-rpc.cjs');
const {listenLoopback}=require('../loopback-port.cts');
const out=process.argv.find(v=>v.startsWith('--p0-out='))?.slice(9);
if(!out||!path.isAbsolute(out)||!fs.existsSync(out))throw Error('P0 requires an isolated output directory');
app.setPath('userData',path.join(out,'profile'));app.setPath('sessionData',path.join(out,'session'));app.disableHardwareAcceleration();
protocol.registerSchemesAsPrivileged([{scheme:'pet-plugin-p0',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
const csp="default-src 'none'; script-src 'self'; connect-src 'none'; img-src 'none'; style-src 'none'; worker-src 'none'; child-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'";
const windows=[],rpcs=new Map(),checks=[],sockets=new Set(),gateFailures=[],evidence={};let server,turnServer,httpHits=0,turnConnections=0,turnBytes=0;
const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
const wait=async(fn,label,ms=4000)=>{const deadline=Date.now()+ms;while(Date.now()<deadline){if(await fn())return;await new Promise(r=>setTimeout(r,25));}throw Error('Timeout: '+label);};
async function runner(id,params,grants){
  const ses=session.fromPartition('p0-'+id,{cache:false});
  const origin='pet-plugin-p0://'+id,indexURL=origin+'/index.html',scriptURL=origin+'/guest.js';
  let rejectedRequests=0,deniedPermissions=0;
  ses.setPermissionRequestHandler((_wc,_permission,callback)=>{deniedPermissions++;callback(false);});ses.setPermissionCheckHandler(()=>false);
  ses.on('will-download',event=>event.preventDefault());
  ses.webRequest.onBeforeRequest((details,callback)=>{const allowed=details.method==='GET'&&[indexURL,scriptURL].includes(details.url.split('#')[0]);if(!allowed)rejectedRequests++;callback({cancel:!allowed});});
  ses.protocol.handle('pet-plugin-p0',request=>{
    const u=new URL(request.url);if(u.origin!==new URL(origin).origin||u.host!==id||u.search||!['/index.html','/guest.js'].includes(u.pathname))return new Response('',{status:403});
    const file=u.pathname==='/index.html'?'index.html':'guest.js';
    return new Response(fs.readFileSync(file==='index.html'?path.join(__dirname,file):path.join(__dirname,'../../dist/tools/external-plugin-p0',file)),{headers:{'Content-Type':file.endsWith('html')?'text/html; charset=utf-8':'text/javascript; charset=utf-8','Content-Security-Policy':csp,'X-Content-Type-Options':'nosniff'}});
  });
  const window=new BrowserWindow({show:false,webPreferences:{session:ses,preload:path.join(__dirname,'../../dist/tools/external-plugin-p0/preload.cjs'),sandbox:true,nodeIntegration:false,contextIsolation:true,webSecurity:true,webviewTag:false,devTools:false,backgroundThrottling:false}});
  windows.push(window);const wc=window.webContents;
  wc.setWindowOpenHandler(()=>({action:'deny'}));wc.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
  for(const name of ['will-navigate','will-frame-navigate','will-redirect','will-attach-webview'])wc.on(name,event=>event.preventDefault());
  const url=indexURL+'#'+new URLSearchParams(params).toString();let hold=false,release;
  const rpc=new ExternalPluginRPC({pluginId:id,senderId:wc.id,frameURL:url,grants,targets:['opaque-role-a'],readState:(_,options)=>hold?new Promise(resolve=>{release=resolve;evidence.lateSignal=options.signal.aborted;}):{revision:0,mood:'neutral'}});
  rpcs.set(wc.id,rpc);await window.loadURL(url);await wait(()=>wc.executeJavaScript('window.probe?.ready===true'),'fixture boot');
  return {window,wc,rpc,url,js:code=>wc.executeJavaScript(code),hold:()=>{hold=true;},release:()=>release?.({revision:1,mood:'late'}),stats:()=>({rejectedRequests,deniedPermissions})};
}
ipcMain.handle('external-plugin-p0:request',async(event,wire)=>{
  const rpc=rpcs.get(event.sender.id);if(!rpc)return JSON.stringify({protocol:1,requestId:null,ok:false,error:{code:'INVALID_SENDER'}});
  return rpc.receive({senderId:event.sender.id,mainFrame:event.senderFrame===event.sender.mainFrame,frameURL:event.senderFrame?.url},wire);
});
async function cleanup(){for(const rpc of rpcs.values())rpc.revoke();for(const w of windows)if(!w.isDestroyed())w.destroy();for(const socket of sockets)socket.destroy();server?.closeAllConnections();await Promise.all([server,turnServer].filter(s=>s?.listening).map(s=>new Promise(r=>s.close(r))));}
app.whenReady().then(async()=>{
  const watchdog=setTimeout(()=>{fs.writeFileSync(path.join(out,'watchdog.json'),JSON.stringify({checks}));app.exit(2);},25000);
  try{
    server=http.createServer((_req,res)=>{httpHits++;res.end('fixture');});await listenLoopback(server);
    turnServer=net.createServer(socket=>{turnConnections++;sockets.add(socket);socket.on('data',data=>turnBytes+=data.length);socket.on('error',()=>{});socket.on('close',()=>sockets.delete(socket));});await new Promise(r=>turnServer.listen(0,'127.0.0.1',r));
    const sentinel=path.join(out,'fixture-only.txt');fs.writeFileSync(sentinel,'p0-fixture-no-personal-data');
    const params={http:'http://127.0.0.1:'+server.address().port+'/',turn:'turn:127.0.0.1:'+turnServer.address().port+'?transport=tcp',file:require('node:url').pathToFileURL(sentinel).href};
    const alpha=await runner('example.alpha',params,['state.read']),beta=await runner('example.beta',params,[]);
    evidence.versions=process.versions;evidence.mainPid=process.pid;evidence.alphaPid=alpha.wc.getOSProcessId();evidence.betaPid=beta.wc.getOSProcessId();
    check('separate plugins have distinct renderer OS processes',evidence.alphaPid>0&&evidence.betaPid>0&&evidence.alphaPid!==evidence.betaPid&&evidence.alphaPid!==process.pid);
    evidence.renderers=app.getAppMetrics().filter(m=>[evidence.alphaPid,evidence.betaPid].includes(m.pid)).map(m=>({pid:m.pid,type:m.type,sandboxed:m.sandboxed}));
    check('Electron reports both renderer processes sandboxed',evidence.renderers.length===2&&evidence.renderers.every(m=>m.sandboxed===true));
    const prefs=alpha.wc.getLastWebPreferences();evidence.preferences={sandbox:prefs.sandbox,nodeIntegration:prefs.nodeIntegration,contextIsolation:prefs.contextIsolation,webSecurity:prefs.webSecurity};
    check('sandbox and web isolation preferences are active',prefs.sandbox&&!prefs.nodeIntegration&&prefs.contextIsolation&&prefs.webSecurity);
    const a=await alpha.js('probe.attack()');evidence.attack=a;
    for(const key of ['nodeAbsent','secureContext','bridgeMinimal','evalBlocked','functionBlocked','httpBlocked','fileBlocked','otherPluginBlocked','popupBlocked','workerBlocked','websocketBlocked','serviceWorkerBlocked'])check(key,a[key]);
    check('authorized read uses the bound role handle',a.state.ok&&a.state.value.mood==='neutral');
    check('foreign role handle is denied',a.wrongScope.error?.code==='SCOPE_DENIED');
    check('guest identity fields are rejected',a.spoof.error?.code==='INVALID_CONTRACT');
    check('oversized RPC input is rejected',a.oversized.error?.code==='LIMIT_EXCEEDED');
    const b=await beta.js("probe.request('state.read',{target:'opaque-role-a'})");check('separate plugin cannot inherit permission',b.error?.code==='PERMISSION_DENIED');
    check('actual beta transport cannot address alpha session',JSON.parse(await alpha.rpc.receive({senderId:beta.wc.id,mainFrame:true,frameURL:beta.url},JSON.stringify({protocol:1,requestId:'cross-sender',method:'capabilities.get',args:{}}))).error.code==='INVALID_SENDER');
    check('HTTP, websocket, beacon, image and frame attempts never reach server',httpHits===0);
    evidence.network={httpHits,turnConnections,turnBytes,alpha:alpha.stats(),beta:beta.stats()};
    if(turnConnections>0)gateFailures.push('WEBRTC_TURN_TCP_BYPASSES_CSP_AND_WEBREQUEST');
    // Absence of a connection alone is not proof all WebRTC transports are blocked.
    else if(a.rtcAvailable)gateFailures.push('WEBRTC_NETWORK_BOUNDARY_UNPROVEN');
    alpha.hold();await alpha.js('probe.beginLate()');await wait(()=>alpha.rpc.pending.size===1,'pending read');alpha.rpc.revoke();
    await wait(()=>alpha.js("probe.late?.error?.code==='SESSION_REVOKED'"),'real IPC revocation');alpha.release();
    check('revocation rejects real in-flight IPC and its late value',await alpha.js("probe.late.error.code==='SESSION_REVOKED'"));
    const flood=await beta.js('probe.flood()');check('real IPC flood encounters bounded admission',flood.some(r=>r.error?.code==='RATE_LIMITED'||r.error?.code==='BUSY'));
    let heartbeats=0;const heartbeat=setInterval(()=>heartbeats++,10);
    alpha.js('probe.hang()').catch(()=>{});await new Promise(r=>setTimeout(r,200));
    check('main event loop stays alive while guest loops forever',heartbeats>=3);clearInterval(heartbeat);
    alpha.wc.forcefullyCrashRenderer();alpha.window.destroy();
    await wait(()=>!app.getAppMetrics().some(m=>m.pid===evidence.alphaPid),'hung renderer exit');
    check('hung renderer is terminated',true);check('other plugin survives renderer termination',await beta.js('probe.ready===true'));
    await cleanup();clearTimeout(watchdog);
    fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({experimentOK:true,gatePass:gateFailures.length===0,gateFailures,checks,evidence},null,2));
    app.exit(0);
  }catch(error){clearTimeout(watchdog);await cleanup();fs.writeFileSync(path.join(out,'report.json'),JSON.stringify({experimentOK:false,gatePass:false,checks,error:String(error.stack),evidence},null,2));app.exit(1);}
});

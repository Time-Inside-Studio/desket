// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
module.exports=async({main,check})=>{
 const result=await main.js(`(()=>{const req=process.mainModule.require.bind(process.mainModule),path=req('node:path'),e=req('electron'),EventEmitter=req('node:events'),services=req(path.join(e.app.getAppPath(),'dist/runtime/platform/runtime-services.cjs')),old=e.webContents.fromId,windows=new Map(),ipc=new EventEmitter();ipc.handle=()=>{};ipc.removeHandler=()=>{};e.webContents.fromId=id=>windows.get(id);
 try{const service=services.createRuntimeServices({ipcMain:ipc,globalShortcut:{register:()=>true,unregister:()=>{}}}),a=service.register('a'),b=service.register('b');function window(id){const win=new EventEmitter(),wc=new EventEmitter();wc.id=id;wc.muted=false;wc.isDestroyed=()=>false;wc.isAudioMuted=()=>wc.muted;wc.setAudioMuted=v=>{if(wc.fail){wc.fail=false;throw Error('synthetic mute failure');}wc.muted=v;};win.webContents=wc;windows.set(id,wc);return win;}
 const wa=window(10001),wb=window(10002);a.window(wa);b.window(wb);wa.webContents.muted=true;wb.webContents.fail=true;let rejected=false;try{service.reserveAudio('a');}catch{rejected=true;}const acquisition=rejected&&wa.webContents.muted&&!service.inspect().worldAudioOwner;
 const release=service.reserveAudio('a');release();const retry=wa.webContents.muted&&!wb.webContents.muted&&!service.inspect().worldAudioOwner;service.reserveAudio('a');wa.webContents.fail=true;let releaseFailed=false,budgetReleased=false;try{services.releaseRoleResources(a,{release:id=>{budgetReleased=id==='a';}},'a');}catch{releaseFailed=true;}const cleanup=releaseFailed&&!service.inspect().worldAudioOwner&&service.inspect().roles===1&&!wb.webContents.muted;const next=service.reserveAudio('b');next();b.release();return {acquisition,retry,cleanup,budgetReleased};}finally{e.webContents.fromId=old;}})()`);
 check('audio acquisition failure rolls back window state and lease',result.acquisition);
 check('audio lease can be acquired and released after failure',result.retry);
 check('audio release failure still cleans other windows and role',result.cleanup);
 check('audio release failure still releases request budget',result.budgetReleased);
};

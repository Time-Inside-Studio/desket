// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {dialog,powerMonitor}=require('desket-host');
const fs=require('node:fs'),path=require('node:path');
const {Directory}=require('./directory.cjs'),{Store}=require('./store.cjs'),{Service}=require('./service.cjs'),{Memory}=require('./memory.cjs');
const {createStage}=require('../scenario-stage/window.cjs');
const Backdrops=require('../scenario-backdrops.cjs');
const scenarioBackdrops=Backdrops.list([]);
const VERSION='20261115-multi-chat.r1';
function attach(deps){
 const {app,host,root,settings}=deps;if(!host?.controller)throw Error('多人聊天缺少实例控制器');
 let changeTimer,pending=null,surfaceVisible=false,shellSignature='';
 const controller=host.controller,store=new Store(root),directory=new Directory({...deps,controller,snapshotMs:700}),memory=new Memory({...deps,controller,store});
 const changed=()=>{if(changeTimer)return;changeTimer=setTimeout(()=>{changeTimer=null;stage.sync();const window=host.window();if(window&&!window.isDestroyed())window.webContents.send('platform:chat-changed');const signature=JSON.stringify(status());if(shellSignature!==signature){shellSignature=signature;host.changed();}},50);changeTimer.unref();};
 const visible=()=>{const window=host.window();return surfaceVisible&&window&&!window.isDestroyed()&&window.isVisible()&&!window.isMinimized();};
 const service=new Service({...deps,controller,store,directory,memory,idle:()=>powerMonitor.getSystemIdleTime(),changed,
  presentWindow:(line,signal)=>new Promise((resolve,reject)=>{
   const sessionId=service.active?.id,staged=stage.owns(sessionId);
   if(staged?!stage.visible(sessionId):!visible())return reject(Error(staged?'演出舞台已关闭':'文字聊天面板已关闭'));if(pending)return reject(Error('上一句尚未完成展示'));
   const abort=()=>{if(pending?.id===line.id)pending=null;signal.removeEventListener('abort',abort);reject(Error('文字发言已取消'));};
   signal.addEventListener('abort',abort,{once:true});pending={id:line.id,done:()=>{signal.removeEventListener('abort',abort);pending=null;resolve();}};
   if(signal.aborted)abort();else changed();
  })});
 const acknowledge=id=>{if(id&&pending?.id===id)pending.done();return {ok:true};};
 const nativeText=(selector,values)=>host.nativeUi?host.nativeUi(selector,values):require('../platform/native-dialog-i18n.cjs').text('zh-CN',selector,values);
 const stage=createStage({service,library:deps.library,directory,onAck:acknowledge,canStart:()=>visible()&&controller.view().canManage,text:nativeText});
 const languageChanged=()=>stage.setLanguage();app.on('desket:language-changed',languageChanged);
 const status=()=>({autonomous:store.data.settings.autonomous,active:!!service.active,sessionId:service.active?.id||null,message:service.status().message});
 const stopText=()=>{surfaceVisible=false;if(service.active?.row.surface==='window'&&!stage.owns(service.active.id))service.stop('已离开文字聊天');};
 const view=({records=false,recordId=null,roster=false}={})=>{
  const current=service.active,rows=store.data.sessions,latest=rows.at(-1)||null,record=records?(rows.find(row=>row.id===recordId)||latest):null;
  const receipts=record?Object.values(store.data.receipts).filter(receipt=>receipt.sessionId===record.id):[];
  const displayCache=new Map(),present=participants=>require('../character-presentation.cjs').projectParticipants(participants,deps.library,displayCache);
  return {scenarioCatalog:stage.catalogAvailable,active:current?{...current.row,participants:present(service.cast(current)),allParticipants:present(current.row.participants),backdrop:current.backdrop,stage:current.stage,stageWindow:stage.owns(current.id),turn:current.turn||0,live:current.live,queued:current.queue.length,retry:current.failure?{message:current.failure.message,count:current.failure.order.length}:null}:null,latest:current?null:latest&&{id:latest.id,topic:latest.topic,lines:latest.lines,participants:present(latest.participants),reason:latest.reason},
   settings:{autonomous:store.data.settings.autonomous,intervalMinutes:store.data.settings.intervalMinutes,excluded:store.data.settings.excluded,selected:store.data.settings.selected.window},autonomy:service.status(),
   records:records?rows.map(({id,surface,status,topic,participants})=>({id,surface,status,topic,names:participants.map(person=>person.name),participants:present(participants)})).reverse():[],
   record:record&&{...record,participants:present(record.participants),profileMismatch:record.participants.some(person=>settings.profiles.findPrimary(person.characterId)?.profile.profileId!==person.profileId)},receipts,
   windowRoles:roster?directory.rows('window',current?.id,{avatars:false}):[],backdrops:roster?scenarioBackdrops:[],desktopRoles:directory.rows('desktop',current?.id,{avatars:false}),summary:service.summaryTask?.id||null,confirming:!!service.confirming,unsaved:service.unsaved.size,fault:store.fatal||service.error};
 };
 const mustIdle=()=>{if(service.active||service.summaryTask||service.confirming||service.unsaved.size)throw Error('请先结束操作并保存内存记录');};
 async function command(command,input={},ticket){
  ticket?.check();
  if(command==='visibility'){if(input.visible!==true)throw Error('无效的聊天可见性');surfaceVisible=true;return {ok:true};}
  if(command==='view')return view(input);
  if(command==='scenario-stage-focus')return stage.focus();
  if(command==='scenario-catalog')return stage.openPicker(ticket);
  if(command==='scenario-backdrop')return {image:Backdrops.image(input.id,[])};
  if(command==='scenario-voice'){
   const session=service.active,line=session?.live;
   if(!visible()||!session?.backdrop||stage.owns(session.id)||!line?.speech||line.id!==input.id)return null;
   const role=session.row.participants.find(person=>person.characterId===line.speaker);
   return role?directory.voice(role):null;
  }
  if(command==='ack')return visible()&&!stage.owns(service.active?.id)?acknowledge(input.id):{ok:true};
  if(command==='start'){
   if(!['window','desktop'].includes(input.surface)||!visible())throw Error('请先打开一起聊天');
   if(input.autonomous!==undefined)throw Error('自主场次只能由平台调度发起');
   service.noteInput();
   const result=await service.start({surface:input.surface,ids:input.surface==='desktop'?input.instanceIds:input.ids,byInstance:input.surface==='desktop',topic:input.topic,backdropId:input.backdropId});
   if(input.backdropId===Backdrops.DEFAULT){
    const session=service.active;
    if(session?.id!==result.sessionId)throw Error('情景聊天已经结束');
    try{await stage.open(session,ticket);}catch(error){if(service.active===session)service.stop(error.message);throw error;}
   }
   return result;
  }
  if(stage.owns(service.active?.id)&&['scenario-turn','scenario-nudge','scenario-pause','retry-round'].includes(command))throw Error('请在演出舞台中继续聊天');
  if(command==='scenario-turn'||command==='scenario-nudge'){if(!visible())throw Error('请先打开一起聊天');return service.scenarioTurn(input,command==='scenario-nudge');}
  if(command==='scenario-pause')return service.stopScenarioTurn(input.followOnly===true);
  if(command==='retry-round'){if(!visible())throw Error('请先打开一起聊天');return service.retryRound();}
  if(command!=='preferences')service.noteInput();
  if(command==='stop')return service.stop();if(command==='insert'){if(service.active?.backdrop)throw Error('请在情景聊天中发送');return service.insert(input.text);}
  if(command==='settings')return service.settingsChange(input);
  if(command==='preferences')return service.settingsChange({selected:{...store.data.settings.selected,window:input.windowSelection}});
  if(command==='summary')return service.summary(input.id);
  if(command==='cancel-summary'){service.summaryTask?.controller.abort();return {ok:true};}
  if(command==='confirm')return service.confirm(input);
  if(command==='retry-save')return service.retrySave();
  if(command==='rebind'){
   if(service.active||service.summaryTask||service.confirming)throw Error('请先结束当前操作');if(input.confirmed!==true)throw Error('请先确认目标档案');const row=store.session(input.id),rows=directory.rows('window');
   if(!row.participants.some(p=>settings.profiles.findPrimary(p.characterId)?.profile.profileId!==p.profileId))throw Error('本场档案身份已经匹配');
   const next=row.participants.map(p=>{const current=rows.find(r=>r.characterId===p.characterId);if(!current)throw Error(p.name+'尚未安装，请先导入对应角色包');return {...p,profileId:settings.profiles.ensurePrimary(p.characterId).profile.profileId,version:current.version,instanceId:null,generation:null};});
   store.change(v=>{const target=v.sessions.find(r=>r.id===row.id);target.previousParticipants=target.participants;target.previousReceipts=Object.values(v.receipts).filter(r=>r.sessionId===row.id);target.participants=next;target.candidates=target.candidates.map(c=>({...c,id:require('node:crypto').randomUUID()}));for(const [key,receipt]of Object.entries(v.receipts))if(receipt.sessionId===row.id)delete v.receipts[key];});changed();return {ok:true};
  }
  if(['delete','clear','restore'].includes(command))mustIdle();
  if(command==='delete'||command==='clear'){store.remove(command==='delete'?input.id:null);changed();return {ok:true};}
  if(command==='backup'){const chosen=await dialog.showSaveDialog(host.window(),{title:nativeText(($)=>$['native-export-group-chat-backup-title']),defaultPath:'共同聊天.pet-multi-chat-backup'});ticket?.check();if(chosen.canceled)return {cancelled:true};const target=external(chosen.filePath);fs.writeFileSync(target,JSON.stringify(store.backup(),null,2));return {ok:true};}
  if(command==='restore'){const chosen=await dialog.showOpenDialog(host.window(),{title:nativeText(($)=>$['native-restore-group-chat-backup-title']),properties:['openFile'],filters:[{name:nativeText(($)=>$['native-group-chat-backup']),extensions:['pet-multi-chat-backup']}]});ticket?.check();if(chosen.canceled)return {cancelled:true};mustIdle();const file=external(chosen.filePaths[0]);if(fs.statSync(file).size>8*1024*1024+1024)throw Error('备份过大');const next=store.inspect(fs.readFileSync(file,'utf8'));store.restore(next);service.started=service.now();service.error='';changed();return {ok:true};}
  throw Error('未知操作');
 }
 function external(file){const target=path.resolve(file),relative=path.relative(root,target);if(!relative.startsWith('..')&&!path.isAbsolute(relative))throw Error('请选择平台资料目录之外的位置');require('../collection-worldbook.cjs').safe(target);return target;}
 const pulse=setInterval(()=>{try{service.pulse();const signature=JSON.stringify([...directory.rows('desktop',service.active?.id,{avatars:false}),...directory.rows('window',service.active?.id,{avatars:false})]);if(signature!==lastRoster){lastRoster=signature;changed();}}catch(e){service.error=e.message;changed();}},250);pulse.unref();let lastRoster='';
 const pause=()=>service.pause(),resume=()=>service.resume();powerMonitor.on('lock-screen',pause);powerMonitor.on('suspend',pause);powerMonitor.on('unlock-screen',resume);powerMonitor.on('resume',resume);
 
 app.once('will-quit',()=>{app.removeListener('desket:language-changed',languageChanged);service.close();stage.close();clearInterval(pulse);clearTimeout(changeTimer);powerMonitor.removeListener('lock-screen',pause);powerMonitor.removeListener('suspend',pause);powerMonitor.removeListener('unlock-screen',resume);powerMonitor.removeListener('resume',resume);});
 const api={service,store,directory,memory,view,command,stopText,pause,resume,status,cancelSummary:()=>service.summaryTask?.controller.abort()};
 host.setMultiChat(api);
 return api;
}
module.exports={attach,VERSION};

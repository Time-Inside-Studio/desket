// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const {dialog,powerMonitor}=require('desket-host');
const fs=require('node:fs'),path=require('node:path');
const {Directory}=require('./directory.cjs'),{Store}=require('./store.cjs'),{Service}=require('./service.cjs'),{Memory}=require('./memory.cjs');
const {createStage}=require('../scenario-stage/window.cjs');
const Backdrops=require('../scenario-backdrops.cjs');
const VERSION='20261115-multi-chat.r1';
function attach(deps){
 const {app,host,root,settings}=deps;if(!host?.controller)throw Error('多人聊天缺少实例控制器');
 let changeTimer,pending=null,surfaceVisible=false,inboxSession=null,shellSignature='';
 const controller=host.controller,store=new Store(root),directory=new Directory({...deps,controller,snapshotMs:700}),memory=new Memory({...deps,controller,store});
 const groupFor=characterId=>deps.content.groupFor(characterId);
 const collectionScenes=groupId=>deps.library.collectionScenes?.(groupId)||[];
 const rosterForScenes=sessionId=>directory.rows('window',sessionId,{avatars:false}).map(role=>({...role,collectionId:groupFor(role.characterId)}));
 const catalogForGroups=groups=>Backdrops.createCatalog([...new Set(groups)].flatMap(collectionScenes));
 const changed=()=>{if(changeTimer)return;changeTimer=setTimeout(()=>{changeTimer=null;stage.sync();const window=host.window();if(window&&!window.isDestroyed())window.webContents.send('platform:chat-changed');host.inboxWindow?.()?.webContents.send('inbox:changed');const signature=JSON.stringify(status());if(shellSignature!==signature){shellSignature=signature;host.changed();}},50);changeTimer.unref();};
 const inboxActive=()=>!!inboxSession&&inboxSession===service.active?.id;
 const visible=(source=null)=>{
  const inbox=source||(inboxActive()&&host.inboxWindow?.());
  const window=inbox||host.window();
  return !!window&&(!!inbox||surfaceVisible)&&!window.isDestroyed()&&window.isVisible()&&(!!inbox||!window.isMinimized());
 };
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
 const stage=createStage({service,library:deps.library,directory,onAck:acknowledge,root,appearance:host.appearance,hidden:host.chatsHidden});
 const status=()=>({autonomous:store.data.settings.autonomous,active:!!service.active,sessionId:service.active?.id||null,message:service.status().message});
 const stopInbox=()=>{if(inboxActive())service.stop('已离开文字聊天');inboxSession=null;};
 const stopText=()=>{surfaceVisible=false;if(!inboxActive()&&service.active?.row.surface==='window'&&!stage.owns(service.active.id))service.stop('已离开文字聊天');};
 const view=({records=false,recordId=null,roster=false}={})=>{
  const current=service.active,rows=store.data.sessions,latest=rows.at(-1)||null,record=records?(rows.find(row=>row.id===recordId)||latest):null;
  const receipts=record?Object.values(store.data.receipts).filter(receipt=>receipt.sessionId===record.id):[];
  const displayCache=new Map(),present=participants=>require('../character-presentation.cjs').projectParticipants(participants,deps.library,displayCache);
  const windowRoles=roster?rosterForScenes(current?.id):[];
  const backdrops=roster?catalogForGroups(windowRoles.map(role=>role.collectionId)).list():[];
  return {active:current?{...current.row,participants:present(service.cast(current)),allParticipants:present(current.row.participants),backdrop:current.backdrop&&Backdrops.publicEntry(current.backdrop),stage:current.stage,typing:current.typing,stageWindow:stage.owns(current.id),turn:current.turn||0,live:current.live,queued:current.queue.length,retry:current.failure?{message:current.failure.message,count:current.failure.order.length}:null}:null,latest:current?null:latest&&{id:latest.id,surface:latest.surface,autonomous:latest.autonomous,collectionScene:latest.collectionScene,scenarioTravel:latest.scenarioTravel,topic:latest.topic,lines:latest.lines,participants:present(latest.participants),reason:latest.reason},
   showChatDebugInfo:records && require('../platform/general-settings.cjs').read(settings).showChatDebugInfo,
   settings:{autonomous:store.data.settings.autonomous,intervalMinutes:store.data.settings.intervalMinutes,excluded:store.data.settings.excluded,selected:store.data.settings.selected.window},autonomy:service.status(),
   records:records?rows.map(({id,surface,status,topic,participants})=>({id,surface,status,topic,names:participants.map(person=>person.name),participants:present(participants)})).reverse():[],
   record:record&&{...record,participants:present(record.participants),profileMismatch:record.participants.some(person=>settings.profiles.findPrimary(person.characterId)?.profile.profileId!==person.profileId)},receipts,
   windowRoles,backdrops,desktopRoles:directory.rows('desktop',current?.id,{avatars:false}),summary:service.summaryTask?.id||null,confirming:!!service.confirming,unsaved:service.unsaved.size,fault:store.fatal||service.error};
 };
 const mustIdle=()=>{if(service.active||service.summaryTask||service.confirming||service.unsaved.size)throw Error('请先结束操作并保存内存记录');};
 async function command(command,input={},ticket,source=null){
  ticket?.check();
  if(command==='visibility'){if(input.visible!==true)throw Error('无效的聊天可见性');surfaceVisible=true;return {ok:true};}
  if(command==='view')return view(input);
  if(host.chatsHidden?.() && (command==='scenario-stage-focus'||(command==='start' && (source || input.backdropId!==undefined))))return {error:nativeText($=>$['native-chats-hidden'])};
  if(command==='scenario-stage-focus')return stage.focus();
  if(command==='scenario-backdrop'){
   const catalog=catalogForGroups(rosterForScenes().map(role=>role.collectionId));
   return {image:catalog.image(input.id)};
  }
  if(command==='ack')return !!source===inboxActive()&&visible()&&!stage.owns(service.active?.id)?acknowledge(input.id):{ok:true};
  if(command==='start'){
   if(!['window','desktop'].includes(input.surface)||!visible(source))throw Error('请先打开一起聊天');
   if(input.autonomous!==undefined)throw Error('自主场次只能由平台调度发起');
   service.noteInput();
   const ids=input.surface==='desktop'?input.instanceIds:input.ids;
   const groups=input.surface==='window'&&typeof input.backdropId==='string'&&input.backdropId.includes(':')&&Array.isArray(ids)?ids.map(groupFor):[];
   const sharedGroup=groups.length&&groups.every(group=>group===groups[0])?groups[0]:null;
   const backdropCatalog=catalogForGroups(sharedGroup?[sharedGroup]:[]);
   const result=await service.start({surface:input.surface,ids,byInstance:input.surface==='desktop',topic:input.topic,backdropId:input.backdropId,backdropCatalog});
   inboxSession=source?result.sessionId:null;
   if(host.chatsHidden?.() && (source || input.backdropId!==undefined)) {
    if(service.active?.id===result.sessionId)service.stop('已离开文字聊天');
    throw Error(nativeText($=>$['native-chats-hidden']));
   }
   if(input.backdropId!==undefined){
    const session=service.active;
    if(session?.id!==result.sessionId)throw Error('情景聊天已经结束');
    try{await stage.open(session,ticket);}catch(error){if(service.active===session)service.stop(error.message);throw error;}
   }
   return result;
  }
  if(stage.owns(service.active?.id)&&command==='retry-round')throw Error('请在演出舞台中继续聊天');
  if(command==='retry-round'){if(!visible())throw Error('请先打开一起聊天');return service.retryRound();}
  if(command!=='preferences')service.noteInput();
  if(command==='rename'){
   mustIdle();const row=store.session(input.id);
   if(row.surface!=='window'||row.collectionScene||row.scenarioTravel||row.autonomous||typeof input.topic!=='string'||!input.topic.trim()||input.topic.length>500)throw Error('请检查群名和群聊类型');
   store.record({...row,topic:input.topic.trim(),renamedAt:Date.now()});changed();return {ok:true};
  }
  if((command==='insert'||command==='resume')&&input.id){
   if(!visible(source))throw Error('请打开群聊');
   const result=service.sendGroup(input.id,input.text,command==='resume');inboxSession=source?result.sessionId:null;return result;
  }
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

 app.once('will-quit',()=>{service.close();stage.close();clearInterval(pulse);clearTimeout(changeTimer);powerMonitor.removeListener('lock-screen',pause);powerMonitor.removeListener('suspend',pause);powerMonitor.removeListener('unlock-screen',resume);powerMonitor.removeListener('resume',resume);});
 function hideChats(){
  if(stage.owns(service.active?.id))stage.pauseForHide();
  else if(inboxActive())stopInbox();
 }
 const api={service,store,directory,memory,view,command,inboxActive,stageWindow:stage.window,hideChats,stopText,stopInbox,pause,resume,status,cancelSummary:()=>service.summaryTask?.controller.abort()};
 host.setMultiChat(api);
 return api;
}
module.exports={attach,VERSION};

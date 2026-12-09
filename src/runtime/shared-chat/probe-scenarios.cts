'use strict';
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function until(fn,label,timeout=60000){const deadline=Date.now()+timeout;while(Date.now()<deadline){if(await fn())return;await sleep(100);}throw Error('等待超时：'+label);}
async function run(h){
 const {app,service,window,controller,store,settings,root,directory}=h,output=path.dirname(root),checks=[],calls=[];let server,pressureTimer,slow=false,modelFail=false,longNext=false,genericCalls=0;
 const check=(name,condition)=>{assert.ok(condition,name);checks.push(name);console.log('PASS '+name);};
 const js=source=>window.webContents.executeJavaScript(source,true),click=selector=>js(`void document.querySelector(${JSON.stringify(selector)}).click()`),chat=(name,input={})=>js(`window.platform.chat(${JSON.stringify(name)},${JSON.stringify(input)}).then(result=>{if(result?.error)throw Error(result.error);return result;})`);
 try{
  if(process.argv.includes('--verify-live-resume')){
   check('new process reads previous shared records',store.data.sessions.length>=4&&store.data.sessions.every(r=>r.status!=='active'));
   check('new process never launches historical pets',controller.view().instances.length===0);
   check('new process honours a full autonomy interval',!service.active&&service.status().code==='interval');
   check('legacy preferences are preserved in the original store',store.data.settings.sidebarCollapsed&&store.data.settings.sidebarFontSize===20);
   await click('#chat-records summary');await until(()=>js("document.querySelector('#chat-history')?.options.length>=4"),'previous records in the new page');
   check('restart renderer has no errors',!h.errors.length);fs.writeFileSync(path.join(output,'resume-report.json'),JSON.stringify({pass:true,checks,errors:h.errors},null,2));return;
  }
  server=http.createServer(async(req,res)=>{let raw='';for await(const c of req)raw+=c;const body=JSON.parse(raw);calls.push(body);const generic=body.messages.some(m=>m.content.includes('按性格、已核关系与当前事件生成'));if(modelFail||generic&&process.argv.includes('--generic-reverse-probe')){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'loopback test failure'}}));return;}const summary=body.messages.some(m=>m.content.includes('可供用户审核')),presentation=body.model==='local-expression';const silent=generic&&process.argv.includes('--generic-silent-probe')&&++genericCalls===2;const longReply=!summary&&!presentation&&longNext;if(longReply)longNext=false;
   if(body.messages[0].content.startsWith('只为本轮表情排演')){
    const input=JSON.parse(body.messages.at(-1).content);
    const beats=input.beats.map(({id,speaker,text})=>{
     const cast=input.actors.find(actor=>actor.id===speaker),lead=cast.emotions.find(emotion=>['concern','puzzled','amused'].includes(emotion))||'neutral';
     const listener=input.actors.find(actor=>actor.id!==speaker&&actor.emotions.some(emotion=>['puzzled','amused','concern'].includes(emotion)));
     return {id,speaker,segments:[{start:0,end:text.length,emotion:lead}],listeners:listener?[{actor:listener.id,start:0,emotion:listener.emotions.find(emotion=>['puzzled','amused','concern'].includes(emotion))}]:[]};
    });
    res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify({beats})}}]}));return;
   }
   const single=body.messages.some(message=>message.content.includes('当前情景地点：'));
   const input=body.messages[0].content.includes('为这场日常聊天写一轮互动')?JSON.parse(body.messages.at(-1).content):null;
   const shortStageReply=process.argv.includes('--scenario-stage-probe')&&input?.completedConversation.at(-1)?.text.endsWith(' 短句验收');
   const wardrobe=process.argv.includes('--scenario-joint-probe')&&presentation&&body.messages[0].content.includes('只返回心情JSON')?JSON.parse(body.messages.at(-1).content).appearanceContext?.explicitWardrobeRequest:null;
   const value=summary?{items:['这次共同互动中，大家谈到一起休息。']}:wardrobe?{expressions:['neutral'],intent:'accept',interest:'topic',engagement:'normal',appearance:null}:presentation?{expression:'amused'}:single?{segments:[{text:'嗯，我在。',emotion:'neutral'}]}:generic?{text:silent?'':'慢一点，别撞到了。',silent,meaning:'小心避让。'}:{text:shortStageReply?'嗯。':longReply?'字'.repeat(100):'一起歇一会儿，慢慢聊。',action:'nod',expression:'neutral'};
   const actionTrial=input?.completedConversation.at(-1)?.text==='一起喝茶';
   const turns=input?.speakerOrder.map((speaker,index)=>actionTrial&&index===1?{speaker,action:'给大家倒茶'}:{speaker,text:actionTrial&&index===2?'谢谢你倒茶。':value.text,motion:'nod'});
   const privateReply=process.argv.includes('--scenario-joint-probe')&&!input&&!presentation&&!summary&&!generic;
   const content=turns?.length>1?JSON.stringify({turns}):input?value.text:JSON.stringify(privateReply?{segments:[{text:'好，换好了。',emotion:'neutral'}],appearanceSegment:0}:value);
   const truncate=input&&(input.topic.endsWith('模型失败验收')||input.completedConversation.at(-1)?.text==='截断验收')&&!calls.slice(0,-1).some(call=>call.messages.at(-1).content===body.messages.at(-1).content);
   if(slow)await sleep(2500);res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{finish_reason:truncate?'length':'stop',message:{content:truncate?content.slice(0,-4):content}}]}));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const url='http://127.0.0.1:'+server.address().port+'/v1';
  const initial=directory.rows('window');check('real library supplies at least three installed roles',initial.length>=3);check('preview starts with no pet instances',controller.view().instances.length===0);
  const ids=initial.slice(0,3).map(r=>r.characterId),versions=Object.fromEntries(initial.map(r=>[r.characterId,r.version]));
  service.settingsChange({autonomous:true,intervalMinutes:1});check('unconfigured autonomy stays on and waits for model',service.status().code==='model'&&store.data.settings.autonomous);service.settingsChange({autonomous:false});
  settings.saveConnection({name:'本机验收模型',type:'chat',baseUrl:url},settings.core().revision);const connection=settings.core().data.connections[0].id,models=require('../platform/global-api-settings.cjs').defaults();for(const purpose of ['chat','memory','presentation'])Object.assign(models[purpose],{connectionId:connection,enabled:purpose!=='presentation'||!process.argv.includes('--scenario-stage-probe'),model:purpose==='presentation'?'local-expression':'local-dialogue',timeoutMs:25000});settings.saveApi({revision:settings.core().revision,candidateId:'new',models});
  if(process.argv.includes('--scenario-catalog-probe')){
   await require('./probe-catalog.cjs').run({check,chat,click,js,until,calls,service,store,controller,output});
   if(process.argv.includes('--scenario-joint-probe'))await require('./probe-wardrobe.cjs').run({check,until,controller,directory,calls,output});
   check('platform renderer has no errors',h.errors.length===0);
   fs.writeFileSync(path.join(output,'catalog-report.json'),JSON.stringify({pass:true,packaged:app.isPackaged,checks},null,2));return;
  }
  if(process.argv.includes('--scenario-stage-probe')){
   await require('./probe-stage.cjs').run({check,chat,click,js,until,calls,service,controller,store});
   check('platform renderer has no errors',h.errors.length===0);
   fs.writeFileSync(path.join(output,'stage-report.json'),JSON.stringify({pass:true,packaged:app.isPackaged,checks},null,2));return;
  }
  if(process.argv.includes('--scenario-chat-probe')){
   await require('./probe-backdrops.cjs').run({check,chat,click,js,until,calls,service,settings,controller,versions});
   check('renderer has no errors',h.errors.length===0);
   fs.writeFileSync(path.join(output,'scenario-report.json'),JSON.stringify({pass:true,packaged:app.isPackaged,checks},null,2));return;
  }
  const database=settings.database,{SessionStore}=require('../session-store.cjs'),Companion=require('../companion-store.cjs');
  for(const id of ids){
   const context=settings.context(id,versions[id]);
   try{
    fs.mkdirSync(context.dataRoot,{recursive:true});
    const state=context.state.defaults();
    state.settings.autoSleep=false;state.settings.proactive=false;state.settings.behaviorMode='fixed';
    delete state.history;
    fs.writeFileSync(path.join(context.dataRoot,'state.json'),JSON.stringify(state));
    const profile={...context.profile,name:context.pack.manifest.name};
    const chat=new SessionStore(database,profile);
    if(!chat.readMessages().some(row=>row.id==='private-probe')){
     chat.append(chat.active().id,[{id:'private-probe',role:'user',text:'private-injected-sentinel',time:Date.now()}]);
    }
    const personal=new Companion.Store(path.join(context.dataRoot,'companion.json'),{database,profile});
    personal.change(d=>Companion.putMemory(d,{text:'private-injected-sentinel',sources:['manual'],pinned:true}));
   }finally{context.dispose();}
  }
  await click('input[name="inline-chat-mode"][value="window"]');
  await chat('preferences',{windowSelection:ids});
  await until(()=>js("document.querySelectorAll('#inline-chat input[data-character]:checked').length===3"),'UI installed roster');
  await click('#chat-start');
  await until(()=>js("!!document.querySelector('#inline-chat [data-live-id]')"),'inline live line');
  await js("const input=document.querySelector('#chat-insert');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'今天也要好好休息。');input.dispatchEvent(new Event('input',{bubbles:true}));void 0");
  await until(()=>js("!!document.querySelector('#chat-send:enabled')"),'insert enabled');await click('#chat-send');
  check('unstarted roles chat without creating any pet',controller.view().instances.length===0);
  await until(()=>!service.active,'window 3 person completion',80000);let record=store.data.sessions.at(-1);
  const threeOrders=calls.filter(call=>call.messages[0].content.includes('为这场日常聊天写一轮互动')).map(call=>JSON.parse(call.messages.at(-1).content).speakerOrder);
  check('three requests produce eight replies in their selected orders',threeOrders.length===3&&record.status==='completed'&&record.lines.filter(l=>l.kind==='assistant').map(l=>l.speaker).join(',')===threeOrders.flat().join(',')&&threeOrders.every(order=>new Set(order).size===order.length));
  check('user interjection joins shared context',record.lines.some(l=>l.kind==='user')&&calls.some(c=>c.messages.some(m=>m.content.includes('今天也要好好休息'))));
  check('window presentation model request count is zero',calls.every(c=>c.model!=='local-expression'));
  check('private histories absent from group requests',calls.every(c=>!JSON.stringify(c).includes('private-injected-sentinel')));
  await chat('start',{surface:'window',ids:ids.slice(0,2),topic:'离开页面验收'});
  await until(()=>service.active?.row.lines.some(line=>line.kind==='assistant'),'first text line committed');
  const pageSession=service.active.id;
  await click('[data-page="home"]');await until(()=>!service.active,'leaving runtime stops text mode');
  check('leaving runtime keeps acknowledged lines and cancels text',store.session(pageSession).status==='cancelled'&&store.session(pageSession).lines.length>0);
  await h.host.openMultiChat();await until(()=>js("!document.querySelector('#page-runtime').hidden&&!!document.querySelector('#chat-start:enabled')"),'text mode reopened');
  await chat('start',{surface:'window',ids:ids.slice(0,2),topic:'隐藏窗口验收'});
  await until(()=>!!service.active?.live,'unacknowledged line');const hiddenSession=service.active.id;
  window.hide();await until(()=>!service.active,'window hiding stops text mode');
  check('hiding the platform drops unacknowledged text',store.session(hiddenSession).status==='cancelled'&&store.session(hiddenSession).lines.length===0);
  await h.host.openMultiChat();await until(()=>js("!document.hidden&&!!document.querySelector('#chat-start:enabled')"),'platform restored');
  await chat('summary',{id:record.id});record=store.session(record.id);check('summary alone does not write offline memory',record.candidates.length===1&&record.participants.every(p=>database.listMemories(p.profileId).length===1));
  const confirm={sessionId:record.id,candidateId:record.candidates[0].id,text:'本次大家一起休息，聊得很轻松。',targets:[ids[0],ids[1]]};let result=await service.confirm(confirm);check('offline profile confirmation succeeds without pet windows',result.results.every(r=>r.ok)&&controller.view().instances.length===0);result=await service.confirm(confirm);check('offline repeated confirmation is idempotent',result.results.every(r=>r.ok)&&database.listMemories(settings.profiles.findPrimary(ids[0]).profile.profileId).length===2);
  const image=await window.webContents.capturePage();fs.writeFileSync(path.join(output,'window-chat.png'),image.toPNG());
  const fourthPreview=await h.library.preview(path.join(h.QA,'fixtures','fourth'));await h.library.install(fourthPreview.token);await until(()=>directory.rows('window').length>=4,'fourth role discovered');const four=directory.rows('window').slice(0,4).map(r=>r.characterId);check('imported fourth package appears dynamically',four.length===4);
  await service.start({surface:'window',ids:four,topic:'四人顺序验收'});await until(()=>!service.active,'four person completion',80000);const fourRecord=store.data.sessions.at(-1),fourLines=fourRecord.lines.filter(l=>l.kind==='assistant');check('four installed roles complete two rounds without pets',fourRecord.status==='completed'&&fourLines.length===8&&new Set(fourLines.slice(0,4).map(line=>line.speaker)).size===4&&new Set(fourLines.slice(4).map(line=>line.speaker)).size===4&&controller.view().instances.length===0);
  // Use the formal controller to explicitly launch actual role runtimes.
  for(const id of ids.slice(0,2)){const result=await controller.start({characterId:id,version:versions[id]});if(result.error)throw Error(result.error);}
  if(h.genericProbeHost){
   await until(()=>directory.rows('desktop').length===2&&directory.rows('desktop').every(r=>h.world.read(r.instanceId)),'two world adapters registered');
   const cursor=require('desket-host').screen.getCursorScreenPoint(),roster=directory.rows('desktop'),first=h.world.read(roster[0].instanceId),area=first.area,step=Math.max(300,first.shape.width+80),left=cursor.x<area.x+area.width/2?Math.max(80,area.width-step-first.bounds.width-80):80;
   for(const [i,r] of roster.entries()){const live=h.world.read(r.instanceId);h.world.roles.get(r.instanceId).adapter.apply({...live.bounds,x:area.x+left+i*step,y:area.y+area.height-live.bounds.height},{source:'test'});}
  }
  try{await until(()=>directory.rows('desktop').length===2&&directory.rows('desktop').every(r=>r.eligible),'two running pets registered');}catch(error){
   const rows=[];for(const r of directory.rows('desktop')){const pet=settings.liveRoles.get(r.instanceId)?.sharedChat.windows().pet;let state;try{state=await pet?.webContents.executeJavaScript("window.desket.get().then(s=>({busy:s.busy,composerOpen:s.composerOpen,interactionLocked:s.interactionLocked,touchReplyPending:s.touchReplyPending,sleeping:s.sleeping,lastSpeechSource:s.lastSpeech?.source}))");}catch{}rows.push({id:r.instanceId,reason:r.reason,world:h.world.read(r.instanceId),state});}
   fs.writeFileSync(path.join(output,'desktop-ready-failure.json'),JSON.stringify({rows},null,2));throw error;
  }
  check('desktop roster is exactly the running instances',directory.rows('desktop').length===2&&directory.rows('window').length>=3);
  const running=directory.rows('desktop');controller.hide({instanceId:running[0].instanceId});await until(()=>!directory.rows('desktop')[0].eligible,'hide role');check('hidden role still eligible in window roster',directory.rows('window').find(r=>r.characterId===running[0].characterId).eligible);controller.show({instanceId:running[0].instanceId});await until(()=>directory.rows('desktop').every(r=>r.eligible),'show role');
  // Place through the production world adapters, leaving room for real bubbles.
  let x=80;for(const r of directory.rows('desktop')){const live=h.world.read(r.instanceId),area=live.area;h.world.roles.get(r.instanceId).adapter.apply({x:area.x+x,y:area.y+area.height-live.bounds.height},{source:'test'});x+=Math.max(300,live.shape.width+80);}
  await click('input[name="inline-chat-mode"][value="desktop"]');
  await until(()=>js("document.querySelectorAll('#world-interactions input[aria-label^=邀请]').length===2"),'running role checkboxes');
  await js("for(const box of document.querySelectorAll('#world-interactions input[aria-label^=邀请]')){if(!box.checked)box.click();}void 0");
  await until(()=>js("!!document.querySelector('#chat-start:enabled')"),'shared desktop selection');
  check('same two checked roles enable both greeting and desktop chat',await js("!!document.querySelector('#world-greet:enabled')&&!!document.querySelector('#chat-start:enabled')"));
  await click('#chat-start');await until(()=>service.active?.stage==='presenting','real desktop bubble');
  const snap=h.settings.liveRoles.get(directory.rows('desktop',service.active.id)[0].instanceId).sharedChat.windows();await until(()=>snap.speechWindow?.isVisible(),'speech window visible');
  check('desktop speech delivered through original pet window',!!snap.pet&&snap.speechWindow.isVisible()&&controller.view().instances.length===2);await until(()=>snap.speechWindow.webContents.executeJavaScript("document.body.innerText.includes('一起')"),'bubble text visible');fs.writeFileSync(path.join(output,'desktop-bubble.png'),(await require('../platform/probe-capture.cjs').captureProbe(snap.speechWindow)));
  check('desktop presents local expressions within the dialogue request budget',service.active.live.expressionStatus==='本地表情'&&calls.every(c=>c.model!=='local-expression'));
  const desktopSession=service.active.id;await click('[data-page="home"]');await until(()=>js("document.querySelector('#page-runtime').hidden"),'leave desktop chat page');
  check('desktop chat continues after leaving runtime',service.active?.id===desktopSession);
  await h.host.openMultiChat();await until(()=>js("!document.querySelector('#page-runtime').hidden&&!!document.querySelector('#chat-stop')"),'reopen active desktop chat');
  await click('#chat-stop');await until(()=>!h.world.locks.size,'all controls released');check('stop releases every desktop reservation',!h.world.locks.size&&!h.world.speaker);
  const desktopFailureCalls=calls.length;
  await chat('start',{surface:'desktop',instanceIds:running.map(role=>role.instanceId),topic:'桌面模型失败验收'});
  await until(()=>service.active?.failure&&js("!!document.querySelector('#chat-retry-round:enabled')"),'desktop round paused');
  check('desktop failure releases pets without another model request',!h.world.locks.size&&calls.length===desktopFailureCalls+1);
  await click('#chat-retry-round');
  await until(()=>service.active?.stage==='waiting'&&!service.active.failure&&service.active.row.lines.length===2,'desktop round retried');
  check('desktop retry presents the same pair and releases pets',!h.world.locks.size&&calls.length===desktopFailureCalls+2&&calls.at(-2).messages.at(-1).content===calls.at(-1).messages.at(-1).content);
  await chat('stop');
  if(h.genericProbeHost&&process.argv.includes('--generic-background-fail-probe')){
   const pair=directory.rows('desktop').slice(0,2).map(r=>r.instanceId),a=h.world.read(pair[0]),b=h.world.read(pair[1]),said=[],originals=[];
   for(const id of pair){const adapter=h.world.roles.get(id).adapter,original=adapter.say;originals.push([adapter,original]);adapter.say=function(line){said.push({id,source:line.source});return original.call(this,line);};}
   h.world.roles.get(pair[1]).adapter.apply({...b.bounds,x:a.bounds.x+a.shape.x+a.shape.width-b.shape.x,y:a.bounds.y+a.shape.y-b.shape.y},{source:'test'});
   const key=[...pair].sort().join('|'),contact=()=>h.world.contact({a:pair[0],b:pair[1],axis:'x',sign:1,pressure:12});contact();h.world.contacts.get(key).triggered.add('side-contact');
   const first=h.world.start({instanceIds:pair,kind:'contact',contactKey:key,event:'side-contact'});
   await until(()=>!h.world.sessions.has(first.sessionId),'local fallback completion',40000);
   fs.writeFileSync(path.join(output,'fallback-diagnostic.json'),JSON.stringify({said,history:h.world.history,locks:[...h.world.locks],contacts:[...h.world.contacts.values()].map(c=>({key:c.key,event:c.event}))},null,2));
   check('failed background profiles produce both local contact responses',said.length===2&&said.every(x=>x.source==='world-contact')&&h.world.history.some(x=>x.id===first.sessionId&&x.phase==='completed'&&x.degraded.some(y=>y.includes('本地')))&&!h.world.locks.size);
   h.world.clearContact(key,h.world.contacts.get(key));contact();h.world.contacts.get(key).triggered.add('side-contact');const second=h.world.start({instanceIds:pair,kind:'contact',contactKey:key,event:'side-contact'});
   await until(()=>said.length===3,'local fallback starts before cancellation',10000);h.world.interrupt(pair[0],'用户拖动角色');await sleep(500);
   check('interrupted local fallback does not present the next response',said.length===3&&!h.world.locks.size&&!h.world.speaker);
   for(const [adapter,original]of originals)adapter.say=original;
   check('renderer has no errors',h.errors.length===0);fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({pass:true,checks,errors:h.errors,notes:['Controlled profile failure and positioning; not a real drag.']},null,2));return;
  }
  if(h.genericProbeHost){
   let observer,extraObserver; if(process.argv.includes('--generic-observer-probe')){const started=await controller.start({characterId:ids[2],version:versions[ids[2]]});if(started.error)throw Error(started.error);observer=started.instanceId;await until(()=>{const r=h.world.read(observer);return r?.visible&&!r.busy&&!r.dragging;},'observer runtime ready');}
   if(process.argv.includes('--generic-four-probe')){const item=directory.rows('window').find(r=>r.characterId==='qa.synthetic.fourth');if(!item)throw Error('隔离第四角色未安装');const started=await controller.start({characterId:item.characterId,version:item.version});if(started.error)throw Error(started.error);extraObserver=started.instanceId;await until(()=>{const r=h.world.read(extraObserver);return r?.visible&&!r.busy&&!r.dragging&&r.capabilities?.expressions?.includes('neutral');},'fourth observer runtime ready');}
   const pair=directory.rows('desktop').slice(0,2).map(r=>r.instanceId),a=h.world.read(pair[0]),b=h.world.read(pair[1]);
   if(observer){const o=h.world.read(observer);h.world.roles.get(observer).adapter.apply({...o.bounds,x:a.bounds.x+a.shape.x+a.shape.width+b.shape.width+60-o.shape.x,y:a.bounds.y+a.shape.y-o.shape.y},{source:'test'});}
   if(extraObserver){const o=h.world.read(extraObserver);h.world.roles.get(extraObserver).adapter.apply({...o.bounds,x:a.bounds.x+a.shape.x-o.shape.width-60-o.shape.x,y:a.bounds.y+a.shape.y-o.shape.y},{source:'test'});}
   let key,result;
   if(process.argv.includes('--generic-profile-worker-probe')){
    const participants=pair.map(id=>h.world.read(id)),candidates=observer?[h.world.read(observer)]:[],snapshot=settings.core();
    const expected=require('../platform/generic-interaction/production-context.cjs').profiles({settings,library:h.library,participants:[...participants,...candidates]});
    const samples=[];let last=performance.now();const clock=setInterval(()=>{const next=performance.now();samples.push(next-last);last=next;},20);const started=performance.now();let result;
    try{result=await require('../platform/generic-interaction/profile-worker-client.cjs').resolveProfilesOffThread({root,settings:snapshot,participants,candidates});}finally{clearInterval(clock);}
    check('background profiles match production and keep the main loop active',require('node:util').isDeepStrictEqual(result.profiles,expected)&&samples.length>=2);
    fs.writeFileSync(path.join(output,'generic-profile-worker.json'),JSON.stringify({elapsedMs:performance.now()-started,heartbeatCount:samples.length,maxHeartbeatMs:Math.max(...samples),generation:result.generation,ids:result.selected,notes:['Worker prototype only; not connected to interaction admission.']},null,2));
   }
   if(process.argv.includes('--generic-pressure-probe')){
    const originalStart=h.world.start;h.world.start=function(input){const started=performance.now();try{return originalStart.call(this,input);}finally{if(input.kind==='contact')fs.writeFileSync(path.join(output,'pressure-world-start.json'),JSON.stringify({elapsedMs:performance.now()-started,notes:['Controlled simulated pressure; not a physical drag.']},null,2));}};
    const handler=h.world.contactHandler;const diagnosticHandler=value=>{const started=Date.now(),before={roles:value.instanceIds.map(id=>h.world.read(id)),contact:{...h.world.contacts.get(value.contactKey),triggered:[...(h.world.contacts.get(value.contactKey)?.triggered||[])]},touching:h.world.touching(h.world.contacts.get(value.contactKey))},timings={},originals=[];for(const [obj,names] of [[settings.series,['versions','context','resolve']],[settings,['core']]])for(const name of names){const original=obj[name];originals.push([obj,name,original]);obj[name]=function(...args){const t=performance.now();try{return original.apply(this,args);}finally{const x=timings[name]||={count:0,ms:0};x.count++;x.ms+=performance.now()-t;}};}let task;try{task=handler(value);}finally{for(const [obj,name,original] of originals)obj[name]=original;}const current=h.world.contacts.get(value.contactKey);fs.writeFileSync(path.join(output,'pressure-admission.json'),JSON.stringify({before,timings,elapsedMs:Date.now()-started,after:{sampleAge:current&&h.world.now()-current.lastPush,touching:!!current&&h.world.touching(current),roles:value.instanceIds.map(id=>h.world.read(id))},view:h.genericProbeHost.view(),locks:[...h.world.locks]},null,2));return task;};diagnosticHandler.sustainedPressure=true;h.world.contactHandler=diagnosticHandler;
    h.world.roles.get(pair[0]).adapter.apply({...a.bounds,x:Math.round(b.bounds.x+b.shape.x+b.shape.width/2-a.shape.x-a.shape.width/2),y:Math.round(b.bounds.y+b.shape.y-a.shape.y-a.shape.height)},{source:'test'});
    if(observer){const o=h.world.read(observer);h.world.roles.get(observer).adapter.apply({...o.bounds,x:b.bounds.x+b.shape.x+b.shape.width+60-o.shape.x,y:b.bounds.y+b.shape.y-o.shape.y},{source:'test'});}
    const adapter=h.world.roles.get(pair[0]).adapter,read=adapter.read;adapter.read=()=>({...read(),dragging:true,canSit:true});
    const sample=()=>h.world.contact({a:pair[0],b:pair[1],axis:'y',sign:1,pressure:30});
    sample();for(let i=0;i<5;i++){await sleep(100);sample();}check('short pressure does not start a generic event',!h.genericProbeHost.view().events.some(e=>e.kind==='pressure'));
    await sleep(100);sample();pressureTimer=setInterval(sample,100);pressureTimer.unref?.();await until(()=>h.genericProbeHost.view().events.some(e=>e.kind==='pressure'),'sustained pressure event',5000);
    key=[...pair].sort().join('|');result={sessionId:h.world.locks.get(pair[0])};
   }else if(process.argv.includes('--generic-seat-probe')){
    const head=b.anchors?.head||{x:b.bounds.x+b.shape.x+b.shape.width/2,y:b.bounds.y+b.shape.y},foot=a.anchors?.feet||{x:a.bounds.x+a.shape.x+a.shape.width/2,y:a.bounds.y+a.shape.y+a.shape.height};
    h.world.roles.get(pair[0]).adapter.apply({...a.bounds,x:Math.round(a.bounds.x+head.x-foot.x),y:Math.round(a.bounds.y+head.y-foot.y)},{source:'test'});
    h.world.seats.preview(pair[0]);await sleep(200);if(!await h.world.seats.commit(pair[0]))throw Error('承托探针未能提交');
    const alignment=[];try{await until(()=>{const seat=h.world.seats.view(pair[0]).seat;alignment.push({time:Date.now(),seat,rows:[...pair,...(observer?[observer]:[])].map(id=>h.world.read(id))});if(alignment.length>200)alignment.shift();return seat?.phase==='seated';},'generic seat alignment',15000);}catch(error){fs.writeFileSync(path.join(output,'generic-seat-alignment-failure.json'),JSON.stringify({alignment,worldHistory:h.world.history},null,2));throw error;}
    const seat=h.world.seats.seats.get(pair[0]);key='seat:'+seat.token;result={sessionId:h.world.locks.get(pair[0])};
   }else{
    h.world.roles.get(pair[1]).adapter.apply({...b.bounds,x:a.bounds.x+a.shape.x+a.shape.width-b.shape.x,y:a.bounds.y+a.shape.y-b.shape.y},{source:'test'});
    h.world.contact(process.argv.includes('--generic-reverse-probe')?{a:pair[1],b:pair[0],axis:'x',sign:-1,pressure:12}:{a:pair[0],b:pair[1],axis:'x',sign:1,pressure:12});
    key=[...pair].sort().join('|');h.world.contacts.get(key).triggered.add('side-contact');result=h.world.start({instanceIds:pair,kind:'contact',contactKey:key,event:'side-contact'});
   }
   await until(()=>!!h.world.sessions.get(result.sessionId)?.genericEventId,'generic event admitted',15000);const eventId=h.world.sessions.get(result.sessionId).genericEventId;
   try{await until(()=>h.genericProbeHost.view().history.some(x=>x.event===eventId&&x.type==='expression'),'generic interaction starts',15000);}catch(error){fs.writeFileSync(path.join(output,'generic-start-failure.json'),JSON.stringify({result,view:h.genericProbeHost.view(),worldHistory:h.world.history,roles:[...pair,...(observer?[observer]:[])].map(id=>h.world.read(id)),locks:[...h.world.locks]},null,2));throw error;}
   if(extraObserver){
    const event=h.genericProbeHost.view().events.find(e=>e.ids.includes(pair[0])&&e.ids.includes(pair[1]));check('four role interaction includes both nearby observers',!!event&&event.observers.includes(observer)&&event.observers.includes(extraObserver));
    await until(()=>h.genericProbeHost.view().history.some(x=>x.event===event.id&&x.part==='observer'&&x.silent===true&&x.type==='expression'),'silent observer planned',15000);
    const silent=h.genericProbeHost.view().history.find(x=>x.event===event.id&&x.part==='observer'&&x.silent===true&&x.type==='expression').role,windows=settings.liveRoles.get(silent).sharedChat.windows();
    await until(async()=>!!h.world.locks.get(silent)&&await windows.pet.webContents.executeJavaScript('!!window.__faceState?.dialogueActive'),'silent observer visible expression',10000);
    check('silent observer owns a separate lease and paints without speech',h.world.locks.get(silent)!==h.world.locks.get(pair[0])&&!windows.speechWindow?.isVisible());fs.writeFileSync(path.join(output,'generic-four-silent.png'),await require('../platform/probe-capture.cjs').captureProbe(windows.pet));
   }
   const floats=settings.liveRoles.get(pair[0]).sharedChat.windows();await until(()=>floats.speechWindow?.isVisible(),'generic speech window visible');
   fs.writeFileSync(path.join(output,'generic-interaction-bubble.png'),(await require('../platform/probe-capture.cjs').captureProbe(floats.speechWindow)));
   if(process.argv.includes('--generic-reverse-cancel-probe')){
    const eventId=h.world.sessions.get(result.sessionId)?.genericEventId;assert.ok(eventId);
    h.world.contact({a:pair[1],b:pair[0],axis:'x',sign:-1,pressure:12});h.genericProbeHost.tick();
    await until(()=>!h.world.sessions.has(result.sessionId),'reverse contact cancels session',5000);await sleep(500);
    const history=h.genericProbeHost.view().history.filter(x=>x.event===eventId);
    check('reversing contact cancels old response and releases leases',history.some(x=>x.type==='interrupt')&&!history.some(x=>x.type==='dialogue'&&x.role===pair[1])&&!h.world.locks.size&&!h.world.speaker);
    h.world.clearContact(key,h.world.contacts.get(key));check('renderer has no errors',h.errors.length===0);
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({pass:true,checks,errors:h.errors,notes:['Controlled contact reversal and loopback model; not a physical drag.']},null,2));return;
   }
   if(process.argv.includes('--generic-silent-probe')){
    const silentWindows=settings.liveRoles.get(pair[1]).sharedChat.windows();await until(()=>silentWindows.pet.webContents.executeJavaScript("!!window.__faceState?.dialogueActive&&document.querySelector('#pet').dataset.emotion==='amused'"),'silent expression painted');
    check('silent expression paints on pet without opening its bubble',!silentWindows.speechWindow?.isVisible());fs.writeFileSync(path.join(output,'generic-silent-pet.png'),(await require('../platform/probe-capture.cjs').captureProbe(silentWindows.pet)));
   }
   if(observer){const speaking=extraObserver?[observer,extraObserver].find(id=>h.genericProbeHost.view().events.find(e=>e.ids.includes(pair[0])&&e.ids.includes(pair[1]))?.observers[0]===id):observer,observerWindows=settings.liveRoles.get(speaking).sharedChat.windows();try{await until(()=>!!h.world.locks.get(speaking)&&h.world.locks.get(speaking)!==h.world.locks.get(pair[0])&&observerWindows.speechWindow?.isVisible(),'observer speech window and lease',20000);}catch(error){fs.writeFileSync(path.join(output,'generic-observer-failure.json'),JSON.stringify({view:h.genericProbeHost.view(),worldHistory:h.world.history,roles:[...pair,observer].map(id=>h.world.read(id)),locks:[...h.world.locks]},null,2));throw error;}check('observer speech owns a separate lease',!!h.world.locks.get(speaking)&&h.world.locks.get(speaking)!==h.world.locks.get(pair[0]));fs.writeFileSync(path.join(output,'generic-observer-bubble.png'),await require('../platform/probe-capture.cjs').captureProbe(observerWindows.speechWindow));}
   await until(()=>!h.world.sessions.has(result.sessionId),'generic interaction completes',40000);if(pressureTimer){clearInterval(pressureTimer);pressureTimer=null;}
   const view=h.genericProbeHost.view();fs.writeFileSync(path.join(output,'generic-interaction-diagnostic.json'),JSON.stringify({history:view.history,locks:h.world.locks.size,speaker:!!h.world.speaker,worldHistory:h.world.history.slice(0,3)},null,2));check('generic contact presents both roles and releases leases',view.history.some(x=>x.type==='completed')&&view.history.filter(x=>x.type==='expression').length>=2&&!h.world.locks.size&&!h.world.speaker);
   const reverse=process.argv.includes('--generic-reverse-probe'),eventHistory=view.history.filter(x=>x.event===eventId);
   check('generic contact uses loopback dialogue and expression routes',eventHistory.filter(x=>x.type==='dialogue'&&x.status===(reverse?'fallback':'model')).length===(observer?3:2)&&(extraObserver?eventHistory.filter(x=>x.type==='expression'&&x.status==='model').length>=3:eventHistory.filter(x=>x.type==='expression'&&x.status==='model').length===(observer?3:2)));
   if(reverse)check('reverse contact assigns fallback parts by sampled initiator',view.history.some(x=>x.type==='dialogue'&&x.role===pair[0]&&x.part==='pushed'&&x.status==='fallback')&&view.history.some(x=>x.type==='dialogue'&&x.role===pair[1]&&x.part==='push'&&x.status==='fallback'));
   if(!process.argv.includes('--generic-seat-probe')&&!process.argv.includes('--generic-pressure-probe')){
    const relevant=calls.filter(c=>JSON.stringify(c.messages).includes('不假设骑乘或上下位置'));
    check('side contact context reaches both dialogue and expression models',relevant.some(c=>c.model==='local-dialogue')&&relevant.some(c=>c.model==='local-expression'));
   }
   if(process.argv.includes('--generic-silent-probe'))check('silent participant receives rendered acknowledgement without speech',view.history.some(x=>x.type==='expression'&&x.silent===true)&&view.history.some(x=>x.type==='completed'));
   if(process.argv.includes('--generic-pressure-probe'))check('vertical pressure uses upper and lower roles',view.history.some(x=>x.type==='expression'&&x.role===pair[0]&&x.part==='pressUpper')&&view.history.some(x=>x.type==='expression'&&x.role===pair[1]&&x.part==='pressLower'));
   if(process.argv.includes('--generic-hold-probe')){
    await until(()=>h.genericProbeHost.view().events.some(e=>e.kind==='seat'&&e.phase==='hold'),'stable hold event',30000);
    const hold=h.genericProbeHost.view().events.find(e=>e.kind==='seat'&&e.phase==='hold');
    await until(()=>h.genericProbeHost.view().history.some(x=>x.type==='expression'&&x.event===hold.id&&x.part==='holdUpper')&&floats.speechWindow?.isVisible(),'stable hold upper bubble',20000);
    await until(()=>floats.speechWindow?.isVisible()&&floats.speechWindow.webContents.executeJavaScript('!!window.__speechState?.().complete'),'stable hold upper text complete',10000);
    fs.writeFileSync(path.join(output,'generic-hold-upper-bubble.png'),await require('../platform/probe-capture.cjs').captureProbe(floats.speechWindow));
    await until(()=>h.genericProbeHost.view().history.some(x=>x.type==='completed'&&x.event===hold.id),'stable hold completion',45000);
    const history=h.genericProbeHost.view().history,parts=history.filter(x=>x.type==='expression'&&x.event===hold.id).map(x=>x.part);
    check('stable hold presents upper and lower exactly once',parts.includes('holdUpper')&&parts.includes('holdLower')&&h.genericProbeHost.view().events.filter(e=>e.phase==='hold').length===1&&!h.world.locks.size);
    check('seat remains during stable hold',h.world.seats.view(pair[0]).seat?.phase==='seated');
   }
   if(process.argv.includes('--generic-release-probe')){
    check('seat remains before simulated release',h.world.seats.view(pair[0]).seat?.phase==='seated');
    const fallback=process.argv.includes('--generic-release-fallback-probe'),captures=[],originals=[];
    if(fallback){modelFail=true;for(const [index,id] of pair.entries()){const target=h.world.roles.get(id).adapter,original=target.say;originals.push([target,original]);target.say=async function(line){const pending=original.call(this,line),windows=settings.liveRoles.get(id).sharedChat.windows();await until(()=>windows.speechWindow?.isVisible()&&windows.speechWindow.webContents.executeJavaScript(`document.body.innerText.includes(${JSON.stringify(line.text)})`),'fallback text visible',10000);fs.writeFileSync(path.join(output,'generic-release-fallback-'+index+'.png'),await require('../platform/probe-capture.cjs').captureProbe(windows.speechWindow));captures.push({id,characterId:h.world.read(id).characterId,text:line.text});return pending;};}}
    const adapter=h.world.roles.get(pair[0]).adapter,read=adapter.read;let dragging=true;
    h.world.interrupt(pair[0],'用户拖动角色');adapter.read=()=>({...read(),dragging});
    await sleep(200);check('no release response while simulated drag is active',!h.genericProbeHost.view().events.some(e=>e.kind==='release'));
    dragging=false;await until(()=>h.genericProbeHost.view().events.some(e=>e.kind==='release'),'release event',12000);
    const release=h.genericProbeHost.view().events.find(e=>e.kind==='release');
    await until(()=>h.genericProbeHost.view().history.some(x=>x.type==='completed'&&x.event===release.id),'release completion',45000);
    const history=h.genericProbeHost.view().history.filter(x=>x.event===release.id);
    check('release presents both roles and observer and clears leases',history.some(x=>x.type==='expression'&&x.part==='releaseUpper')&&history.some(x=>x.type==='expression'&&x.part==='releaseLower')&&history.some(x=>x.type==='expression'&&x.part==='observer')&&!h.world.locks.size&&!h.world.speaker&&!h.world.seats.view(pair[0]).seat);
    if(fallback){const expected={
     'example-work.bunji':[['我下来了。','行了，站稳。','亲方，您没事吧？','我下来了，您当心。'],['……总算下来了。','别再乱坐。','亲方，您站稳了吗？','您当心点。']],
     'example-work.tojiro':[['嘿，我下来了！','站稳了，别摔着！','老大，我下来了！','老大，您没事吧？'],['呼，终于下来了！','下次可没这么容易！','老大，您站稳了吧！','老大，慢一点！']],
     'example-work.kumade':[['好了，我下来了。','站稳了就好。'],['好了，站稳了吧。','慢一点，别摔着。']]
    };check('release fallback text appears in each actual speech window',captures.length===2&&captures.every((row,i)=>row.id===pair[i]&&(expected[row.characterId]||[['我下来了。','站稳了。'],['好了，分开了。','站稳就好。']])[i].includes(row.text))&&history.filter(x=>x.type==='dialogue'&&['releaseUpper','releaseLower'].includes(x.part)&&x.status==='fallback').length===2);for(const [target,original] of originals)target.say=original;modelFail=false;}
    fs.writeFileSync(path.join(output,'generic-release-diagnostic.json'),JSON.stringify({history,locks:h.world.locks.size,notes:['Simulated dragging and loopback model; not a real drag.']},null,2));adapter.read=read;
   }
   if(key.startsWith('seat:')&&!process.argv.includes('--generic-release-probe')){check('seat remains after ordered upper and lower reactions',h.world.seats.view(pair[0]).seat?.phase==='seated'&&view.history.some(x=>x.type==='expression'&&x.role===pair[0]&&x.part==='upper')&&view.history.some(x=>x.type==='expression'&&x.role===pair[1]&&x.part==='lower'));for(const [i,id] of pair.entries())fs.writeFileSync(path.join(output,'generic-seat-'+(i?'lower':'upper')+'.png'),await require('../platform/probe-capture.cjs').captureProbe(settings.liveRoles.get(id).sharedChat.windows().pet));h.world.seats.release(h.world.seats.seats.get(pair[0]));}else if(!key.startsWith('seat:'))h.world.clearContact(key,h.world.contacts.get(key));if(observer){check('observer completed and released its lease',view.history.some(x=>x.type==='expression'&&x.role===observer)&&!h.world.locks.has(observer));await controller.stop({instanceId:observer});}if(extraObserver){check('fourth observer completed and released its lease',view.history.some(x=>x.type==='expression'&&x.role===extraObserver)&&!h.world.locks.has(extraObserver));await controller.stop({instanceId:extraObserver});}
   if(observer){check('renderer has no errors',h.errors.length===0);fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({pass:true,checks,errors:h.errors,notes:['Controlled positioning and loopback model; not a real drag or remote model test.']},null,2));return;}
  }
  if(process.argv.includes('--verify-long-speech')){
   longNext=true;await service.start({surface:'desktop',ids:ids.slice(0,2),topic:'长台词回执验收'});await until(()=>service.active?.stage==='presenting','long line starts');const longSession=service.active.id,start=Date.now();
   await until(()=>!service.active||service.active.row.lines.some(l=>l.kind==='assistant'), 'long line completes',50000);
   const line=service.active?.row.lines.find(l=>l.kind==='assistant'),elapsed=Date.now()-start;
   check('long desktop speech survives the former 20 second timeout',!!line&&line.text==='字'.repeat(100)&&elapsed>20000&&service.active.id===longSession);service.stop('长台词验收完成');await until(()=>!h.world.locks.size,'long line reservation released');
   fs.writeFileSync(path.join(output,'long-speech-report.json'),JSON.stringify({pass:true,elapsedMs:elapsed,characters:100,checks,model:'local-loopback-fixture',errors:h.errors},null,2));return;
  }
  // Start and then hide: interrupted generation must not commit a late line.
  slow=true;await service.start({surface:'desktop',ids:ids.slice(0,2),topic:'取消测试'});await until(()=>service.active?.stage==='generating','pending model');const sessionId=service.active.id;controller.hide({instanceId:running[0].instanceId});await until(()=>!service.active,'hide cancels');await sleep(2700);check('late response after hiding is discarded',store.session(sessionId).lines.length===0&&!h.world.locks.size);slow=false;controller.show({instanceId:running[0].instanceId});await until(()=>directory.rows('desktop').every(r=>r.eligible),'visible again');
  // Injected scheduler tests do not call start manually.
  h.setIdle(120);service.settingsChange({autonomous:true,intervalMinutes:1});h.setClock(61000);await until(()=>!!service.active?.row.autonomous,'automatic desktop start');check('autonomy triggers on existing pets without start command',controller.view().instances.length===2&&service.active.row.surface==='desktop');await until(()=>!service.active,'automatic four bubbles complete',80000);const injectedAuto=store.data.sessions.at(-1);check('injected schedule completes four original-pet bubble turns',injectedAuto.status==='completed'&&injectedAuto.autonomous&&injectedAuto.lines.filter(l=>l.kind==='assistant').length===4);h.setClock(122000);await until(()=>!!service.active?.row.autonomous,'second autonomous opportunity');service.settingsChange({autonomous:false});check('disabling autonomy cancels its session',!service.active&&!h.world.locks.size);h.setClock(0);h.setIdle(null);service.eligibleSince.clear();
  await service.start({surface:'window',ids:ids.slice(0,2),topic:'运行角色记忆'});await until(()=>service.active?.row.lines.some(l=>l.kind==='assistant'),'running profile completed line');service.stop('记忆验收');const saved=store.data.sessions.at(-1);
  await service.summary(saved.id);const c=store.session(saved.id).candidates[0];result=await service.confirm({sessionId:saved.id,candidateId:c.id,text:'运行中的角色也确认了这次共同互动。',targets:[ids[0]]});check('running memory uses existing owner',result.results[0].ok);
  const beforeFailure=calls.length;await service.start({surface:'window',ids:ids.slice(0,2),topic:'文字模型失败验收'});await until(()=>service.active?.failure,'model failure');await sleep(500);check('truncated model response pauses the scene without retry or completed line',service.active.row.lines.length===0&&service.active.failure.message==='本轮输出达到上限'&&calls.slice(beforeFailure).filter(call=>call.messages.at(-1).content.includes('文字模型失败验收')).length===1);await chat('stop');
  h.pause();check('lock screen ends all AI work',!service.active&&service.suspended);h.resume();
  const {dialog}=require('desket-host'),saveDialog=dialog.showSaveDialog,openDialog=dialog.showOpenDialog,backupFile=path.join(output,'inline-chat.pet-multi-chat-backup'),recordCount=store.data.sessions.length;
  try{
   dialog.showSaveDialog=async parent=>{assert.equal(parent,window);return {canceled:false,filePath:backupFile};};
   dialog.showOpenDialog=async parent=>{assert.equal(parent,window);return {canceled:false,filePaths:[backupFile]};};
   await chat('backup');await chat('delete',{id:store.data.sessions.at(-1).id});assert.equal(store.data.sessions.length,recordCount-1);
   await chat('settings',{autonomous:true});await chat('restore');
   check('inline backup restores old format records and disables autonomy',store.data.sessions.length===recordCount&&!store.data.settings.autonomous);
  }finally{dialog.showSaveDialog=saveDialog;dialog.showOpenDialog=openDialog;}
  const oldRecord=store.data.sessions.find(r=>r.candidates.length),oldParticipant=oldRecord.participants[0],originalProfile=oldParticipant.profileId;
  store.change(v=>{v.sessions.find(r=>r.id===oldRecord.id).participants[0].profileId=require('node:crypto').randomUUID();});let refused=false;try{await service.confirm({sessionId:oldRecord.id,candidateId:oldRecord.candidates[0].id,text:oldRecord.candidates[0].text,targets:[oldParticipant.characterId]});}catch(e){refused=e.message.includes('档案');}check('cross-install profile mismatch blocks even historical successful receipts',refused);
  await h.command('rebind',{id:oldRecord.id,confirmed:true});const rebound=store.session(oldRecord.id);check('explicit rebind matches current profile without writing memory',rebound.participants[0].profileId===originalProfile&&rebound.previousParticipants[0].profileId!==originalProfile&&rebound.candidates[0].id!==oldRecord.candidates[0].id);
  store.change(data=>{data.settings.sidebarCollapsed=true;data.settings.sidebarFontSize=20;});await chat('preferences',{windowSelection:ids});
  check('inline selection preserves legacy preferences',store.data.settings.sidebarFontSize===20&&store.data.settings.sidebarCollapsed);
  let realIdle=null;
  if(process.argv.includes('--verify-real-idle')){
   service.eligibleSince.clear();service.settingsChange({autonomous:true,intervalMinutes:1});service.noteInput();const begun=Date.now(),before=store.data.sessions.length;window.minimize();console.log('WAIT real 60-second interval and operating-system idle');
   let previousLog=0;await until(()=>{if(Date.now()-previousLog>10000){previousLog=Date.now();console.log('REAL-IDLE '+JSON.stringify({elapsedMs:Date.now()-begun,idle:require('desket-host').powerMonitor.getSystemIdleTime(),status:service.status(),roles:directory.rows('desktop').map(r=>({id:r.characterId,reason:r.reason})),eligible:[...service.eligibleSince].map(([id,r])=>({id,age:service.now()-r.since}))}));}return !!service.active?.row.autonomous;},'real idle automatic start',160000);realIdle={elapsedMs:Date.now()-begun,systemIdleSeconds:require('desket-host').powerMonitor.getSystemIdleTime(),clockInjected:false,idleInjected:false};
   check('actual idle and full real minute trigger desktop autonomy',realIdle.elapsedMs>=60000&&realIdle.systemIdleSeconds>=60&&controller.view().instances.length===2);
   await until(()=>!service.active,'real automatic four turns finish',100000);const automatic=store.data.sessions.at(-1);check('real automatic session completes four original-pet bubbles',store.data.sessions.length===before+1&&automatic.autonomous&&automatic.status==='completed'&&automatic.lines.filter(l=>l.kind==='assistant').length===4);
   window.restore();fs.writeFileSync(path.join(output,'automatic-completed.png'),(await window.webContents.capturePage()).toPNG());
  }
  service.settingsChange({autonomous:false});slow=true;await service.start({surface:'desktop',ids:ids.slice(0,2),topic:'运行代次取消验收'});await until(()=>service.active?.stage==='generating','old instance request');const oldChat=service.active.id,oldRuntime=controller.view().instances.find(r=>r.characterId===ids[0]).instanceId;await controller.stop({instanceId:oldRuntime});const restarted=await controller.start({characterId:ids[0],version:versions[ids[0]]});if(restarted.error)throw Error(restarted.error);await sleep(2700);check('restart creates a new instance and rejects late response from the previous one',restarted.instanceId!==oldRuntime&&store.session(oldChat).lines.length===0&&!service.active);slow=false;service.settingsChange({autonomous:true,intervalMinutes:1});
  check('renderer has no errors',h.errors.length===0);
  fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({pass:true,version:require('./host.cjs').VERSION,checks,calls:calls.length,expressionCalls:calls.filter(c=>c.model==='local-expression').length,realIdle,notes:['Loopback model is a deterministic test service, not a remote model quality test.','Scheduler boundary check uses injected clock and idle; realIdle, when present, uses actual elapsed time and operating-system idle.'],errors:h.errors},null,2));
 }catch(e){fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({pass:false,checks,error:e.stack,errors:h.errors,status:service.status(),rows:directory.rows('desktop').map(({avatar,...r})=>r),idle:require('desket-host').powerMonitor.getSystemIdleTime()},null,2));console.error(e.stack);}
 finally{if(pressureTimer)clearInterval(pressureTimer);service.close();server?.closeAllConnections();server?.close();await h.controller.stopAll({preserveRoster:false});const stopped=await h.host.closeForQuit();console.log('SHUTDOWN '+JSON.stringify(stopped));if(!stopped.closed){fs.writeFileSync(path.join(output,'shutdown-report.json'),JSON.stringify({pass:false,...stopped},null,2));app.exit(1);}else{fs.writeFileSync(path.join(output,'shutdown-report.json'),JSON.stringify({pass:true,...stopped},null,2));app.quit();}}
}
module.exports={run,until};

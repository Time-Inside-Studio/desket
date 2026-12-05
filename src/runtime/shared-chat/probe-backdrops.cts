'use strict';

const assert=require('node:assert/strict');
const {BrowserWindow}=require('desket-host');

async function run({check,chat,click,js,until,calls,service,settings,controller,versions}){
 const owners={'example-work.bunji':['home','bath'],'example-work.tojiro':['tojiro-room'],'example-work.kumade':['living','kumade-bath']};
 const ids=Object.keys(owners);
 await click('input[name="inline-chat-mode"][value="scenario"]');
 await chat('preferences',{windowSelection:ids});
 await until(()=>js("document.querySelector('#chat-backdrop')?.options.length===17 && document.querySelectorAll('#inline-chat input[data-character]:checked').length===3"),'scenario roster and background choices');
 await until(()=>js("document.querySelector('.inline-chat-backdrop')?.naturalWidth>0"),'group background painted');
 check('group catalog hides private backdrops',await js("!document.querySelector('#chat-backdrop optgroup[label^=角色私有]')"));
 for(const id of Object.values(owners).flat()){
  await assert.rejects(chat('scenario-backdrop',{id}),/无法使用/);
  await assert.rejects(chat('start',{surface:'window',ids,topic:'测试',backdropId:id}),/无法使用/);
 }
 check('direct group IPC rejects every private background',!service.active&&calls.length===0);
 await js(`(() => {const select=document.querySelector('#chat-backdrop');select.value='office';select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
 await click('#chat-start');
 await until(()=>service.active?.stage==='waiting','enter scenario without generation');
 check('entering group scenario sends no model request',calls.length===0);
 await until(()=>js("!!document.querySelector('#chat-addressed:enabled option[value=\"example-work.tojiro\"]')"),'addressed role available');
 await js(`(() => {
   const target=document.querySelector('#chat-addressed');
   target.value='example-work.tojiro';target.dispatchEvent(new Event('change',{bubbles:true}));
   const action=document.querySelector('#chat-scenario-action');
   Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(action,'端起茶杯');
   action.dispatchEvent(new Event('input',{bubbles:true}));
 })()`);
 await until(()=>js("!!document.querySelector('#chat-scenario-send:enabled')"),'action-only send');
 await click('#chat-scenario-send');
 await until(()=>service.active?.stage==='waiting'&&service.active.row.lines.length===2,'action-only reply');
 const rendered=service.active.row.lines;
 const modelInput=JSON.parse(calls[0].messages.at(-1).content);
 check('single addressed group reply and scene context',rendered[1].speaker===ids[1]&&calls.length===1&&modelInput.scene.place.includes('办公室')&&modelInput.scene.description.includes('明天')&&modelInput.completedConversation[0].text.includes('端起茶杯'));
 await chat('scenario-turn',{text:'一起喝茶',follow:true});
 await until(()=>service.active?.stage==='waiting'&&service.active.row.lines.length===6,'three replies with follow enabled');
 const groupCall=calls[1],groupInput=JSON.parse(groupCall.messages.at(-1).content),groupLines=service.active.row.lines.slice(-3);
 check('one request generates three replies in the selected order',calls.length===2&&groupCall.max_tokens===1200&&new Set(groupLines.map(line=>line.speaker)).size===3&&JSON.stringify(groupLines.map(line=>line.speaker))===JSON.stringify(groupInput.speakerOrder));
 check('action-only role and subsequent reply render in the group log',groupLines[1].text==='（给大家倒茶）'&&groupLines[2].text.includes('谢谢你倒茶'));
 await chat('scenario-nudge');
 await until(()=>!!service.active?.live,'first line before pause');
 await chat('scenario-pause');
 check('pause keeps the room open and drops the unacknowledged line',service.active?.stage==='waiting'&&!service.active.live&&service.active.row.lines.length===6);
 await chat('scenario-turn',{text:'只回一句',follow:true});
 await until(()=>!!service.active?.live,'first line before disabling follow-ups');
 const beforeOff=calls.length;
 await chat('scenario-pause',{followOnly:true});
 await until(()=>service.active?.stage==='waiting'&&service.active.row.lines.length===8,'current reply completes');
 check('disabling automatic follow-up keeps the current first reply',calls.length===beforeOff);
 check('previous actions reach the next round prompt',JSON.parse(calls.at(-1).messages.at(-1).content).completedConversation.some(line=>line.text==='（给大家倒茶）'));
 await chat('scenario-turn',{text:'截断验收',follow:true});
 await until(()=>js("!!document.querySelector('#chat-retry-round:enabled')"),'round retry appears');
 check('truncated round retains prior turns and the new user line',service.active?.stage==='waiting'&&service.active.row.lines.length===9&&service.active.failure?.message.includes('输出达到上限'));
 const retryIndex=calls.length;
 await click('#chat-retry-round');
 await until(()=>service.active?.stage==='waiting'&&service.active.row.lines.length===12,'retried round completes');
 check('manual retry reuses the same order and one request',calls.length===retryIndex+1&&calls[retryIndex-1].messages.at(-1).content===calls[retryIndex].messages.at(-1).content);
 await js(`(() => {
   window.scenarioVoiceStarts=[];
   const start=AudioBufferSourceNode.prototype.start;
   AudioBufferSourceNode.prototype.start=function(...args){
     window.scenarioVoiceStarts.push(this.playbackRate.value);
     return start.apply(this,args);
   };
 })()`);
 await chat('scenario-turn',{text:'请示例角色接话',target:ids[0]});
 await until(()=>service.active?.live?.speaker===ids[0],'ExampleCharacter speech starts');
 const spokenId=service.active.live.id;
 const asset=await chat('scenario-voice',{id:spokenId});
 check('only the live scenario speaker can supply the selected short voice clip',asset?.bytes.startsWith('T2dnUw')&&await chat('scenario-voice',{id:'invalid'})===null);
 await until(()=>service.active?.stage==='waiting'&&service.active.row.lines.length===14,'voice and reading delay complete');
 check('rendered scenario uses repeated voice pulses within the pitch range',await js('window.scenarioVoiceStarts.length>=2 && window.scenarioVoiceStarts.every(rate=>rate>=.899&&rate<=1.101)'));
 await chat('stop');
 await chat('start',{surface:'window',ids:ids.slice(0,2),topic:'约在门外',backdropId:'kumade-outside'});
 check('two other roles can use an exterior',service.active?.backdrop.id==='kumade-outside');
 await chat('stop');
 for(const [role,owned] of Object.entries(owners)){
  const started=await controller.start({characterId:role,version:versions[role]});
  assert.ok(started.instanceId,started.error);
  const port=settings.liveRoles.get(started.instanceId);
  const pet=port.sharedChat.windows().pet;
  await until(()=>pet.webContents.executeJavaScript('!!window.desket'),'pet ready');
  await pet.webContents.executeJavaScript("window.desket.part('crown')");
  const findScene=()=>BrowserWindow.getAllWindows().find(window=>window.webContents.getURL().endsWith('/scene.html'));
  await until(async()=>findScene()&&await findScene().webContents.executeJavaScript("document.querySelector('#scene-backdrop')?.options.length>1"),'single scene chooser');
  const scene=findScene(),run=source=>scene.webContents.executeJavaScript(source);
  const options=await run("Array.from(document.querySelector('#scene-backdrop').options, option=>option.value)");
  assert.equal(options.length,18+owned.length);
  assert.deepEqual(options.filter(id=>Object.values(owners).flat().includes(id)),owned);
  const foreign=Object.values(owners).flat().find(id=>!owned.includes(id));
  await assert.rejects(run(`window.desket.sceneBackdrop(${JSON.stringify(foreign)})`),/无法使用/);
  await run(`(() => {const select=document.querySelector('#scene-backdrop');select.value=${JSON.stringify(owned[0])};select.dispatchEvent(new Event('change',{bubbles:true}));})()`);
  await until(()=>run("document.querySelector('#stage').style.backgroundImage.startsWith('url(\"data:image/jpeg;base64,')"),'single background applied');
  if(role===ids[0]){
   const start=calls.length;
   const result=await run("window.desket.chat({dialogue:'你好',action:''})");
   assert.ok(!result.error,result.error);
   check('single scene selected place reaches the model',calls.slice(start).some(call=>JSON.stringify(call.messages).includes('当前情景地点：示例角色的房间')));
  }
  check(`single scene filters and renders for ${role}`,true);
  await run('void window.desket.closeScene()');
  await until(()=>!findScene(),'single scene closed');
  await controller.stop({instanceId:started.instanceId});
 }
}

module.exports={run};

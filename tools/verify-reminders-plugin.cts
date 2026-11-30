// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Runs inside the existing isolated source/EXE verifier using production IPC.
module.exports=async function({page,panel,wait,check,toggle,screenshot}){
  await wait(()=>panel.js('window.__companionReady===true'),'reminder panel ready');
  await panel.js("document.querySelector('[data-tab=memory]').click();document.getElementById('event-options').open=true");
  const view=()=>panel.js("window.desket.companion('view')");
  const before=await view();check('reminder plugin is a real running business provider',before.remindersEnabled&&typeof before.reminderOwner==='string');
  await panel.js("(()=>{const f=document.getElementById('event-add');f.elements.title.value='插件隔离验收提醒';f.elements.when.value='2036-11-09T14:00';f.elements.generate.checked=false;f.elements.enabled.checked=true;f.requestSubmit();})()");
  const saved=await wait(async()=>{const v=await view();return v.eventItems.find(e=>e.title==='插件隔离验收提醒');},'event form save');
  check('production reminder form saves without enabling a model',saved.enabled&&saved.confirmed&&saved.generate===false);
  await wait(()=>panel.js("document.getElementById('event-items').textContent.includes('插件隔离验收提醒')"),'rendered saved event');
  await panel.js("(()=>{const f=document.getElementById('event-add');f.elements.title.value='过期的提醒草稿';f.elements.when.value='2036-11-09T14:00';f.elements.generate.checked=false;f.elements.title.focus();})()");
  check('reminder provider can stop while the character keeps running',!(await toggle('business.reminders',false)).error&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
  await wait(()=>panel.js("document.querySelector('#event-add button[type=submit]').disabled&&document.getElementById('event-options').textContent.includes('提醒插件已停用')"),'disabled reminder controls');
  const disabled=await view();check('disabled reminder plugin keeps saved events visible',disabled.remindersEnabled===false&&disabled.eventItems.some(e=>e.id===saved.id));
  const denied=await panel.js(`window.desket.companion('event:delete',${JSON.stringify({id:saved.id,reminderOwner:before.reminderOwner})})`);check('old direct reminder IPC is rejected while disabled',!!denied.error);
  await panel.js("document.getElementById('event-options').scrollIntoView({block:'start'})");
  await screenshot('13-disabled-reminder-plugin',panel);
  check('reminder provider can restart without stopping the character',!(await toggle('business.reminders',true)).error);
  await wait(()=>panel.js("!document.querySelector('#event-add button[type=submit]').disabled"),'restored reminder controls');
  const after=await view();check('reenabled reminder provider uses a fresh owner and keeps existing data',after.reminderOwner!==before.reminderOwner&&after.eventItems.some(e=>e.id===saved.id));
  const stale=await panel.js(`window.desket.companion('event:delete',${JSON.stringify({id:saved.id,reminderOwner:before.reminderOwner})})`);check('old reminder form cannot write after reenable',!!stale.error);
  await panel.js("document.getElementById('event-add').requestSubmit()");
  await wait(()=>panel.js("document.getElementById('event-options').textContent.includes('入口已改变')"),'stale reminder draft refusal');
  check('a real unsaved reminder draft retains its old owner and cannot silently submit after reenable',!(await view()).eventItems.some(e=>e.title==='过期的提醒草稿'));
  await panel.js("document.getElementById('event-add').reset()");
  return {id:saved.id,title:saved.title};
};

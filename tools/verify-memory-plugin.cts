// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Isolated source/EXE verification through production forms and IPC; no provider calls.
module.exports=async function({page,panel,wait,check,toggle,screenshot}){
  const view=()=>panel.js("window.desket.companion('view')");
  await wait(()=>panel.js('window.__companionReady===true'),'memory panel ready');
  await panel.js("document.querySelector('[data-tab=memory]').click();document.getElementById('memory-options').open=true;document.getElementById('memory-add').reset()");
  const before=await view();check('memory plugin is an independent running provider',before.memoryEnabled&&typeof before.memoryOwner==='string');
  const save=async text=>{await panel.js(`(()=>{const f=document.getElementById('memory-add');f.elements.text.value=${JSON.stringify(text)};f.requestSubmit()})()`);return wait(async()=>{const d=await view();return d.memoryItems.find(m=>m.text===text);},'local memory form save');};
  const saved=await save('隔离记忆验收：喜欢温水');check('manual memory form saves locally and pins without a model',saved.pinned&&!before.routes.memory.enabled);
  await wait(()=>panel.js("document.getElementById('memory-items').textContent.includes('保存编辑')"),'saved memory rendered');
  await panel.js("(()=>{const item=[...document.querySelectorAll('#memory-items .settings-subcard')].find(n=>n.querySelector('textarea')?.value==='隔离记忆验收：喜欢温水');item.querySelector('textarea').value='隔离记忆验收：喜欢热茶';[...item.querySelectorAll('button')].find(b=>b.textContent==='保存编辑').click()})()");
  await wait(async()=> (await view()).memoryItems.some(m=>m.id===saved.id&&m.text==='隔离记忆验收：喜欢热茶'),'memory edit persisted');
  const forgotten=await save('隔离记忆验收：待遗忘');
  const removed=await panel.js(`window.desket.companion('memory:delete',${JSON.stringify({id:forgotten.id,memoryOwner:before.memoryOwner})})`);check('forget command persists its suppression marker',!removed.error&&!removed.memoryItems.some(m=>m.id===forgotten.id)&&removed.forgotten.length>0);
  await panel.js("(()=>{const f=document.getElementById('memory-add');f.elements.text.value='过期的记忆草稿';f.elements.text.focus()})()");
  check('memory can stop while desktop and reminders keep running',!(await toggle('business.memory',false)).error&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
  await wait(()=>panel.js("document.querySelector('#memory-add button[type=submit]').disabled&&document.getElementById('memory-summary-status').textContent.includes('插件已停用')"),'memory controls disabled');
  const off=await view();check('memory stop keeps records visible and independent reminders running',!off.memoryEnabled&&off.remindersEnabled&&off.memoryItems.some(m=>m.id===saved.id));
  const denied=await panel.js(`window.desket.companion('memory:delete',${JSON.stringify({id:saved.id,memoryOwner:before.memoryOwner})})`);check('disabled memory rejects direct write IPC',!!denied.error);
  await panel.js("document.getElementById('memory-options').scrollIntoView({block:'start'})");await screenshot('14-disabled-memory-plugin',panel);
  await toggle('business.memory',true);await wait(()=>panel.js("!document.querySelector('#memory-add button[type=submit]').disabled"),'memory restored');
  check('memory reenable creates a fresh owner',(await view()).memoryOwner!==before.memoryOwner);
  await panel.js("document.getElementById('memory-add').requestSubmit()");await wait(()=>panel.js("document.getElementById('memory-options').textContent.includes('入口已改变')"),'stale memory form refused');
  check('real unsaved memory draft cannot silently adopt a new provider',!(await view()).memoryItems.some(m=>m.text==='过期的记忆草稿'));
  await panel.js("document.getElementById('memory-add').reset()");
  await panel.js("(()=>{document.querySelector('#memory-options .section-operation-status').textContent='';const f=document.getElementById('memory-add');f.elements.text.value='隔离记忆验收：待遗忘';f.requestSubmit()})()");await wait(()=>panel.js("document.querySelector('#memory-options .section-operation-status').textContent.includes('已保存在本地')"),'forgotten manual resave completed');check('forgotten memory cannot be reimported by manual save',!(await view()).memoryItems.some(m=>m.text==='隔离记忆验收：待遗忘'));
  await require('./verify-memory-preview.cts')({panel,wait,check,toggle,screenshot});
  return {id:saved.id,text:'隔离记忆验收：喜欢热茶',forgottenId:forgotten.id};
};

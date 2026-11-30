// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Shared real renderer forms/IPC checks, with only local synthetic memories.
module.exports=async function({panel,wait,check,toggle,screenshot}){
  const view=()=>panel.js("window.desket.companion('view')");
  const command=async(name,input={})=>{const v=await view();return panel.js(`window.desket.companion(${JSON.stringify(name)},${JSON.stringify({memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,revision:v.revision,...input})})`);};
  await wait(()=>panel.js('window.__companionReady===true'),'preview panel ready');
  await panel.js("document.querySelector('[data-tab=memory]').click();document.getElementById('memory-options').open=true");
  const records=[];
  for(const text of ['用户不能喝牛乳','用户喜欢咖啡','用户不能喝咖啡','朋友对花生过敏','用户不讨厌咖啡或牛奶']){
    const result=await command('memory:save',{text});check('preview fixture saved: '+text,!result.error);const item=result.memoryItems.find(m=>m.text===text);records.push(item);await command('memory:save',{id:item.id,pinned:false});
  }
  // Opening the section refreshes the companion view; explicit blur also allows live refreshes.
  await panel.js("document.activeElement?.blur();document.getElementById('memory-options').open=false;document.getElementById('memory-options').open=true");
  await wait(()=>panel.js("document.getElementById('memory-items').textContent.includes('否定／待核对')"),'new classifications rendered');
  const before=await view();
  async function submit(query){await panel.js(`(()=>{const f=document.getElementById('memory-preview-form');f.elements.query.value=${JSON.stringify(query)};f.elements.query.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit()})()`);await wait(()=>panel.js("document.getElementById('memory-preview-status').textContent.startsWith('入选 ')"),'preview result');}
  await submit('推荐饮料');
  check('preview renders synonym restriction reason and source without model setup',await panel.js("document.getElementById('memory-preview-results').textContent.includes('用户不能喝牛乳')&&document.getElementById('memory-preview-results').textContent.includes('限制关联')&&document.getElementById('memory-preview-results').textContent.includes('manual')"));
  const after=await view();check('preview leaves revision usage timestamps mentions and all companion data unchanged',JSON.stringify(after)===JSON.stringify(before));
  await submit('咖啡');check('preview keeps conflicting originals and gives manual verification advice',await panel.js("document.getElementById('memory-preview-results').textContent.includes('用户喜欢咖啡')&&document.getElementById('memory-preview-results').textContent.includes('用户不能喝咖啡')&&document.getElementById('memory-preview-results').textContent.includes('可能冲突')"));
  await panel.js("document.getElementById('memory-preview').scrollIntoView({block:'start'})");await screenshot('memory-recall-preview',panel);
  await panel.js("document.querySelector('#memory-preview-form textarea').focus()");
  await command('memory:save',{id:records[1].id,text:'用户喜欢温水'});
  await wait(()=>panel.js("document.getElementById('memory-preview-results').children.length===0"),'edit invalidates focused preview');check('editing clears an old preview even while its query is focused',true);
  // Blur and refresh before asking for a new snapshot.
  await panel.js("document.activeElement?.blur();document.getElementById('memory-options').open=false;document.getElementById('memory-options').open=true");
  await wait(()=>panel.js("[...document.querySelectorAll('#memory-items textarea')].some(n=>n.value==='用户喜欢温水')"),'edited list refreshed');
  const old=await view();await toggle('business.memory',false);
  await wait(()=>panel.js("document.querySelector('#memory-preview-form [type=submit]').disabled"),'preview disabled');
  check('disabled plugin rejects preview IPC',!!(await command('memory:preview',{query:'饮料',memoryOwner:old.memoryOwner,memoryContext:old.memoryContext,revision:old.revision})).error);
  await toggle('business.memory',true);await wait(()=>panel.js("!document.querySelector('#memory-preview-form [type=submit]').disabled"),'preview restored');
  check('reenabling refuses prior owner preview',!!(await command('memory:preview',{query:'饮料',memoryOwner:old.memoryOwner,memoryContext:old.memoryContext,revision:old.revision})).error);
  await command('memory:delete',{id:records[0].id});
  const result=await command('memory:preview',{query:'牛乳'});check('forgotten memory immediately disappears from production preview',!result.error&&!result.items.some(m=>m.id===records[0].id));
  // Preserve a source record for the real process restart check.
  return {id:records[1].id,text:'用户喜欢温水',forgottenId:records[0].id};
};

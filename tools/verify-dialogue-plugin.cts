// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Production UI and IPC with a local model; shared by source and packaged EXE.
module.exports=async function({page,panel,wait,check,toggle,screenshot,identity,targets,connect}){
  const http=require('node:http'),requests=[];let hold=true,chat;
  const server=http.createServer(async(req,res)=>{let raw='';for await(const b of req)raw+=b;requests.push(JSON.parse(raw));if(hold)return;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content:'嗯，慢慢说。我听着。'}}]}));});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));let originalModels,connection;
  const role=()=>page.js(`window.platform.settings('role',${JSON.stringify(identity)})`),ui=()=>page.js("window.platform.settings('ui')"),state=()=>panel.js('window.desket.get()');
  const save=async models=>{const r=await role(),result=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,uiRevision:(await ui()).revision,section:'models',patch:{models,qq:r.meta.qq}})})`);if(result.error)throw Error(result.error);return result;};
  async function begin(text){await panel.js(`window.__dialogueResult=null;window.desket.chat(${JSON.stringify(text)}).then(r=>window.__dialogueResult=r);true`);}
  try{
    const r=await role();originalModels=structuredClone(r.meta.models);let core=await page.js("window.platform.settings('platform')");
    core=await page.js(`window.platform.settings('connection-save',${JSON.stringify({revision:core.revision,connection:{name:'对话插件隔离接口',type:'chat',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',key:''}})})`);if(core.error)throw Error(core.error);connection=core.connections.at(-1);
    let models=structuredClone(originalModels);models.chat={...models.chat,enabled:true,connectionId:connection.id,model:'mock-dialogue',maxOutputTokens:23,timeoutMs:1000};models.presentation.enabled=false;await save(models);
    const initial=await state(),before=JSON.stringify(initial.history),oldOwner=initial.dialogueOwner;
    await begin('对话插件停用验证');await wait(async()=>requests.length===1,'owned dialogue request');
    const staleUI=await ui();check('dialogue plugin stops during a real in-flight request without stopping the role',!(await toggle('business.dialogue',false)).error&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
    await wait(()=>panel.js('window.__dialogueResult?.error'),'cancelled dialogue result');let off=await state();
    check('cancelled dialogue writes no history or late speech',JSON.stringify(off.history)===before&&off.lastSpeech?.id===initial.lastSpeech?.id&&!off.busy);
    check('dialogue stop leaves memory reminders and local interaction enabled',off.dialogueEnabled===false&&off.companion.memoryEnabled&&off.companion.remindersEnabled&&off.interactionEnabled);
    const denied=await panel.js("window.desket.chat('停用期间不可调用')"),probe=await panel.js("window.desket.testAI({baseUrl:'http://127.0.0.1:1',model:'unused'})");
    check('old chat and diagnostic IPC cannot bypass disabled dialogue',!!denied.error&&!!probe.error&&requests.length===1);
    const route=await panel.js("window.desket.companion('route:models',{role:'presentation'})");check('old presentation route IPC is also revoked',!!route.error);
    await page.js(`window.PlatformSettings.openRole(${JSON.stringify(identity.characterId)},${JSON.stringify(identity.version)},'models').then(()=>document.querySelectorAll('.page').forEach(n=>n.hidden=n.id!=='page-role'))`);
    await wait(()=>page.js("!document.querySelector('[name=chat-model]')&&!document.querySelector('[name=presentation-model]')"),'dialogue model controls withdrawn');
    check('only dialogue model controls withdraw; memory and QQ remain editable',await page.js("!!document.querySelector('[name=memory-model]')&&!!document.querySelector('[name=qq-connection]')"));
    const offRole=await role(),blocked=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:offRole.profileId,revision:offRole.revision,platformRevision:offRole.platformRevision,section:'models',patch:{models:offRole.meta.models,qq:offRole.meta.qq}})})`);
    check('direct disabled model writes fail and preserve saved connection',!!blocked.error&&(await role()).meta.models.chat.connectionId===connection.id);
    const remaining=structuredClone(offRole.meta.models);delete remaining.chat;delete remaining.presentation;await save(remaining);
    check('saving independent model settings preserves disabled dialogue choices',JSON.stringify((await role()).meta.models.chat)===JSON.stringify(models.chat));
    core=await page.js("window.platform.settings('platform')");const referenced=await page.js(`window.platform.settings('connection-delete',${JSON.stringify({id:connection.id,revision:core.revision})})`);check('disabled dialogue still protects its referenced connection',!!referenced.error);
    await panel.js('window.desket.openLongChat()');const target=await wait(async()=>(await targets()).find(t=>t.url.endsWith('long-chat.html')),'disabled long chat');chat=await connect(target.webSocketDebuggerUrl);
    await wait(()=>chat.js("document.querySelector('#send')?.disabled&&document.querySelector('#status')?.textContent.includes('已停用')"),'disabled chat composer');check('long chat retains history with disabled composer and explanation',await chat.js("!!document.querySelector('#conversation')&&document.querySelector('#send').disabled"));
    await screenshot('16-dialogue-disabled');check('dialogue can reenable in the same role',!(await toggle('business.dialogue',true)).error&&(await state()).dialogueOwner!==oldOwner);
    const legacySave=await panel.js("window.desket.saveAI({model:'stale-model'})"),legacyPresentation=await panel.js("window.desket.companion('route:save',{role:'presentation',model:'stale-model'})");
    check('reenabled plugin does not reopen legacy model mutation IPC',!!legacySave.error&&!!legacyPresentation.error&&(await role()).meta.models.chat.model==='mock-dialogue');
    const stale=await page.js(`window.platform.settings('models-list',${JSON.stringify({...identity,purpose:'chat',uiRevision:staleUI.revision})})`);check('reenabled dialogue rejects old settings revisions',!!stale.error);
    await chat.js('window.desket.closeLongChat()');chat.close();chat=null;
    const count=requests.length;await begin('模型配置切换验证');await wait(async()=>requests.length===count+1,'second owned request');models.chat.model='mock-after-change';await save(models);
    await wait(()=>panel.js('window.__dialogueResult?.error'),'configuration invalidation');check('changing the model cancels the old request without recording a successful turn',JSON.stringify((await state()).history)===before&&requests.at(-1).model==='mock-dialogue');
    const started=Date.now(),timeoutCount=requests.length,result=await panel.js("window.desket.chat('等待超时验证')");
    check('saved 1000ms chat timeout reaches the real request without retries',!!result.error&&result.error.includes('超时')&&Date.now()-started>=800&&Date.now()-started<6000&&requests.length===timeoutCount+1);
    hold=false;const success=await panel.js("window.desket.chat('迁移后继续正常聊天')");
    check('fresh dialogue sends the selected model and independently saved output limit',success.ok===true&&requests.at(-1).model==='mock-after-change'&&requests.at(-1).max_tokens===23);
    check('successful migrated dialogue commits one user and assistant pair',(await state()).history.length===initial.history.length+2&&(await state()).history.at(-1).content===success.text);
    await save(originalModels);originalModels=null;return {text:success.text};
  }finally{
    chat?.close();
    if(originalModels)await save(originalModels);
    if(connection){const core=await page.js("window.platform.settings('platform')");await page.js(`window.platform.settings('connection-delete',${JSON.stringify({id:connection.id,revision:core.revision})})`);}
    server.closeAllConnections();await new Promise(r=>server.close(r));
  }
};

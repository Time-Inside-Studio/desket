// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Real forms and production IPC, with a loopback-only model. No paid provider.
module.exports=async function({page,panel,wait,check,toggle,screenshot,identity}){
  const http=require('node:http'),requests=[];
  const server=http.createServer(async(req,res)=>{let raw='';for await(const part of req)raw+=part;requests.push(JSON.parse(raw));res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'嗯，我听着。'}}]}));});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const role=()=>page.js(`window.platform.settings('role',${JSON.stringify(identity)})`),ui=()=>page.js("window.platform.settings('ui')");
  const open=()=>page.js(`window.PlatformSettings.openRole(${JSON.stringify(identity.characterId)},${JSON.stringify(identity.version)},'proactive').then(()=>document.querySelectorAll('.page').forEach(n=>n.hidden=n.id!=='page-role'))`);
  const save=async(section,patch)=>{const r=await role();const result=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,uiRevision:(await ui()).revision,section,patch})})`);if(result.error)throw Error(result.error);return result;};
  let originalModels,connection;
  try{
    await open();await wait(()=>page.js("!!document.querySelector('[name=proactive-maxOutputTokens]')"),'proactive settings form');
    check('new role proactive mode defaults off with editable tokens and no fixed HTML maximum',await page.js("!document.querySelector('[name=proactive-enabled]').checked&&document.querySelector('[name=proactive-maxOutputTokens]').value==='300'&&!document.querySelector('[name=proactive-maxOutputTokens]').hasAttribute('max')"));
    await page.js("document.querySelector('[name=proactive-maxOutputTokens]').value='100001';document.querySelector('#role-settings-body form').requestSubmit()");
    await wait(async()=> (await role()).meta.proactive.maxOutputTokens===100001,'large proactive token form save');
    check('real proactive form saves a user limit above 300 and above chat settings',(await role()).meta.models.chat.maxOutputTokens!==100001);
    const local=await page.js(`window.platform.settings('proactive-preview',${JSON.stringify({...identity,uiRevision:(await ui()).revision})})`);
    check('local condition preview explains disabled mode without a model call',local.reason.includes('未开启')&&requests.length===0);
    const old=await panel.js("window.desket.companion('view')");
    await toggle('business.proactive',false);await wait(()=>page.js("!document.querySelector('[name=proactive-maxOutputTokens]')"),'proactive settings withdrawn');
    check('proactive stop preserves desktop memory and reminders',await panel.js("window.desket.companion('view').then(v=>!v.proactiveEnabled&&v.memoryEnabled&&v.remindersEnabled)"));
    const offRole=await role(),denied=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:offRole.profileId,revision:offRole.revision,platformRevision:offRole.platformRevision,section:'proactive',patch:{proactive:{...offRole.meta.proactive,maxOutputTokens:999}}})})`);check('revoked direct settings cannot change saved token limit',!!denied.error&&(await role()).meta.proactive.maxOutputTokens===100001);
    await toggle('business.proactive',true);await open();await wait(()=>page.js("document.querySelector('[name=proactive-maxOutputTokens]')?.value==='100001'"),'proactive token choice restored');
    const stale=await panel.js(`window.desket.companion('proactive:preview',${JSON.stringify({proactiveOwner:old.proactiveOwner})})`);check('proactive reenable rejects the old provider owner',!!stale.error);
    const r=await role();originalModels=structuredClone(r.meta.models);
    let core=await page.js("window.platform.settings('platform')");core=await page.js(`window.platform.settings('connection-save',${JSON.stringify({revision:core.revision,connection:{name:'主动关心隔离接口',type:'chat',baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',key:''}})})`);if(core.error)throw Error(core.error);connection=core.connections.at(-1);
    const models=structuredClone(originalModels);models.chat={...models.chat,enabled:true,connectionId:connection.id,model:'mock-text',maxOutputTokens:17};await save('models',{models,qq:r.meta.qq});
    const before=await panel.js('window.desket.get()'),preview=await page.js(`window.platform.settings('proactive-preview',${JSON.stringify({...identity,uiRevision:(await ui()).revision,generate:true,confirmed:true})})`);
    check('real proactive request sends exactly the freely chosen limit independently of chat',!preview.error&&preview.preview&&requests.length===1&&requests[0].max_tokens===100001&&(await role()).meta.models.chat.maxOutputTokens===17);
    const after=await panel.js('window.desket.get()');check('model preview neither sends nor enables automatic proactive mode',after.lastSpeech?.id===before.lastSpeech?.id&&(await role()).meta.proactive.enabled===false);
    await save('models',{models:originalModels,qq:(await role()).meta.qq});originalModels=null;
    await open();await screenshot('15-proactive-editable-tokens');return {tokens:100001};
  }finally{
    if(originalModels)await save('models',{models:originalModels,qq:(await role()).meta.qq});
    if(connection){const core=await page.js("window.platform.settings('platform')");await page.js(`window.platform.settings('connection-delete',${JSON.stringify({id:connection.id,revision:core.revision})})`);}
    server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
};

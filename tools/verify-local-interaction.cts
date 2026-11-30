// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Public renderer IPC, real windows and a loopback-only model fixture. Shared by
// source and packaged verification; no production probe hooks or real accounts.
module.exports=async function({page,panel,check,toggle,wait,targets,connect,screenshot,identity}){
  const http=require('node:http');let scene,bath,speech,held,heldChat,requestCount=0;
  const get=()=>panel.js('window.desket.get()'),off=()=>toggle('base.interaction',false),on=()=>toggle('base.interaction',true);
  const target=async suffix=>{const t=await wait(async()=>(await targets()).find(t=>t.url.endsWith(suffix)),suffix);return connect(t.webSocketDebuggerUrl);};
  const server=http.createServer((req,res)=>{let body='';req.on('data',b=>body+=b);req.on('end',()=>{
    const payload=JSON.parse(body),match=payload.messages.at(-1).content.match(/生成清单：([^\n]+)/);
    if(!match){heldChat=()=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:'嗯，我听着。'}}]}));};return;}
    requestCount++;const targets=JSON.parse(match[1]);
    held=()=>{if(res.destroyed)return false;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({choices:[{message:{content:JSON.stringify({parts:targets.map(({part})=>({part,lines:[{text:'等一下，我听见了。',category:'special',suitable:true}]}))})}}]}));return true;};
  });});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let originalModels;
  async function models(value){const role=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);const result=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:role.profileId,revision:role.revision,platformRevision:role.platformRevision,section:'models',patch:{models:value,qq:role.meta.qq}})})`);if(result.error)throw Error(result.error);return result;}
  try{
    const first=await get(),local=await panel.js("window.desket.touch('ears')");
    check('default local touch works without model configuration and locks playback',local.bodyInteraction===true&&(await get()).bodyInteractionBlocked===true);
    const oldLine=(await get()).lastSpeech;
    check('interaction can stop during desktop playback without stopping role',!(await off()).error&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
    let state=await get();check('desktop stop revokes only local speech and its waiter',!state.lastSpeech&&!state.touchReplyPending&&!state.interactionEnabled);
    check('disabled action touch and scene APIs give explicit feedback',!!(await panel.js("window.desket.action('feed')")).error&&!!(await panel.js("window.desket.touch('crown')")).error&&!!(await panel.js("window.desket.part('crown')")).error);
    check('disabled action controls explain their state',await panel.js("[...document.querySelectorAll('[data-action]')].every(b=>b.disabled&&b.title.includes('已停用'))"));
    await panel.js("window.desket.openPanel('companion')");await wait(()=>panel.js("!document.getElementById('companion').hidden"),'companion tab');await panel.js("document.getElementById('daily-actions').open=true;document.getElementById('daily-actions').scrollIntoView()");
    await screenshot('12-interaction-disabled',panel);
    await on();const next=await panel.js("window.desket.touch('nose')");state=await get();
    check('reenable creates a new owner and restores local interaction',next.bodyInteraction&&state.interactionOwner!==first.interactionOwner&&state.lastSpeech?.id===next.id);
    speech=await target('speech.html');await speech.js(`window.desket.speechPage(${JSON.stringify({id:oldLine.id,version:oldLine.playbackVersion,seq:99999,elapsed:1000,offset:oldLine.text.length,phase:'end'})})`);
    state=await get();check('late renderer receipt cannot unlock a new provider reply',state.lastSpeech?.id===next.id&&state.bodyInteractionBlocked);
    speech.close();speech=null;await off();await on();
    check('hug works after reenable',!(await panel.js("window.desket.action('hug')")).error);
    await off();check('stopping hug clears its pending animation and speech',!(await get()).lastSpeech&&!(await get()).desktopInteraction);
    await on();check('short voice works through the local provider',!(await panel.js("window.desket.action('voice')")).error);await off();await on();
    const clean=(await get()).cleanliness;
    await panel.js("window.desket.action('bath')");bath=await target('bath.html');await wait(()=>bath.js('window.__bathReady===true'),'bath ready');
    const bathId=(await get()).bathSession.id;await bath.js(`window.desket.bathNext(${JSON.stringify(bathId)})`);await off();
    await wait(async()=>!(await targets()).some(t=>t.url.endsWith('bath.html')),'bath closed by plugin');bath.close();bath=null;
    state=await get();check('bath stop closes its real window without granting partial reward',!state.bathSession&&Math.abs(state.cleanliness-clean)<.1);
    await on();await panel.js("window.desket.action('bath')");bath=await target('bath.html');await wait(()=>bath.js('window.__bathReady===true'),'new bath ready');
    const completedId=(await get()).bathSession.id;
    check('reenabled bath uses a new session id',completedId!==bathId);
    for(let i=0;i<3;i++)await bath.js(`window.desket.bathNext(${JSON.stringify(completedId)})`);
    state=await get();const expectedCleanliness=state.cleanliness;
    check('complete bath rewards once through real IPC',state.bathSession.completed&&state.cleanliness>clean&&!!(await bath.js(`window.desket.bathNext(${JSON.stringify(completedId)})`)).error);
    await off();bath.close();bath=null;await on();
    await panel.js("window.desket.part('tail')");scene=await target('scene.html');await wait(()=>scene.js('window.__sceneReady===true'),'local scene ready');
    await off();state=await get();
    check('interaction stop preserves scene ownership while clearing its local playback',!!state.sceneState&&await scene.js("window.__sceneBubbleState().text===''&&window.__scenePortrait.player.sample(performance.now()).dialogueActive===false"));
    check('scene explains disabled body interaction while chat remains available',await scene.js("document.getElementById('chat-status').textContent.includes('本地互动插件已停用')&&document.getElementById('figure').getAttribute('aria-disabled')==='true'"));
    await screenshot('13-scene-interaction-disabled',scene);await on();
    check('reenabled interaction works inside the existing scene',(await scene.js("window.desket.part('crown')")).bodyInteraction===true);
    await off();await on();await scene.js("window.desket.action('drink')");await off();
    await wait(()=>scene.js("window.__sceneBubbleState().text===''"),'daily scene playback revoked');
    check('stopping daily interaction also clears the local scene line',await scene.js("window.__sceneBubbleState().text===''"));await on();
    await toggle('base.scene',false);scene.close();scene=null;await toggle('base.scene',true);await off();await on();
    const platform=await page.js("window.platform.settings('platform')");const saved=await page.js(`window.platform.settings('connection-save',${JSON.stringify({revision:platform.revision,connection:{name:'本地互动回环验证',type:'chat',baseUrl:`http://127.0.0.1:${server.address().port}/v1`}})})`);
    if(saved.error)throw Error(saved.error);const connection=saved.connections.find(c=>c.name==='本地互动回环验证');
    const role=await page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);originalModels=role.meta.models;
    await models({...originalModels,chat:{...originalModels.chat,enabled:true,connectionId:connection.id,model:'local-fixture'}});
    state=await get();const comboId=`${state.renderPose}:${state.settings.outfit}:${state.settings.outfit==='work'&&state.settings.helmet?'helmet':'bare'}`;
    check('isolated generation setup uses existing library settings',!(await panel.js(`window.desket.librarySettings(${JSON.stringify({enabled:true,combos:[{id:comboId,counts:{crown:1}}]})})`)).error);
    await panel.js('window.desket.libraryGenerate()');await wait(async()=>!!held,'loopback model request');
    const cursor=JSON.stringify((await get()).dialogueCursor),waiting=await panel.js("window.desket.touch('crown')");
    check('real generation creates a cancellable touch wait',waiting.touchReplyPending===true&&(await get()).touchReplyPending===true);
    await off();state=await get();check('disabling waiter preserves the separately authorized generation',!state.touchReplyPending&&state.touchLibrary.pending===true);
    await on();check('loopback generation remains connected after plugin disable',held());
    await wait(async()=>!(await get()).touchLibrary.pending,'borrowed generation completes');state=await get();
    const rows=await panel.js('window.desket.libraryList()');
    check('late generation saves its draft without consuming or playing the cancelled touch',requestCount===1&&rows.rows.length===1&&!rows.rows[0].consumed&&!state.lastSpeech&&!state.touchReplyPending&&JSON.stringify(state.dialogueCursor)===cursor);
    const generated=await panel.js("window.desket.touch('crown')");
    check('new provider can consume a generated one-shot exactly once',generated.source==='touch-api'&&(await panel.js('window.desket.libraryList()')).rows[0].consumed===true);
    await off();await on();
    const historySize=(await get()).history.length;
    await panel.js('window.__interactionChat=window.desket.chat("你好");true');await wait(async()=>!!heldChat,'held independent chat');
    await off();heldChat();
    const chat=await panel.js('window.__interactionChat');state=await get();
    check('interaction stop neither aborts nor suppresses an independently pending chat',chat.ok===true&&state.history.length===historySize+2&&state.lastSpeech?.source==='chat'&&!state.interactionEnabled);
    await on();await off();check('another interaction stop preserves chat playback and its receipt',((await get()).lastSpeech?.source==='chat'));
    const result={textId:rows.rows[0].textId,expectedCleanliness};
    await off();await on();await panel.js(`window.desket.librarySettings(${JSON.stringify({enabled:false,combos:[{id:comboId,counts:{crown:1}}]})})`);
    await models(originalModels);originalModels=null;
    const latest=await page.js("window.platform.settings('platform')");await page.js(`window.platform.settings('connection-delete',${JSON.stringify({id:connection.id,revision:latest.revision})})`);
    return result;
  }finally{
    scene?.close();bath?.close();speech?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
  }
};

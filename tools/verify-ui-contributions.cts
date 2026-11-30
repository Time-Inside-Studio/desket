// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Called by both the source and packaged UI verifier; isolated public IPC only.
module.exports=async function({page,wait,check,toggle,identity,screenshot,phase}){
  const get=()=>page.js("window.platform.settings('ui')"),role=()=>page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);
  const open=section=>page.js(`window.PlatformSettings.openRole(${JSON.stringify(identity.characterId)},${JSON.stringify(identity.version)},${JSON.stringify(section)}).then(()=>{document.querySelectorAll('.page').forEach(n=>n.hidden=n.id!=='page-role')})`);
  if(phase==='offline'){
    // Enter through the production router so the title and selected navigation
    // belong to the visible form, as well as exercising offline role selection.
    await page.js("document.querySelector('[data-page=library]').click()");
    await wait(()=>page.js("!document.getElementById('page-library').hidden&&!!document.querySelector('#library-characters .character-card')"),'offline role library');
    await page.js("[...document.querySelectorAll('#library-characters .character-card button')].find(b=>b.textContent==='管理角色').click()");
    await wait(()=>page.js("!document.getElementById('page-role').hidden&&document.getElementById('page-title').textContent==='角色设置'"),'offline role through router');
    const original=await get();check('all UI providers including dialogue declare owned contributions',new Set(original.items.map(i=>i.owner)).size===13&&original.items.some(i=>i.owner==='business.dialogue'&&i.block==='chat'));
    await toggle('base.desktop',false);
    await wait(()=>page.js("document.querySelector('[data-page=runtime]')===null"),'runtime navigation revoked');
    await open('desktop');check('desktop stop revokes navigation launch and height while retaining independent sound settings',await page.js("document.getElementById('role-launch').hidden&&!document.querySelector('#role-settings-body [name=height]')&&!!document.querySelector('#role-settings-body [name=voiceVolume]')"));
    const stale=await page.js(`window.platform.command('start',${JSON.stringify({...identity,actionId:'launch',uiRevision:original.revision})})`);check('stale launch contribution is rejected without launching a role',!!stale.error);
    await toggle('base.desktop',true);await wait(()=>page.js("!!document.querySelector('[data-page=runtime]')&&!!document.querySelector('#role-settings-body [name=height]')"),'desktop navigation and settings restored');
    const before=await role();await open('content');await toggle('business.story',false);await toggle('base.scene',false);
    await wait(()=>page.js("!document.querySelector('[name=music-binding]')&&!!document.querySelector('[name=worldbook-enabled]')"),'only scene settings revoked');
    check('scene revoke keeps worldbook and independent memory editor',await page.js("!!document.querySelector('[name=automaticMemory]')&&document.getElementById('role-settings-body').textContent.includes('场景与音乐已停用')"));
    let r=await role();const saved=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section:'content',patch:{automaticMemory:r.meta.automaticMemory}})})`);
    check('saving remaining host content preserves revoked scene bindings',!saved.error&&JSON.stringify(saved.meta.content)===JSON.stringify(before.meta.content));
    const sceneDenied=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:saved.profileId,revision:saved.revision,platformRevision:saved.platformRevision,section:'content',patch:{automaticMemory:true,content:{scenes:{}}}})})`);check('old direct scene settings IPC is rejected',!!sceneDenied.error);
    await toggle('core.worldbook',false);await wait(()=>page.js("!document.querySelector('[name=worldbook-enabled]')"),'worldbook settings revoked');
    check('worldbook revoke leaves memory content editable',await page.js("!!document.querySelector('[name=automaticMemory]')&&!!document.querySelector('[data-contribution-id=library]')"));
    const wbDenied=await page.js(`window.platform.settings('worldbook-save',${JSON.stringify({...identity,profileId:before.profileId,revision:before.worldbook.revision,book:before.worldbook.book})})`);check('old direct worldbook write is rejected',!!wbDenied.error);
    await toggle('base.scene',true);await toggle('business.story',true);await toggle('core.worldbook',true);await wait(()=>page.js("!!document.querySelector('[name=music-binding]')&&!!document.querySelector('[name=worldbook-enabled]')"),'content contributions restored');
    r=await role();check('reenable restores saved worldbook and scene values',JSON.stringify(r.meta.content)===JSON.stringify(before.meta.content)&&JSON.stringify(r.worldbook)===JSON.stringify(before.worldbook));
    await open('behavior');await toggle('base.routine',false);await wait(()=>page.js("!document.querySelector('[name=autoSleep]')&&!!document.querySelector('[name=careMode]')"),'routine settings withdrawn');check('routine revoke preserves independent care setting',await page.js("document.querySelector('[name=careMode]').value==='standard'"));
    await toggle('base.routine',true);await wait(()=>page.js("!!document.querySelector('[name=autoSleep]')"),'routine settings restored');
    await open('desktop');await toggle('base.interaction',false);await wait(()=>page.js("!document.querySelector('[name=voiceVolume]')&&!!document.querySelector('[name=height]')"),'voice settings withdrawn');
    r=await role();const desktop=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section:'desktop',patch:{height:r.effective.height}})})`);
    check('desktop save while voice is revoked preserves voice override',!desktop.error&&desktop.effective.voiceVolume===before.effective.voiceVolume&&desktop.sources.voiceVolume==='role');
    await toggle('base.interaction',true);await wait(()=>page.js("!!document.querySelector('[name=voiceVolume]')"),'voice settings restored');
    await open('content');const memoryBefore=await role();await toggle('business.memory',false);await wait(()=>page.js("!document.querySelector('[name=automaticMemory]')"),'memory automatic setting revoked');
    check('memory disable withdraws automatic setting while worldbook and scenes remain',await page.js("!!document.querySelector('[name=worldbook-enabled]')&&!!document.querySelector('[name=music-binding]')"));
    r=await role();const contentSaved=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section:'content',patch:{content:r.meta.content}})})`);check('remaining content saves while preserving disabled automatic memory',!contentSaved.error&&contentSaved.meta.automaticMemory===memoryBefore.meta.automaticMemory);
    await open('models');check('memory disable withdraws only its model controls',await page.js("!document.querySelector('[name=memory-model]')&&!!document.querySelector('[name=chat-model]')&&!!document.querySelector('[name=presentation-model]')"));
    const blocked=await page.js(`window.platform.settings('models-list',${JSON.stringify({...identity,purpose:'memory'})})`);check('memory model discovery IPC is refused while disabled',!!blocked.error);
    r=await role();const modelPatch=structuredClone(r.meta.models);delete modelPatch.memory;const otherModels=await page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section:'models',patch:{models:modelPatch,qq:r.meta.qq}})})`);
    check('saving other models preserves revoked memory config',!otherModels.error&&JSON.stringify(otherModels.meta.models.memory)===JSON.stringify(memoryBefore.meta.models.memory));
    await toggle('business.memory',true);await wait(()=>page.js("!!document.querySelector('[name=memory-model]')"),'memory model contribution restored');
    await screenshot('12-dynamic-role-settings');
  }else if(phase==='running'){
    const ui=await get();for(const target of [{...identity,characterId:'test.unselected'},{...identity,version:'not-selected'}]){
      const result=await page.js(`window.platform.settings('ui-action',${JSON.stringify({...target,id:'library',uiRevision:ui.revision})})`);check('role contribution refuses mismatched '+(target.characterId===identity.characterId?'version':'identity'),!!result.error);
    }
    const result=await page.js(`window.platform.settings('ui-action',${JSON.stringify({...identity,id:'library',uiRevision:ui.revision})})`);check('declared role action opens only the selected running role',result.ok===true);
  }else if(phase==='empty'){
    check('all disabled plugins leave no registered UI contributions',(await get()).items.length===0);
    await wait(()=>page.js("document.querySelector('[data-page=runtime]')===null"),'empty plugin navigation');
    await page.js("document.querySelector('[data-page=settings]').click()");await wait(()=>page.js("!document.getElementById('page-settings').hidden&&document.querySelectorAll('#global-settings-tabs button').length===1"),'core connections without plugins');
    check('all disabled plugins retain connection management and resource management navigation',await page.js("document.getElementById('global-settings-tabs').textContent==='连接管理'&&!!document.querySelector('[data-page=plugins]')&&!!document.querySelector('[data-page=assets]')&&!!document.querySelector('[data-page=library]')"));
  }
};

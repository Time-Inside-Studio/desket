// @ts-nocheck — Existing JavaScript contracts need explicit types.
module.exports=async function({page,panel,wait,check,toggle,screenshot,identity}){
  const state=()=>panel.js('window.desket.get()');
  const role=()=>page.js(`window.platform.settings('role',${JSON.stringify(identity)})`);
  const save=async(section,patch,uiRevision)=>{const r=await role();return page.js(`window.platform.settings('role-save',${JSON.stringify({...identity,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section,patch,...(uiRevision===undefined?{}:{uiRevision})})})`);};
  const open=section=>page.js(`window.PlatformSettings.openRole(${JSON.stringify(identity.characterId)},${JSON.stringify(identity.version)},${JSON.stringify(section)}).then(()=>{document.querySelectorAll('.page').forEach(n=>n.hidden=n.id!=='page-role')})`);
  await open('behavior');check('care contributes an independent care mode editor',await page.js("!!document.querySelector('[name=careMode]')&&!!document.querySelector('[name=autoSleep]')"));
  const status=await page.js(`window.platform.settings('care-preview',${JSON.stringify(identity)})`);
  check('care status exposes live numbers without invoking a model',status.enabled&&Number.isFinite(status.hunger)&&!!status.owner);
  const before=await state(),preferences=(await role()).meta.character,ui=await page.js("window.platform.settings('ui')");
  check('care can disable without stopping the role',!(await toggle('business.care',false)).error&&(await page.js("window.platform.command('view')")).runtime.phase==='running');
  await wait(()=>page.js("!document.querySelector('[name=careMode]')&&!!document.querySelector('[name=autoSleep]')"),'care form withdrawal');
  const off=await state();check('disabled care preserves numbers and independent plugin services',!off.careEnabled&&!off.careOwner&&Math.abs(off.hunger-before.hunger)<.1&&off.interactionEnabled&&off.companion.memoryEnabled&&off.companion.remindersEnabled);
  check('stopped care rejects its old mode editor',!!(await save('behavior',{careMode:'light'},ui.revision)).error);
  check('stopped relationship editor cannot mutate saved preferences',!!(await save('character',{character:{address:'must-not-save'}})).error);
  const action=await panel.js("window.desket.action('feed')"),after=await state();
  check('local action remains available with frozen values and explicit paused effect',!action.error&&action.carePaused===true&&after.hunger===off.hunger&&after.energy===off.energy&&after.cleanliness===off.cleanliness);
  await open('character');check('relationship is retained read-only while its editor is withdrawn',await page.js("!document.querySelector('[name=relationship]')&&document.getElementById('role-settings-body').textContent.includes('角色默认关系')"));
  const current=await role();check('appearance persona and story can save without reopening relationship writes',!(await save('character',{persona:current.meta.persona,story:current.meta.story})).error&&JSON.stringify((await role()).meta.character)===JSON.stringify(preferences));
  check('platform legacy relationship IPC cannot bypass contribution ownership',!!(await panel.js("window.desket.character({relationship:'must-not-save'})")).error);
  check('platform legacy care mode IPC redirects to owned settings',!!(await panel.js("window.desket.settings({careMode:'light'})")).error);
  await screenshot('17-care-paused');
  check('care reenable creates a fresh owner',!(await toggle('business.care',true)).error&&(await state()).careOwner!==before.careOwner&&(await state()).careEnabled);
  check('reenable preserves relationship and care mode',JSON.stringify((await role()).meta.character)===JSON.stringify(preferences)&&(await state()).settings.careMode===before.settings.careMode);
  check('reenable does not introduce historical affection fields',!Object.hasOwn(await state(),'affection')&&!Object.hasOwn(await state(),'milestones'));
  await open('behavior');check('care editor returns with the original preference',await page.js("document.querySelector('[name=careMode]').value==='standard'"));
  return {owner:(await state()).careOwner,preferences};
};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Isolated navigation and persistence checks; no generation requests. */
module.exports=async function({panel,companion,js,wait,delay,check,shot,layout,selectTab}){
  await wait(panel,"window.__companionReady===true");
  await selectTab(panel,'memory');
  check('memory has a dedicated top level page',await js(panel,"!document.getElementById('memory').hidden&&document.getElementById('settings').hidden&&document.getElementById('memory-nav').textContent.includes('记忆总结')"));
  check('memory and events are removed from preferences',await js(panel,"document.getElementById('memory').contains(document.getElementById('event-options'))&&document.getElementById('memory').contains(document.getElementById('memory-options'))&&!document.getElementById('settings').contains(document.getElementById('memory-auto'))"));
  await js(panel,"document.getElementById('companion-options').open=false;document.getElementById('memory-options').open=false;document.getElementById('event-options').open=false;document.querySelector('.memory-jump a[href=\"#event-section\"]').click()");
  await wait(panel,"document.activeElement.id==='event-section'");await delay(350);
  check('event shortcut opens its own section without opening model settings',await js(panel,"document.getElementById('event-options').open&&!document.getElementById('companion-options').open&&!document.getElementById('memory-options').open"));
  check('memory tab and event sidebar show the selected destination',await js(panel,"document.getElementById('memory-nav').getAttribute('aria-current')==='page'&&document.querySelector('.memory-jump a[href=\"#event-section\"]').getAttribute('aria-current')==='location'"));
  check('event form is visible after normal animated scrolling',await js(panel,"(()=>{const r=document.getElementById('event-section').getBoundingClientRect(),h=document.querySelector('body>aside').getBoundingClientRect();return r.top>=h.bottom-1&&r.top<innerHeight;})()"));
  await shot(panel,'companion-events');
  await js(panel,"document.querySelector('.settings-jump a[href=\"#memory-model-options\"]').click()");
  await wait(panel,"document.activeElement.id==='memory-model-options'");await delay(350);
  check('memory summary has a direct sidebar entry and independent section',await js(panel,"document.getElementById('memory-options').open&&!document.getElementById('companion-options').open&&document.querySelector('#memory-routes form[data-role=memory]').checkVisibility()"));
  check('memory model fields and automatic summary switch are available',await js(panel,"['baseUrl','model','apiKey','enabled'].every(k=>!!document.querySelector('#memory-model-options').elements[k])&&document.getElementById('memory-auto').checkVisibility()"));
  check('memory sidebar distinguishes summary settings from events',await js(panel,"!document.querySelector('.memory-jump a[href=\"#event-section\"]').hasAttribute('aria-current')"));
  await js(panel,"(()=>{const f=document.getElementById('memory-model-options');f.elements.baseUrl.value='https://example.invalid/v1';f.elements.model.value='memory-fixture';f.dispatchEvent(new Event('input',{bubbles:true}));f.requestSubmit();})()");
  await wait(panel,"document.querySelector('#memory-model-options .route-probe-status').textContent.includes('已保存')");
  check('independent memory model form saves to the memory route',companion.store.data.routes.memory.model==='memory-fixture');
  const previousAuto=companion.store.data.automaticMemory;
  await js(panel,"document.getElementById('memory-auto').click()");
  await wait(panel,"document.getElementById('memory-auto').checked==="+!previousAuto);
  check('automatic summary switch persists without generating',companion.store.data.automaticMemory===!previousAuto&&companion.jobs.size===0);
  companion.change(d=>{d.memoryPaused=true;d.usage.memory={attempts:1,success:0,failed:1,lastError:'fixture invalid JSON'};});
  await js(panel,"document.getElementById('memory-options').open=false");await delay(60);
  await js(panel,"document.getElementById('memory-options').open=true");
  await wait(panel,"document.getElementById('memory-summary-status').textContent.includes('fixture invalid JSON')");
  check('paused summary and provider error are explained in the memory section',true);
  await shot(panel,'companion-memory');
  for(const width of [980,760]){
    panel.setSize(width,850);await delay(100);await layout(panel,'companion settings '+width);
    await js(panel,"document.querySelector('.settings-jump a[href=\"#memory-section\"]').click()");
    await wait(panel,"document.activeElement.id==='memory-section'");
    check('local memory navigation opens the memory section at '+width,await js(panel,"document.getElementById('memory-options').open"));
  }
  panel.setSize(980,780);await selectTab(panel,'companion');
  check('changing pages clears memory tab selection',await js(panel,"document.getElementById('memory-nav').getAttribute('aria-current')==='false'"));
};

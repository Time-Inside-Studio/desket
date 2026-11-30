// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Exercise the edited pages using verify_ui's isolated local stores. */
module.exports=async function({panel,js,wait,delay,check,shot,layout,selectTab,state,snapshot}){
  await selectTab(panel,'companion');
  check('daily drawer starts closed and shortcuts are removed',await js(panel,"!document.getElementById('daily-actions').open && !document.querySelector('#open-scene,#open-long-chat')"));
  await shot(panel,'layout-home');
  await js(panel,"document.querySelector('#daily-actions summary').click()");
  check('opening drawer reveals every daily interaction',await js(panel,"[...document.querySelectorAll('#daily-actions [data-action]')].length===9 && [...document.querySelectorAll('#daily-actions button')].every(b=>b.getBoundingClientRect().height>0)"));
  await shot(panel,'layout-drawer');
  await js(panel,"document.querySelector('#daily-actions summary').click()");
  check('closing drawer hides actions',await js(panel,"!document.querySelector('#daily-actions button').checkVisibility()"));
  await selectTab(panel,'interaction');
  await js(panel,"document.querySelector('.part-card').scrollIntoView({block:'start'})");
  await shot(panel,'layout-parts');
  await js(panel,"document.querySelector('#panel-parts [data-part=ears]').click()");
  await wait(panel,"document.querySelector('#interaction-feedback').textContent.includes('歇一会儿')");
  check('grouped part buttons still trigger interactions',true);
  state.settings.pose='back-standing';state.renderPose='back-standing';panel.webContents.send('state:update',snapshot());await delay(100);
  check('back view exposes back parts and hides front-only targets',await js(panel,"!document.querySelector('[data-part=back]').hidden && document.querySelector('[data-part=crown]').hidden && document.querySelector('[data-part=chest]').disabled"));
  state.settings.pose='standing';state.renderPose='standing';panel.webContents.send('state:update',snapshot());
  await selectTab(panel,'library');
  await wait(panel,"!document.querySelector('#library-local-text').disabled && document.querySelector('#library-local-combo').options.length>0");
  await shot(panel,'layout-library');
  await js(panel,"document.querySelector('#library-local-text').value='先歇一会儿。\\n今天辛苦了。';document.querySelector('#library-local-text').dispatchEvent(new Event('input'));document.querySelector('#library-local-save').click()");
  await wait(panel,"document.querySelector('#library-local-status').textContent.includes('已保存')");
  await js(panel,"document.querySelector('#library-local-scope').value='edge';document.querySelector('#library-local-scope').dispatchEvent(new Event('change'))");
  await wait(panel,"document.querySelector('#library-local-combo-wrap').hidden && !document.querySelector('#library-local-text').disabled");
  check('edge category hides clothing selector and keeps editor usable',true);
  await js(panel,"document.querySelector('#library-local-scope').value='body';document.querySelector('#library-local-scope').dispatchEvent(new Event('change'))");
  await wait(panel,"document.querySelector('#library-local-text').value.includes('今天辛苦了。')");
  check('local edits persist after switching categories',true);
  await js(panel,"document.querySelector('#library-local-reset').click()");
  await wait(panel,"document.querySelector('#library-local-status').textContent.includes('恢复默认')");
  check('restore defaults still works',true);
  for(const width of [1280,980,760,520]){
    panel.setSize(width,850);await delay(100);
    for(const page of ['companion','interaction','library','settings']){
      await selectTab(panel,page);await layout(panel,'layout '+page+' '+width);
      check(page+' fields and controls stay within viewport at '+width,await js(panel,`[...document.querySelectorAll('#${page} input,#${page} select,#${page} textarea,#${page} button')].every(e=>{const r=e.getBoundingClientRect();return !e.checkVisibility()||!r.width||r.left>=-1&&r.right<=innerWidth+1;})`));
    }
    await shot(panel,'layout-settings-'+width);
    await selectTab(panel,'library');await shot(panel,'layout-library-'+width);
  }
  panel.setSize(980,850);await selectTab(panel,'settings');
  await js(panel,"document.querySelector('.settings-jump a[href=\"#chat-options\"]').click()");
  await wait(panel,"document.activeElement.id==='chat-options'");
  check('settings sidebar opens and focuses the requested category',await js(panel,"document.querySelector('#chat-options').open && document.querySelector('.settings-jump a[href=\"#chat-options\"]').getAttribute('aria-current')==='location'"));
  await js(panel,"document.getElementById('lockPosition').click()");
  await wait(panel,"document.getElementById('lockPosition').checked");
  check('desktop setting still persists',state.settings.lockPosition===true);
  await js(panel,"document.querySelector('.settings-jump a[href=\"#desktop-options\"]').click();document.getElementById('toast').hidden=true");
  await delay(200);await shot(panel,'layout-settings');
};

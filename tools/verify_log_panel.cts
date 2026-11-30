// @ts-nocheck — Existing JavaScript contracts need explicit types.
module.exports=async({panel,modelLogs,js,wait,delay,check,shot,layout,selectTab,clipboard,confirm})=>{
  check('logs navigation immediately follows ExampleCharacter',await js(panel,"document.querySelector('#panel-nav [data-tab=bunji]').nextElementSibling.dataset.tab==='logs'"));
  await selectTab(panel,'logs');await wait(panel,'window.__modelLogsReady');
  check('default basic log level and local privacy notice',await js(panel,"document.querySelector('#model-log-level').value==='basic' && document.querySelector('#logs').textContent.includes('不会自动上传') && document.querySelector('#model-log-copy').disabled"));
  await js(panel,"document.querySelector('#model-log-level').value='detailed';document.querySelector('#model-log-level').dispatchEvent(new Event('change'))");await wait(panel,"document.querySelector('#model-log-status').textContent.includes('已开启详细')");
  const entry=modelLogs.start('dialogue',{model:'local-fixture'},['fixture-credential']);entry.request({messages:[{role:'user',content:'我被别人揍了 <script>not executable</script>'}],Authorization:'Bearer fixture-credential'});entry.response({content:'哪儿受伤了？先让我看看。',reasoning_content:'HIDDEN_LOG_THINK'});entry.note({httpStatus:200});entry.end('success');
  await wait(panel,"document.querySelectorAll('.model-log-entry').length===1");
  await js(panel,"document.querySelector('.model-log-entry').open=true");
  check('detailed logs use selectable escaped text with no scripts or credentials',await js(panel,"document.querySelector('.model-log-entry pre').textContent.includes('我被别人揍了') && !document.querySelector('.model-log-entry script') && !document.querySelector('#model-log-list').textContent.includes('fixture-credential') && !document.querySelector('#model-log-list').textContent.includes('HIDDEN_LOG_THINK')"));
  await js(panel,"document.querySelector('.model-log-entry button').click()");await wait(panel,"document.querySelector('#model-log-status').textContent.includes('已复制')");check('one-entry copy includes useful content but redacts secrets',clipboard().includes('我被别人揍了')&&!clipboard().includes('fixture-credential'));
  const failure=modelLogs.start('presentation',{model:'local-fixture'});failure.note({httpStatus:401});failure.end('error','本地模拟：未授权');
  await wait(panel,"document.querySelectorAll('.model-log-entry').length===2");check('live update preserves expanded entry',await js(panel,"document.querySelectorAll('.model-log-entry[open]').length===1"));
  await js(panel,"document.querySelector('#model-log-filter').value='issues';document.querySelector('#model-log-filter').dispatchEvent(new Event('change'));document.querySelector('#model-log-copy').click()");await delay(100);
  check('filtered batch copy excludes unrelated successful reply',clipboard().includes('未授权')&&!clipboard().includes('我被别人揍了'));
  await js(panel,"document.querySelector('#model-log-filter').value='all';document.querySelector('#model-log-filter').dispatchEvent(new Event('change'))");
  await layout(panel,'model logs');await shot(panel,'model-logs');
  panel.setSize(760,610);await delay(100);await layout(panel,'model logs minimum');await shot(panel,'model-logs-small');
  await js(panel,"document.querySelector('#model-log-level').value='off';document.querySelector('#model-log-level').dispatchEvent(new Event('change'))");await wait(panel,"document.querySelector('#model-log-status').textContent.includes('已停止')");
  const count=modelLogs.rows.length;modelLogs.start('dialogue').end('success');check('off level stops new records without deleting existing logs',count===modelLogs.rows.length);
  confirm(false);await js(panel,"document.querySelector('#model-log-clear').click()");await delay(80);check('cancel clear preserves logs',count===modelLogs.rows.length);
  confirm(true);await js(panel,"document.querySelector('#model-log-clear').click()");await wait(panel,"document.querySelectorAll('.model-log-entry').length===0");check('clear empties entries and disables copy',await js(panel,"document.querySelector('#model-log-copy').disabled"));
  modelLogs.setLevel('basic');panel.setSize(980,780);await selectTab(panel,'companion');
};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const path=require('node:path');
module.exports=async({panel,js,wait,delay,check,shot,layout,selectTab,aboutRequests,root})=>{
  const expected=require(path.join(root,'dist/runtime/about.cjs')).info();
  check('about information loads only when expanded',aboutRequests()===0);
  await selectTab(panel,'logs');await wait(panel,'window.__modelLogsReady===true');
  check('logs remain available with about collapsed',await js(panel,"!document.querySelector('#app-about').open && !!document.querySelector('#model-log-level')"));
  await js(panel,"document.querySelector('[data-tab=about]').click()");
  await wait(panel,"!document.querySelector('#about-retry').hidden");
  check('top navigation about entry directly opens and focuses the announcement',await js(panel,"document.querySelector('[data-tab=about]').getAttribute('aria-current')==='page' && !document.querySelector('#logs').hidden && document.querySelector('#app-about').open && document.activeElement===document.querySelector('#app-about>summary')"));
  check('about read errors allow retry and preserve announcement',await js(panel,"document.querySelector('#about-status').textContent.includes('重试') && document.querySelector('.about-announcement').offsetHeight>0"));
  await js(panel,"document.querySelector('#about-retry').click()");
  await wait(panel,`document.querySelectorAll('#about-components>.about-component').length===${expected.components.length}`);
  const actual=await js(panel,"({version:[...document.querySelectorAll('#about-version dd')].map(e=>e.textContent),components:[...document.querySelectorAll('#about-components>.about-component')].map(e=>e.dataset.component),notes:[...document.querySelectorAll('#about-release-notes li')].map(e=>e.textContent),announcement:[...document.querySelectorAll('.about-announcement p')].map(e=>e.textContent)})");
  check('about displays actual version, build, date and platform',JSON.stringify(actual.version)===JSON.stringify([expected.version,expected.build,expected.date,`${expected.platform} · ${expected.arch}`,expected.edition,expected.maker]));
  check('about displays every component and version note',JSON.stringify(actual.components)===JSON.stringify(expected.components.map(c=>c.id))&&JSON.stringify(actual.notes)===JSON.stringify(expected.notes));
  await js(panel,"document.querySelector('[data-component=gifuct-js]').open=true;document.querySelector('[data-component=gifuct-js]').scrollIntoView({block:'start'})");
  check('GIF decoder purpose, actual version and MIT license are visible',await js(panel,"document.querySelector('[data-component=gifuct-js]').textContent.includes('GIF 表情包解码') && document.querySelector('[data-component=gifuct-js] pre').textContent.includes('MIT') && !!document.querySelector('[data-component=js-binary-schema-parser]')"));
  await shot(panel,'about-gif-license');
  check('announcement preserves all three requested paragraphs',JSON.stringify(actual.announcement)===JSON.stringify([
    '本作品为基于示例作品游戏作品的免费同人作品，所有资源版权均属于示例作品以及其作者。',
    '本桌宠以及其示例作品的apk版本以及由 项目作者 制作（b站同名）（请不要再倒卖apk，有能力支持作者）。',
    '如果想支持一下本项目以及其余两个角色的桌宠版本（包括后续维护），大概可以支持一下爱发电（plus账号生成中）',
  ]));
  await layout(panel,'about desktop');await js(panel,"document.querySelector('#app-about').scrollIntoView({block:'start'})");await shot(panel,'about-desktop');
  const before=aboutRequests();await js(panel,"document.querySelector('#app-about').open=false");await delay(30);await js(panel,"document.querySelector('#app-about').open=true");await delay(30);
  check('reopening about reuses static metadata',aboutRequests()===before);
  await js(panel,"document.querySelector('[data-component=napcat]').open=true;document.querySelector('[data-component=napcat]').scrollIntoView({block:'start'})");
  check('NapCat license includes upstream copyright and noncommercial terms',await js(panel,"document.querySelector('[data-component=napcat] pre').textContent.includes('Copyright © 2024 Mlikiowa') && document.querySelector('[data-component=napcat] pre').textContent.includes('Non-Commercial Use')"));
  await shot(panel,'about-license');
  panel.setSize(720,780);await delay(120);await layout(panel,'about narrow');
  await js(panel,"document.querySelector('[data-component=ai]').open=true;document.querySelector('[data-component=ai]').scrollIntoView({block:'start'})");
  check('component license text remains selectable and scrollable',await js(panel,"(()=>{const e=document.querySelector('[data-component=ai] pre');return getComputedStyle(e).userSelect==='text'&&getComputedStyle(e).overflowY==='auto'&&e.scrollWidth<=e.clientWidth;})()"));
  await shot(panel,'about-narrow');
  panel.setSize(980,780);await delay(100);await js(panel,"document.querySelector('#app-about').open=false");
  check('log controls still work after viewing about',await js(panel,"document.querySelector('#model-log-level').value==='basic' && document.querySelector('#model-log-list').childNodes.length>0"));
};

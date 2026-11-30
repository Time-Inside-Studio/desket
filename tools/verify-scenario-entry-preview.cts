// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const {spawn} = require('node:child_process');
const {setTimeout:delay} = require('node:timers/promises');
const {connect,targets} = require('./close-cdp.cts');

async function run(exe,output) {
  fs.mkdirSync(output);
  const listener = net.createServer();
  await new Promise((resolve,reject) => listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port = listener.address().port;
  await new Promise(resolve => listener.close(resolve));
  const env = {...process.env};
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.ELECTRON_NO_ASAR;
  for (const [name,folder] of Object.entries({APPDATA:'appdata',LOCALAPPDATA:'localappdata',TEMP:'temp',TMP:'temp'})) {
    env[name] = path.join(output,folder);
    fs.mkdirSync(env[name],{recursive:true});
  }
  const child = spawn(exe,[`--profile-root=${path.join(output,'profile')}`,`--remote-debugging-port=${port}`],{
    env,windowsHide:true,stdio:'ignore',cwd:path.dirname(exe),
  });
  let exited = false, spawnError;
  const ending = new Promise(resolve => {
    child.once('exit',() => { exited = true; resolve(); });
    child.once('error',error => { spawnError = error; exited = true; resolve(); });
  });
  const clients = [], checks = [];
  const check = (label,result) => { assert.ok(result,label); checks.push(label); };
  async function until(callback,label,timeout = 20000) {
    const expires = Date.now()+timeout;
    while (Date.now() < expires) {
      if (exited) throw spawnError || Error(`Application exited before ${label}`);
      const result = await callback();
      if (result) return result;
      await delay(100);
    }
    throw Error(label);
  }
  async function page(query) {
    const target = await until(async () => (await targets(port).catch(() => [])).find(row => row.url.includes(query)),query,60000);
    const client = await connect(target.webSocketDebuggerUrl);
    clients.push(client);
    return client;
  }
  let failure;
  try {
    const platform = await page('/platform.html');
    await until(() => platform.js(`!!document.querySelector('#multi-chat:enabled')`),'Multi-chat button missing');
    await platform.js(`void document.getElementById('multi-chat').click()`);
    await until(() => platform.js(`!!document.querySelector('input[name="inline-chat-mode"][value="scenario"]')`),'Scenario mode missing');
    await platform.js(`void document.querySelector('input[name="inline-chat-mode"][value="scenario"]').click()`);
    await until(() => platform.js(`!!document.querySelector('#chat-open-scene-catalog:enabled')`),'Catalog button disabled');
    await platform.js(`void document.getElementById('chat-open-scene-catalog').click()`);
    const picker = await page('/scenario-library-20261124/index.html');
    const ready = () => until(() => picker.js(`document.getElementById('scene-preview')?.dataset.state==='ready'`),'Preview did not load',60000);
    await ready();
    check('Packaged catalog opens with decoded scene and role art',await picker.js(`['.preview-background','.preview-mini img'].every(selector=>document.querySelector(selector)?.naturalWidth>0)`));
    await picker.js(`(() => {const search=document.getElementById('search');search.value='Background_genba_shizaiokiba';search.dispatchEvent(new Event('input'));})()`);
    await ready();
    const variants = await picker.js(`Array.from(document.getElementById('variant').options,item=>[item.textContent,item.value])`);
    const rain = variants.find(([label]) => label==='雨天')[1];
    const day = variants.find(([label]) => label==='白天')[1];
    const variant = value => picker.js(`(() => {const field=document.getElementById('variant');field.value=${JSON.stringify(value)};field.dispatchEvent(new Event('change'));})()`);
    const art = () => picker.js(`document.querySelector('.preview-background').getAttribute('src')`);
    await variant(day); await ready(); const dayArt = await art();
    await variant(rain); await ready();
    check('Weather changes the background before entering',dayArt !== await art());
    const shot = await picker.send('Page.captureScreenshot',{format:'png'});
    fs.writeFileSync(path.join(output,'entry-preview.png'),Buffer.from(shot.data,'base64'));
    await picker.js(`document.querySelectorAll('#roster input:checked').forEach(control=>control.click())`);
    await ready();
    check('Unchecking cast leaves the background and disables entry',await picker.js(`!document.querySelector('.preview-actor') && !!document.querySelector('.preview-background') && document.getElementById('enter').disabled`));
    check('No stage or pet instance is opened by preview',!(await targets(port)).some(row => /scenario-controls-20261124|\/pet\.html/u.test(row.url)));
  } catch (error) { failure = error; }
  finally {
    for (const client of clients) client.close();
    if (!exited) child.kill();
    await ending;
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify({pass:!failure,checks,error:failure?.message},null,2));
  }
  if (failure) throw failure;
  console.log(JSON.stringify({pass:true,checks}));
}

run(path.resolve(process.argv[2]),path.resolve(process.argv[3])).catch(error => { console.error(error); process.exitCode=1; });

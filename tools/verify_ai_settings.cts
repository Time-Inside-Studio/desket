// @ts-nocheck — Existing JavaScript contracts need explicit types.
require('./character-pack-fixture.cts').install();
/* Offscreen UI checks with a loopback provider and fake credentials only. */
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs/promises'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const source=path.resolve(__dirname,'..'),root=path.resolve(process.argv.find(a=>a.startsWith('--root='))?.slice(7)||source);
const out=path.resolve(process.argv.find(a=>a.startsWith('--out='))?.slice(6)||path.join(source,'qa/ai-settings')),checks=[];
app.setPath('userData',path.join(out,'profile'));app.commandLine.appendSwitch('disable-gpu');
let window,server,state,P,busy,proof,requests=0,allowSlow=false,confirmations=0,visionFailure=false,lastSave;
const savedKey='qa-saved-only',typedKey='qa-draft-only';
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
function check(name,value){assert.ok(value,name);checks.push(name);}
async function js(code){return window.webContents.executeJavaScript(code);}
async function wait(code){for(let n=0;n<100;n++){if(await js(code))return;await delay(50);}throw new Error('Timed out: '+code);}
async function input(id,value){await js(`(()=>{const e=document.getElementById(${JSON.stringify(id)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));})()`);}
async function click(id){await js(`document.getElementById(${JSON.stringify(id)}).click()`);}
app.whenReady().then(async()=>{
  try{
    await fs.mkdir(out,{recursive:true});
    P=require(path.join(root,'dist/runtime/ai-diagnostics.cjs'));
    state={...require(path.join(root,'dist/runtime/state.cjs')).defaults(),sleeping:false,displays:[],version:'QA',greeting:'你好',events:[],shortcuts:[]};state.settings.autoSleep=false;
    server=http.createServer((req,res)=>{
      requests++;
      if(!['Bearer '+savedKey,'Bearer '+typedKey].includes(req.headers.authorization)){res.writeHead(401);res.end('provider diagnostic containing private data');return;}
      if(req.url==='/models'){res.writeHead(404);res.end();return;}
      if(req.url.endsWith('/models')){const send=()=>res.end(JSON.stringify({data:[{id:'qa-text'},{id:'qa-other'},{id:'qa-text'}]}));if(allowSlow)setTimeout(send,300);else send();return;}
      let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{
        const data=JSON.parse(body);assert.equal(data.max_tokens,2048);assert.equal(data.messages.length,1);let answer='OK';
        if(Array.isArray(data.messages[0].content)){
          if(visionFailure){res.writeHead(401);res.end('provider private diagnostic');return;}
          const png=Buffer.from(data.messages[0].content[1].image_url.url.split(',')[1],'base64'),raw=require('node:zlib').inflateSync(png.subarray(41,41+png.readUInt32BE(33))),names={'255,0,0':'红色','0,0,255':'蓝色','255,255,0':'黄色','0,180,0':'绿色'};answer=names[[...raw.subarray(1,4)].join(',')]+'，'+names[[...raw.subarray(97,100)].join(',')];}
        res.end(JSON.stringify({choices:[{message:{content:answer}}]}));
      });
    });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base=`http://127.0.0.1:${server.address().port}`;state.ai={...state.ai,baseUrl:base+'/v1',model:'saved-model'};state.hasKey=true;
    ipcMain.handle('state:get',()=>structuredClone(state));
    ipcMain.handle('ui:confirm',()=>{confirmations++;return true;});
    const Vision=require(path.join(root,'dist/runtime/vision-config.cjs'));
    for(const [channel,run] of [['ai:models',P.listModels],['ai:test',P.testConnection],['ai:vision-test',P.testVision]])ipcMain.handle(channel,async(_e,config)=>{
      busy?.abort();const controller=new AbortController();busy=controller;
      try{const prepared=P.prepare(config,state.ai,savedKey),result=await run({...prepared,signal:controller.signal});const target=Vision.identity({...prepared,baseUrl:result.baseUrl},prepared.key),visionTargetUnchanged=target===Vision.identity(prepared,prepared.key);if(channel==='ai:vision-test')proof={id:'qa-proof',target};return {ok:true,...result,visionTargetUnchanged,...(channel==='ai:vision-test'?{visionProof:proof.id}:{})};}catch(error){return {error:error.message};}
    });
    ipcMain.handle('ai:save',(_e,input)=>{lastSave=input;state.ai=Vision.save({...state.ai,...input},state.ai,input,input.apiKey?.trim()||savedKey,proof);return {ok:true};});
    ipcMain.on('ai:cancel',()=>busy?.abort());
    window=new BrowserWindow({show:false,width:980,height:880,webPreferences:{preload:path.join(root,'dist/electron/pet-preload.cjs'),sandbox:true,contextIsolation:true,offscreen:true,backgroundThrottling:false}});
    await window.loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage('panel.html'));await wait('window.__panelReady===true');
    await js("document.querySelector('[data-tab=settings]').click();document.getElementById('chat-options').open=true;document.getElementById('baseUrl').scrollIntoView()");
    const saved=JSON.stringify(state.ai),history=JSON.stringify(state.history);
    await input('baseUrl',base);await input('apiKey',typedKey);await click('fetch-models');
    check('buttons disable while listing',await js("document.getElementById('fetch-models').disabled&&document.getElementById('test-api').disabled"));
    await wait("!document.getElementById('model-picker-row').hidden");
    check('deduplicated model picker and /v1 detection',await js(`document.getElementById('model-picker').options.length===3&&document.getElementById('baseUrl').value===${JSON.stringify(base+'/v1')}`));
    await js("const picker=document.getElementById('model-picker');picker.value='qa-text';picker.dispatchEvent(new Event('change'))");
    check('select fills model without saving',await js("document.getElementById('model').value==='qa-text'")&&JSON.stringify(state.ai)===saved);
    await click('test-api');await wait("document.getElementById('api-probe-status').textContent.includes('测试成功')");
    check('test succeeds and does not create chat records',JSON.stringify(state.history)===history&&JSON.stringify(state.ai)===saved);
    check('text-only test never enables visual capability',await js("document.getElementById('vision').value==='unknown'"));
    await click('test-vision');await wait("document.getElementById('api-probe-status').textContent.includes('图片理解样例通过')");
    check('visual test requires explicit confirmation and changes draft only',confirmations===1&&await js("document.getElementById('vision').value==='supported'")&&JSON.stringify(state.ai)===saved&&JSON.stringify(state.history)===history);
    visionFailure=true;await click('test-vision');
    check('starting a visual retest preserves the previous draft capability',await js("document.getElementById('vision').value==='supported'"));
    await wait("document.getElementById('api-probe-status').textContent.includes('未授权')");
    check('failed visual retest preserves capability and saved settings without exposing provider data',await js("document.getElementById('vision').value==='supported'&&!document.getElementById('api-probe-status').textContent.includes('private')")&&JSON.stringify(state.ai)===saved);
    await js("document.getElementById('ai-form').requestSubmit()");await wait("document.getElementById('api-probe-status').textContent.includes('设置已更改')");
    check('the prior successful visual proof still verifies when saved after a failed retest',lastSave.visionProof==='qa-proof'&&state.ai.vision==='supported'&&state.ai.visionVerified===true);
    visionFailure=false;
    await js("document.getElementById('baseUrl').value+='/'");await click('test-api');await wait("document.getElementById('api-probe-status').textContent.includes('测试成功')");
    check('normalizing the same endpoint does not erase supported vision',await js("document.getElementById('vision').value==='supported'"));
    await input('model','qa-other');check('editing model invalidates visual test draft',await js("document.getElementById('vision').value==='unknown'"));
    await js("document.getElementById('vision').scrollIntoView({block:'center'})");
    window.webContents.invalidate();await delay(150);await fs.writeFile(path.join(out,'settings-success.png'),(await window.webContents.capturePage()).toPNG());
    await input('apiKey','');await click('test-api');await wait("document.getElementById('api-probe-status').textContent.includes('测试成功')");check('blank key reuses same-origin saved credential',true);
    await input('apiKey','invalid-key');await click('test-api');await wait("document.getElementById('api-probe-status').textContent.includes('未授权')");
    check('failed authentication is actionable without provider diagnostics',await js("!document.getElementById('api-probe-status').textContent.includes('private data')&&!document.getElementById('test-api').disabled"));
    await input('apiKey','');allowSlow=true;await click('fetch-models');await input('baseUrl',base+'/changed');
    await wait("!document.getElementById('fetch-models').disabled");await delay(350);
    check('editing connection cancels stale lists and leaves draft address unchanged',await js(`document.getElementById('model-picker-row').hidden&&document.getElementById('baseUrl').value===${JSON.stringify(base+'/changed')}`));
    const report={ok:true,root,checks,requests};await fs.writeFile(path.join(out,root===source?'source-check.json':'packaged-check.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report,null,2));
    server.closeAllConnections();server.close();app.exit(0);
  }catch(error){console.error(error);server?.closeAllConnections();server?.close();app.exit(1);}
}).catch(error=>{console.error(error);app.exit(1);});

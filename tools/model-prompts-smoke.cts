// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* Production IPC and renderers, isolated profile, localhost model responses only. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const Prompts=require('../dist/runtime/model-prompts.js'),State=require('../dist/runtime/state.cjs');
module.exports=async function run(h){
  const checks=[],requests=[];let server,emptyDialogue=false,emptyPlan=false;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const js=code=>h.panel().webContents.executeJavaScript(code);
  const wait=async(fn,label)=>{for(let i=0;i<160;i++){if(await fn())return;await delay(50);}throw Error('Timed out: '+label);};
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  try{
    fs.mkdirSync(h.qa,{recursive:true});
    h.setSettings({autoSleep:false,behaviorMode:'fixed'});h.companion.change(d=>{d.automaticMemory=false;d.routes.presentation.enabled=false;});
    server=http.createServer(async(req,res)=>{
      let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);requests.push(body);
      const content=body.model==='planner'?(emptyPlan?'<think>PRIVATE_PLAN</think>':JSON.stringify({expressions:['amused'],intent:'respond',interest:'topic',engagement:'normal',appearance:null})):body.model==='memory'?'{"memories":[]}':emptyDialogue?'<think>PRIVATE_DIALOGUE</think>':[{type:'text',text:'<think>PRIVATE_THOUGHT</think>'},{type:'output_text',text:'{"segments":[{"text":"嗯，我在。","emotion":"neutral"}]}'}];
      res.end(JSON.stringify({choices:[{finish_reason:'stop',message:{content,reasoning_content:'PRIVATE_REASONING'}}]}));
    });await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const baseUrl='http://127.0.0.1:'+server.address().port+'/v1';
    h.openPanel('settings');await wait(()=>h.panel()&&js('window.__panelReady&&window.__companionReady'),'settings initialization');
    await js('document.querySelector("[data-tab=settings]").click();document.querySelector("#chat-options").open=true;document.querySelector("#companion-options").open=true;document.querySelector("#memory-options").open=true');
    await wait(()=>js('[...document.querySelectorAll(".prompt-editor textarea")].length===3&&[...document.querySelectorAll(".prompt-editor textarea")].every(e=>e.value.length>0)'),'all defaults');
    check('three editors show bounded defaults without model requests',requests.length===0&&await js('[...document.querySelectorAll(".prompt-editor textarea")].every(e=>e.maxLength===3000)'));
    for(const role of ['dialogue','presentation','memory']){
      await js(`document.querySelector('[data-prompt-role="${role}"] [data-preset="general"]').click()`);
      check(role+' general preset is editable before saving',await js(`document.getElementById('${role}-prompt').value===${JSON.stringify(Prompts.presets[role].general)}&&!document.getElementById('${role}-prompt').readOnly`));
      await js(`document.querySelector('[data-prompt-role="${role}"] [data-preset="deepseek"]').click()`);
      check(role+' DeepSeek preset changes draft only',await js(`document.getElementById('${role}-prompt').value===${JSON.stringify(Prompts.presets[role].deepseek)}`)&&(role==='dialogue'?h.state.ai.prompt:h.companion.store.data.routes[role].prompt)==='');
      if(role==='dialogue'){
        await js(`document.querySelector('#baseUrl').value=${JSON.stringify(baseUrl)};document.querySelector('#model').value='deepseek-dialogue';document.querySelector('#ai-form').requestSubmit()`);
        await wait(()=>h.state.ai.prompt===Prompts.presets.dialogue.deepseek,'dialogue save');
      }else{
        await js(`(()=>{const f=document.querySelector('form[data-role="${role}"]');f.elements.provider.value='chat';f.elements.baseUrl.value=${JSON.stringify(baseUrl)};f.elements.model.value='${role==='presentation'?'planner':'memory'}';f.elements.enabled.checked=true;f.requestSubmit();})()`);
        await wait(()=>h.companion.store.data.routes[role].prompt===Prompts.presets[role].deepseek,role+' save');
      }
    }
    check('saving presets never generates and preserves token ceilings',requests.length===0&&h.state.ai.maxOutputTokens===20000&&h.companion.store.data.routes.presentation.maxOutputTokens===10000);
    check('all prompts persist to isolated storage',State.load(h.stateFile).ai.prompt===Prompts.presets.dialogue.deepseek&&JSON.parse(fs.readFileSync(h.companion.store.file,'utf8')).routes.memory.prompt===Prompts.presets.memory.deepseek);
    const blank=await js("Promise.all([window.desket.saveAI({prompt:'  '}),window.desket.companion('route:save',{role:'presentation',prompt:'  '}),window.desket.companion('route:save',{role:'memory',prompt:'  '})])");
    check('blank prompts save as defaults without generating',blank.every(r=>!r.error)&&h.state.ai.prompt===''&&h.companion.store.data.routes.presentation.prompt===''&&h.companion.store.data.routes.memory.prompt===''&&requests.length===0);
    await js(`Promise.all([window.desket.saveAI({prompt:${JSON.stringify(Prompts.presets.dialogue.deepseek)}}),window.desket.companion('route:save',{role:'presentation',prompt:${JSON.stringify(Prompts.presets.presentation.deepseek)}}),window.desket.companion('route:save',{role:'memory',prompt:${JSON.stringify(Prompts.presets.memory.deepseek)}})])`);
    for(const prompt of [null,12,'x'.repeat(3001)]){
      const value=JSON.stringify(prompt);
      const results=await js(`Promise.all([window.desket.saveAI({prompt:${value}}),window.desket.companion('route:save',{role:'presentation',prompt:${value}}),window.desket.companion('route:save',{role:'memory',prompt:${value}})])`);
      check('invalid prompt '+(typeof prompt)+' is rejected by all save endpoints',results.every(r=>r.error?.includes('3000')));
    }
    for(const role of ['dialogue','presentation','memory'])await js(`(()=>{const e=document.getElementById('${role}-prompt');e.value='未保存的${role}草稿';e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await js("document.querySelector('#model').value='other-model';document.querySelector('#model').dispatchEvent(new Event('input',{bubbles:true}));document.activeElement.blur()");
    h.companion.change(d=>{d.proactive.lastChat=Date.now();});await delay(200);
    check('background refresh and model changes preserve all unsaved drafts',await js(`[...document.querySelectorAll('.prompt-editor textarea')].every(e=>e.value.startsWith('未保存的'))`));
    await h.panel().loadFile(require('../dist/runtime/renderer-page.cjs').rendererPage('panel.html'));await wait(()=>js('window.__panelReady&&window.__companionReady'),'settings reload');
    await js('document.querySelector("[data-tab=settings]").click();document.querySelector("#chat-options").open=true;document.querySelector("#companion-options").open=true;document.querySelector("#memory-options").open=true');
    await wait(()=>js(`document.querySelector('#memory-prompt').value===${JSON.stringify(Prompts.presets.memory.deepseek)}`),'restored prompts');
    check('reloaded editors restore independently saved presets',await js(`[...document.querySelectorAll('.prompt-editor textarea')].every(e=>e.value===DesketModelPrompts.presets[e.closest('.prompt-editor').dataset.promptRole].deepseek)`));
    for(const role of ['dialogue','presentation','memory']){
      await js(`document.querySelector('[data-prompt-role="${role}"] details').open=true`);
      await wait(()=>js(`document.querySelector('[data-prompt-role="${role}"] pre').textContent.includes('以下为当前固定')`),role+' rules');
    }
    check('read-only rule views make no model requests',requests.length===0);
    await js("document.querySelector('[data-prompt-role=dialogue]').scrollIntoView({block:'start'})");await delay(120);
    fs.writeFileSync(path.join(h.qa,'dialogue-prompt-settings.png'),(await h.panel().webContents.capturePage()).toPNG());
    await js("document.querySelector('[data-tab=memory]').click();document.querySelector('[data-prompt-role=memory]').scrollIntoView({block:'start'})");await delay(120);
    fs.writeFileSync(path.join(h.qa,'memory-prompt-settings.png'),(await h.panel().webContents.capturePage()).toPNG());
    await js("document.querySelector('[data-tab=settings]').click();document.querySelector('[data-prompt-role=presentation]').scrollIntoView({block:'start'})");await delay(120);
    fs.writeFileSync(path.join(h.qa,'planning-prompt-settings.png'),(await h.panel().webContents.capturePage()).toPNG());
    h.panel().hide();
    let before=requests.length,result=await h.sendChat('你好。');
    check('real chat uses one planning request and one dialogue request',result.ok&&requests.length===before+2);
    check('real requests carry independently saved prompts and budgets',requests[before].messages[0].content.includes(Prompts.presets.presentation.deepseek)&&requests[before].max_tokens===10000&&requests[before+1].messages[0].content.includes(Prompts.presets.dialogue.deepseek)&&requests[before+1].max_tokens===20000);
    check('completed thought wrappers and text parts produce only visible dialogue',result.text==='嗯，我在。'&&!JSON.stringify(result).includes('PRIVATE_'));
    before=requests.length;await h.companion.command('memory:remember',{text:'你好。'});
    check('memory route uses its own preset and accepts an empty memory array',requests.length===before+1&&requests.at(-1).messages[0].content.includes(Prompts.presets.memory.deepseek)&&h.companion.store.data.memories.length===0);
    emptyPlan=true;before=requests.length;result=await h.sendChat('你在吗？');
    check('empty planning falls back locally without blocking dialogue or retrying',result.ok&&requests.length===before+2&&h.lastSpeech().moodDiagnostic.fallback);
    emptyPlan=false;emptyDialogue=true;before=requests.length;const history=JSON.stringify(h.state.history);result=await h.sendChat('再说一句。');
    check('reasoning-only dialogue returns labeled local fallback without committing a successful turn',result.fallback&&result.error&&!result.error.includes('PRIVATE_')&&requests.length===before+2&&JSON.stringify(h.state.history)===history&&h.lastSpeech().source==='local-fallback'&&!h.lastSpeech().appearanceEvent);
    check('renderer console is free of errors',h.errors.length===0);
    const report={ok:true,checks,requests:requests.length};fs.writeFileSync(path.join(h.qa,'model-prompts-report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));h.finish(0);
  }catch(error){const report={ok:false,checks,error:error.stack,consoleErrors:h.errors};fs.mkdirSync(h.qa,{recursive:true});fs.writeFileSync(path.join(h.qa,'model-prompts-report.json'),JSON.stringify(report,null,2));console.error(error.stack);h.finish(1);}
  finally{server?.closeAllConnections();server?.close();}
};

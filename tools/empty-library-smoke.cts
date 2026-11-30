// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async ctx=>{
  const checks=[],js=code=>ctx.panel().webContents.executeJavaScript(code),delay=ms=>new Promise(r=>setTimeout(r,ms));
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  async function wait(code){for(let i=0;i<200;i++){if(await js(code))return;await delay(40);}throw Error('Timed out: '+code);}
  try{
    check('empty engine has no bundled character',ctx.characterLibrary.builtin===null&&ctx.characterLibrary.view().items.length===0);
    check('empty engine starts without initializing role state or canon',!Object.keys(require.cache).some(file=>/[\\/]dist[\\/]runtime[\\/](?:state|canon)\.cjs$/.test(file)));
    await wait('document.getElementById("character-package-current").textContent.includes("尚未加载")');
    check('empty engine opens the real import UI',await js('document.getElementById("character-package-select").options.length===0'));
    await js('document.fonts.ready.then(()=>true)');await delay(250);
    try{fs.writeFileSync(path.join(ctx.QA,'empty-before-import.png'),(await ctx.panel().webContents.capturePage()).toPNG());}catch(error){fs.writeFileSync(path.join(ctx.QA,'empty-capture-error.txt'),String(error));}
    await js('document.getElementById("character-package-import").click()');await wait('!document.getElementById("character-package-preview").hidden');
    check('external ExampleCharacter is previewed from the empty engine',await js('document.getElementById("character-package-preview-text").textContent.includes("示例角色")'));
    await js('document.getElementById("character-package-install").click()');await wait('document.getElementById("character-package-preview").hidden&&!document.getElementById("character-package-install").disabled');
    check('external package is installed without a builtin',ctx.characterLibrary.view().items.length===1&&!ctx.characterLibrary.view().items[0].builtin);
    await js('document.getElementById("character-package-switch").click()');await wait('!document.getElementById("character-package-switch").disabled');
    check('empty engine saves the imported ExampleCharacter selection',ctx.characterLibrary.registry.activeId==='example-work.bunji'&&ctx.characterLibrary.registry.activeVersion===ctx.characterLibrary.registry.packages['example-work.bunji'].current);
    fs.writeFileSync(path.join(ctx.globalDir,'shared-settings.json'),JSON.stringify({version:1,settings:{},ai:{model:'shared-independent-model'},routes:{},image:{}}));
    check('empty import UI has no renderer errors',ctx.errors.length===0);
    fs.writeFileSync(path.join(ctx.QA,'empty.json'),JSON.stringify({ok:true,step:'empty',starts:true,checks,issues:[],rendererErrors:ctx.errors},null,2));ctx.app.exit(0);
  }catch(error){fs.writeFileSync(path.join(ctx.QA,'empty.json'),JSON.stringify({ok:false,step:'empty',checks,error:error.stack},null,2));ctx.app.exit(1);}
};

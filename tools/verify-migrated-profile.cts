// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unused-vars */
'use strict';
// Acceptance of an explicitly copied private profile. No synthetic business
// records are written and no connection credentials or content are printed.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),net=require('node:net'),crypto=require('node:crypto'),{spawn}=require('node:child_process');
const L=require('../dist/runtime/platform/update-layout.cjs'),F=require('../dist/runtime/platform/update-files.cjs'),CDP=require('./close-cdp.cts'),copy=require('./migrate-daily-profile.cts');
const delay=ms=>new Promise(r=>setTimeout(r,ms)),hash=b=>crypto.createHash('sha256').update(b).digest('hex');
async function free(){const server=net.createServer();await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port;await new Promise(r=>server.close(r));return [2049,3659,4045,5060,5061,6000,6566,6665,6666,6667,6668,6669,6697,10080].includes(port)?free():port;}
async function wait(fn,label){const deadline=Date.now()+45000;while(Date.now()<deadline){try{const result=await fn();if(result)return result;}catch{}await delay(150);}throw Error('Timeout: '+label);}
async function run(){
 const [engineArg,manifestArg,outArg]=process.argv.slice(2);const engine=path.resolve(engineArg),manifest=JSON.parse(fs.readFileSync(manifestArg,'utf8')),out=path.resolve(outArg),entry=process.argv.find(a=>a.startsWith('--entry='))?.slice(8),software=process.argv.includes('--software-rendering');
 assert.equal(manifest.format,'pet-profile-copy');assert.ok(!fs.existsSync(out));fs.mkdirSync(out,{recursive:true});const boot=L.bootstrap(engine),selected=L.read(path.join(engine,'update-state/selection.json'));
 assert.equal(boot.profileRoot,manifest.destination);const data=path.join(boot.profileRoot,'appdata','ExampleCharacterPetPlatformV1Dev'),baseline=new Map(manifest.businessFiles.map(row=>[row.path,fs.readFileSync(path.join(manifest.backup,row.path))])),checks=[],launches=[];
 const check=(name,value)=>{assert.ok(value,name);checks.push(name);fs.writeFileSync(path.join(out,'progress.json'),JSON.stringify(checks,null,2));};
 check('all copied business originals are present before launch',manifest.businessFiles.every(row=>fs.existsSync(path.join(boot.profileRoot,row.path))));
 const index=JSON.parse(fs.readFileSync(path.join(data,'platform-profiles.json'))),identities=index.profiles,companion=JSON.parse(fs.readFileSync(path.join(data,'companion.json')));
 check('copied role identities match original private backup',JSON.stringify(index)===JSON.stringify(JSON.parse(baseline.get('appdata/ExampleCharacterPetPlatformV1Dev/platform-profiles.json'))));
 for(let attempt=0;attempt<2;attempt++){
  const port=await free(),inspector=await free();fs.writeFileSync(path.join(engine,'update-state/probe-request.json'),JSON.stringify({format:'pet-platform-update-probe',schemaVersion:1,renderPort:port,inspectPort:inspector}));
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;delete env.ELECTRON_NO_ASAR;
  // A supplied compatibility CMD already owns its single rendering flag.
  const args=['--headless','--probe',...(software&&!entry?['--software-rendering']:[])],child=spawn(entry?'cmd.exe':path.join(engine,'PlatformLauncher.exe'),entry?['/d','/c',path.resolve(entry),...args]:args,{env,windowsHide:true,stdio:'ignore'});let exit;const ended=new Promise(resolve=>child.once('exit',code=>{exit=code;resolve();}));let main,page,panel;
  try{
   main=await CDP.connect((await wait(async()=>(await CDP.targets(inspector))[0],'inspector')).webSocketDebuggerUrl);
   await wait(()=>main.js('typeof process.mainModule?.require==="function"'),'ordinary main module ready');
   // Block external model/QQ/image traffic in this owned acceptance process,
   // leaving all copied connection settings and encrypted bytes unchanged.
   await main.js('(()=>{global.__migrationBlockedRequests=0;const deny=()=>{global.__migrationBlockedRequests++;throw Error("Offline private-profile acceptance");};global.fetch=async()=>deny();for(const name of ["node:http","node:https"]){const m=process.mainModule.require(name);m.request=deny;m.get=deny;}const e=process.mainModule.require("electron"),block=()=>e.session.defaultSession.webRequest.onBeforeRequest({urls:["http://*/*","https://*/*","ws://*/*","wss://*/*"]},(_details,callback)=>callback({cancel:true}));if(e.app.isReady())block();else e.app.once("ready",block);return true;})()');
   page=await CDP.connect((await wait(async()=>(await CDP.targets(port)).find(t=>t.url.endsWith('/platform.html')),'platform')).webSocketDebuggerUrl);await wait(()=>page.js('window.__platformReady===true'),'platform ready');
   const v=await page.js('window.platform.command("view")');check('launch '+(attempt+1)+' retains registered role ownership without restore errors',!v.error&&!v.errors?.length&&!v.restoreErrors?.length&&identities.every(p=>v.items.some(i=>i.characterId===p.characterId)));
   for(const identity of identities){
    const item=v.items.find(i=>i.characterId===identity.characterId),start=await page.js('window.platform.command("start",'+JSON.stringify({characterId:identity.characterId,version:item.version})+')');check('launch '+(attempt+1)+' starts copied role with same profile identity',start.ok===true&&(await page.js('window.platform.command("view")')).instances.some(i=>i.profileId===identity.profileId&&i.characterId===identity.characterId&&i.phase==='running'));
    await page.js('window.platform.settings("open-content",'+JSON.stringify({characterId:identity.characterId,version:item.version,tab:'memory'})+')');
    panel=await CDP.connect((await wait(async()=>(await CDP.targets(port)).find(t=>t.url.includes('/panel.html')),'memory panel')).webSocketDebuggerUrl);await wait(()=>panel.js('window.__companionReady===true'),'companion ready');const live=await panel.js('window.desket.companion("view")');
    const expectedRoot=require('../dist/runtime/character-pack.cjs').storageRoot(data,identity.characterId),expected=JSON.parse(fs.readFileSync(path.join(manifest.backup,path.relative(boot.profileRoot,path.join(expectedRoot,'companion.json'))))),expectedTexts=expected.memories.map(m=>hash(m.text)).sort();
    check('launch '+(attempt+1)+' reads copied memory through actual UI service',!live.error&&JSON.stringify(live.memoryItems.map(m=>hash(m.text)).sort())===JSON.stringify(expectedTexts));panel.close();panel=null;
   }
   check('launch '+(attempt+1)+' forwards the selected rendering mode',await main.js('process.argv.includes("--software-rendering")')===software);launches.push({attempt:attempt+1,buildId:selected.buildId,profileRoot:boot.profileRoot,mode:software?'software':'ordinary',entry:entry?path.resolve(entry):path.join(engine,'PlatformLauncher.exe'),blockedRequests:await main.js('global.__migrationBlockedRequests'),safeStorageAvailable:await main.js('process.mainModule.require("electron").safeStorage.isEncryptionAvailable()')});
   await main.js('setImmediate(()=>process.mainModule.require("electron").app.quit());true');
  }catch(error){try{await main?.js('setImmediate(()=>process.mainModule.require("electron").app.quit());true');}catch{}throw error;}finally{panel?.close();page?.close();main?.close();}
  await Promise.race([ended,delay(15000)]);check('launch '+(attempt+1)+' saves and exits normally',exit===0);
 }
 check('original source still matches pre-migration private inventory',JSON.stringify(copy.inventory(manifest.source))===JSON.stringify(manifest.sourceFiles));
 check('private original backup remains byte-identical',JSON.stringify(copy.inventory(manifest.backup))===JSON.stringify(manifest.sourceFiles));
 const changed=[];for(const [relative,bytes]of baseline){const file=path.join(boot.profileRoot,relative);check('original business file retained: '+relative,fs.existsSync(file));const after=fs.readFileSync(file);if(hash(after)!==hash(bytes)){changed.push(relative);if(relative.endsWith('.jsonl'))check('original journal rows retained: '+relative,after.subarray(0,bytes.length).equals(bytes));
   else {const name=path.basename(relative).replace(/\.bak$/,''),allowed={'platform-settings.json':['launchHistory','multiRole'],'state.json':['lastUpdated','hunger','energy','cleanliness'],'touch-library.json':['revision','day']}[name];assert.ok(allowed,'Unexplained changed business file');
    // Normal save rotates the former main file into .bak. The historical .bak
    // remains in the immutable private backup; compare active rotations with
    // the original main business values, rather than the older backup state.
    const reference=relative.endsWith('.bak')?baseline.get(relative.slice(0,-4))||bytes:bytes,a=JSON.parse(reference),b=JSON.parse(after);if(name==='platform-settings.json'){delete a.multiRole?.roster;delete b.multiRole?.roster;allowed.splice(allowed.indexOf('multiRole'),1);}if(name==='state.json'){check('saved desktop coordinates remain finite after actual DPI reflow: '+relative,b.bounds&&Object.keys(b.bounds).sort().join(',')==='x,y'&&Number.isFinite(b.bounds.x)&&Number.isFinite(b.bounds.y));delete a.bounds;delete b.bounds;}for(const key of allowed){delete a[key];delete b[key];}check('all non-runtime business values preserved: '+relative,JSON.stringify(a)===JSON.stringify(b));}
  }}
 const credentialFiles=manifest.businessFiles.filter(r=>/(?:^|\/)(?:platform-credentials\/[^/]+\.bin|credential\.bin|companion-[^/]+\.bin)$/.test(r.path));
 check('encrypted credential bytes are preserved',credentialFiles.every(row=>hash(fs.readFileSync(path.join(boot.profileRoot,row.path)))===row.sha256));
 const report={ok:true,checks,launches,buildId:selected.buildId,profileRoot:boot.profileRoot,sourceUnchanged:true,backupVerified:true,originalFiles:baseline.size,changedOriginalPaths:changed,profileCount:identities.length,memoryCount:companion.memories.length,credentialFiles:credentialFiles.length,credentials:'encrypted bytes preserved; no stored credentials in source means decryption not applicable; external services excluded',scope:'real managed candidate, two launches, no synthetic messages, original data and private backup retained'};fs.writeFileSync(path.join(out,'report.json'),JSON.stringify(report,null,2));console.log(JSON.stringify({ok:true,checks:checks.length,profiles:identities.length,memories:companion.memories.length}));
}
run().catch(error=>{console.error(error.stack);process.exitCode=1;});

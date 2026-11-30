// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Current two-role production IPC and renderer forms. Dialog responses are
// injected only into this owned QA host; no native-input claim is made here.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
module.exports=async function({out,root,identity,toji,a,b,invoke,page,library,settings,platform,check,scenario,wait}){
  const ids=[identity,{characterId:toji.characterId,version:toji.version}];
  const ok=async(action,input={})=>{const r=await settings(action,input);assert.ok(!r.error,JSON.stringify(r));return r;};
  const save=async(id,section,patch)=>{const r=await ok('role',id);return ok('role-save',{...id,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section,patch});};
  scenario('basic-use-two-role-configuration');
  const profiles=await Promise.all(ids.map(id=>ok('role',id)));check('ExampleCharacter and ExampleCharacterB have distinct primary identities',profiles[0].profileId!==profiles[1].profileId);
  let p=await ok('platform');await ok('defaults',{revision:p.revision,patch:{height:390,voiceSound:false}});
  await save(ids[1],'desktop',{height:412,lockPosition:false,lockSize:false});const beforePeer=await ok('role',ids[1]);
  await save(identity,'desktop',{height:401,lockPosition:false,lockSize:false});let r=await ok('role',identity);
  check('A override leaves B settings and profile identity unchanged',r.effective.height===401&&JSON.stringify((await ok('role',ids[1])).effective)===JSON.stringify(beforePeer.effective));
  await invoke(`(()=>{const e=process.mainModule.require('electron'),old=e.dialog.showMessageBox;global.__basicChoice=2;e.dialog.showMessageBox=(w,o)=>o.message==='有未保存的设置'?Promise.resolve({response:global.__basicChoice}):old(w,o);return true;})()`);
  await page.js(`window.PlatformSettings.openRole(${JSON.stringify(identity.characterId)},${JSON.stringify(identity.version)},'desktop')`);
  await page.js("document.querySelector('[name=height]').value='419';true");
  check('cancel keeps dirty role form and committed A height',await page.js('window.PlatformSettings.leave()')===false&&(await ok('role',identity)).effective.height===401&&await page.js('window.PlatformSettings.hasUnsavedChanges()'));
  await invoke('global.__basicChoice=1;true');check('discard leaves both committed roles intact',await page.js('window.PlatformSettings.leave()')===true&&(await ok('role',identity)).effective.height===401&&(await ok('role',ids[1])).effective.height===412);
  await page.js(`window.PlatformSettings.openRole(${JSON.stringify(identity.characterId)},${JSON.stringify(identity.version)},'desktop')`);await page.js("document.querySelector('[name=height]').value='423';true");await invoke('global.__basicChoice=0;true');
  check('save while leaving commits only the displayed role',await page.js('window.PlatformSettings.leave()')&&(await ok('role',identity)).effective.height===423&&(await ok('role',ids[1])).effective.height===412);
  await page.js("(()=>{const c=document.querySelector('[name=override-height]');c.checked=false;c.dispatchEvent(new Event('change'));return true;})()");
  check('removing override restores platform inheritance while B override stays fixed',await page.js('window.PlatformSettings.leave()')&&(r=await ok('role',identity)).sources.height==='platform'&&r.effective.height===390&&(await ok('role',ids[1])).effective.height===412);await page.js('window.PlatformSettings.clear();true');
  scenario('basic-use-version-import-and-group');
  const malformed=path.join(out,'invalid-pack');fs.mkdirSync(malformed);fs.writeFileSync(path.join(malformed,'character-pack.json'),'{invalid-owned-fixture');
  const before=await platform(),bad=await page.js(`window.platform.command('identify',{path:${JSON.stringify(malformed)}})`);
  check('malformed import returns an error without changing running instances',!!bad.error&&(await platform()).instances.every((r,n)=>r.instanceId===before.instances[n].instanceId)&&fs.readFileSync(path.join(malformed,'character-pack.json'),'utf8')==='{invalid-owned-fixture');
  const pv=await library('identify',{path:path.resolve(root,'..','角色包','示例角色B-1.2.0')});await library('install',{token:pv.token});
  const other={characterId:toji.characterId,version:'1.2.0'},otherSettings=await ok('role',other);
  check('two fixed versions share ExampleCharacterB profile without changing active pinned version',otherSettings.profileId===beforePeer.profileId&&otherSettings.effective.height===412&&(await platform()).instances.find(r=>r.instanceId===b.instanceId).version===toji.version);
  const blocked=await page.js(`window.platform.command('start',${JSON.stringify(other)})`);check('another version cannot replace a running writer',!!blocked.error&&(await platform()).instances.find(r=>r.instanceId===b.instanceId).version===toji.version);
  const assets=await ok('assets'),groupResult=await ok('group-save',{name:'B02 隔离测试作品',revision:assets.revision}),group=groupResult.groups.find(g=>g.name==='B02 隔离测试作品');
  const groupFailure=await settings('role-group',{...other,groupId:group.id,revision:groupResult.revision});check('regrouping through another installed version is blocked while its role runs',!!groupFailure.error&&(await ok('role',ids[1])).groupId===beforePeer.groupId);
  // The peer remains live across a normal version switch and membership change.
  await library('stop',{instanceId:b.instanceId});p=await ok('platform');await ok('role-group',{...other,groupId:group.id,revision:p.revision});
  check('stopped role changes membership without changing A identity or writer',(await ok('role',other)).groupId===group.id&&(await platform()).instances.some(r=>r.instanceId===a.instanceId&&r.leaseHeld));
  const media=path.join(out,'basic-use-shared-media');fs.mkdirSync(media);fs.copyFileSync(path.join(root,'assets/icon.png'),path.join(media,'scene.png'));
  await invoke(`(()=>{const d=process.mainModule.require('electron').dialog;global.__basicOldOpen=d.showOpenDialog;d.showOpenDialog=async()=>({canceled:false,filePaths:[${JSON.stringify(media)}]});return true;})()`);
  let asset;try{const preview=await ok('asset-preview',{scope:'group',groupId:group.id,name:'B02 隔离共享素材'}),installed=await ok('asset-install',{token:preview.token});asset=installed.items.find(item=>item.name==='B02 隔离共享素材');}finally{await invoke('process.mainModule.require("electron").dialog.showOpenDialog=global.__basicOldOpen;true');}
  check('shared asset belongs only to the chosen group',!!asset&&(await ok('role',other)).assets.some(item=>item.id===asset.id)&&!(await ok('role',identity)).assets.some(item=>item.id===asset.id));
  p=await ok('platform');await ok('role-group',{...other,groupId:'ungrouped',revision:p.revision});check('leaving a group removes its shared asset from the role',!(await ok('role',other)).assets.some(item=>item.id===asset.id)&&(await ok('assets')).items.some(item=>item.id===asset.id));
  p=await ok('platform');await ok('role-group',{...other,groupId:group.id,revision:p.revision});check('returning to the group restores asset availability',(await ok('role',other)).assets.some(item=>item.id===asset.id));
  const next=await library('start',other);check('new fixed version reacquires same ExampleCharacterB profile with fresh instance',(await platform()).instances.some(r=>r.instanceId===next.instanceId&&r.profileId===beforePeer.profileId)&&next.instanceId!==b.instanceId);await library('stop',{instanceId:next.instanceId});
  p=await ok('platform');await ok('role-group',{...ids[1],groupId:beforePeer.groupId,revision:p.revision});Object.assign(b,await library('start',ids[1]));
  scenario('basic-use-memory-ownership');
  const snapshots=[];
  for(const id of ids){await ok('open-content',{...id,tab:'memory'});const state=await wait(()=>invoke(`(async()=>{const e=process.mainModule.require('electron'),windows=e.BrowserWindow.getAllWindows();for(const w of windows.filter(w=>w.webContents.getURL().includes('/panel.html'))){if(!await w.webContents.executeJavaScript('window.__panelReady===true&&window.__companionReady===true'))continue;const s=await w.webContents.executeJavaScript('window.desket.get()');if(s.characterPack.characterId===${JSON.stringify(id.characterId)})return {wc:w.webContents.id,characterId:s.characterPack.characterId};}return null;})()`),'owned role panel ready');
    const result=await invoke(`(async()=>{const e=process.mainModule.require('electron'),w=e.webContents.fromId(${state.wc});return w.executeJavaScript(${JSON.stringify(`(async()=>{const v=await window.desket.companion('view');return window.desket.companion('memory:save',{memoryOwner:v.memoryOwner,memoryContext:v.memoryContext,reminderOwner:v.reminderOwner,revision:v.revision,text:'B02 isolated memory '+${JSON.stringify(id.characterId)},pinned:true});})()`)});})()`);assert.ok(!result.error,JSON.stringify(result));snapshots.push(state);
  }
  for(const s of snapshots){const memories=await invoke(`process.mainModule.require('electron').webContents.fromId(${s.wc}).executeJavaScript("window.desket.companion('view').then(v=>v.memoryItems.map(m=>m.text))")`);check('memory belongs only to '+s.characterId,memories.includes('B02 isolated memory '+s.characterId)&&ids.filter(id=>id.characterId!==s.characterId).every(id=>!memories.includes('B02 isolated memory '+id.characterId)));}
};

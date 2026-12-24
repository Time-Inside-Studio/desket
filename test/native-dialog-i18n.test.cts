// @ts-nocheck — Dialog bridges verify localization without opening native windows.
const {test}=require('node:test'),assert=require('node:assert/strict');
const Native=require('../dist/runtime/platform/native-dialog-i18n.cjs');
const {createPackageController}=require('../dist/runtime/platform/package-controller.cjs');
const {createConfirmation}=require('../dist/runtime/confirmation.cjs');
const WorldbookController=require('../dist/runtime/worldbook-controller.cjs');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

test('native dialog catalogs have matching keys and preserve inserted author content',()=>{
  const placeholders=text=>[...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match=>match[1]).sort();
  const base=Native.catalogs['zh-CN'];for(const locale of ['zh-HK','zh-TW','en']){
    assert.deepEqual(Object.keys(Native.catalogs[locale]).sort(),Object.keys(base).sort());
    for(const key of Object.keys(base))assert.deepEqual(placeholders(Native.catalogs[locale][key]),placeholders(base[key]),locale+': '+key);
  }
  for(const key of Object.keys(base))assert.match(key,/^native-[a-z0-9-]+$/);
  const original='作者原文 {{other}} $&';
  const result=Native.text('en',($)=>$['native-import-story-details'],{author:original,actors:'角色原名',description:original});
  assert.match(result,/Author:/);assert.equal(result.split(original).length,3);assert.match(result,/角色原名/);
  assert.equal(Native.text('fr',($)=>$['native-cancel']),'取消');
  const translate=selector=>Native.text('en',selector);
  assert.equal(Native.translateKnownMessage('未知来源',translate),'未知来源');
  assert.equal(Native.translateKnownMessage('__proto__',translate),'__proto__');
  assert.equal(Native.translatePhase('constructor',translate),'constructor');
  assert.equal(Native.text('en',($)=>$['native-notice-settings-resync'],{names:'原角色、{{other}}'}),'Settings were saved. These characters need to be synchronized again: 原角色、{{other}}');
});

test('native selectors refer to existing flat resources',()=>{
  const root=path.join(__dirname,'../src/runtime'),catalog=Native.catalogs['zh-CN'];
  const visit=dir=>{for(const entry of fs.readdirSync(dir,{withFileTypes:true})||[]){
    const file=path.join(dir,entry.name);
    if(entry.isDirectory()){if(entry.name!=='locales')visit(file);continue;}
    if(!entry.name.endsWith('.cts'))continue;
    for(const match of fs.readFileSync(file,'utf8').matchAll(/\$\[['"](native-[a-z0-9-]+)['"]\]/g))assert.ok(Object.hasOwn(catalog,match[1]),`${file}: ${match[1]}`);
  }};
  visit(root);
});

test('platform IPC translates known errors in the current language and preserves details and unknown messages',async()=>{
  const {createPlatformCommandRouter}=require('../dist/runtime/platform/command-router.cjs');
  const handlers=new Map(),details={author:'作者原文'},unknown={error:'第三方原始错误',details};let locale='en',closed=0;
  const router=createPlatformCommandRouter({app:{once(){}},ipcMain:{handle:(channel,handler)=>handlers.set(channel,handler)},trusted:event=>event.trusted,fromEditor:()=>false,
    startupCore:Promise.resolve(),startupServices:Promise.resolve(),activity:{enter:()=>({close(){closed++;}})},
    translate:selector=>Native.text(locale,selector),stopChatText(){}});
  router.bind('platform:library',async(_event,command)=>{
    if(command==='returned')return {error:'平台正在停止',code:'STOPPING',details};
    if(command==='thrown'){const error=Error('共同聊天服务尚未就绪');error.code='NOT_READY';error.details=details;throw error;}
    if(command==='unknown')return unknown;
    return {ok:true};
  });
  const handler=handlers.get('platform:library'),event={trusted:true};
  const returned=await handler(event,'returned');assert.equal(returned.error,'The platform is stopping');assert.equal(returned.code,'STOPPING');assert.equal(returned.details,details);
  locale='zh-TW';const thrown=await handler(event,'thrown');assert.equal(thrown.error,'共同聊天服務尚未就緒');assert.equal(thrown.code,'NOT_READY');assert.equal(thrown.details,details);
  assert.equal(await handler(event,'unknown'),unknown);assert.equal((await handler({trusted:false},'returned')).error,'請從平臺管理視窗操作');
  assert.equal((await handler(event,'success')).ok,true);assert.equal(closed,4);
});

test('desktop fixed notices use the active language',async()=>{
  let locale='en';const notices=[];
  const context={module:{exports:{}},smoke:false,quitting:false,owned:{run:fn=>fn()},companion:{qq:{tick:async()=>{throw Error('unavailable');}}},
    nativeUi:source=>Native.text(locale,source),notify:message=>notices.push(message)};
  const {qqCheck}=require('../dist/runtime/role-periodic.cjs').createPeriodic({...context,live:context});
  qqCheck();await new Promise(resolve=>setImmediate(resolve));
  locale='zh-HK';qqCheck();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(notices[0],'Could not process the QQ queue. Check disk space.');
  assert.equal(notices[1],'QQ 隊列處理失敗，請檢查磁盤空間');
});

test('package file pickers translate titles and filters without changing selection behavior',async()=>{
  let locale='en',last,checks=0;const dialog={showOpenDialog:async(_owner,options)=>(last=options,{canceled:true}),showSaveDialog:async(_owner,options)=>(last=options,{canceled:true})};
  const run=createPackageController({service:{snapshot:()=>({})},dialog,window:()=>({}),copyText(){},translate:source=>Native.text(locale,source)});
  assert.deepEqual(await run('select-import-files',{},()=>checks++),{cancelled:true});assert.equal(last.title,'Choose package files (dependencies may be selected together)');assert.equal(last.filters[0].name,'Companion package');assert.deepEqual(last.filters[0].extensions,['petpkg']);
  locale='zh-TW';assert.deepEqual(await run('snapshot-export',{},()=>checks++),{cancelled:true});assert.match(last.title,/匯出/);assert.equal(last.defaultPath,'packages.pet-package-snapshot');assert.equal(checks,2);
});

test('group chat backup dialogs use selectors and retain their file format',async()=>{
  const source=fs.readFileSync(path.join(__dirname,'../src/runtime/shared-chat/host.cts'),'utf8');
  const excerpt=source.slice(source.indexOf("  if(command==='backup')"),source.indexOf("  throw Error('未知操作')"));
  let language='en',options;
  const nativeText=(selector,values)=>Native.text(language,selector,values);
  const dialog={showSaveDialog:async(_owner,value)=>(options=value,{canceled:true}),showOpenDialog:async(_owner,value)=>(options=value,{canceled:true})};
  const context={module:{exports:{}},nativeText,dialog,host:{window:()=>({})},ticket:null,mustIdle(){}};
  vm.runInNewContext(`module.exports=async function(command){${excerpt}}`,context);
  assert.equal((await context.module.exports('backup')).cancelled,true);
  assert.match(options.title,/Back up group chat/);assert.equal(options.defaultPath,'共同聊天.pet-multi-chat-backup');
  language='zh-TW';assert.equal((await context.module.exports('restore')).cancelled,true);
  assert.match(options.title,/恢復共同聊天/);assert.deepEqual(Array.from(options.filters[0].extensions),['pet-multi-chat-backup']);
});

test('confirmation defaults follow the current language and keep the original response semantics',async()=>{
  let language='en',options,response=0;
  const owner={isDestroyed:()=>false,isVisible:()=>false};
  const confirm=createConfirmation({showMessageBox:async(_owner,value)=>(options=value,{response})},source=>Native.text(language,source));
  assert.equal(await confirm(owner,{message:'author text'}),false);
  assert.deepEqual(options.buttons,['Cancel','Continue']);assert.equal(options.cancelId,0);assert.equal(options.defaultId,0);
  language='zh-TW';response=1;assert.equal(await confirm(owner,{message:'author text'}),true);
  assert.deepEqual(options.buttons,['取消','繼續']);assert.equal(options.message,'author text');
});

test('worldbook dialogs translate without changing cancel behavior',async()=>{
  let language='en',options,response=1;
  const panel={webContents:{}},text=(source,values)=>Native.text(language,source,values),dialog={
    showOpenDialog:async(_owner,value)=>(options=value,{canceled:true}),
    showSaveDialog:async(_owner,value)=>(options=value,{canceled:true}),
    showMessageBox:async(_owner,value)=>(options=value,{response}),
  };
  const worldbook=WorldbookController.create({store:{read:()=>({book:{}})},dialog,getPanel:()=>panel,documents:'C:/documents',characterName:'原角色',text});
  assert.deepEqual(await worldbook({sender:panel.webContents},'import-preview'),{cancelled:true});
  assert.equal(options.title,'Import worldbook JSON');assert.deepEqual(options.filters[0].extensions,['json']);

});

test('desktop menus use the active language and preserve role and action identities',()=>{
  const {createMenus}=require('../dist/runtime/role-menus.cjs');
  let locale='en';const actions=[],poseNames={standing:'作者姿态'};
  const context={module:{exports:{}},interfaceLocale:()=>locale,nativeTextFor:()=>((key,values)=>Native.text(locale,key,values)),
    localizedReason:value=>Native.text(locale,value),
    characterPack:{manifest:{name:'原角色',characterId:'self',presentation:{localized:{en:{labels:{poses:{standing:'Standing'}}}}}}},
    characterLibrary:{resolve:(id,version)=>({display:()=>({name:`${id} ${version}`})})},
    lifecycle:{context:{instance:{instanceId:'self'}}},worldCoordinator:{roles:new Map([['self',{}],['peer',{}]]),read:()=>({name:'原同伴',characterId:'original-id',version:'1.2'}),start:value=>actions.push(value)},
    worldRole:{canRide:()=>true,ride:id=>(actions.push(id),true),view:()=>({seat:null})},
    EdgeEmerge:{supported:()=>false},pet:{isDestroyed:()=>false,getBounds:()=>({})},authorLocal:()=>({}),state:{settings:{edgePeekMode:'horizontal',outfit:'work',pose:'standing'}},
    S:{sleeping:()=>false},platformHosted:true,platformPlugins:{get:()=>({})},roleInteraction:{enabled:true},roleStory:{enabled:true},
    platformHost:{show:()=>actions.push('open-main'),stopInstance:id=>actions.push(['stop',id])},
    dialogueComposition:{poseNames},art:{poses:{standing:{bodies:{work:{}}}}},app:{getVersion:()=> '1.0'},
    expressionNames:()=>({data:{}}),expressionMenu:()=>[{label:'作者表情'}],clothesMenu:()=>[{label:'作者衣装'}],currentPose:()=> 'standing',
    hugUnavailable:()=>'',setSettings:value=>actions.push(value),doAction:value=>actions.push(value),notify:value=>actions.push(value),
    openLongChat(){},openPanel(){},showPet(){},hidePet(){actions.push('hide');},openMini(){},normalAppearance(){},togglePet(){},startEdgeEmerge(){},
  };
  const desktopMenu=()=>createMenus({...context,live:context}).desktopMenu();
  const menu=desktopMenu(),find=label=>menu.find(item=>item.label===label);
  assert.ok(find('Open chat window ↗'));assert.equal(find('Change expression').submenu[0].label,'作者表情');
  const pose=find('Pose').submenu[0];assert.equal(pose.label,'Standing');pose.click();assert.equal(actions[0].pose,'standing');
  const ride=find('Interact with other characters').submenu.find(item=>item.label==='Ride').submenu[0];assert.equal(ride.label,'original-id 1.2');ride.click();assert.equal(actions[1],'peer');
  const hide=find(Native.text(locale,'native-tray-hide-pet'));assert.ok(hide);hide.click();assert.equal(actions[2],'hide');
  find('Save and stop character').click();assert.deepEqual(actions[3],['stop','self']);
  const main=find('Open main panel');assert.ok(main);main.click();assert.equal(actions[4],'open-main');
  let requested='';context.wardrobeController={open:tab=>requested=tab,view:()=>({})};context.toolbarUI={menuOpen:false};context.pet.nativeFrames={candidate(){}};context.platformSettings={appearanceMode:()=> 'wardrobe'};
  const wardrobe=desktopMenu().find(item=>item.label==='Change outfit');assert.equal(wardrobe.submenu,undefined);wardrobe.click();assert.equal(requested,'outfit');
  context.platformSettings.appearanceMode=()=> 'classic';assert.ok(desktopMenu().find(item=>item.label==='Change outfit').submenu);
  locale='zh-TW';assert.ok(desktopMenu().some(item=>item.label==='切換衣服'));
  assert.equal(context.characterPack.manifest.name,'原角色');assert.equal(poseNames.standing,'作者姿态');
  const {buildTrayTemplate}=require('../dist/runtime/platform/tray-menu.cjs');
  const row={characterId:'self',instanceId:'selected',phase:'running',visible:true,leaseHeld:true,version:'1'};
  let shown=0,quit=0;
  const tray=()=>buildTrayTemplate({
    controller:{view:()=>({instances:[row],items:[],canManage:true})},
    Language:{nativeText:Native.text},nativeUi:selector=>Native.text(locale,selector),currentLanguage:()=>locale,
    show:()=>shown++,app:{quit:()=>quit++},
  }).find(item=>item.submenu?.some(entry=>entry.id==='role:selected:journal')).submenu;
  for(locale of ['zh-CN','zh-TW','zh-HK','en']){
    const pet=desktopMenu(),role=tray();
    assert.equal(pet.find(entry=>entry.id==='platform:open').label,Native.text(locale,'native-tray-open'));
    for(const id of ['quick-chat','chat-window','journal','settings','hide','stop','appearance']){
      const local=pet.find(entry=>entry.id===id),remote=role.find(entry=>entry.id==='role:selected:'+id);
      assert.ok(local.label);assert.equal(local.label,remote.label);assert.equal(local.enabled,remote.enabled);
    }
    const controls=items=>items.find(item=>item.label===Native.text(locale,'native-tray-window-controls')).submenu;
    const toggles=items=>controls(items).map(({label,checked})=>[label,checked]);
    assert.deepEqual(toggles(pet),toggles(role));
    controls(pet)[0].click();assert.deepEqual(actions.at(-1),{alwaysOnTop:true});
    assert.ok(pet.find(item=>item.label===Native.text(locale,'native-movement')).submenu.length);
    assert.ok(pet.find(item=>item.label===Native.text(locale,'native-actions')).submenu.length);
    const top=buildTrayTemplate({
      controller:{view:()=>({instances:[row],items:[],canManage:true})},
      Language:{nativeText:Native.text},nativeUi:selector=>Native.text(locale,selector),currentLanguage:()=>locale,
      show:()=>shown++,app:{quit:()=>quit++},
    });
    const open=top.find(item=>item.id==='platform:open'), exit=top.find(item=>item.id==='platform:quit');
    assert.equal(open.label,Native.text(locale,'native-tray-open'));
    assert.equal(exit.label,Native.text(locale,'native-tray-quit'));
    open.click();exit.click();
  }
  assert.equal(shown,4);assert.equal(quit,4);
});

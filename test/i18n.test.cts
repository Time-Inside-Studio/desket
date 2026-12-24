// @ts-nocheck — CommonJS runtime fixtures use a minimal renderer bridge.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');

const Language = require('../dist/runtime/platform/language.cjs');
const Pack = require('../dist/runtime/character-pack.cjs');

test('interface language store persists supported languages and rejects unknown values', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'desket-language-'));
  try {
    const store = Language.createLanguageStore(root);
    assert.equal(store.get(), 'zh-CN');
    assert.equal(store.set('zh-HK'), 'zh-HK');
    assert.equal(store.set('en'), 'en');
    assert.equal(store.get(), 'en');
    assert.throws(() => store.set('fr'), /界面语言无效/);
    assert.match(fs.readFileSync(path.join(root, 'platform-settings.language.json'), 'utf8'), /pet-platform-language/);
    assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'platform-settings.language.json.bak'), 'utf8')).language, 'zh-HK');
    fs.writeFileSync(path.join(root, 'platform-settings.language.json'), '{bad','utf8');
    assert.throws(() => store.set('zh-TW'), /原文件已保留/);
    assert.equal(fs.readFileSync(path.join(root, 'platform-settings.language.json'), 'utf8'),'{bad');
  } finally {
    fs.rmSync(root, {recursive: true, force: true});
  }
});

test('character presentation localization is explicit metadata with original fallback', () => {
  const manifest = {
    formatVersion: 2, packageType: 'character', characterId: 'example.companion', name: '原始名称', packageVersion: '1.0.0',
    identity: {actor: '原始名称'}, runtime: {adapter: 'layered-v1'}, presentation: {latinName: 'ORIGINAL', avatar: 'avatar.png', localized: {en: {name: 'Localized name',labels:{poses:{standing:'Standing'}}}, 'zh-TW': {description: '描述'}}}, capabilities: {poses: ['standing']},
    entrypoints: {appearance: 'appearance.json', profile: 'profile.json', persona: 'persona.json', appearanceRules: 'rules.json', interactionRules: 'touch.json', behavior: 'behavior.json'},
  };
  assert.equal(Pack.validateManifest(manifest).presentation.localized.en.name, 'Localized name');
  const display=language=>Pack.CharacterPack.prototype.display.call({manifest},language);
  assert.equal(display('en').name,'Localized name');
  assert.equal(display('zh-HK').name,'原始名称');
  assert.equal(manifest.name,'原始名称');
  assert.equal(manifest.identity.actor,'原始名称');
  assert.throws(() => Pack.validateManifest({...manifest, presentation: {...manifest.presentation, localized: {fr: {name: 'x'}}}}), /本地化/);
  assert.throws(() => Pack.validateManifest({...manifest, presentation: {...manifest.presentation, localized: {en: {dialogue: 'x'}}}}), /本地化/);
  assert.throws(() => Pack.validateManifest({...manifest, presentation: {...manifest.presentation, localized: {en: {labels:{dialogue:{line:'x'}}}}}}), /本地化/);
});

test('language changes are accepted only from the platform and reach other windows', () => {
  const handlers=new Map(), messages=[];
  const platform={mainFrame:{}};
  const secondary={mainFrame:{}};
  const windows=[platform,secondary].map(webContents=>({webContents:{...webContents,send:(...args)=>messages.push(args),isDestroyed:()=>false},isDestroyed:()=>false}));
  let selected='zh-CN';
  Language.registerLanguage({ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},BrowserWindow:{fromWebContents:()=>windows[0],getAllWindows:()=>windows},store:{get:()=>selected,set:value=>(selected=value)},trusted:event=>event.sender===platform});
  assert.equal(handlers.get('language:get')({sender:secondary,senderFrame:secondary.mainFrame}),'zh-CN');
  assert.ok(handlers.get('language:set')({sender:secondary},'en').error);
  assert.deepEqual(handlers.get('language:set')({sender:platform},'en'),{language:'en'});
  assert.deepEqual(messages,[['language:changed','en'],['language:changed','en']]);
  assert.equal(Language.nativeText('en',($)=>$['native-tray-quit']),'Quit Desket');
  assert.equal(Language.nativeText('unknown',($)=>$['native-tray-quit']),'退出 Desket');
});

test('localized wardrobe picker displays translated labels while preserving the original command', () => {
  const wardrobe=require('../dist/runtime/chat-wardrobe.js'),oldWindow=global.window,events={};
  let model;
  global.window={renderChatWardrobe:value=>{model=value;},desketI18n:{language:'en',t:key=>key,on(){}}};
  const input={value:'@Co',selectionStart:3,selectionEnd:3,addEventListener:(name,fn)=>events[name]=fn,focus(){},dispatchEvent(){},setRangeText(text,start,end){this.value=this.value.slice(0,start)+text+this.value.slice(end);}};
  const form={querySelector:()=>input,addEventListener(){},contains:()=>false};
  const manifest={characterRules:{appearance:{outfitNames:{casual:'便服'},restrictedOutfits:[]}},composition:{poses:{standing:{bodies:{casual:{}}}}}};
  try{
    wardrobe.wire(form,manifest,()=>({settings:{pose:'standing'},busy:false}),{presentation:{localized:{en:{labels:{outfits:{casual:'Coat'}}}}}});
    events.input();assert.equal(model.options[0].name,'Coat');model.options[0].choose();
    assert.equal(input.value,'换上@便服 ');
  }finally{global.window=oldWindow;}
});

test('graph display names use package metadata while preserving personal name overrides', async () => {
  const {localizedGraphName}=await import('../src/renderer/shared/graph-display.mts');
  const node={name:'原名',localizedNames:{en:'Display name'}};
  assert.equal(localizedGraphName(node,'en'),'Display name');
  assert.equal(localizedGraphName(node,'zh-HK'),'原名');
  assert.equal(localizedGraphName({...node,name:'自定名称',profileEdit:{fields:{name:'自定名称'}}},'en'),'自定名称');
  assert.equal(node.name,'原名');
});

test('catalog display labels fall back without changing the original name', async () => {
  const {localizedCatalogLabel}=await import('../src/renderer/shared/catalog-display.mts');
  const item={name:'原始衣装',localizedNames:{en:'Outfit'}};
  assert.equal(localizedCatalogLabel(item,'en'),'Outfit');
  assert.equal(localizedCatalogLabel(item,'zh-HK'),'原始衣装');
  assert.equal(item.name,'原始衣装');
});

test('the four resource catalogs support switching, interpolation and fallback', async () => {
  const {resources,localizedOption,localizedRoleName} = await import('../src/renderer/shared/i18n.ts');
  const keys=(value,prefix='')=>Object.entries(value).flatMap(([key,item])=>item&&typeof item==='object'?keys(item,prefix+key+'.'):[prefix+key]).sort();
  const baseline=keys(resources['zh-CN'].translation);
  for(const language of ['zh-HK','zh-TW','en'])assert.deepEqual(keys(resources[language].translation),baseline);
  const i18next = require('i18next').createInstance();
  await i18next.init({resources,lng:'zh-CN',fallbackLng:'zh-CN',interpolation:{escapeValue:false}});
  const expected={'zh-CN':'我的空间','zh-HK':'我的空間','zh-TW':'我的空間',en:'My space'};
  const incidentLabels={'zh-CN':'问题编号','zh-HK':'問題編號','zh-TW':'問題編號',en:'Incident'};
  for(const [language,label] of Object.entries(expected)){
    await i18next.changeLanguage(language);
    assert.equal(i18next.t(($)=>$['core-nav-home']),label);
    assert.equal(i18next.t(($)=>$['core-incident-label']),incidentLabels[language]);
    assert.ok(i18next.t(($)=>$['core-platform-role-note'],{name:'Ada'}).includes('Ada'));
    assert.ok(i18next.t(($)=>$['core-chat-message-placeholder'],{name:'Ada'}).includes('Ada'));
  }
  assert.equal(i18next.t(($)=>$['core-toolbar-feed']),'Feed');
  await i18next.changeLanguage('zh-TW');assert.equal(i18next.t(($)=>$['core-toolbar-feed']),'餵食');
  assert.equal(i18next.t(($)=>$['missing-key'],{defaultValue:'原始文案'}),'原始文案');
  const role={name:'原名',presentation:{localized:{en:{name:'Name'}}}};
  assert.equal(localizedRoleName(role,'en'),'Name');assert.equal(localizedRoleName(role,'zh-TW'),'原名');
  assert.equal(localizedOption({en:{standing:'Standing'}},'en','standing','站立'),'Standing');
  assert.equal(localizedOption({en:{}},'en','toString','原值'),'原值');
});

test('feature catalogs load before or after initialization without entering other window bundles', async () => {
  const {initAppI18n,registerFlatResources,registerNamespacedResources,localizedChatPhase,languageLabel} = await import('../src/renderer/shared/i18n.ts');
  const oldWindow=global.window,oldDocument=global.document;
  global.window={};global.document={documentElement:{}};
  const beforeFlat=Object.fromEntries(['zh-CN','zh-HK','zh-TW','en'].map(locale=>[locale,{'test-before-flat':locale==='en'?'before flat':'之前'}]));
  const afterFlat=Object.fromEntries(['zh-CN','zh-HK','zh-TW','en'].map(locale=>[locale,{'test-after-flat':locale==='en'?'after flat':'之后'}]));
  const namespaceOnly=Object.fromEntries(['zh-CN','zh-HK','zh-TW','en'].map(locale=>[locale,{'test-namespace-only':locale==='en'?'namespace only':'独立命名空间'}]));
  try{
    registerFlatResources('beforeFlat',beforeFlat);
    registerNamespacedResources('beforeOnly',namespaceOnly);
    const instance=await initAppI18n();await instance.changeLanguage('en');
    assert.equal(instance.t(($)=>$['test-before-flat']),'before flat');
    assert.equal(instance.getResource('en','beforeFlat','test-before-flat'),'before flat');
    assert.equal(instance.getResource('en','beforeOnly','test-namespace-only'),'namespace only');
    assert.equal(instance.getResource('en','translation','test-namespace-only'),undefined);
    assert.equal(languageLabel('zh-CN'),'简体中文');
    assert.equal(localizedChatPhase('判断表现'),'Planning presentation');
    assert.equal(localizedChatPhase('正在生成：model {{name}} $&'),'Generating with model {{name}} $&');
    assert.equal(localizedChatPhase('unknown backend status'),'unknown backend status');
    registerFlatResources('afterFlat',afterFlat);
    registerNamespacedResources('afterOnly',namespaceOnly);
    assert.equal(instance.t(($)=>$['test-after-flat']),'after flat');
    assert.equal(instance.getResource('en','afterFlat','test-after-flat'),'after flat');
    assert.equal(instance.getResource('en','afterOnly','test-namespace-only'),'namespace only');
    assert.equal(instance.getResource('en','translation','test-namespace-only'),undefined);
    assert.equal(global.document.documentElement.lang,'en');
    await instance.changeLanguage('zh-TW');assert.equal(languageLabel('zh-CN'),'簡體中文');
  }finally{global.window=oldWindow;global.document=oldDocument;}
});

test('reinitializing a window replaces its language listener and ignores stale preferences', async () => {
  const {initAppI18n}=await import('../src/renderer/shared/i18n.ts');
  const oldWindow=global.window,oldDocument=global.document;
  const listeners=new Set(), first=Promise.withResolvers();
  global.document={documentElement:{}};
  global.window={interfaceLanguage:{get:()=>first.promise,onChange:handler=>{
    listeners.add(handler);
    return ()=>listeners.delete(handler);
  }}};
  try {
    const pending=initAppI18n();
    await Promise.resolve();
    global.window.interfaceLanguage.get=async()=> 'en';
    const instance=await initAppI18n();
    assert.equal(listeners.size,1);
    assert.equal(instance.language,'en');
    for(const handler of listeners)handler('zh-HK');
    first.resolve('zh-CN');
    await pending;
    assert.equal(instance.language,'zh-HK');
    assert.equal(global.document.documentElement.lang,'zh-HK');
  } finally {global.window=oldWindow;global.document=oldDocument;}
});

test('character editor uses its own namespace across the four interface languages', async () => {
  const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{I18nextProvider}=require('react-i18next');
  const {initAppI18n}=await import('../src/renderer/shared/i18n.ts');
  const {useEditorText}=await import('../src/renderer/main/platform/character-editor-translation.ts');
  const oldWindow=global.window,oldDocument=global.document;
  global.window={};global.document={documentElement:{}};
  try {
    const instance=await initAppI18n();
    function Example(){const labels=useEditorText();return React.createElement('p',null,labels.title);}
    const render=()=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n:instance},React.createElement(Example)));
    for(const [language,label] of Object.entries({'zh-CN':'角色编辑器','zh-HK':'角色編輯器','zh-TW':'角色編輯器',en:'Character editor'})){
      await instance.changeLanguage(language);assert.ok(render().includes(label));
      assert.equal(instance.getResource(language,'translation','title'),undefined);
    }
  } finally {global.window=oldWindow;global.document=oldDocument;}
});

test('panel namespace supports translation and interpolation after language changes', async () => {
  const React = require('react'),{renderToStaticMarkup}=require('react-dom/server'),{I18nextProvider}=require('react-i18next');
  const {initAppI18n}=await import('../src/renderer/shared/i18n.ts');
  const {usePanelTranslation,panelTranslate}=await import('../src/renderer/shared/panel-text.ts');
  const oldWindow=global.window,oldDocument=global.document;
  global.window={};global.document={documentElement:{}};
  try {
    const instance=await initAppI18n(),name='Ada {{name}} $&';
    function Example(){const text=usePanelTranslation();return React.createElement('p',null,text(($)=>$['panel-companionship-with'],{name}));}
    const render=()=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n:instance},React.createElement(Example)));
    await instance.changeLanguage('en');assert.ok(render().includes('Companionship with'));assert.ok(render().includes(name.replaceAll('&','&amp;')));
    assert.equal(panelTranslate(($)=>$['panel-companionship-with'],{name}),`Companionship with ${name}`);
    await instance.changeLanguage('zh-TW');assert.ok(render().includes('的相處方式'));
  } finally {global.window=oldWindow;global.document=oldDocument;}
});

test('companion interface switches language without translating interpolated character content', async () => {
  const React = require('react');
  const {renderToStaticMarkup} = require('react-dom/server');
  const {I18nextProvider} = require('react-i18next');
  const {initAppI18n} = await import('../src/renderer/shared/i18n.ts');
  const {useCompanionText} = await import('../src/renderer/shared/companion-text.ts');
  const oldWindow=global.window,oldDocument=global.document;
  global.window={};global.document={documentElement:{}};
  try {
    const instance=await initAppI18n();
    const name='角色 {{label}} $& 原文';
    function Example() {
      const text=useCompanionText();
      return React.createElement('p',null,text(($)=>$['companion-this-page-is-empty-visit-the-desktop-to-chat-with'],{name}));
    }
    const render=()=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n:instance},React.createElement(Example)));
    await instance.changeLanguage('en');
    assert.ok(render().includes('Visit the desktop to chat with'));
    assert.ok(render().includes(name.replaceAll('&','&amp;')));
    await instance.changeLanguage('zh-TW');
    assert.ok(render().includes('到桌面和'));
    assert.ok(render().includes(name.replaceAll('&','&amp;')));
  } finally {global.window=oldWindow;global.document=oldDocument;}
});

test('flat catalogs cover the same keys and placeholders in every language', async () => {
  const {resourcesFor,languages}=require('./flat-i18n-helper.cts');
  const groups=fs.readdirSync(path.join(__dirname,'../src/renderer/shared/locales'),{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name);
  const resources=await resourcesFor(groups),baseline=resources['zh-CN'].translation,keys=Object.keys(baseline).sort();
  const placeholders=text=>[...String(text).matchAll(/\{\{\s*([^}\s,]+)[^}]*\}\}/g)].map(match=>match[1]).sort();
  for(const language of languages.slice(1)){
    const translated=resources[language].translation;assert.deepEqual(Object.keys(translated).sort(),keys);
    for(const key of keys)assert.deepEqual(placeholders(translated[key]),placeholders(baseline[key]),`${language}: ${key}`);
  }
});

test('renderer selectors resolve to unique flat keys with valid interpolation',async()=>{
  const {resourcesFor}=require('./flat-i18n-helper.cts');
  const root=path.join(__dirname,'../src/renderer/shared/locales'),groups=fs.readdirSync(root,{withFileTypes:true}).filter(entry=>entry.isDirectory()).map(entry=>entry.name);
  const seen=new Set();
  for(const group of groups){
    const catalog=(await import(`../src/renderer/shared/locales/${group}/zh-CN.ts`)).default;
    for(const [key,value] of Object.entries(catalog)){assert.equal(typeof value,'string',key);assert.ok(!key.includes('.'),key);assert.ok(!seen.has(key),key);seen.add(key);}
  }
  const scan=directory=>{for(const entry of fs.readdirSync(directory,{withFileTypes:true})){
    if(entry.name==='locales')continue;const file=path.join(directory,entry.name);
    if(entry.isDirectory())scan(file);else if(/\.(?:ts|tsx|cts|mts)$/.test(file)){
      for(const match of fs.readFileSync(file,'utf8').matchAll(/\$\[['"]([^'"]+)['"]\]/g))assert.ok(seen.has(match[1]),`${file}: ${match[1]}`);
    }
  }};scan(path.join(__dirname,'../src/renderer'));
  const resources=await resourcesFor(groups),i18next=require('i18next').createInstance();
  await i18next.init({resources,lng:'en',fallbackLng:'zh-CN',keySeparator:false});
  assert.ok(i18next.t(($)=>$['scene-bath-title'],{name:'Ada'}).includes('Ada'));
  assert.ok(i18next.t(($)=>$['creative-name-version'],{name:'Ada',version:'1.2'}).includes('1.2'));
});

test('native toolbar labels follow the interface language', () => {
  const {text}=require('../dist/runtime/platform/native-dialog-i18n.cjs');
  assert.equal(text('en',($)=>$['native-toolbar-wake']),'Wake');
  assert.equal(text('zh-TW',($)=>$['native-toolbar-wake']),'叫醒');
  assert.equal(text('en',($)=>$['native-toolbar-expand']),'Expand companion controls');
});

test('model log presentation switches language while retaining source content', async () => {
  const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{I18nextProvider}=require('react-i18next');
  const {resourcesFor}=require('./flat-i18n-helper.cts');
  const loadComponent=file=>{
    const Module=require('node:module'),filename=path.join(__dirname,'../src/renderer/main',file);
    const code=require('esbuild').buildSync({entryPoints:[filename],bundle:true,platform:'node',format:'cjs',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].text;
    const compiled=new Module(filename,module);compiled.filename=filename;compiled.paths=module.paths;compiled._compile(code,filename);return compiled.exports;
  };
  const {modelLogs,ModelLogList}=loadComponent('diagnostics-view.tsx');
  const resources=await resourcesFor(['panel','companion']);
  for(const catalog of Object.values(resources))catalog.panel=catalog.translation;
  const instance=require('i18next').createInstance();await instance.init({resources,lng:'en',fallbackLng:'zh-CN',interpolation:{escapeValue:false}});
  modelLogs.publish({rows:[{id:'abcdefgh',role:'dialogue',time:0,model:'自定义模型',status:'success',traceId:'trace-1',diagnostic:{usage:{input_tokens:3,output_tokens:4}},error:'后端原文'}],level:'basic',usage:[],prices:[],copy(){}});
  const render=Component=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n:instance},React.createElement(Component)));
  const originalUseSyncExternalStore=React.useSyncExternalStore;
  try {
    // The window views are client-only; static rendering reads their current snapshot.
    React.useSyncExternalStore=(_subscribe,read)=>read();
    let log=render(ModelLogList);
    assert.match(log,/Dialogue generation/);assert.match(log,/3 input \/ 4 output tokens/);assert.match(log,/自定义模型/);assert.match(log,/后端原文/);assert.match(log,/View trace/);
    await instance.changeLanguage('zh-TW');log=render(ModelLogList);
    assert.match(log,/臺詞生成/);assert.match(log,/自定义模型/);assert.match(log,/查看完整鏈路/);
    await instance.changeLanguage('zh-HK');assert.match(render(ModelLogList),/查看完整鏈路/);
    await instance.changeLanguage('zh-CN');assert.match(render(ModelLogList),/查看完整链路/);
  } finally {React.useSyncExternalStore=originalUseSyncExternalStore;}
});

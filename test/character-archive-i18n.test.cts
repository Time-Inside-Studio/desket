// @ts-nocheck — Synthetic archive and DOM bridges retain authored material.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {createArchive}=require('../dist/runtime/character-archive.cjs');

test('archive catalog exposes package display names without changing the original identity',async()=>{
  const manifest={characterId:'role',name:'角色原名',packageVersion:'1.0',entrypoints:{},presentation:{localized:{en:{name:'Display name',description:'作者描述'},'zh-TW':{name:'顯示名'}}}};
  const pack={manifest,read:name=>name==='profile'?{identity:{summary:'原始档案'}}:{}};
  const result=await createArchive({pack,shell:{}}).read('catalog');
  assert.equal(result.identity.name,'角色原名');assert.deepEqual(result.identity.localizedNames,{en:'Display name','zh-TW':'顯示名'});assert.equal(result.profile.identity.summary,'原始档案');assert.equal(manifest.name,'角色原名');
});

test('archive language changes retain the active detail, document and search',async()=>{
  const {createArchiveErrorTranslator}=await import('../src/renderer/shared/archive-messages.mts');
  const languages=['zh-CN','zh-HK','zh-TW','en'],i18n=require('i18next').createInstance();
  const catalogs=Object.fromEntries(await Promise.all(languages.map(async language=>[language,(await import(`../src/renderer/shared/locales/archive/${language}.ts`)).default])));
  await i18n.init({lng:'zh-CN',fallbackLng:'zh-CN',resources:Object.fromEntries(languages.map(language=>[language,{translation:catalogs[language]}])),interpolation:{escapeValue:false}});
  const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{value:'',hidden:false,textContent:'',dataset:{},focus(){},scrollIntoView(){},querySelector:()=>null});return nodes.get(id);};
  const root={dataset:{},setAttribute(){},querySelector:selector=>get(selector),contains:()=>true};let content,detail,nav,documentReads=0;
  const catalog={identity:{characterId:'role',name:'角色原名',version:'1',localizedNames:{en:'Display name'}},profile:{identity:{summary:'角色正文'},styleRules:[],catchphrases:[],worldview:[],traits:[],speech:[],oocBoundaries:[],scenarioRules:[]},facts:[],sections:{},relationships:[],files:[{id:'doc',title:'作者文档',group:'作者分组',relative:'source.md',readable:true,available:true}],topics:[],premise:{instruction:'作者相处设定'},warnings:['无法读取 profile，已保留其余资料。'],effective:null,revision:'one'};
  const api={platformManaged:true,archive:async(command)=>command==='catalog'?catalog:command==='document'?(documentReads++,{text:'原文 {{name}} $&'}):{ids:[]},archiveOpen:async()=>({}),openGraph(){},openManagement(){}};
  const translate=(selector,values)=>i18n.t(selector,values),window={desketI18n:i18n,archiveTranslate:translate,archiveError:createArchiveErrorTranslator(translate),renderCharacterArchive:{content:value=>content=value,detail:value=>detail=value,focusDetail:value=>detail=value,nav:value=>nav=value}};
  const document={addEventListener(){},removeEventListener(){},getElementById:()=>null};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/runtime/character-archive-panel.js'),'utf8'),{window,document,CSS:{escape:value=>value},getComputedStyle:()=>({position:'absolute'}),matchMedia:()=>({matches:false}),setTimeout:()=>1,clearTimeout(){}});
  const panel=window.CharacterArchivePanel.create({root,api});panel.init({toast(){},tab(){}});panel.activate(true);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(nav.categories.some(([id])=>id==='settings'),false);
  nav.select('files');await content.rows[0].select();assert.equal(documentReads,1);assert.equal(detail.document.text,'原文 {{name}} $&');
  get('#ba-search').value='作者';get('#ba-search').oninput();await i18n.changeLanguage('en');
  assert.equal(get('[data-archive-title], .ba-header h1').textContent,'Display name');assert.match(get('#ba-status').textContent,/Full archive search/);
  assert.equal(get('#ba-search').value,'作者');assert.equal(detail.item.title,'作者文档');assert.equal(detail.document.text,'原文 {{name}} $&');assert.equal(documentReads,1);
  assert.match(nav.warnings,/Could not read profile/);assert.equal(get('#ba-premise-text').textContent,'作者相处设定');
  const restore=panel.location();
  catalog.effective={name:'个人自定义名字',details:[],relationships:[],warnings:[]};nav.switchMode('effective');assert.equal(get('[data-archive-title], .ba-header h1').textContent,'个人自定义名字');
  nav.switchMode('original');assert.equal(get('[data-archive-title], .ba-header h1').textContent,'Display name');panel.dispose();
  const reopened=window.CharacterArchivePanel.create({root,api:{...api,openGraph:undefined},restore});
  reopened.init({toast(){},tab(){}});
  reopened.activate(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(nav.openGraph,undefined);
  assert.equal(nav.mode,'original');
  assert.equal(nav.category,'files');
  assert.equal(get('#ba-search').value,restore.search);
  assert.equal(detail.item.id,restore.selected);
  assert.equal(documentReads,2);
  reopened.dispose();
});

test('flat archive catalogs have matching semantic keys, placeholders and selector fallback',async()=>{
  const languages=['zh-CN','zh-HK','zh-TW','en'],catalogs=Object.fromEntries(await Promise.all(languages.map(async language=>[language,(await import(`../src/renderer/shared/locales/archive/${language}.ts`)).default])));
  const keys=Object.keys(catalogs['zh-CN']).sort(),placeholders=text=>[...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map(match=>match[1]).sort();
  assert.ok(keys.length>100);assert.ok(keys.every(key=>/^archive-[a-z0-9-]+$/.test(key)));
  for(const language of languages){assert.deepEqual(Object.keys(catalogs[language]).sort(),keys);for(const key of keys)assert.deepEqual(placeholders(catalogs[language][key]),placeholders(catalogs['zh-CN'][key]),language+': '+key);}
  const resources=Object.fromEntries(languages.map(language=>[language,{translation:{...catalogs[language]}}]));delete resources.en.translation['archive-detail-close'];
  const i18n=require('i18next').createInstance();await i18n.init({resources,lng:'en',fallbackLng:'zh-CN',interpolation:{escapeValue:false}});
  assert.equal(i18n.t(($)=>$['archive-detail-close']),'关闭详情');
  const author='角色 {{name}} $& 原文';assert.equal(i18n.t(($)=>$['archive-evidence-speaker'],{name:author}),'Speaker: '+author);
  const {createArchiveErrorTranslator}=await import('../src/renderer/shared/archive-messages.mts'),translate=createArchiveErrorTranslator((selector,values)=>i18n.t(selector,values));
  assert.equal(translate('无法读取 '+author+'，已保留其余资料。'),'Could not read '+author+'; other information was retained.');
  assert.equal(translate('作者自定义错误 {{name}} $&'),'作者自定义错误 {{name}} $&');
  assert.equal(translate('文档读取失败，请重新选择。'),'Could not read the document. Select it again.');
});

test('archive React views render selector resources and retain authored text across languages',async()=>{
  const esbuild=require('esbuild'),Module=require('node:module'),React=require('react');
  const {renderToStaticMarkup}=require('react-dom/server'),{I18nextProvider}=require('react-i18next'),i18n=require('i18next');
  const previousWindow=global.window;global.window={};
  try{
    const output=await esbuild.build({entryPoints:[path.join(__dirname,'../src/renderer/main/character-archive-view.tsx')],bundle:true,platform:'node',format:'cjs',packages:'external',write:false,plugins:[{name:'archive-view-store',setup(build){
      build.onResolve({filter:/\/window-view$/},args=>({path:args.path,namespace:'archive-test'}));
      build.onLoad({filter:/.*/,namespace:'archive-test'},()=>({contents:'export function createWindowView(initial){let value=initial;return {useSnapshot:()=>value,read:()=>value,publish:next=>{value=next},publishSync:next=>{value=next}}}',loader:'js'}));
    }}]});
    const filename=path.join(process.cwd(),'archive-view-test.cjs'),mod=new Module(filename,module);mod.filename=filename;mod.paths=Module._nodeModulePaths(process.cwd());mod._compile(output.outputFiles[0].text,filename);
    const {archiveView,ArchiveNavigation,ArchiveDetail}=mod.exports;
    const languages=['zh-CN','zh-HK','zh-TW','en'],resources=Object.fromEntries(await Promise.all(languages.map(async language=>{const catalog=(await import(`../src/renderer/shared/locales/archive/${language}.ts`)).default;return [language,{translation:catalog,archive:catalog}];})));
    await i18n.init({resources,lng:'en',fallbackLng:'zh-CN',interpolation:{escapeValue:false},react:{useSuspense:false}});
    const noop=()=>{},author='作者原文 {{name}} $&';
    archiveView.nav.publish({mode:'original',category:'profile',categories:[],select:noop,switchMode:noop,reload:noop,openGraph:noop,warnings:''});
    archiveView.detail.publish({item:{id:'item',title:'作者标题',text:author,select:noop},origin:'原始来源',related:[],topics:[],notes:[],evidence:{ids:[],read:noop},close:noop});
    const render=()=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n},React.createElement(React.Fragment,null,React.createElement(ArchiveNavigation),React.createElement(ArchiveDetail))));
    let html=render();assert.match(html,/Profile view/);assert.match(html,/Close details/);assert.ok(html.includes('作者原文 {{name}} $&amp;'));
    await i18n.changeLanguage('zh-TW');html=render();assert.match(html,/檔案資料檢視/);assert.match(html,/關閉詳情/);assert.ok(html.includes('作者原文 {{name}} $&amp;'));
  }finally{global.window=previousWindow;}
});

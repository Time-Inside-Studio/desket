// @ts-nocheck — Server-rendered snapshots exercise shared UI labels and source-content boundaries.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{I18nextProvider}=require('react-i18next');
function load(file){
  const Module=require('node:module'),filename=path.join(__dirname,'../src/renderer',file);
  const code=require('esbuild').buildSync({entryPoints:[filename],bundle:true,platform:'node',format:'cjs',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].text;
  const compiled=new Module(filename,module);compiled.filename=filename;compiled.paths=module.paths;compiled._compile(code,filename);return compiled.exports;
}

test('shared controls and scene options use the current language and retain author text',async()=>{
  const {resourcesFor}=require('./flat-i18n-helper.cts'),catalogs=await resourcesFor(['core','companion','scene','platform-extra']);
  const i18n=require('i18next').createInstance();await i18n.init({resources:catalogs,lng:'en',fallbackLng:'zh-CN'});
  const oldHook=React.useSyncExternalStore;React.useSyncExternalStore=(_subscribe,read)=>read();
  try{
    const {Dialog,DialogFooter}=load('shared/ui/dialog.tsx'),{sceneBackdrops,SceneBackdrops}=load('workshop/scene-backdrops.tsx'),{companionRecords,MemoryRecords}=load('main/companion-records.tsx'),{RuntimeComposition}=load('main/platform/theme.tsx');
    sceneBackdrops.publish({entries:[{id:'one',name:'作者背景',group:'作者分类'}],value:'',busy:false});
    companionRecords.memories({owner:'role',enabled:true,notes:[],actions:[],records:[{id:'m',text:'用户记忆',meta:'原始来源',pinned:false,save(){},pin(){},forget(){},advanced:{links:[],share(){},add(){},remove(){}}}]});
    const render=child=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n},child));
    assert.match(render(React.createElement(Dialog,null,React.createElement(DialogFooter,{showCloseButton:true}))),/>Close<\/button>/);
    let html=render(React.createElement(SceneBackdrops));assert.match(html,/Follow character location/);assert.equal(sceneBackdrops.read().entries[0].group,'作者分类');
    sceneBackdrops.publish({entries:sceneBackdrops.read().entries,value:'one',busy:false});assert.match(render(React.createElement(SceneBackdrops)),/作者背景/);
    sceneBackdrops.publish({entries:sceneBackdrops.read().entries,value:'',busy:false});
    html=render(React.createElement(MemoryRecords));assert.match(html,/Entity or person/);assert.match(html,/Related entity or fact/);assert.match(html,/用户记忆/);
    html=render(React.createElement(RuntimeComposition,{theme:{runtime:{component:'Title',binding:'role.name'}},runtime:{phase:'idle'},actions:{}}));assert.match(html,/Desktop companion/);
    await i18n.changeLanguage('zh-TW');assert.match(render(React.createElement(SceneBackdrops)),/跟隨角色地點/);assert.match(render(React.createElement(MemoryRecords)),/實體／人物名稱/);
  }finally{React.useSyncExternalStore=oldHook;}
});

test('voice load failures use interface text',async()=>{
  let error='';const context={AudioContext:class{},fetch:async()=>({ok:false}),desketI18n:{t:selector=>selector({'core-toolbar-voice-failed':'Voice unavailable'})}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/runtime/voice.js'),'utf8'),context);
  const voice=new context.DesketVoice.Player({url:'voice.wav',onError:value=>{error=value;}});
  assert.equal(await voice.load(),false);assert.equal(error,'Voice unavailable');
});

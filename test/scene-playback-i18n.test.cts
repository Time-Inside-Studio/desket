// @ts-nocheck — Synthetic playback and picker bridges avoid local artwork dependencies.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

test('story controls translate the narrator label while preserving authored speaker and text',async()=>{
  const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{I18nextProvider}=require('react-i18next');
  const {resourcesFor}=require('./flat-i18n-helper.cts');
  const Module=require('node:module'),filename=path.join(__dirname,'../src/renderer/workshop/playback-fixture.cjs');
  const code=require('esbuild').buildSync({stdin:{contents:"export {StoryControls} from './story-controls'; export {createStoryPlayer} from './story-player';",resolveDir:path.dirname(filename),loader:'ts'},bundle:true,platform:'node',format:'cjs',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].text;
  const compiled=new Module(filename,module);compiled.filename=filename;compiled.paths=module.paths;compiled._compile(code,filename);
  const {StoryControls,createStoryPlayer}=compiled.exports,resources=await resourcesFor(['scene']);
  const i18n=require('i18next').createInstance();await i18n.init({resources,lng:'en',fallbackLng:'zh-CN'});
  const oldWindow=global.window,oldHook=React.useSyncExternalStore;global.window={};React.useSyncExternalStore=(_subscribe,read)=>read();
  const player=createStoryPlayer({api:{story:async()=>({}),characterAsset:value=>value},portrait:{update:async()=>{},image:async()=>{}},manifest:{scenes:{}},prepare:async()=>{},setBackground(){},setFigureVisible(){}});
  const state=(speaker,revision)=>({storyPlayback:{sessionId:'s',nodeId:'n',revision,phase:'ready',node:{type:'dialogue',speaker,text:'作者剧情原文 {{name}}'}},sceneState:{settings:{pose:'standing'},location:'home'}});
  const render=()=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n},React.createElement(StoryControls)));
  try{
    await player.update(state(undefined,1));player.complete();let html=render();assert.match(html,/Narrator/);assert.match(html,/作者剧情原文 \{\{name\}\}/);
    await player.update(state('旁白',2));player.complete();html=render();assert.match(html,/>旁白<\/strong>/);assert.doesNotMatch(html,/>Narrator<\/strong>/);
    await i18n.changeLanguage('zh-TW');assert.match(render(),/作者剧情原文/);
  }finally{player.dispose();React.useSyncExternalStore=oldHook;global.window=oldWindow;}
});

test('scene picker preview follows language changes without reloading the selection',async()=>{
  const nodes=Object.fromEntries(['preview-title','preview-art','preview-status','preview-place','preview-cast'].map(id=>[id,{textContent:'',replaceChildren(){},querySelectorAll(){return [];}}]));
  const make=()=>({dataset:{},children:[],classList:{add(){}},setAttribute(){},append(...items){this.children.push(...items);},querySelector:selector=>nodes[selector.slice(1)]});
  const panel=make(),document={currentScript:{src:'file:///app/entry-preview.js'},head:{append(){}},createElement:type=>type==='section'?panel:make()};
  const choice=make(),last=make(),form=make();form.children=[choice,last];let onChange,resolveLanguage,calls=0;
  const window={interfaceLanguage:{onChange:fn=>{onChange=fn;},get:()=>new Promise(resolve=>{resolveLanguage=resolve;})},scene:{command:async()=>{calls++;return {};}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/runtime/scenario-stage/entry-preview.js'),'utf8'),{window,document,URL,Promise,setTimeout:()=>1,clearTimeout(){},Image:function(){}});
  const render=window.createSceneEntryPreview(form,choice);render(null,'作者场景',[]);
  onChange('zh-TW');resolveLanguage('en');await new Promise(resolve=>setImmediate(resolve));assert.equal(nodes['preview-title'].textContent,'情景預覽');assert.equal(nodes['preview-status'].textContent,'未選擇取景');
  render({id:'scene'},'作者场景',['作者角色 {{x}}']);onChange('en');
  assert.equal(nodes['preview-title'].textContent,'Scene preview');assert.equal(nodes['preview-status'].textContent,'Loading preview…');assert.equal(nodes['preview-cast'].textContent,'Cast: 作者角色 {{x}}');assert.equal(nodes['preview-place'].textContent,'作者场景');assert.equal(calls,0);
});

test('loaded scene preview changes character display names without loading assets again',async()=>{
  class Element{
    constructor(){this.dataset={};this.children=[];this.style={};this.classList={add(){}};this.textContent='';}
    setAttribute(){} append(...items){this.children.push(...items);} replaceChildren(...items){this.children=items;}
    querySelectorAll(){return this.children.flatMap(child=>child instanceof ImageStub?[child]:child.querySelectorAll?.('img')||[]);}
  }
  class ImageStub extends Element{async decode(){}}
  const nodes=Object.fromEntries(['preview-title','preview-art','preview-status','preview-place','preview-cast'].map(id=>[id,new Element()]));
  const panel=new Element();panel.querySelector=selector=>nodes[selector.slice(1)];
  const document={currentScript:{src:'file:///app/entry-preview.js'},head:{append(){}},createElement:type=>type==='section'?panel:new Element()};
  const form=new Element(),choice=new Element();form.children=[choice];let onChange,callback,calls=0;
  const actor={id:'local.role',name:'原始角色',localizedNames:{en:'Display name','zh-TW':'顯示名稱'},near:false,center:.5,floor:1,height:.5,ratio:1,slot:null,layers:[]};
  const window={interfaceLanguage:{onChange:fn=>{onChange=fn;},get:async()=> 'zh-CN'},scene:{command:async()=>{calls++;return {background:'background.png',actors:[actor]};}}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../dist/runtime/scenario-stage/entry-preview.js'),'utf8'),{window,document,URL,Promise,setTimeout:fn=>(callback=fn,1),clearTimeout(){},Image:ImageStub,HTMLImageElement:ImageStub});
  const render=window.createSceneEntryPreview(form,choice);render({id:'scene'},'作者场景',['原始角色']);await callback();
  const member=nodes['preview-cast'].children[0],name=member.children[1];assert.equal(name.textContent,'原始角色');
  onChange('en');assert.equal(name.textContent,'Display name');onChange('zh-TW');assert.equal(name.textContent,'顯示名稱');
  assert.equal(nodes['preview-place'].textContent,'作者场景');assert.equal(actor.name,'原始角色');assert.equal(calls,1);
});

test('prompt editor translates labels while retaining the original prompt preset',async()=>{
  const React=require('react'),{renderToStaticMarkup}=require('react-dom/server'),{I18nextProvider}=require('react-i18next');
  const {resourcesFor}=require('./flat-i18n-helper.cts');
  const Module=require('node:module'),filename=path.join(__dirname,'../src/renderer/main/prompt-editor.tsx');
  const code=require('esbuild').buildSync({entryPoints:[filename],bundle:true,platform:'node',format:'cjs',packages:'external',write:false,jsx:'automatic'}).outputFiles[0].text;
  const oldWindow=global.window,oldDocument=global.document,oldHook=React.useSyncExternalStore;
  const input={value:'',addEventListener(){}};global.document={querySelector:()=>input};
  global.window={DesketModelPrompts:{titles:{dialogue:'文字对话'},MAX_LENGTH:3000,presets:{dialogue:{general:'角色提示原文',deepseek:'另一份原文'}},resolve:(_role,value)=>value||'角色提示原文'}};
  React.useSyncExternalStore=(_subscribe,read)=>read();
  try{
    const compiled=new Module(filename,module);compiled.filename=filename;compiled.paths=module.paths;compiled._compile(code,filename);
    const {PromptEditor,attachPromptEditor}=compiled.exports;attachPromptEditor('dialogue').set('');assert.equal(input.value,'角色提示原文');
    const resources=await resourcesFor(['panel','companion']);
    const i18n=require('i18next').createInstance();await i18n.init({resources,lng:'en',fallbackLng:'zh-CN'});
    const render=()=>renderToStaticMarkup(React.createElement(I18nextProvider,{i18n},React.createElement(PromptEditor,{role:'dialogue'})));
    assert.match(render(),/Text chat prompt/);assert.match(render(),/3000 characters/);await i18n.changeLanguage('zh-TW');assert.match(render(),/文字對話提示詞/);assert.equal(input.value,'角色提示原文');
  }finally{React.useSyncExternalStore=oldHook;global.window=oldWindow;global.document=oldDocument;}
});

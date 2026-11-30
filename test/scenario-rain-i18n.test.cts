// @ts-nocheck — A synthetic stage checks text updates without opening a window.
const {test}=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');

test('rain controls change language while keeping the actor and weather state',async()=>{
  const {createI18n}=require('./flat-i18n-helper.cts'),i18n=await createI18n(['scene']);
  class Element {
    constructor(){this.children=[];this.dataset={};this.style={setProperty(){}};this.classList={remove(){},add(){},contains(){return false;}};}
    append(...children){this.children.push(...children);}
    setAttribute(){}
    querySelector(){return null;}
  }
  const panel=new Element(),camera=new Element(),document={querySelector:()=>panel,getElementById:()=>camera,createElement:()=>new Element()};
  const context={window:{},document,MutationObserver:class{observe(){}},setTimeout,clearTimeout};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/renderer/workshop/scripts/scenario-stage/rain.ts'),'utf8'),context);
  const actor={role:{name:'原始角色',localizedNames:{en:'Display name','zh-HK':'顯示名稱'}},node:new Element(),body:new Element(),front:true,pose:{},stance:'standing'};
  actor.node.dataset={outfit:'coat',substate:'original'};
  let locale='en';const calls=[];
  const render=context.window.createStageRain({actors:new Map([['role',actor]]),command:(...args)=>calls.push(args),appearance:{},drawExpression(){},
    text:selector=>typeof selector==='function'?i18n.getFixedT(locale)(selector):selector,displayName:value=>value.role.localizedNames[locale]||value.role.name});
  const state={weather:'rain',area:'outdoor',region:null,actors:[{id:'role',name:'原始角色',wet:true,exposed:false}]};
  render(state,true);const surface=panel.children[0],row=surface.children[1].children[0];
  assert.equal(surface.children[0].textContent,'Rain · Outdoors');assert.equal(row.children[0].textContent,'Display name · Wet');
  assert.equal(row.children[1].textContent,'Dry with a towel');assert.equal(row.children[2].textContent,'No wet assets for this pose');
  locale='zh-HK';render(state,true);
  assert.equal(row.children[0].textContent,'顯示名稱 · 濕身');assert.equal(row.children[1].textContent,'用毛巾抹乾');
  assert.equal(state.actors[0].name,'原始角色');assert.equal(state.actors[0].wet,true);assert.equal(calls.length,0);
});

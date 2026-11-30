// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable typescript/no-this-alias */
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const C=require('../dist/runtime/composition.js'),E=require('../dist/runtime/expression.js'),S=require('../dist/runtime/state.cjs');
const {expressionMenu}=require('../dist/runtime/appearance-menu.cjs');
const manifest=require('../assets/manifest.json');

async function desktop(t,pose){
  let state={...S.defaults(),sleeping:false},update,rig,speech;
  const shakes=[],drags=[];
  state.settings={...state.settings,pose,expression:'amused',autoSleep:false};
  const ctx=new Proxy({getImageData:()=>({data:new Uint8ClampedArray(100*150*4)})},{get:(obj,key)=>obj[key]||(()=>{})});
  const element=()=>({setAttribute(){},append(){},dataset:{},style:{},classList:{toggle(){},add(){},remove(){}},getContext:()=>ctx,animate:(frames,options)=>shakes.push({frames,options}),
    getBoundingClientRect:()=>({x:0,y:0,width:440,height:660}),addEventListener(){}});
  const nodes=new Map(),document={querySelector:selector=>{
    if(!nodes.has(selector))nodes.set(selector,element());return nodes.get(selector);
  },createElement:element,body:element(),addEventListener(){}};
  const api=new Proxy({get:async()=>state,characterResource:async()=>manifest,characterAsset:file=>file,onUpdate:fn=>update=fn,onSpeech:fn=>speech=fn,dragStart:x=>drags.push(x)},{get:(obj,key)=>obj[key]||(()=>{})});
  class Rig extends C.Rig{constructor(m){super(m,async file=>({file,width:502,height:760}));rig=this;}}
  class Image{set src(file){this.file=file;queueMicrotask(()=>this.onload());}}
  const window={DesketAnchors:require('../dist/runtime/anchors.js'),bunji:api,DesketComposition:{...C,Rig},DesketExpression:E,addEventListener(){},
    DesketPetCursor:class{refresh(){}reset(){}setDragging(){}setScale(value){assert.equal(value,state.settings.cursorScale);}dispose(){}},
    DesketGesture:{Clicks:class{cancel(){}}}};
  const context=vm.createContext({window,document,Image,fetch:async()=>({json:async()=>manifest}),
    DesketAppearancePlayback:require('../dist/runtime/appearance-playback.js'),
    performance:{now:()=>1000},requestAnimationFrame(){},setTimeout(){},clearTimeout(){},
    innerWidth:440,innerHeight:660,Uint8Array});
  const source=fs.readFileSync(require.resolve('../dist/runtime/renderer.js'),'utf8');
  await vm.runInContext(source,context);
  const settle=async()=>{await rig.pending;await new Promise(resolve=>setImmediate(resolve));};
  await settle();
  t.after(()=>rig.dispose());
  return {rig,shakes,drags,speak:speech,press:()=>nodes.get('#pet').onpointerdown({button:0}),
    lock:()=>{state={...state,bodyInteractionBlocked:true,interactionLocked:true};update(state);},async choose(index,id){
    const menu=expressionMenu(state.settings,pose,patch=>{
      state={...state,settings:S.validateSettings(patch,state.settings)};update(state);
    });
    const item=index===0?menu[0]:menu[index].submenu.find(item=>item.label===id);
    assert.ok(item);item.click();await settle();
  },async blush(){
    expressionMenu(state.settings,pose,patch=>{
      state={...state,settings:S.validateSettings(patch,state.settings)};update(state);
    })[4].click();await settle();
  }};
}

for(const pose of ['standing','sitting'])test(`desktop menu updates cached expression layers without changing outfit: ${pose}`,async t=>{
  const app=await desktop(t,pose),info=manifest.composition.poses[pose];
  for(const [id,label] of Object.entries(E.names)){
    await app.choose(1,label);
    assert.equal(app.rig.bundle.settings.expression,id);
    assert.equal(app.rig.bundle.settings.outfit,'work');
    const profile=E.profiles[id];
    assert.deepEqual(app.rig.bundle.face.slice(0,2),[info.runtimeEyes[profile.eyes],info.runtimeMouths[profile.mouth][0]]);
  }
  const eyes=Object.keys(info.expressionEyes),mouths=Object.keys(info.expressionMouths);
  for(const eye of eyes.slice(0,2)){
    await app.choose(2,eye);
    assert.equal(app.rig.bundle.settings.expressionEyes,eye);
    assert.equal(app.rig.bundle.face[0],info.expressionEyes[eye]);
  }
  for(const mouth of mouths.slice(0,2)){
    await app.choose(3,mouth);
    assert.equal(app.rig.bundle.settings.expressionMouth,mouth);
    assert.equal(app.rig.bundle.face[1],info.expressionMouths[mouth]);
  }
  await app.blush();assert.equal(app.rig.bundle.settings.expressionBlush,true);
  assert.ok(app.rig.bundle.face.includes(info.runtimeBlush));
  await app.blush();assert.equal(app.rig.bundle.settings.expressionBlush,false);
  await app.choose(0);assert.equal(app.rig.bundle.settings.expression,'auto');
  assert.deepEqual(app.rig.bundle.face.slice(0,2),[info.runtimeEyes.neutral,info.runtimeMouths.neutral[0]]);
});
test('easter egg shakes the rendered character once per reply and ignores presses while locked',async t=>{
  const app=await desktop(t,'standing');
  app.lock();app.press();assert.equal(app.drags.length,0);
  const line={id:'egg',text:'……先让我坐稳。',source:'pose-repeat-easter-egg'};
  app.speak(line);app.speak(line);assert.equal(app.shakes.length,1);
  assert.equal(app.shakes[0].options.duration,280);
  assert.equal(app.shakes[0].frames.at(-1).transform,'translateX(0)');
  app.speak({...line,id:'ordinary',source:'edge-local'});assert.equal(app.shakes.length,1);
  app.speak({...line,id:'next-egg'});assert.equal(app.shakes.length,2);
});

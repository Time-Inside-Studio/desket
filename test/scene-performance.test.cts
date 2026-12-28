const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Run the shipped scene player with a manual frame clock and a temporary actor layer.
async function scenePlayer(prepare?: (event:{settings:Record<string,string>})=>Promise<unknown>) {
  const frames = [], displays = [], contexts = [], receipts = [], changes = [];
  const noop = () => {};
  const nodes = new Map();
  const get = selector => {
    if (!nodes.has(selector)) nodes.set(selector, {
      hidden: true, contains:()=>false, setAttribute:noop, removeAttribute:noop, getAttribute:noop, classList:{toggle:noop},
      getBoundingClientRect:()=>({left:0,top:0,x:0,y:0,width:1000,height:800,bottom:800}),
    });
    return nodes.get(selector);
  };
  let receive, active, tryOn, opens=0, fixed = false;
  const motion = {matches:false};
  const api = {
    characterResource:async()=>({}), characterAsset:noop,
    get:async()=>({settings:{},ai:{},characterPack:{characterId:'actor',presentation:{}},sceneContext:{scene:'home'},sceneState:{id:'scene',settings:{outfit:'base'}}}),
    openSceneWardrobe:async()=>{opens++;return true;},onSceneWardrobePreview:fn=>{tryOn=fn;},
    sceneBackdrop:async selection=>{
      if (!selection) return [];
      if (selection.replyId) changes.push(selection);
      return {id:selection.sceneId||'room',name:'房间'};
    },
    sceneLayout:async()=>null, sceneContext:async value=>contexts.push(value),
    onSpeech:fn=>{receive=fn;}, onActivity:fn=>{active=fn;}, onUpdate:noop, onMotion:noop, onComposerFocus:noop,
    replyPlaybackEnd:id=>receipts.push(id),
  };
  const window = {
    desket:api, DesketComposition:{configureManifest:noop}, DesketInteraction:{configure:noop},
    DesketSceneBubble:require('../dist/runtime/scene-bubble.js'),
    DesketPortrait:class { ready=true; cancelCrossfade=noop; player={prepare:noop,progress:noop,stop:noop}; draw=noop; update=noop; },
    DesketPetCursor:class { setScale=noop; reset=noop; },
    setScenePresentation:noop, setSceneLoading:noop, setSceneDialogueArt:noop, renderSceneBackdrops:noop,
    bindSceneDrag:()=>noop, addEventListener:noop, moveSceneElement:(_,value)=>displays.push(value),
    installSceneLayers:layers=>{
      const actor=layers.find(item=>item.id==='actor');
      let transform={position:[0,0],scale:1};
      const mark={position:[.2,0],scale:1.1};
      actor.apply(transform);
      return {
        current:()=>({transform,mark:transform===mark?'窗边':''}),canPlay:()=>!fixed,
        markTarget:()=>mark,go:()=>{transform=mark;actor.apply(mark);},
        transform:(_,next,mode)=>{assert.equal(mode,'play');transform=next;actor.apply(next);},
      };
    },
  };
  const source=fs.readFileSync(path.resolve(__dirname,'../dist/renderer/windows/workshop/scene.js'),'utf8');
  await vm.runInNewContext(source,{
    window, document:{fonts:{ready:true},querySelector:get,addEventListener:noop},performance,
    DesketVoice:{Player:class {configure=noop;load=noop;start=noop;stop=noop;}},
    DesketPlayback:{Clock:class {packet=noop;}}, DesketChatInput:{wire:noop},
    DesketAppearancePlayback:{prepare,Client:class {constructor(options){Object.assign(this,options);}update=noop;take=noop;receive=noop;cancel=noop;},controls:noop,view:state=>state,events:()=>[]},
    matchMedia:()=>motion, ResizeObserver:class {observe=noop;},
    requestAnimationFrame:fn=>{if(fn.name!=='tick')frames.push(fn);},
    setTimeout:fn=>{frames.push(fn);},clearTimeout:noop,
  });
  assert.equal(window['__sceneReady'],true,get('#status').textContent);
  return {
    displays,contexts,receipts,changes,motion,tryOn,player:window['__appearancePlayer'],portrait:window['__scenePortrait'],
    open:()=>get('#appearance-trigger').onclick(),opens:()=>opens,
    lock:()=>{fixed=true;}, hide:()=>active({active:false}),
    say:line=>receive({text:'来。',sceneKey:'room',source:'chat',...line}),
    next:()=>get('#stage').onclick({target:{closest:noop},button:0}),
    async frame(){
      for(const fn of frames.splice(0))fn(performance.now()+500);
      await new Promise(resolve=>setImmediate(resolve));
    },
  };
}

test('scene prepares only the final outfit for manual and dialogue changes',async()=>{
  const prepared=[];
  const p=await scenePlayer(async event=>{prepared.push(event);});
  const settings={outfit:'next'};
  const transition={stages:[{cover:true},{settings:{outfit:'intermediate'}}]};
  for(const manual of [true,false])await p.player.load({manual,transition,settings});
  assert.equal(prepared.length,2);
  for(const event of prepared){assert.equal(event.settings,settings);assert.equal(event.transition,null);}
});

test('scene opens the wardrobe once and drops late try-on frames on release or hide',async()=>{
  const disposed=[];
  const p=await scenePlayer(async ({settings})=>({rig:{settings,dispose:()=>disposed.push(settings.expression)}}));
  await Promise.all([p.open(),p.open()]);
  assert.equal(p.opens(),1);
  const late=p.tryOn({expression:'smile'});
  await p.tryOn(null);await late;
  assert.ok(!p.portrait.wardrobeRig);
  await p.tryOn({expression:'neutral'});
  assert.equal(p.portrait.wardrobeRig.settings.outfit,'base');
  assert.equal(p.portrait.wardrobeRig.settings.expression,'neutral');
  p.hide();
  assert.ok(!p.portrait.wardrobeRig);
  assert.deepEqual(disposed,['smile','neutral']);
});

test('a short line waits for a kiss and restores the previous mark before acknowledging',async()=>{
  const p=await scenePlayer();
  p.say({id:'one',delivery:{before:[{sceneMark:'窗边'}]},sceneAction:'kiss'});
  await p.frame();
  assert.equal(p.contexts.at(-1).mark,'窗边');
  p.next();
  await p.frame();
  assert.ok(p.displays.at(-1).scale>2);
  assert.deepEqual(p.receipts,[]);
  await p.frame();
  await p.frame();
  assert.deepEqual(p.receipts,['one']);
  assert.equal(p.displays.at(-1).scale,1.1);
  assert.equal(p.displays.at(-1).position[0],.2);
  p.say({id:'two',sceneChange:'garden'});
  await p.frame();
  assert.equal(p.changes[0].replyId,'two');
  assert.equal(p.contexts.at(-1).sceneKey,'garden');
});

test('scene motion honours locks, reduced motion and hiding while close to the screen',async()=>{
  const p=await scenePlayer();
  p.motion.matches=true;
  p.say({id:'reduced',sceneAction:'approach'});
  p.next();await p.frame();
  assert.equal(p.displays.at(-1).scale,1);
  p.motion.matches=false;
  p.say({id:'near',sceneAction:'kiss'});
  await p.frame();
  assert.ok(p.displays.at(-1).scale>2);
  p.hide();await p.frame();
  assert.equal(p.displays.at(-1).scale,1);
  const locked=await scenePlayer();
  locked.lock();locked.say({id:'lock',sceneAction:'kiss'});locked.next();await locked.frame();
  assert.equal(locked.displays.at(-1).scale,1);
  assert.deepEqual(locked.receipts,['lock']);
});

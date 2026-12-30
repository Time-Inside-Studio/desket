const test=require('node:test'),assert=require('node:assert/strict'),{EventEmitter}=require('node:events');
const {createWardrobeController}=require('../dist/runtime/wardrobe-controller.cjs');

function wardrobeFixture(){
  class Window extends EventEmitter{
    constructor(options){super();this.options=options;this.visible=false;this.destroyed=false;this.sent=[];this.webContents={send:(channel,value)=>this.sent.push({channel,value})};}
    setBounds(bounds){this.bounds=bounds;}
    isDestroyed(){return this.destroyed;}isVisible(){return this.visible;}show(){this.visible=true;}showInactive(){this.visible=true;}focus(){}hide(){this.visible=false;}destroy(){this.destroyed=true;this.emit('closed');}async readyNativeSurface(){}
  }
  let busy=true,applied=[];const logs=[];
  const settings={outfit:'work',pose:'standing',expression:'auto',headwear:'none',adultMode:true};
  const previewCrop={Min:{X:30,Y:10},Max:{X:60,Y:40}};
  const companion={id:4,isDestroyed:()=>false,isVisible:()=>true,getBounds:()=>({x:30,y:30,width:200,height:300}),nativeFrames:{candidate:(value,pose)=>({outfit:value.outfit,pose,previewCrop,layers:[{path:'C:/assets/body.png'}]})}};
  const appearance={composition:{assets:{body:{file:'body.png'},private:{file:'private.png',restricted:true}},poses:{standing:{bodies:{work:{},casual:{}},headwear:{}}}}};
  const composition={defaults:{pose:'standing'},outfitNames:{work:'Work',casual:'Casual'},clothingOptions:()=>[['work','Work'],['casual','Casual']],restricted:()=>false,appearanceOptions:()=>[],activeSubstate:()=> 'original',headNames:{none:'None'},poseNames:{standing:'Standing'}};
  const names={title:'Appearance',busy:'Wait',poseNeeded:'Fix pose',pending:'Queued',close:'Close wardrobe',outfit:'Outfit',headwear:'Hat',pose:'Pose',expression:'Expression',auto:'Auto',front:'Front',eyes:'Eyes',mouth:'Mouth',blush:'Blush',keepBehavior:'Free',fixedPose:'Fixed',confirmDiscard:async()=>true};
  const controller=createWardrobeController({BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:1200,height:800}})},pet:()=>companion,pack:{manifest:{presentation:{}},file:file=>'C:/assets/'+file},instanceId:'role-a',appearance,composition,rules:{},expression:{names:{smile:'Smile'}},edits:()=>({revision:1}),current:()=>settings,validate:(patch,base)=>({...base,...patch}),blocked:()=>busy,apply:async patch=>(applied.push(patch),{ok:true}),secure(){},labels:()=>names,locale:()=> 'en',fallback:()=>assert.fail('unexpected fallback'),diagnostics:{event:(_code,detail)=>logs.push(detail)}});
  return {controller,settings,names,previewCrop,logs,applied,release:()=>{busy=false;}};
}

test('native wardrobe shares a draft across tabs and keeps confirmed work after closing',async()=>{
  const {controller,settings,previewCrop,logs,applied,release}=wardrobeFixture();
  await controller.open('outfit');const window=controller.window();assert.equal(window.options.desketWardrobeOwner,4);assert.equal(window.options.desketInstanceId,'role-a');
  assert.equal(window.sent.at(-1).value.labels.close,'Close wardrobe');
  assert.equal(window.sent.at(-1).value.message,'Wait');
  assert.equal(window.sent.at(-1).value.previewCrop,undefined);
  assert.deepEqual(window.sent.at(-1).value.files,['C:/assets/body.png','C:/assets/private.png']);
  controller.command(window.webContents,{command:'select',value:'outfit:casual'});
  settings.pose='unsupported';controller.refresh();
  assert.equal(window.sent.at(-1).value.message,'Fix pose');
  assert.equal(window.sent.at(-1).value.dirty,false);
  controller.command(window.webContents,{command:'apply'});assert.equal(controller.view().pending,null);
  settings.pose='standing';controller.refresh();
  controller.hide();assert.equal(window.visible,false);controller.show();assert.equal(window.visible,true);assert.equal(controller.view().draft.patch.outfit,'casual');
  controller.command(window.webContents,{command:'tab',value:'expression'});
  const faceView=window.sent.at(-1).value;
  assert.deepEqual(faceView.previewCrop,previewCrop);
  assert.deepEqual(faceView.cards.map(card=>card.heading).filter(Boolean),['Expression','Blush']);
  assert.deepEqual(faceView.cards.find(card=>card.id==='expression:smile').crop,previewCrop);
  controller.command(window.webContents,{command:'select',value:'expression:smile'});
  controller.command(window.webContents,{command:'apply'});
  assert.equal(window.sent.at(-1).value.message,'Queued');
  assert.deepEqual(controller.view().pending.patch,{outfit:'casual',mode:'original',expression:'smile'});
  await controller.close();assert.equal(window.visible,false);assert.equal(window.sent.at(-1).channel,'wardrobe:invalidate');settings.adultMode=false;controller.invalidateAccess();assert.equal(window.sent.at(-1).channel,'wardrobe:invalidate');release();await controller.check();
  assert.deepEqual(applied,[{outfit:'casual',mode:'original',expression:'smile'}]);assert.deepEqual(logs.map(row=>row.details.stage),['open','apply']);assert.doesNotMatch(JSON.stringify(logs),/casual|smile|assets/);controller.dispose();
});

test('scene reuses native wardrobe cards and isolates previews and queued changes by session',async()=>{
  const {controller,settings,names,applied,release}=wardrobeFixture();
  await controller.open('outfit');
  const window=controller.window();
  controller.command(window.webContents,{command:'select',value:'outfit:casual'});
  controller.command(window.webContents,{command:'tab',value:'expression'});
  const faceView=window.sent.at(-1).value;
  controller.command(window.webContents,{command:'apply'});
  const previews=[];
  const scene={isDestroyed:()=>false,getBounds:()=>({x:550,y:60,width:640,height:450}),webContents:{send:(channel,value)=>{assert.equal(channel,'scene:wardrobe-preview');previews.push(value);}}};
  controller.setScene(scene);
  assert.equal(window.visible,false);
  release();await controller.check();assert.deepEqual(applied,[]);
  await controller.open('expression');
  assert.equal(controller.window(),window);
  const sceneView=window.sent.at(-1).value;
  assert.equal(sceneView.scene,true);
  assert.deepEqual(sceneView.tabs,faceView.tabs);
  assert.deepEqual(sceneView.cards.map(card=>card.id),faceView.cards.map(card=>card.id));
  assert.notEqual(sceneView.session,faceView.session);
  const send=(command,value='')=>controller.command(window.webContents,{session:sceneView.session,command,value});
  controller.command(window.webContents,{session:faceView.session,command:'select',value:'expression:smile'});
  assert.deepEqual(controller.view().draft.patch,{});
  send('select','expression:smile');send('try-on');send('end-try-on');
  assert.equal(previews[0].expression,'smile');assert.equal(previews[0].outfit,'work');
  assert.equal(previews[0].adultMode,undefined);assert.equal(previews[1],null);
  assert.equal(settings.expression,'auto');
  names.confirmDiscard=async()=>false;
  assert.equal(await controller.prepareClose({leavingScene:true}),false);
  names.confirmDiscard=async()=>true;
  send('try-on');controller.setScene(null);controller.show();
  assert.equal(previews.length,4);assert.equal(previews[3],null);
  assert.equal(window.visible,true);assert.equal(controller.view().pending.patch.outfit,'casual');
  send('cancel-pending');assert.ok(controller.view().pending);
  controller.setScene(scene);
  await controller.open('expression');
  const session=window.sent.at(-1).value.session;
  controller.command(window.webContents,{session,command:'select',value:'expression:smile'});
  controller.command(window.webContents,{session,command:'apply'});
  await new Promise(resolve=>setImmediate(resolve));
  controller.setScene(null);controller.show();await controller.check();
  assert.equal(controller.view().pending,null);
  assert.deepEqual(applied,[{expression:'smile'}]);
  controller.dispose();
});

test('native window creation failure retains the selected tab for the classic fallback',async()=>{
  class Window extends EventEmitter{
    constructor(){super();this.destroyed=false;this.webContents={send(){}};}
    isDestroyed(){return this.destroyed;}destroy(){this.destroyed=true;this.emit('closed');}async readyNativeSurface(){throw Error('native surface unavailable');}
  }
  const fallback=[],companion={id:1,isDestroyed:()=>false,getBounds:()=>({x:0,y:0,width:100,height:100}),nativeFrames:{candidate(){}}};
  const controller=createWardrobeController({BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:800,height:600}})},pet:()=>companion,pack:{manifest:{presentation:{}}},instanceId:'role',appearance:{composition:{assets:{},poses:{}}},composition:{},rules:{},expression:{},edits:()=>({}),current:()=>({pose:'standing'}),validate:value=>value,blocked:()=>false,apply:async()=>({ok:true}),secure(){},labels:()=>({title:'Appearance'}),locale:()=> 'en',fallback:async(tab,error)=>fallback.push([tab,error.message])});
  await controller.open('expression');assert.deepEqual(fallback,[['expression','native surface unavailable']]);assert.equal(controller.window(),null);assert.equal(controller.view().draft.tab,'expression');controller.dispose();
});

test('synchronous native window creation failures also offer the classic fallback',async()=>{
  const fallback=[],companion={id:1,isDestroyed:()=>false,getBounds:()=>({x:0,y:0,width:100,height:100}),nativeFrames:{candidate(){}}};
  class Window{constructor(){throw Error('native window unavailable');}}
  const controller=createWardrobeController({BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:800,height:600}})},pet:()=>companion,pack:{manifest:{presentation:{}}},instanceId:'role',appearance:{composition:{assets:{},poses:{}}},composition:{},rules:{},expression:{},edits:()=>({}),current:()=>({pose:'standing'}),validate:value=>value,blocked:()=>false,apply:async()=>({ok:true}),secure(){},labels:()=>({title:'Appearance'}),locale:()=> 'en',fallback:async(tab,error)=>fallback.push([tab,error.message])});
  await controller.open('pose');assert.deepEqual(fallback,[['pose','native window unavailable']]);assert.equal(controller.window(),null);controller.dispose();
});

test('an outfit preview only changes activity after explicitly choosing its suggested pose',async()=>{
  class Window extends EventEmitter{
    constructor(){super();this.visible=false;this.webContents={send:(_channel,value)=>{if(value)this.last=value;}};}
    isDestroyed(){return false;}isVisible(){return this.visible;}show(){this.visible=true;}focus(){}hide(){this.visible=false;}destroy(){}async readyNativeSurface(){}
  }
  const companion={id:1,isDestroyed:()=>false,isVisible:()=>true,getBounds:()=>({x:0,y:0,width:100,height:100}),nativeFrames:{candidate:()=>({})}};
  const appearance={composition:{assets:{},poses:{standing:{bodies:{work:{}}},sitting:{bodies:{casual:{}}}}}};
  const composition={defaults:{pose:'standing'},outfitNames:{work:'Work',casual:'Casual'},clothingOptions:()=>[['work','Work'],['casual','Casual']],restricted:()=>false,appearanceOptions:()=>[],activeSubstate:()=> 'original',headNames:{none:'None'},poseNames:{standing:'Standing',sitting:'Sitting'}};
  const controller=createWardrobeController({BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:800,height:600}})},pet:()=>companion,pack:{manifest:{presentation:{}}},instanceId:'role',appearance,composition,rules:{},expression:{names:{}},edits:()=>({}),current:()=>({outfit:'work',pose:'standing',expression:'auto'}),validate:(patch,base)=>({...base,...patch}),blocked:()=>false,apply:async()=>({ok:true}),secure(){},labels:()=>({title:'Appearance',auto:'Auto',poseNeeded:'Choose a fixed pose'}),locale:()=> 'en',fallback:()=>assert.fail('unexpected fallback')});
  await controller.open();const window=controller.window();controller.command(window.webContents,{command:'select',value:'outfit:casual'});
  assert.equal(controller.view().draft.revision,1);
  assert.equal(window.last.message,'Choose a fixed pose');assert.equal(controller.view().draft.previewPose,'sitting');
  assert.equal(window.last.dirty,false);
  assert.equal(window.last.fixPose,false);
  controller.command(window.webContents,{command:'tab',value:'pose'});
  controller.command(window.webContents,{command:'select',value:'pose:sitting'});
  assert.equal(window.last.message,'');
  assert.equal(window.last.dirty,true);
  assert.equal(window.last.fixPose,true);
  controller.command(window.webContents,{command:'undo-pose'});
  assert.equal(window.last.dirty,false);
  assert.equal(window.last.fixPose,false);
  assert.equal(controller.view().draft.patch.outfit,'casual');
  controller.dispose();
});

test('repeated open requests reuse a pending native window and preserve the latest tab',async()=>{
  let ready,created=0;const gate=new Promise(resolve=>{ready=resolve;});
  class Window extends EventEmitter{
    constructor(){super();created++;this.visible=false;this.destroyed=false;this.webContents={send(){}};}
    isDestroyed(){return this.destroyed;}isVisible(){return this.visible;}show(){this.visible=true;}focus(){}destroy(){this.destroyed=true;this.emit('closed');}readyNativeSurface(){return gate;}
  }
  const companion={id:1,isDestroyed:()=>false,isVisible:()=>true,getBounds:()=>({x:0,y:0,width:100,height:100}),nativeFrames:{candidate(){}}};
  const controller=createWardrobeController({BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:800,height:600}})},pet:()=>companion,pack:{manifest:{presentation:{}},file:()=>''},instanceId:'role',appearance:{composition:{assets:{},poses:{standing:{bodies:{},headwear:{}}}}},composition:{defaults:{pose:'standing'},outfitNames:{},headNames:{},waistNames:{}},rules:{},expression:{names:{}},edits:()=>({}),current:()=>({pose:'standing',expression:'auto'}),validate:(patch,base)=>({...base,...patch}),blocked:()=>false,apply:async()=>({ok:true}),secure(){},labels:()=>({title:'Appearance',auto:'Auto'}),locale:()=> 'en',fallback:()=>assert.fail('unexpected fallback')});
  const first=controller.open('outfit'),second=controller.open('headwear');assert.equal(created,1);ready();await Promise.all([first,second]);
  assert.equal(controller.view().draft.tab,'headwear');assert.equal(controller.window().visible,true);controller.dispose();
});

test('wardrobe controller caches candidate frames across selection refreshes and clears on retry or invalidation',async()=>{
  class Window extends EventEmitter{
    constructor(){super();this.visible=false;this.destroyed=false;this.webContents={send(){}};}
    isDestroyed(){return this.destroyed;}isVisible(){return this.visible;}show(){this.visible=true;}focus(){}hide(){this.visible=false;}destroy(){this.destroyed=true;}async readyNativeSurface(){}
  }
  let candidateCalls=0;
  const companion={id:1,isDestroyed:()=>false,isVisible:()=>true,getBounds:()=>({x:0,y:0,width:100,height:100}),nativeFrames:{candidate:(value,pose)=>{candidateCalls++;return {outfit:value.outfit,pose,layers:[{path:'body.png'}]};}}};
  const appearance={composition:{assets:{body:{file:'body.png'}},poses:{standing:{bodies:{work:{},casual:{}}}}}};
  const composition={defaults:{pose:'standing'},outfitNames:{work:'Work',casual:'Casual'},clothingOptions:()=>[['work','Work'],['casual','Casual']],restricted:()=>false,appearanceOptions:()=>[],activeSubstate:()=> 'original',headNames:{none:'None'},poseNames:{standing:'Standing'}};
  const controller=createWardrobeController({BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:800,height:600}})},pet:()=>companion,pack:{manifest:{presentation:{}},file:file=>file},instanceId:'role',appearance,composition,rules:{},expression:{names:{}},edits:()=>({revision:1}),current:()=>({outfit:'work',mode:'original',pose:'standing',expression:'auto'}),validate:(patch,base)=>({...base,...patch}),blocked:()=>false,apply:async()=>({ok:true}),secure(){},labels:()=>({title:'Appearance',auto:'Auto'}),locale:()=> 'en',fallback:()=>assert.fail('unexpected fallback')});
  await controller.open('outfit');
  const updates=[];
  controller.window().webContents.send = (channel,value) => updates.push(value);
  const initialCalls=candidateCalls;
  assert.equal(initialCalls,2);
  controller.command(controller.window().webContents,{command:'select',value:'outfit:casual'});
  assert.equal(candidateCalls,initialCalls);
  assert.equal(updates.length,1);
  assert.ok(updates[0].baseId > 0);
  assert.equal(updates[0].files,undefined);
  assert.ok(updates[0].cards.every(card=>card.reuse && !card.frame));
  controller.command(controller.window().webContents,{command:'retry-preview'});
  assert.equal(candidateCalls,initialCalls+2);
  assert.equal(updates[1].baseId,0);
  assert.ok(updates[1].cards.every(card=>card.frame));
  controller.dispose();
});

test('selecting a pose enables apply while busy and front previews leave the choice intact',async()=>{
  class Window extends EventEmitter {
    visible=false;
    last;
    webContents={send:(_channel,value)=>{if(value)this.last=value;}};
    isDestroyed(){return false;}isVisible(){return this.visible;}show(){this.visible=true;}
    focus(){}hide(){this.visible=false;}destroy(){}async readyNativeSurface(){}
  }
  let busy=true;
  const applied=[];
  const settings={outfit:'work',pose:'front',expression:'auto',behaviorMode:'free'};
  const companion={id:1,isDestroyed:()=>false,getBounds:()=>({x:0,y:0,width:100,height:100}),nativeFrames:{candidate:(_settings,pose)=>({pose})}};
  const controller=createWardrobeController({
    BrowserWindow:Window,screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,width:800,height:600}})},pet:()=>companion,
    pack:{manifest:{presentation:{}}},instanceId:'role',rules:{},edits:()=>({}),expression:{names:{smile:'Smile'}},
    appearance:{composition:{assets:{},poses:{front:{bodies:{work:{}}},back:{back:true,bodies:{work:{}}}}}},
    composition:{defaults:{pose:'front'},poseNames:{front:'Front',back:'Back'},outfitNames:{work:'Work'}},
    current:()=>settings,validate:(patch,base)=>({...base,...patch}),blocked:()=>busy,
    apply:async patch=>{applied.push(patch);Object.assign(settings,patch);return {ok:true};},secure(){},
    labels:()=>({title:'Appearance',poseTip:'Pose details',stopWalking:'Stops walking',later:'Apply later',busy:'Busy',pending:'Queued'}),
    locale:()=> 'en',fallback:()=>assert.fail('unexpected fallback'),
  });
  await controller.open('pose');
  const window=controller.window();
  const send=(command,value='')=>controller.command(window.webContents,{command,value});
  assert.equal(window.last.dirty,false);
  send('select','pose:back');
  assert.equal(window.last.dirty,true);
  assert.equal(window.last.busy,true);
  assert.equal(window.last.labels.apply,'Apply later');
  assert.equal(window.last.message,'Busy');
  assert.equal(window.last.labels.poseTip,'Pose details');
  assert.equal(window.last.poseEffect,'Stops walking');
  assert.equal(window.last.poseName,'Back');
  assert.deepEqual(applied,[]);
  send('undo-pose');
  assert.equal(window.last.dirty,false);
  assert.equal(window.last.poseName,'Front');
  send('select','pose:back');
  send('tab','expression');
  send('select','front');
  assert.equal(window.last.preview.pose,'front');
  assert.equal(window.last.poseName,'Back');
  send('tab','pose');
  assert.equal(window.last.preview.pose,'back');
  send('apply');
  assert.equal(window.last.message,'Queued');
  assert.equal(window.last.dirty,false);
  assert.equal(window.last.fixPose,false);
  assert.deepEqual(applied,[]);
  busy=false;
  await controller.check();
  assert.deepEqual(applied,[{pose:'back',behaviorMode:'fixed'}]);
  send('select','pose:front');
  assert.equal(window.last.poseEffect,'');
  assert.equal(window.last.dirty,true);
  controller.dispose();
});

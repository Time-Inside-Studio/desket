// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable typescript/no-this-alias */
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {BrowserWindow}=require('electron');
const {captureProbe}=require('../dist/runtime/platform/probe-capture.cjs');
module.exports=async function({app,characterLibrary,controller,QA,window,errors}){
  const stageFile=path.join(QA,'restart-stage-1.json'),reportFile=path.join(QA,'restart-report.json');
  const previous=fs.existsSync(stageFile)?JSON.parse(fs.readFileSync(stageFile,'utf8')):null;
  const checks=previous?[...previous.checks]:[],js=code=>window.webContents.executeJavaScript(code);
  const check=(label,value)=>{assert.ok(value,label);checks.push(label);};
  const fail=error=>{fs.writeFileSync(reportFile,JSON.stringify({ok:false,checks,error:String(error?.stack||error),rendererErrors:errors},null,2));app.exit(1);};
  process.once('uncaughtException',fail);process.once('unhandledRejection',fail);
  const watchdog=setTimeout(()=>fail(Error('Isolated restart stage timed out')),20000);
  async function wait(fn,label){for(let i=0;i<200;i++){if(await fn())return;await new Promise(resolve=>setTimeout(resolve,40));}throw Error('Timed out: '+label);}
  try{
    await wait(()=>js('window.__platformReady===true'),'platform ready');
    check((previous?'second':'first')+' process opens idle platform without role modules',controller.view().runtime.phase==='idle'&&!Object.keys(require.cache).some(file=>/[\\/]dist[\\/]runtime[\\/](?:state|canon)\.cjs$/.test(file)));
    if(!previous){
      check('first process has no bundled or installed role',!characterLibrary.builtin&&characterLibrary.view().items.length===0);
      const image=path.join(QA,'restart-fixture.png'),folder=path.join(QA,'fixture');
      const png=await js('(()=>{const c=document.createElement("canvas");c.width=96;c.height=160;const x=c.getContext("2d");x.fillStyle="#88b6ac";x.fillRect(16,16,64,128);return c.toDataURL("image/png").split(",")[1];})()');
      fs.writeFileSync(image,Buffer.from(png,'base64'));
      require('./create-character-pack.cts').createStaticPack({root:folder,image,characterId:'test.restart',name:'重启验证伙伴'});
      // Give the real role distinct startup defaults and a saved alternative.
      const edit=(name,fn)=>{const file=path.join(folder,name+'.json'),value=JSON.parse(fs.readFileSync(file,'utf8'));fn(value);fs.writeFileSync(file,JSON.stringify(value,null,2));};
      edit('character-pack',v=>v.capabilities.poses.push('sitting'));
      edit('appearance',v=>{v.scenes.home={file:'body.png'};v.composition.poses.standing.bodies.alternate={default:'body'};v.composition.poses.sitting=structuredClone(v.composition.poses.standing);});
      edit('appearance-rules',v=>{v.outfitNames.alternate='合成备用外观';v.poseNames.sitting='坐姿';v.defaults.pose='sitting';v.resetOutfitOnStart=false;});
      edit('interaction-rules',v=>{v.regions.sitting=structuredClone(v.regions.standing);v.fallbackParts.sitting='torso';});
      edit('behavior',v=>{v.contexts.familiar=[{text:'合成对白甲',sourceIds:['probe-dialogue-source']},{text:'合成对白乙',sourceIds:['probe-dialogue-source']}];v.touch.crown=[{text:'合成触摸回应',sourceIds:['probe-touch-source']}];v.daily={actions:{drink:[['合成日常饮水回应','amused']]},cooldowns:{drink:60000},evidence:{drink:['probe-daily-source']},bathSteps:[]};});
      edit('behavior',v=>{v.edge=Object.fromEntries(['edge-sit','edge-lift','edge-bottom','edge-top','edge-left','edge-right'].map(id=>[id,'合成边缘回应 '+id]));v.mood={style:'合成心情风格',planningPolicy:'合成心情规划规则',policy:'合成心情规则'};});
      edit('character-pack',v=>Object.assign(v.entrypoints,{relationship:'relationship.json',dialogue:'dialogue.json'}));
      fs.writeFileSync(path.join(folder,'relationship.json'),JSON.stringify({id:'probe-relationship',label:'合成前情',instruction:'合成伙伴的固定前情。',interactionInstruction:'',sceneInstruction:'合成场景。',branch:'vow',groups:['probe-fixed-group']}));
      fs.writeFileSync(path.join(folder,'dialogue.json'),JSON.stringify({lines:[{id:'probe-canon-source',actor:'重启验证伙伴',ja:'合成原作证据',zhHans:'合成原作证据',zhHant:'合成原作证据',en:'Probe canon evidence',sourceIds:['probe-canon-source']}]}));
      const preview=controller.preview(folder);controller.install(preview.token);
    }else{
      check('relaunch creates a different main process',process.pid!==previous.pid);
      check('relaunch preserves installed role and exact selected version',characterLibrary.view().items.length===1&&characterLibrary.view().activeId==='test.restart'&&characterLibrary.view().activeVersion==='1.0.0');
    }
    // Observe the factory actually used by main, without adding production IPC.
    const Packs=require('../dist/runtime/character-pack.cjs'),activate=Packs.activate;
    let edgeEventsProbe,archiveModule,createArchive,archiveOptions,archiveInstance,archiveActiveReads=0;
    let stateContext,stateModule,createStateContext,disposals=0,boundOptions,dialogueFactory,createDialogue,dialogue,dialogueOptions;
    let canonFactory,createCanon,canon,canonOptions,dailyFactory,createDaily,dailyOptions;
    let touchFactory,createTouchLibrary,touchApi,touchOptions;
    let aiFactory,createAI,ai,aiOptions,aiGlobalReads=0;
    let moodFactory,createMood,mood,moodOptions,modelRoutes,createMoodRoutes,routeMood,routeCharacterState,moodGlobalReads=0,moodPlanCalls=0,legacyAppearanceReads=0;
    let sessionFactory,createCharacterState,sessionOptions,sessionGlobalReads=0,sessionCalls=0,sessionApi,sessionDecodeCalls=0;
    let feedbackModule,createAppearanceDialogue,feedbackOptions,feedbackCalls=0,feedbackGlobalReads=0,feedbackLegacyReads=0,visualCalls=0,visualGlobalReads=0;
    let menuModule,createAppearanceMenu,menuOptions,menuLegacyFunctions,menuActiveReads=0,menuLegacyReads=0;
    const menuCalls={clothingMenu:0,expressionMenu:0};
    const feedbackTexts=[];
    const Module=require('node:module'),loadModule=Module._load,targetPoseCaller=/\bat (?:Object\.)?(compatiblePose|requestedPose|setSettings|doAction) \(/;
    let legacyPoseReads=0,mainPoseActiveReads=0;
    const mainPoseCalls={poseSettings:0,seated:0,defaults:0},mainPoseCallers=new Set();
    const edgePoseCalls={seated:0,poseSettings:0,resolve:0,resolveEdit:0,projectRestricted:0};let edgePoseActiveReads=0,edgePoseLegacyReads=0;
    const dragCommitCalls={seated:0,poseSettings:0};let dragCommitActiveReads=0,dragCommitLegacyReads=0;
    const motionContextCalls={seated:0,poseNames:0};let motionContextActiveReads=0,motionContextLegacyReads=0;
    let workshopSaveCalls=0,workshopSaveActiveReads=0,workshopSaveLegacyReads=0;
    function guardPose(key,caller,run){
      if(key==='editKey'&&/\bat runWorkshop \(/.test(caller)){workshopSaveCalls++;const active=Packs.active;Packs.active=()=>{workshopSaveActiveReads++;throw Error('workshop-save-active');};try{return run();}finally{Packs.active=active;}}
      if(/\bat (tick|startDrag) \(/.test(caller)){motionContextCalls[key]++;const active=Packs.active;Packs.active=()=>{motionContextActiveReads++;throw Error('motion-context-active');};try{return run();}finally{Packs.active=active;}}
      if(/\bat endDrag \(/.test(caller)){dragCommitCalls[key]++;const active=Packs.active;Packs.active=()=>{dragCommitActiveReads++;throw Error('drag-commit-active');};try{return run();}finally{Packs.active=active;}}
      if(/\bat canEdgePose \(/.test(caller)){edgePoseCalls[key]++;const active=Packs.active;Packs.active=()=>{edgePoseActiveReads++;throw Error('edge-pose-active');};try{return run();}finally{Packs.active=active;}}
      const match=targetPoseCaller.exec(caller);if(!match||!Object.hasOwn(mainPoseCalls,key))return run();mainPoseCalls[key]++;mainPoseCallers.add(match[1]);const active=Packs.active;
      Packs.active=()=>{mainPoseActiveReads++;throw Error('main-pose-active-lookup');};try{return run();}finally{Packs.active=active;}
    }
    const sessionMethods=new Set();
    function isolatedSession(name,invoke){
      const active=Packs.active;sessionCalls++;sessionMethods.add(name);
      Packs.active=()=>{sessionGlobalReads++;throw Error('isolated-character-session-active-lookup');};
      try{return invoke();}finally{Packs.active=active;}
    }
    const dialogueReleases={composition:0,interaction:0};
    Packs.activate=(...args)=>{
      const pack=activate(...args);
      edgeEventsProbe=require('./platform-edge-events-smoke.cts').observe({pack});
      archiveModule=require('../dist/runtime/character-archive-bridge.cjs');createArchive=archiveModule.createArchive;
      archiveModule.createArchive=options=>{archiveOptions=options;const active=Packs.active;Packs.active=()=>{archiveActiveReads++;throw Error('archive-construction-active');};try{return archiveInstance=createArchive(options);}finally{Packs.active=active;}};
      Module._load=function(request,parent,...rest){
        const value=loadModule.call(this,request,parent,...rest);
        if(request!=='./composition.js'||parent?.filename!==path.resolve(__dirname,'../dist/runtime/main.cjs'))return value;
        return new Proxy(value,{get(target,key,receiver){
          const caller=new Error().stack.split('\n')[2]||'';
          if(key==='editKey'&&/\bat runWorkshop \(/.test(caller)){workshopSaveLegacyReads++;throw Error('legacy-workshop-save-key');}
          if(Object.hasOwn(motionContextCalls,key)&&/\bat (tick|startDrag) \(/.test(caller)){motionContextLegacyReads++;throw Error('legacy-motion-context-service');}
          if(Object.hasOwn(dragCommitCalls,key)&&/\bat endDrag \(/.test(caller)){dragCommitLegacyReads++;throw Error('legacy-drag-commit-service');}
          if(Object.hasOwn(edgePoseCalls,key)&&/\bat canEdgePose \(/.test(caller)){edgePoseLegacyReads++;throw Error('legacy-edge-pose-service');}
          if(key==='poseNames'&&/\bat desktopMenu \(/.test(caller)){menuLegacyReads++;throw Error('legacy-desktop-pose-menu');}
          if(['poseSettings','seated','defaults'].includes(key)&&targetPoseCaller.test(caller)){legacyPoseReads++;throw Error('legacy-main-pose-service');}
          return Reflect.get(target,key,receiver);
        }});
      };
      canonFactory=require('../dist/runtime/canon-factory.cjs');createCanon=canonFactory.createCanon;
      canonFactory.createCanon=options=>{canonOptions=options;canon=createCanon(options);return canon;};
      moodFactory=require('../dist/runtime/mood-plan-factory.cjs');createMood=moodFactory.createMood;
      moodFactory.createMood=options=>{moodOptions=options;mood=createMood(options);return mood;};
      modelRoutes=require('../dist/runtime/model-routes.cjs');createMoodRoutes=modelRoutes.createMoodRoutes;
      modelRoutes.createMoodRoutes=options=>{routeMood=options.mood;routeCharacterState=options.characterState;const routes=createMoodRoutes(options),planMood=routes.planMood;routes.planMood=async(...input)=>{moodPlanCalls++;const active=Packs.active,legacyState=require('../dist/runtime/character-state.cjs'),decode=legacyState.decode;legacyState.decode=()=>{legacyAppearanceReads++;throw Error('legacy-appearance-decode');};Packs.active=()=>{moodGlobalReads++;throw Error('isolated-mood-active-lookup');};try{return await planMood(...input);}finally{Packs.active=active;legacyState.decode=decode;}};return routes;};
      aiFactory=require('../dist/runtime/ai-factory.cjs');createAI=aiFactory.createAI;
      aiFactory.createAI=options=>{aiOptions=options;ai=createAI(options);const replyTurn=ai.replyTurn;ai.replyTurn=async input=>{const active=Packs.active;Packs.active=()=>{aiGlobalReads++;throw Error('isolated-ai-active-lookup');};try{return await replyTurn(input);}finally{Packs.active=active;}};return ai;};
      dailyFactory=require('../dist/runtime/daily-factory.cjs');createDaily=dailyFactory.createDaily;
      dailyFactory.createDaily=options=>{dailyOptions=options;return createDaily(options);};
      dialogueFactory=require('../dist/runtime/dialogue-factory.cjs');createDialogue=dialogueFactory.createDialogue;
      dialogueFactory.createDialogue=options=>{dialogueOptions=options;
        for(const key of ['poseSettings','seated','resolve','resolveEdit','projectRestricted','editKey']){const fn=options.composition[key];options.composition[key]=(...input)=>guardPose(key,new Error().stack.split('\n')[2]||'',()=>fn(...input));}
        const poseNames=options.composition.poseNames;Object.defineProperty(options.composition,'poseNames',{enumerable:true,configurable:true,get(){return guardPose('poseNames',new Error().stack.split('\n')[2]||'',()=>poseNames);}});
        const defaults=Object.getOwnPropertyDescriptor(options.composition,'defaults');Object.defineProperty(options.composition,'defaults',{...defaults,get(){return guardPose('defaults',new Error().stack.split('\n')[2]||'',()=>defaults.get.call(this));}});
        dialogue=createDialogue(options);for(const key of ['composition','interaction']){const dispose=options[key].dispose;options[key].dispose=()=>{dialogueReleases[key]++;return dispose();};}return dialogue;};
      touchFactory=require('../dist/runtime/touch-library-factory.cjs');createTouchLibrary=touchFactory.createTouchLibrary;
      touchFactory.createTouchLibrary=options=>{touchOptions=options;const visualRequest=options.substates.visualRequest;options.substates.visualRequest=(...input)=>{visualCalls++;const active=Packs.active;Packs.active=()=>{visualGlobalReads++;throw Error('isolated-visual-request-active-lookup');};try{return visualRequest(...input);}finally{Packs.active=active;}};touchApi=createTouchLibrary(options);return touchApi;};
      sessionFactory=require('../dist/runtime/character-state-factory.cjs');createCharacterState=sessionFactory.createCharacterState;
      sessionFactory.createCharacterState=options=>{
        if(options.state!==stateContext)return createCharacterState(options);
        sessionOptions=options;const api=createCharacterState(options),Base=api.CharacterSession;
        class ObservedSession extends Base{}
        // Guard construction itself as well as every inherited session method.
        const Session=new Proxy(ObservedSession,{construct(target,args){return isolatedSession('constructor',()=>Reflect.construct(target,args));}});
        for(const name of Object.getOwnPropertyNames(Base.prototype))if(name!=='constructor')Object.defineProperty(ObservedSession.prototype,name,{value:function(...args){return isolatedSession(name,()=>Base.prototype[name].apply(this,args));}});
        return sessionApi={...api,CharacterSession:Session,SceneSession:Session,decode:(...args)=>{sessionDecodeCalls++;return api.decode(...args);}};
      };
      feedbackModule=require('../dist/runtime/appearance-dialogue.cjs');createAppearanceDialogue=feedbackModule.createAppearanceDialogue;
      feedbackModule.createAppearanceDialogue=options=>{
        feedbackOptions=options;const api=createAppearanceDialogue(options),reply=api.reply;
        api.reply=(...input)=>{feedbackCalls++;const active=Packs.active,bridge=require('../dist/runtime/substate-catalog.cjs'),current=bridge.current;
          Packs.active=()=>{feedbackGlobalReads++;throw Error('isolated-manual-feedback-active-lookup');};bridge.current=()=>{feedbackLegacyReads++;throw Error('legacy-manual-feedback-substate');};
          try{const result=reply(...input);if(result)feedbackTexts.push(result.text);return result;}finally{Packs.active=active;bridge.current=current;}
        };return api;
      };
      menuModule=require('../dist/runtime/appearance-menu.cjs');createAppearanceMenu=menuModule.createAppearanceMenu;
      menuLegacyFunctions={clothingMenu:menuModule.clothingMenu,expressionMenu:menuModule.expressionMenu};
      for(const name of Object.keys(menuCalls))menuModule[name]=()=>{menuLegacyReads++;throw Error('legacy-appearance-menu');};
      menuModule.createAppearanceMenu=options=>{
        menuOptions=options;const active=Packs.active;Packs.active=()=>{menuActiveReads++;throw Error('menu-construction-active');};let api;
        try{api=createAppearanceMenu(options);}finally{Packs.active=active;}
        for(const name of Object.keys(menuCalls)){const build=api[name];api[name]=(...args)=>{menuCalls[name]++;const active=Packs.active;Packs.active=()=>{menuActiveReads++;throw Error('menu-build-active');};try{return build(...args);}finally{Packs.active=active;}};}return api;
      };
      stateModule=require('../dist/runtime/state.cjs');createStateContext=stateModule.createStateContext;
      stateModule.createStateContext=options=>{
        // Offline preference validation creates its own short-lived context.
        // Count only the actual runtime borrowing the observed Dialogue service.
        if(options.services?.dialogue!==dialogue)return createStateContext(options);
        boundOptions=options;stateContext=createStateContext(options);const dispose=stateContext.dispose;stateContext.dispose=()=>{disposals++;dispose();};return stateContext;
      };return pack;
    };
    const interactionModule=require('../dist/runtime/platform/interaction-service.cjs'),createInteractionHandle=interactionModule.createInteractionHandle;let interactionHandle,interactionServices;
    interactionModule.createInteractionHandle=(get,services)=>{interactionServices=services;interactionHandle=createInteractionHandle(get,services);return interactionHandle;};
    let started;
    try{started=await js('window.platform.command("start",{characterId:"test.restart",version:"1.0.0"})');}
    finally{interactionModule.createInteractionHandle=createInteractionHandle;edgeEventsProbe?.restore();if(archiveModule)archiveModule.createArchive=createArchive;Module._load=loadModule;Packs.activate=activate;if(stateModule)stateModule.createStateContext=createStateContext;if(dialogueFactory)dialogueFactory.createDialogue=createDialogue;if(canonFactory)canonFactory.createCanon=createCanon;if(dailyFactory)dailyFactory.createDaily=createDaily;if(touchFactory)touchFactory.createTouchLibrary=createTouchLibrary;if(aiFactory)aiFactory.createAI=createAI;if(moodFactory)moodFactory.createMood=createMood;if(modelRoutes)modelRoutes.createMoodRoutes=createMoodRoutes;if(sessionFactory)sessionFactory.createCharacterState=createCharacterState;if(feedbackModule)feedbackModule.createAppearanceDialogue=createAppearanceDialogue;if(menuModule){menuModule.createAppearanceMenu=createAppearanceMenu;Object.assign(menuModule,menuLegacyFunctions);}}
    check((previous?'second':'first')+' main binds its owned state context to the selected package',!!stateContext&&boundOptions.characterId==='test.restart'&&boundOptions.appearanceRules.resetOutfitOnStart===false&&boundOptions.appearanceRules.defaults.pose==='sitting');
    check((previous?'second':'first')+' state receives explicit Canon Dialogue and selected Daily services',boundOptions.services?.canon===canon&&canon!==require('../dist/runtime/canon.cjs')&&boundOptions.services?.dialogue===dialogue&&dialogue!==require('../dist/runtime/dialogue.cjs')&&boundOptions.services?.daily.cooldowns.drink===60000&&boundOptions.services.daily!==require('../dist/runtime/daily.cjs'));
    check((previous?'second':'first')+' main State Daily and Dialogue share one selected explicit Canon',canonOptions.pack===dialogueOptions.pack&&canonOptions.pack.manifest.characterId==='test.restart'&&dailyOptions.canon===canon&&dialogueOptions.canon===canon);
    check((previous?'second':'first')+' actual TouchLibrary borrows the same selected Canon Dialogue appearance and interaction',touchOptions.pack===canonOptions.pack&&touchOptions.canon===canon&&touchOptions.dialogue===dialogue&&touchOptions.composition===dialogueOptions.composition&&touchOptions.interaction===dialogueOptions.interaction&&touchApi!==require('../dist/runtime/touch-library.cjs'));
    check((previous?'second':'first')+' actual AI uses the same selected package and Canon with the selected explicit Mood',aiOptions.pack===canonOptions.pack&&aiOptions.canon===canon&&ai!==require('../dist/runtime/ai.cjs')&&aiOptions.mood===mood&&aiOptions.touchDialogue.labels.crown==='头顶');
    check((previous?'second':'first')+' actual main AI Companion and planner share one selected Mood',moodOptions.pack===canonOptions.pack&&moodOptions.canon===canon&&routeMood===mood&&mood!==require('../dist/runtime/mood-plan.cjs'));
    check((previous?'second':'first')+' main CharacterSession borrows the selected State Composition and substate services',sessionOptions?.pack===canonOptions.pack&&sessionOptions.state===stateContext&&sessionOptions.composition===dialogueOptions.composition&&sessionOptions.substates===touchOptions.substates);
    check((previous?'second':'first')+' Companion planner receives the exact main explicit CharacterSession service',routeCharacterState===sessionApi);
    check((previous?'second':'first')+' main manual feedback borrows the same selected Composition and substate catalog',feedbackOptions?.composition===dialogueOptions.composition&&feedbackOptions.substates===touchOptions.substates);
    const canonRevision=canon.fingerprint(),activeCanon=Packs.active;let canonGlobalReads=0;
    Packs.active=()=>{canonGlobalReads++;throw Error('isolated-canon-active-lookup');};
    try{
      const context=canon.buildContext({text:'合成原作证据'}),normalized=stateContext.normalize({});
      check((previous?'second':'first')+' actual Canon evidence and State story use selected relationship without active',context.sourceIds.includes('probe-canon-source')&&context.samples.every(row=>row.actor==='重启验证伙伴')&&context.story.relationshipBranch==='vow'&&context.story.unlockedGroups.includes('probe-fixed-group')&&mood.context({text:'hello'}).relationship==='合成伙伴的固定前情。'&&mood.instruction().includes('合成心情风格')&&normalized.story.relationshipBranch==='vow'&&normalized.story.unlockedGroups.includes('probe-fixed-group')&&canonGlobalReads===0);
    }finally{Packs.active=activeCanon;}
    if(previous)check('actual relaunch reconstructs the same selected Canon revision',canonRevision===previous.canonRevision);
    check((previous?'second':'first')+' dialogue uses selected package and independent appearance/touch contexts',dialogueOptions.pack.manifest.characterId==='test.restart'&&dialogueOptions.composition!==require('../dist/runtime/composition.js')&&dialogueOptions.interaction!==require('../dist/runtime/interaction.js')&&dialogueOptions.interaction.availableParts('standing').includes('crown'));
    check((previous?'second':'first')+' process renders the explicit role',started.ok&&controller.view().runtime.phase==='running'&&controller.view().runtime.leaseHeld===true);
    const pet=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/pet.html')),role=code=>pet.webContents.executeJavaScript(code);
    const running=controller.view().runtime;
    await role('window.desket.openPanel("memory")');
    await wait(()=>BrowserWindow.getAllWindows().some(w=>w.webContents.getURL().includes('/panel.html')),'role panel');
    const panel=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('/panel.html'));
    await wait(()=>panel.webContents.executeJavaScript('!!window.desket'),'panel bridge');
    const companion=code=>panel.webContents.executeJavaScript(code);
    await edgeEventsProbe.verify({pet,role,panel:companion,check,wait,QA,previous});
    const archiveCatalog=await archiveInstance.read('catalog'),archiveDenied=await role('window.desket.archive("catalog")'),archiveUnavailable=await companion('window.desket.archive("catalog")');
    check((previous?'second':'first')+' main archive borrows selected pack and Canon without construction active',archiveOptions.pack===canonOptions.pack&&archiveOptions.canon===canon&&archiveCatalog.premise.id==='probe-relationship'&&archiveActiveReads===0);
    check((previous?'second':'first')+' real archive IPC preserves panel authorization and supports generic roles',archiveDenied.error==='仅可在所属角色档案面板中操作。'&&archiveUnavailable.ok===true&&archiveUnavailable.identity.characterId===archiveOptions.pack.manifest.characterId);
    if(previous){
      const saved=JSON.parse(fs.readFileSync(path.join(QA,'workshop-save-first.json'),'utf8')),state=await role('window.desket.get()');
      const loaded=await companion('window.desket.workshop("preset:load",'+JSON.stringify({outfit:'base',pose:'sitting',substateId:saved.id})+')');
      check('actual restart restores the saved workshop project and selected named default',state.settings.outfitSubstates?.base?.sitting===saved.id&&loaded.project?.name===saved.name&&!loaded.inherited);
    }
    async function verifyWorkshopSave(){
      const target={outfit:'base',pose:'sitting'},name=previous?'合成另存再次':'合成另存首次';
      const beforeSettings=(await role('window.desket.get()')).settings;
      try{
      const savedChoice=()=>JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'characters','test.restart','state.json'),'utf8')).settings.outfitSubstates?.base?.sitting;
      const denied=await role('window.desket.workshop("preset:save-as",'+JSON.stringify({...target,name,project:{}})+')');
      check((previous?'second':'first')+' save-as rejects the pet window before accessing the selected key',!!denied.error&&workshopSaveCalls===0);
      if(!previous){
        await role('(()=>{const p=window.DesketComposition.Rig.prototype;window.__defaultReferenceDraw=p.draw;p.draw=function(...args){const b=args[7]||this.bundle;window.__defaultReferenceFrame={pose:b?.pose,name:b?.edit?.name,x:b?.edit?.states[0].layers.find(l=>l.slot==="body")?.x??0};return window.__defaultReferenceDraw.apply(this,args);};})()');
        const draft=await companion('window.desket.workshop("preset:load",'+JSON.stringify(target)+')');draft.project.states[0].layers.find(l=>l.slot==='body').x=24;
        const saved=await companion('window.desket.workshop("preset:save",'+JSON.stringify({...target,project:draft.project})+')');assert.ok(!saved.error,saved.error);
        await companion('window.desket.settings({outfit:"base",pose:"sitting",behaviorMode:"fixed",outfitSubstates:{base:{sitting:"default"}}})');
        try{await wait(()=>role('window.__defaultReferenceFrame?.pose==="sitting"&&window.__defaultReferenceFrame?.x===24'),'renderer uses the modified default before naming');}
        catch(error){fs.writeFileSync(path.join(QA,'default-reference-renderer-debug.json'),JSON.stringify({frame:await role('window.__defaultReferenceFrame'),settings:(await role('window.desket.get()')).settings},null,2));throw error;}
        check('actual renderer draws the applied default project before naming',true);
      }
      const before=savedChoice();
      const loaded=await companion('window.desket.workshop("preset:load",'+JSON.stringify(target)+')');
      assert.ok(loaded.project&&!loaded.error);
      const input={...target,name,project:loaded.project},result=await companion('window.desket.workshop("preset:save-as",'+JSON.stringify(input)+')');
      assert.ok(!result.error&&result.id,result.error);
      const after=await role('window.desket.get()'),saved=await companion('window.desket.workshop("preset:load",'+JSON.stringify({...target,substateId:result.id})+')');
      check((previous?'second':'first')+' real panel save-as preserves the project and persisted default choice',saved.project?.name===name&&savedChoice()===(previous?before:result.id));
      if(!previous){
        await wait(()=>role('window.__defaultReferenceFrame?.pose==="sitting"&&window.__defaultReferenceFrame?.name==='+JSON.stringify(name)+'&&window.__defaultReferenceFrame?.x===24'),'renderer preserves the named project without original fallback');
        check('renderer remains ready after the default project receives a name',await role('window.__petReady===true'));
        check('actual naming rebinds the same desktop session without losing its modified renderer content',after.settings.outfitSubstates.base.sitting===result.id&&sessionMethods.has('remapNamedDefaults'));
      }
      const duplicate=await companion('window.desket.workshop("preset:save-as",'+JSON.stringify(input)+')');
      check((previous?'second':'first')+' duplicate save-as leaves the persisted selection and key call count unchanged',!!duplicate.error&&savedChoice()===(previous?before:result.id)&&workshopSaveCalls===1);
      check((previous?'second':'first')+' save-as generates its key through the shared selected composition without legacy or active reads',workshopSaveCalls===1&&workshopSaveActiveReads===0&&workshopSaveLegacyReads===0&&sessionOptions.composition===dialogueOptions.composition);
      fs.writeFileSync(path.join(QA,previous?'workshop-save-second.json':'workshop-save-first.json'),JSON.stringify({id:result.id,name,selected:savedChoice(),effectiveSelection:after.settings.outfitSubstates.base.sitting,workshopSaveCalls,workshopSaveActiveReads,workshopSaveLegacyReads,sharedComposition:sessionOptions.composition===dialogueOptions.composition},null,2));
      if(!previous)await companion('window.desket.settings('+JSON.stringify({outfit:beforeSettings.outfit,pose:beforeSettings.pose,behaviorMode:beforeSettings.behaviorMode,outfitSubstates:{alternate:beforeSettings.outfitSubstates.alternate}})+')');
      }finally{if(!previous)await role('if(window.__defaultReferenceDraw){window.DesketComposition.Rig.prototype.draw=window.__defaultReferenceDraw;delete window.__defaultReferenceDraw;}');}
    }
    async function verifyAI(){
      const planCallsBefore=moodPlanCalls;
      const requests=[],records=[],basePlan={expressions:['neutral'],intent:'respond',interest:'topic',engagement:'normal',happiness:0,desktopAction:'none'},appearance={signal:'neutral',basis:'instruction',outfit:'alternate',pose:'standing',timing:'start'};
      const server=require('node:http').createServer(async(req,res)=>{
        res.setHeader('Connection','close');let raw='';for await(const bytes of req)raw+=bytes;const body=JSON.parse(raw);requests.push(body);
        if(body.questions){
          const values={phases:'single',start:'neutral',middle:'neutral',end:'neutral',intent:'respond',interest:'topic',engagement:'normal',happiness:'0',desktopAction:'none',bodySignal:'neutral',bodyBasis:'instruction',bodyOutfit:'alternate',bodyPose:'standing',bodyTiming:'start'};
          return res.end(JSON.stringify({answers:Object.fromEntries(Object.keys(body.questions).map(id=>[id,{type:'choice',choice:values[id]||'keep',confidence:.99}]))}));
        }
        const content=body.response_format?JSON.stringify({...basePlan,appearance}):'{"segments":[{"text":"合成模型回应","emotion":"neutral"}]}';
        res.end(JSON.stringify({choices:[{message:{content}}]}));
      });
      await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
      try{
        const saved=await companion('window.desket.saveAI('+JSON.stringify({baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-probe',maxOutputTokens:512})+')');assert.ok(saved.ok);
        for(const provider of ['chat','jev']){
          const before=requests.length,decodes=sessionDecodeCalls;
          const routeSaved=await companion('window.desket.companion("route:save",'+JSON.stringify({role:'presentation',provider,enabled:true,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-plan',maxOutputTokens:1024})+')');assert.ok(!routeSaved.error);
          const result=await role('window.desket.chat("合成模型入口验证")');
          const round=requests.slice(before),dialogue=round.find(body=>!body.response_format&&!body.questions),planning=round.find(body=>body.response_format||body.questions);
          const system=dialogue?.messages.filter(row=>row.role==='system').map(row=>row.content).join('\n')||'';
          records.push({provider,requests:round.map(body=>({planning:!!(body.response_format||body.questions),tokens:body.max_tokens})),result:{ok:result.ok,text:result.text,error:result.error,canon:result.canon},sessionDecodeCalls});
          fs.writeFileSync(path.join(QA,previous?'planner-second.json':'planner-first.json'),JSON.stringify({records,aiGlobalReads,moodGlobalReads,moodPlanCalls,legacyAppearanceReads,sessionDecodeCalls,sessionGlobalReads,sessionCalls,sessionMethods:[...sessionMethods]},null,2));
          check((previous?'second':'first')+' '+provider+' real chat IPC uses selected planning and AI without active',result.ok&&result.text==='合成模型回应'&&result.canon.sourceIds.includes('probe-canon-source')&&round.length===2&&dialogue.max_tokens===512&&system.includes('扮演重启验证伙伴')&&system.includes('合成伙伴的固定前情')&&system.includes('合成原作证据')&&aiGlobalReads===0);
          check((previous?'second':'first')+' '+provider+' actual planner decodes selected appearance and stages it for AI without legacy decode',sessionDecodeCalls===decodes+1&&legacyAppearanceReads===0&&system.includes('本地已批准的表现计划')&&system.includes('"events"')&&system.includes('"outfit":"alternate"'));
          check((previous?'second':'first')+' '+provider+' real chat exercises bound CharacterSession without active',sessionCalls>0&&sessionMethods.has('sync')&&sessionMethods.has('context')&&sessionMethods.has('effective')&&sessionGlobalReads===0);
          check((previous?'second':'first')+' '+provider+' planner preserves its selected policy and protocol',moodGlobalReads===0&&(provider==='chat'?planning.max_tokens===1024&&planning.messages[0].content.includes('合成心情规划规则'):planning.max_tokens===undefined&&planning.state.rules.includes('合成心情规则')&&JSON.stringify(planning.questions.bodyPose.criteria)===JSON.stringify({keep:'保持，不变',...sessionApi.poseNames})&&planning.questions.bodyOutfit.criteria.alternate===sessionApi.outfitNames.alternate));
        }
        check((previous?'second':'first')+' both actual planning protocols use one request each',moodPlanCalls===planCallsBefore+2);
      }finally{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    }
    async function verifyFeedback(){
      const bridge=require('../dist/runtime/substate-catalog.cjs'),visualRequest=bridge.visualRequest;let legacyVisualReads=0;
      bridge.visualRequest=()=>{legacyVisualReads++;throw Error('legacy-visual-feedback');};
      const requests=[],server=require('node:http').createServer(async(req,res)=>{res.setHeader('Connection','close');let raw='';for await(const bytes of req)raw+=bytes;requests.push(JSON.parse(raw));res.end(JSON.stringify({choices:[{message:{content:'{}'}}]}));});
      await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
      try{
        const saved=await companion('window.desket.saveAI('+JSON.stringify({baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'local-feedback',maxOutputTokens:512})+')');assert.ok(saved.ok);
        const before=feedbackCalls;
        const locked=await role('window.desket.appearanceManual({lock:"body"})'),unlocked=await role('window.desket.appearanceManual({unlock:"all"})');
        check((previous?'second':'first')+' actual manual IPC uses selected feedback for lock and unlock',locked.ok&&unlocked.ok&&feedbackCalls===before+2&&feedbackTexts.some(text=>text.includes('先保持这样'))&&feedbackTexts.some(text=>text.includes('放松下来'))&&feedbackGlobalReads===0&&feedbackLegacyReads===0);
        await role('window.desket.appearanceManual({sceneAutoBody:false})');
        const disabled=await companion('window.desket.companion("route:save",{role:"presentation",enabled:false})');assert.ok(!disabled.error);
        let beforeVisual=visualCalls;
        const automatic=await role('window.desket.chat("切换状态")');
        fs.writeFileSync(path.join(QA,previous?'feedback-second-progress.json':'feedback-first-progress.json'),JSON.stringify({automatic,visualCalls,beforeVisual,visualGlobalReads,legacyVisualReads,requests:requests.length},null,2));
        check((previous?'second':'first')+' real automatic-disabled chat uses selected recognition and local held response',automatic.ok&&automatic.text.includes('这一步还没完成')&&visualCalls===beforeVisual+1&&visualGlobalReads===0&&legacyVisualReads===0&&requests.length===0);
        await role('window.desket.appearanceManual({sceneAutoBody:true})');
        const routeSaved=await companion('window.desket.companion("route:save",'+JSON.stringify({role:'presentation',provider:'chat',enabled:true,baseUrl:'http://127.0.0.1:'+server.address().port+'/v1',model:'controlled-failure',maxOutputTokens:1024})+')');assert.ok(!routeSaved.error);
        beforeVisual=visualCalls;
        const failed=await role('window.desket.chat("切换状态")');
        check((previous?'second':'first')+' real planner-failed chat uses selected recognition without generating false completion',failed.ok&&failed.text.includes('这一步还没完成')&&visualCalls===beforeVisual+1&&visualGlobalReads===0&&legacyVisualReads===0&&requests.length===1&&requests[0].max_tokens===1024);
        fs.writeFileSync(path.join(QA,previous?'feedback-second.json':'feedback-first.json'),JSON.stringify({feedbackCalls,feedbackGlobalReads,feedbackLegacyReads,feedbackTexts,visualCalls,visualGlobalReads,legacyVisualReads,planningRequests:requests.length,automatic:{ok:automatic.ok,text:automatic.text},failed:{ok:failed.ok,text:failed.text}},null,2));
      }finally{bridge.visualRequest=visualRequest;server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}
    }
    async function verifyEdgePose(){
      const {screen}=require('electron'),{EdgeInteraction}=require('../dist/runtime/edge-interaction.cjs'),step=EdgeInteraction.prototype.step,getCursor=screen.getCursorScreenPoint;
      const before=await role('window.desket.get()'),bounds=pet.getBounds();let cursor={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2},canPose;
      try{
        await role('window.desket.settings({pose:"standing",mode:"original",focusMode:false,clickThrough:false,lockPosition:false,autoSleep:false})');
        await role('window.desket.appearanceManual({unlock:"all"})');
        screen.getCursorScreenPoint=()=>({...cursor});
        EdgeInteraction.prototype.step=function(input){canPose=input.canPose;return step.call(this,input);};
        await role('window.desket.dragStart({pose:"standing",client:'+JSON.stringify({x:bounds.width/2,y:bounds.height/2})+'})');
        cursor.x+=12;await wait(()=>typeof canPose==='function','main edge predicate passed to drag detector');
        await role('window.desket.dragEnd({cancel:true})');
        check((previous?'second':'first')+' actual drag IPC supplies the main edge predicate to the real detector',typeof canPose==='function'&&canPose('sitting')===true&&canPose('back-sitting')===false);
        const art=boundOptions.appearance.composition,body=dialogueOptions.composition.resolve({composition:art},(await role('window.desket.get()')).settings,'sitting').body,asset=art.assets[body],restricted=asset.restricted;
        try{
          asset.restricted=true;
          check((previous?'second':'first')+' actual edge predicate rejects private target artwork without permission',canPose('sitting')===false);
          await role('window.desket.settings({adultMode:true})');
          check((previous?'second':'first')+' actual edge predicate permits the selected private artwork with adult permission',canPose('sitting')===true);
        }finally{if(restricted===undefined)delete asset.restricted;else asset.restricted=restricted;}
        await role('window.desket.appearanceManual({lock:"pose"})');
        check((previous?'second':'first')+' actual edge predicate preserves the current manual pose lock',canPose('sitting')===false&&canPose('standing')===true);
        await role('window.desket.appearanceManual({unlock:"all"})');
        await role('window.desket.settings('+JSON.stringify({pose:before.settings.pose,mode:before.settings.mode,focusMode:before.settings.focusMode,clickThrough:before.settings.clickThrough,lockPosition:before.settings.lockPosition,autoSleep:before.settings.autoSleep,adultMode:before.settings.adultMode})+')');
        check((previous?'second':'first')+' actual edge predicate calls the shared selected composition without legacy or active reads',edgePoseCalls.poseSettings>0&&edgePoseCalls.resolve>0&&edgePoseCalls.resolveEdit>0&&edgePoseActiveReads===0&&edgePoseLegacyReads===0&&sessionOptions.composition===dialogueOptions.composition);
        fs.writeFileSync(path.join(QA,previous?'edge-pose-second.json':'edge-pose-first.json'),JSON.stringify({edgePoseCalls,edgePoseActiveReads,edgePoseLegacyReads,sharedComposition:sessionOptions.composition===dialogueOptions.composition,capturedFromActualDrag:true},null,2));
      }finally{EdgeInteraction.prototype.step=step;screen.getCursorScreenPoint=getCursor;await role('window.desket.dragEnd({cancel:true})');pet.setBounds(bounds);}
    }
    async function verifyDragCommit(){
      const {screen,ipcMain}=require('electron'),{EdgeInteraction}=require('../dist/runtime/edge-interaction.cjs');
      const step=EdgeInteraction.prototype.step,getCursor=screen.getCursorScreenPoint,send=pet.webContents.send;
      const before=await role('window.desket.get()'),bounds=pet.getBounds(),sessions=[];
      let cursor,held,hold=true,receipt,receiptEvent;const acknowledged=new Set();
      const onHit=(event,h)=>{if(event.sender===pet.webContents){receipt=h;receiptEvent=event;if(h.pose==='sitting')acknowledged.add(h.poseRevision);}};
      ipcMain.on('pet:hit',onHit);
      try{
        await role('window.desket.appearanceManual({unlock:"all"})');
        await role('window.desket.settings({pose:"standing",behaviorMode:"fixed",mode:"original",focusMode:false,clickThrough:false,lockPosition:false,autoSleep:false})');
        await wait(()=>receipt?.pose==='standing','initial real silhouette');
        const shape=structuredClone(receipt);
        screen.getCursorScreenPoint=()=>({...cursor});
        pet.webContents.send=function(channel,...args){if(hold&&channel==='pet:motion'&&args[0]?.dragging&&args[0].poseRevision>0){held=args[0];return;}return send.call(this,channel,...args);};
        // Supply one controlled pressure result; main still owns update, revision,
        // pending mouse-up, renderer loading, IPC acknowledgement and pose commit.
        EdgeInteraction.prototype.step=function(input){
          if(!sessions.includes(this))sessions.push(this);
          if(!this.changed){assert.equal(input.canPose('sitting'),true);this.pose='sitting';this.changed=true;this.event='edge-sit';return {bounds:input.bounds,pose:'sitting',squash:{x:0,y:0}};}
          return {bounds:input.bounds,pose:null,squash:{x:0,y:0}};
        };
        async function pending(){
          held=null;const b=pet.getBounds();cursor={x:b.x+b.width/2,y:b.y+b.height/2};
          await role('window.desket.dragStart({pose:"standing",client:'+JSON.stringify({x:b.width/2,y:b.height/2})+'})');cursor.x+=12;
          await wait(()=>held?.pose==='sitting','main pending drag silhouette');
          const result=await role('window.desket.dragEnd()');check((previous?'second':'first')+' mouse-up waits for new renderer shape',result.pending===true&&(await role('window.desket.get()')).settings.pose==='standing');
          return {...shape,pose:'sitting',poseRevision:held.poseRevision};
        }
        const old=await pending();await role('window.desket.dragEnd({cancel:true})');
        check((previous?'second':'first')+' cancelled pending drop preserves standing settings',(await role('window.desket.get()')).settings.pose==='standing');
        const next=await pending();check((previous?'second':'first')+' consecutive drag shape revisions are unique',next.poseRevision>old.poseRevision);
        ipcMain.emit('pet:hit',receiptEvent,old);
        check((previous?'second':'first')+' late previous-drag shape cannot commit the new pending drop',(await role('window.desket.dragEnd()')).pending===true&&(await role('window.desket.get()')).settings.pose==='standing');
        hold=false;send.call(pet.webContents,'pet:motion',held);
        await wait(async()=>acknowledged.has(next.poseRevision)&&(await role('window.desket.get()')).settings.pose==='sitting','real renderer shape commits pending drop');
        check((previous?'second':'first')+' real renderer acknowledgement commits sitting through the shared selected composition',dragCommitCalls.poseSettings>0&&dragCommitCalls.seated>0&&dragCommitActiveReads===0&&dragCommitLegacyReads===0&&sessions.length===2&&sessionOptions.composition===dialogueOptions.composition);
        fs.writeFileSync(path.join(QA,previous?'drag-commit-second.json':'drag-commit-first.json'),JSON.stringify({dragCommitCalls,dragCommitActiveReads,dragCommitLegacyReads,revisions:[old.poseRevision,next.poseRevision],realRendererAcknowledgement:true,sharedComposition:sessionOptions.composition===dialogueOptions.composition},null,2));
      }finally{
        hold=false;pet.webContents.send=send;EdgeInteraction.prototype.step=step;screen.getCursorScreenPoint=getCursor;ipcMain.removeListener('pet:hit',onHit);
        await role('window.desket.dragEnd({cancel:true})');await role('window.desket.settings('+JSON.stringify({pose:before.settings.pose,behaviorMode:before.settings.behaviorMode,mode:before.settings.mode,focusMode:before.settings.focusMode,clickThrough:before.settings.clickThrough,lockPosition:before.settings.lockPosition,autoSleep:before.settings.autoSleep})+')');pet.setBounds(bounds);
      }
    }
    async function verifyMotionContext(){
      const before=await role('window.desket.get()'),send=pet.webContents.send,frames=[];
      pet.webContents.send=function(channel,...args){if(channel==='pet:motion'&&!args[0]?.dragging)frames.push(args[0]);return send.call(this,channel,...args);};
      try{
        const initialTicks=motionContextCalls.seated;
        await role('window.desket.settings({pose:"standing",behaviorMode:"fixed"})');
        await wait(()=>motionContextCalls.seated>initialTicks,'initial fixed motion tick');
        for(const [pose,phase]of [['sitting','sit'],['standing','idle']]){
          await role('window.desket.settings('+JSON.stringify({pose,behaviorMode:'fixed'})+')');
          await wait(()=>frames.some(m=>m.pose===pose&&m.phase===phase),'actual '+phase+' motion frame');
          check((previous?'second':'first')+' real tick publishes '+phase+' phase through the selected composition',true);
        }
        check((previous?'second':'first')+' real tick and drag entry use the shared composition without legacy or active reads',motionContextCalls.seated>0&&motionContextCalls.poseNames>0&&motionContextActiveReads===0&&motionContextLegacyReads===0&&sessionOptions.composition===dialogueOptions.composition);
        fs.writeFileSync(path.join(QA,previous?'motion-second.json':'motion-first.json'),JSON.stringify({motionContextCalls,motionContextActiveReads,motionContextLegacyReads,sharedComposition:sessionOptions.composition===dialogueOptions.composition,phases:[...new Set(frames.map(m=>m.phase))]},null,2));
      }finally{pet.webContents.send=send;await role('window.desket.settings('+JSON.stringify({pose:before.settings.pose,behaviorMode:before.settings.behaviorMode})+')');}
    }
    async function verifyMenus(){
      const {Menu}=require('electron'),build=Menu.buildFromTemplate,templates=[];
      Menu.buildFromTemplate=function(template){const native=build.call(this,template);templates.push(template);native.popup=()=>{};return native;};
      try{
        const before=await role('window.desket.get()');await role('window.desket.menu()');
        await wait(()=>templates.some(items=>items.some(i=>i.label==='姿态')),'desktop native menu');
        const desktop=templates.find(items=>items.some(i=>i.label==='姿态')),find=(items,label)=>{const row=items.find(i=>i.label===label);assert.ok(row,label);return row;};
        const poses=find(desktop,'姿态').submenu;
        check((previous?'second':'first')+' real desktop and tray menus borrow the exact selected composition and artwork',menuOptions?.composition===dialogueOptions.composition&&JSON.stringify(menuOptions.appearance)===JSON.stringify(boundOptions.appearance)&&Object.keys(menuOptions.composition.poseNames).every(id=>poses.some(i=>i.label===menuOptions.composition.poseNames[id])));
        const clothes=find(desktop,'切换衣服').submenu,base=find(clothes,'默认外观');
        find(find(base.submenu,'坐姿').submenu,'平时（原版）').click();
        const changed=await role('window.desket.get()');
        check((previous?'second':'first')+' actual native clothing callback commits selected outfit pose and original substate',changed.settings.outfit==='base'&&changed.settings.pose==='sitting'&&changed.settings.outfitSubstates.base.sitting==='original');
        find(find(find(desktop,'切换表情').submenu,'表情组合').submenu,'平静').click();
        const expressed=await role('window.desket.get()');
        check((previous?'second':'first')+' actual native expression callback applies original mode and selected preset',expressed.settings.expression==='neutral'&&expressed.settings.mode==='original');
        find(poses,'站立').click();const posed=await role('window.desket.get()');
        check((previous?'second':'first')+' actual native pose callback retains selected clothing and fixes behavior',posed.settings.pose==='standing'&&posed.settings.outfit==='base'&&posed.settings.behaviorMode==='fixed');
        await role('window.desket.settings('+JSON.stringify({outfit:before.settings.outfit,pose:before.settings.pose,expression:before.settings.expression,mode:before.settings.mode,behaviorMode:before.settings.behaviorMode})+')');
        check((previous?'second':'first')+' native menu builds use explicit services without active or legacy menu reads',menuCalls.clothingMenu>0&&menuCalls.expressionMenu>0&&menuActiveReads===0&&menuLegacyReads===0&&templates.some(items=>items.some(i=>i.label==='平台首页')));
        fs.writeFileSync(path.join(QA,previous?'menus-second.json':'menus-first.json'),JSON.stringify({menuCalls,menuActiveReads,menuLegacyReads,sharedComposition:menuOptions.composition===dialogueOptions.composition,desktopLabels:desktop.map(i=>i.label),trayBuilds:templates.filter(items=>items.some(i=>i.label==='平台首页')).length},null,2));
      }finally{Menu.buildFromTemplate=build;}
    }
    async function verifyMainPose(){
      const before=await role('window.desket.get()'),originalOutfit=before.settings.outfit;
      const seated=await role('window.desket.settings({pose:"sitting",autoSleep:false})');
      check((previous?'second':'first')+' actual pose settings map selected artwork and render the selected sitting pose',seated.settings.pose==='sitting'&&seated.renderPose==='sitting'&&seated.settings.outfit===originalOutfit);
      const chat=await role('window.desket.action("sitChat")');
      check((previous?'second':'first')+' actual sitChat uses selected appearance and preserves the outfit',chat.state.settings.pose==='sitting'&&chat.state.renderPose==='sitting'&&chat.state.settings.outfit===originalOutfit);
      await role('window.desket.settings({pose:"standing"})');
      await role('window.desket.appearanceManual({lock:"pose"})');
      const rested=await role('window.desket.action("rest")');
      check((previous?'second':'first')+' actual sleep rendering respects the existing session pose lock',rested.state.sleeping&&rested.state.renderPose==='standing'&&rested.state.settings.outfit===originalOutfit&&rested.state.desktopAppearance.locks.pose);
      const awake=await role('window.desket.action("rest")');
      check((previous?'second':'first')+' actual waking preserves the selected locked outfit and pose',!awake.state.sleeping&&awake.state.renderPose==='standing'&&awake.state.settings.outfit===originalOutfit);
      await role('window.desket.appearanceManual({unlock:"all"})');
      await role('window.desket.settings('+JSON.stringify({pose:'standing',autoSleep:before.settings.autoSleep})+')');
      check((previous?'second':'first')+' actual main pose and settings functions call the selected context without legacy or active reads',mainPoseCalls.poseSettings>0&&mainPoseCalls.seated>0&&['compatiblePose','setSettings','doAction'].every(name=>mainPoseCallers.has(name))&&legacyPoseReads===0&&mainPoseActiveReads===0);
      fs.writeFileSync(path.join(QA,previous?'main-pose-second.json':'main-pose-first.json'),JSON.stringify({mainPoseCalls,mainPoseCallers:[...mainPoseCallers],legacyPoseReads,mainPoseActiveReads,selectedCompositionShared:dialogueOptions.composition===sessionOptions.composition},null,2));
    }
    const touchActive=Packs.active;let touchGlobalReads=0;
    Packs.active=()=>{touchGlobalReads++;throw Error('isolated-touch-library-active-lookup');};
    try{
      const listing=await companion('window.desket.libraryList()'),stats=await role('window.desket.get()'),context=touchApi.contextFor(stats,stats.settings.pose,stats.ai,'home');
      check((previous?'second':'first')+' real library listing and appearance context use selected package without active',listing.catalog.some(row=>row.id==='standing:alternate:bare'&&row.parts.includes('crown'))&&!listing.labels.ears&&context.relationship==='probe-relationship'&&context.appearance.traits.known&&touchGlobalReads===0);
    }finally{Packs.active=touchActive;}
    if(!previous){
      const initial=await role('window.desket.get()');
      check('real startup uses the selected default pose outfit and persona source',initial.settings.pose==='sitting'&&initial.settings.outfit==='base'&&initial.personaSource.characterId==='test.restart'&&initial.ai.persona===boundOptions.persona.defaultPersona);
      const active=Packs.active;let globalReads=0;
      Packs.active=()=>{globalReads++;throw Error('isolated-state-active-lookup');};
      try{
        await role('window.desket.settings({outfit:"alternate",pose:"standing",expression:"amused"})');
        const normal=await role('window.desket.normalAppearance()');
        check('real restore-default IPC uses selected defaults without consulting active',normal.settings.outfit==='base'&&normal.settings.pose==='sitting'&&normal.settings.expression==='auto'&&globalReads===0);
        await role('window.desket.settings({height:347,lockPosition:true,outfit:"alternate",pose:"standing",expression:"amused"})');
        const daily=await role('window.desket.action("drink")');
        check('actual daily action IPC uses selected text cooldown and metadata without active',daily.applied&&daily.text==='合成日常饮水回应'&&daily.sourceIds.includes('probe-daily-source')&&globalReads===0);
        const repeated=await role('window.desket.action("drink")');
        check('actual repeated daily action respects selected cooldown',repeated.applied===false&&globalReads===0);
        const hello=await role('window.desket.action("hello")'),next=await role('window.desket.action("hello")');
        check('real greeting IPC rotates selected dialogue and preserves its source without active',hello.text==='合成对白甲'&&next.text==='合成对白乙'&&hello.sourceIds.includes('probe-dialogue-source')&&globalReads===0);
        const touch=await role('window.desket.touch("crown")');
        check('real touch IPC uses selected touch dialogue and source without active',touch.text==='合成触摸回应'&&touch.part==='crown'&&touch.sourceIds.includes('probe-touch-source')&&globalReads===0);
        assert.throws(()=>dialogue.partBank(next.state,'tail'));check('bound dialogue rejects parts absent from selected touch rules',true);
        check('bound normalization and session policy work without active',stateContext.startSession(stateContext.normalize(stateContext.load(path.join(app.getPath('userData'),'characters','test.restart','state.json')))).settings.outfit==='alternate'&&globalReads===0);
      }finally{Packs.active=active;}
      const localSaved=await companion('window.desket.libraryLocalSave({comboId:"standing:alternate:bare",part:"crown",lines:["合成语库重启台词"]})');
      const localBank=await companion('window.desket.libraryLocalGet({comboId:"standing:alternate:bare",part:"crown"})');
      check('real library editor saves selected local text while retaining package defaults',localSaved.ok&&localBank.custom&&localBank.lines[0]==='合成语库重启台词'&&localBank.defaults[0]==='合成触摸回应');
      await verifyEdgePose();
      await verifyDragCommit();
      await verifyMotionContext();
      await verifyMenus();
      await verifyMainPose();
      await verifyFeedback();
      await verifyAI();
      await verifyWorkshopSave();
      const personaSaved=await js(`(async()=>{const r=await window.platform.settings('role',{characterId:'test.restart',version:'1.0.0'});return window.platform.settings('role-save',{characterId:r.characterId,version:r.version,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section:'character',patch:{character:{...r.meta.character,notes:'重启恢复合成角色备注'},persona:{...r.meta.persona,persona:'重启恢复合成人设'},appearance:{outfit:'alternate',pose:'standing',expression:'amused'}}});})()`);
      check('real management IPC saves selected-role persona and notes',!personaSaved.error&&personaSaved.meta.persona.persona==='重启恢复合成人设');
      await companion('window.desket.companion("memory:save",{text:"重启恢复合成记忆",importance:80})');
      const memorySaved=await js(`(async()=>{const r=await window.platform.settings('role',{characterId:'test.restart',version:'1.0.0'});return window.platform.settings('role-save',{characterId:r.characterId,version:r.version,profileId:r.profileId,revision:r.revision,platformRevision:r.platformRevision,section:'content',patch:{automaticMemory:false}});})()`);
      check('management IPC persists automatic memory preference',!memorySaved.error&&memorySaved.meta.automaticMemory===false);
      const snapshot=await role('window.desket.get()');
      check('first process updates real state and memory through role IPC',snapshot.settings.height===347&&snapshot.character.notes==='重启恢复合成角色备注');
      // Queue a real interaction subscription on an independently held promise.
      // Releasing it during shutdown must not advance the cursor after save fails.
      const waiter=interactionHandle.touchWaiter,cursorBeforeStop=JSON.stringify(interactionServices.state.dialogueCursor);
      interactionServices.replyInteraction.clear();
      let finishWait;const waitPromise=new Promise(resolve=>finishWait=resolve);
      interactionServices.touchGenerator.current={promise:waitPromise,controller:new AbortController()};
      check('actual role has an interaction wait before save-failure shutdown',interactionHandle.beginTouch('crown').touchReplyPending===true&&!!waiter.pending);
      const completeTimer=setTimeout(finishWait,80);
      const S=require('../dist/runtime/state.cjs'),save=S.save,stateFile=path.join(app.getPath('userData'),'characters','test.restart','state.json');
      S.save=(file,...args)=>{if(file===stateFile)throw Error('isolated-state-save-fault');return save(file,...args);};
      let failed;
      try{failed=await js('window.platform.command("stop")');}finally{S.save=save;}
      check('save failure prevents actual relaunch and retains paused writer',!!failed.error&&controller.view().runtime.phase==='save-failed'&&controller.view().runtime.leaseHeld===true&&!pet.isDestroyed());
      clearTimeout(completeTimer);
      check('save failure keeps old interaction waits and callbacks quiescent',!waiter.pending&&!interactionHandle.enabled&&!!interactionHandle.beginTouch('crown').error&&JSON.stringify(interactionServices.state.dialogueCursor)===cursorBeforeStop);
      const relaunch=app.relaunch;let attempts=0,launched=0;
      app.relaunch=(...args)=>{if(++attempts===1)throw Error('isolated-native-relaunch-fault');const result=relaunch.apply(app,args);launched++;return result;};
      const relaunchFailed=await js('window.platform.command("stop")');
      check('successful save releases the owned state context exactly once',disposals===1);
      check('successful save releases both borrowed dialogue contexts exactly once',dialogueReleases.composition===1&&dialogueReleases.interaction===1&&Object.keys(dialogueOptions.composition.defaults).length===0&&Object.keys(dialogueOptions.interaction.labels).length===0);
      assert.throws(()=>stateContext.defaults(),/已释放/);
      check('native relaunch failure keeps saved role closed and releases writer',!!relaunchFailed.error&&controller.view().runtime.phase==='restart-failed'&&controller.view().runtime.leaseHeld===false&&pet.isDestroyed()&&panel.isDestroyed()&&attempts===1&&launched===0);
      await js('document.querySelector("[data-page=runtime]").click()');
      await wait(()=>js('document.getElementById("stop-character").offsetParent!==null&&!document.getElementById("stop-character").disabled&&document.getElementById("stop-character").textContent==="重试返回平台"'),'retry after relaunch failure');
      check('native relaunch failure offers a return retry without role display',await js('document.getElementById("show-character").disabled&&document.getElementById("runtime-description").textContent.includes("资料已保存")'));
      fs.writeFileSync(path.join(QA,'restart-retry.png'),await captureProbe(window));
      fs.writeFileSync(stageFile,JSON.stringify({pid:process.pid,profileId:running.profileId,instanceId:running.instanceId,canonRevision,dialogueCursor:snapshot.dialogueCursor['context:familiar'],checks,rendererErrors:errors},null,2));
      app.once('will-quit',()=>{
        clearTimeout(watchdog);
        assert.equal(controller.view().runtime.leaseHeld,false);
        assert.ok(pet.isDestroyed()&&panel.isDestroyed());
        assert.equal(attempts,2);assert.equal(launched,1);
        fs.writeFileSync(path.join(QA,'restart-first-quit.json'),JSON.stringify({pid:process.pid,leaseHeld:false,roleWindowsClosed:true,launched}));
      });
      // Deliberately invoke the real management command and app.relaunch path.
      // It quits this process; the verifier is resumed by the next process.
      await js('document.getElementById("stop-character").click()');
    }else{
      const snapshot=await role('window.desket.get()'),data=await companion('window.desket.companion("view")');
      check('relaunch keeps profile identity but creates a fresh instance',running.profileId===previous.profileId&&running.instanceId!==previous.instanceId);
      check('relaunch loads saved role state instead of smoke defaults',snapshot.settings.height===347&&snapshot.settings.lockPosition&&snapshot.character.notes==='重启恢复合成角色备注');
      check('relaunch preserves saved outfit pose expression and custom persona under the selected policy',snapshot.settings.outfit==='alternate'&&snapshot.settings.pose==='standing'&&snapshot.settings.expression==='amused'&&snapshot.ai.persona==='重启恢复合成人设'&&snapshot.personaSource.characterId==='test.restart'&&snapshot.personaSource.value===boundOptions.persona.defaultPersona);
      const savedDaily=JSON.parse(fs.readFileSync(path.join(app.getPath('userData'),'characters','test.restart','state.json'),'utf8'));
      check('relaunch normalizes the selected daily timestamp and cursor',snapshot.interactions.drink===savedDaily.interactions.drink&&snapshot.dialogueCursor['daily:drink']===savedDaily.dialogueCursor['daily:drink']&&Number.isFinite(snapshot.interactions.drink));
      check('relaunch preserves the selected dialogue rotation cursor',snapshot.dialogueCursor['context:familiar']===previous.dialogueCursor);
      const localBank=await companion('window.desket.libraryLocalGet({comboId:"standing:alternate:bare",part:"crown"})');
      check('actual relaunch restores selected local library edits through real IPC',localBank.custom&&localBank.lines[0]==='合成语库重启台词'&&localBank.defaults[0]==='合成触摸回应');
      const localTouch=await role('window.desket.touch("crown")');
      check('reopened role plays restored local library through real touch IPC',localTouch.text==='合成语库重启台词'&&localTouch.source==='local-edited');
      const greeting=await role('window.desket.action("hello")');check('reopened role continues selected dialogue rotation through real IPC',greeting.text===(previous.dialogueCursor%2?'合成对白乙':'合成对白甲')&&greeting.sourceIds.includes('probe-dialogue-source'));
      check('relaunch loads pinned memory and memory settings',data.memoryItems.some(row=>row.text==='重启恢复合成记忆'&&row.pinned)&&data.automaticMemory===false);
      await verifyEdgePose();
      await verifyDragCommit();
      await verifyMotionContext();
      await verifyMenus();
      await verifyMainPose();
      await verifyFeedback();
      await verifyAI();
      await verifyWorkshopSave();
      const roleRoot=path.join(app.getPath('userData'),'characters','test.restart');
      check('relaunch retains legacy role data and independent profile preferences',fs.existsSync(path.join(roleRoot,'state.json'))&&fs.existsSync(path.join(roleRoot,'companion.json'))&&JSON.parse(fs.readFileSync(path.join(roleRoot,'profile-settings.json'),'utf8')).overrides.height===347);
      const quit=JSON.parse(fs.readFileSync(path.join(QA,'restart-first-quit.json'),'utf8'));
      check('old process releases its profile and role windows before exactly one restart',quit.pid===previous.pid&&quit.leaseHeld===false&&quit.roleWindowsClosed&&quit.launched===1);
      check('both platform renderers have no errors',errors.length===0&&previous.rendererErrors.length===0);
      await js('document.querySelector("[data-page=runtime]").click()');
      await wait(()=>js('document.getElementById("runtime-phase").textContent==="运行中"'),'restored UI');
      fs.writeFileSync(path.join(QA,'restart-restored.png'),await captureProbe(window));
      app.once('will-quit',()=>{
        clearTimeout(watchdog);
        check('reopened state context is released once on normal exit',disposals===1);
        check('reopened dialogue contexts are released once on normal exit',dialogueReleases.composition===1&&dialogueReleases.interaction===1);
        check('new process quits normally after saving and releasing its lease',controller.view().runtime.leaseHeld===false&&pet.isDestroyed()&&panel.isDestroyed());
        fs.writeFileSync(reportFile,JSON.stringify({ok:true,processes:[previous.pid,process.pid],checks,rendererErrors:errors},null,2));
      });
      app.quit();
    }
  }catch(error){clearTimeout(watchdog);fail(error);}
};

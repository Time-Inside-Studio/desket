const {randomUUID}=require('node:crypto');
const {createWardrobeDraft}=require('./wardrobe-draft.cjs');
const {createWardrobeCatalog}=require('./wardrobe-catalog.cjs');
const {group:substateGroup}=require('./core-substate-catalog.cjs');

type ClothingState = { id: string; name: string; opening?: string; bodyKind?: string; wear?: string };

function wardrobeSections<Card extends { id: string }>(rows: Card[], items: ClothingState[], names: Record<string, string>) {
  const states = new Map(items.map(item => [item.id, item]));
  const groups = new Map<string, Card[]>();
  for (const row of rows) {
    let section = row.id.split(':', 1)[0];
    if (section === 'substate') {
      const item = states.get(row.id.slice('substate:'.length));
      const basic = !item || (item.opening !== 'open' && (item.bodyKind === 'normal' ||
        (!item.bodyKind && (item.wear || ['original', 'fixed'].includes(substateGroup(item.name))))));
      section = basic ? 'states' : 'combinations';
    } else if (section === 'front') section = 'expression';
    if (!groups.has(section)) groups.set(section, []);
    groups.get(section).push(row);
  }
  return [...groups].flatMap(([section, cards]) => cards.map((row, index) => ({
    row, heading: groups.size > 1 && index === 0 ? names[section] : undefined,
  })));
}

function createWardrobeController({BrowserWindow,screen,pet,pack,instanceId,appearance,composition,rules,expression,edits,current,validate,blocked,apply,retrySave=()=>({ok:true}),refreshFrame=()=>{},manage=()=>{},secure,labels,guideShown=()=>false,dismissGuide=()=>{},locale,hidden=()=>false,deferWindow=(_window:unknown)=>{},onChange=()=>{},fallback,diagnostics}){
  let session=randomUUID(),scene=null,window=null,options=new Map(),signature='',accessSignature='',frameCacheScope='',hiddenWanted=false,suppressed=false,disposed=false,opening=null,lastDisplay='',lastDisplayCheck=0;
  const frameCache=new Map();
  let previousFrames = new Map(), updateId = 0;
  let expressionPreview='';
  function measure(stage,status,started,reason){try{diagnostics?.event('wardrobe.operation.finished',{module:'render',category:status==='failed'?'error':'performance',level:status==='failed'?'error':'info',status,details:{stage,durationMs:Math.max(0,Date.now()-started),reason}});}catch{}}
  const timedApply=async patch=>{const started=Date.now();try{const result=await apply(patch),reason=result?.error?'application-failed':result?.saveError?'save-failed':result?.syncPending?'sync-pending':result?.superseded?'superseded':undefined;measure('apply',result?.error||result?.saveError?'failed':result?.syncPending?'partial':'succeeded',started,reason);return result;}catch(error){measure('apply','failed',started,'execution-failed');throw error;}};
  const createModel=(applyDraft=timedApply)=>createWardrobeDraft({current,blocked,apply:applyDraft,onChange:()=>{refresh();onChange();}});
  const desktop=createModel();
  let model=desktop,restoreDesktop=false,tryingOn=false,lastBusy=false;
  function endTryOn(){
    if(!tryingOn)return;
    tryingOn=false;
    if(scene&&!scene.isDestroyed())scene.webContents.send('scene:wardrobe-preview',null);
  }
  function setScene(next){
    if(disposed||scene===next)return;
    if(!scene)restoreDesktop=!!(window?.isVisible()||hiddenWanted||opening);
    endTryOn();
    if(window&&!window.isDestroyed()){
      invalidateAccess(true);
      window.hide();
    }
    // One native window per role. Only the active surface can run its pending work.
    if(model!==desktop)model.dispose();
    scene=next;
    model=scene?createModel(async patch=>{
      const result=await timedApply(patch);
      // A newer confirmed scene outfit supersedes an older queued desktop change.
      if(next===scene&&result?.ok&&!result.superseded)desktop.cancelPending();
      return result;
    }):desktop;
    session=randomUUID();
    options.clear();expressionPreview='';signature='';lastDisplay='';
    hiddenWanted=!scene&&restoreDesktop;
    suppressed=true;
  }
  function assets(settings,changes){
    return [...new Set(Object.entries<{file:string;restricted?:boolean}>(appearance.composition.assets).flatMap(([id,asset])=>{
      if(!settings.adultMode&&(asset.restricted||changes?.assetPrivacy?.[id]))return [];
      try{return [pack.file(asset.file)];}catch{return [];}
    }))].sort();
  }
  function needsFixedPose(draft,original,selected){
    const pose=draft.fixPose?draft.previewPose:original.pose;
    const states=draft.patch.outfitSubstates?.[selected.outfit];
    return !!selected.outfit && (!appearance.composition.poses[pose]?.bodies?.[selected.outfit] || (states && !Object.hasOwn(states,pose)));
  }
  function refresh(){
    if(disposed||!window||window.isDestroyed())return;
    const view=model.view(),draft=view.draft;if(!draft||suppressed||!window.isVisible()&&!hiddenWanted)return;
    const original=current(),changes=edits(),names=labels(),selected=validate(draft.patch,original);
    if(draft.tab!=='expression')expressionPreview='';
    const previewPose=expressionPreview||draft.previewPose;
    const guideHint=guideShown?.()?names.guideHint||'':'';
    const status=blocked(),key=JSON.stringify([draft,previewPose,view.pending,view.applying,view.outcome,selected,original,changes?.revision,changes?.assetPrivacy,names,status,locale(),guideHint]);
    lastBusy=!!status;
    if(key===signature)return;
    const roleLabels=pack.manifest.presentation.localized?.[locale()]?.labels||{};
    const catalog=createWardrobeCatalog({composition,appearance,rules,expression,labels:{...roleLabels,...names.expressionNames},text:key=>names[key]});
    const rows=catalog.build(draft.tab,selected,original,previewPose,changes);
    options=new Map(rows.map(row=>[row.id,row]));
    window.setAlwaysOnTop?.(!!original.alwaysOnTop&&!original.focusMode);
    const native=pet()?.nativeFrames;
    const scope=JSON.stringify([!!original.adultMode,changes?.revision,changes?.assetPrivacy]);
    const baseId = signature && scope === frameCacheScope ? updateId : 0;
    const nextFrames = new Map();
    if(scope!==frameCacheScope){frameCache.clear();frameCacheScope=scope;}
    const frame=(settings,pose)=>{
      if(!native?.candidate)return undefined;
      const cacheKey=JSON.stringify([pose,settings.mode,settings.outfit,settings.outfitSubstates?.[settings.outfit]?.[pose],settings.headwear,settings.waist,!!settings.shoes,settings.expression,settings.expressionEyes,settings.expressionMouth,!!settings.expressionBlush,!!settings.adultMode]);
      if(frameCache.has(cacheKey))return frameCache.get(cacheKey);
      const result=native.candidate(settings,pose);
      if(result){
        if(frameCache.size>=256)frameCache.delete(frameCache.keys().next().value);
        frameCache.set(cacheKey,result);
      }
      return result;
    };
    const states=changes?.substates?.[`${draft.previewPose}:${selected.outfit}`]||[];
    const cards=wardrobeSections<typeof rows[number]>(rows,states,names).map(({row,heading})=>{
      const candidate=row.enabled?frame(validate(row.patch,selected),row.previewPose||previewPose):null;
      if (candidate) nextFrames.set(row.id, candidate);
      const reuse = !!baseId && !!candidate && previousFrames.get(row.id) === candidate;
      return {id:row.id,label:row.label,heading,enabled:row.enabled,selected:row.selected,applied:row.applied,reuse:reuse||undefined,frame:reuse?undefined:candidate||null,crop:draft.tab==='expression'?candidate?.previewCrop:undefined};
    });
    const preview=frame(selected,previewPose)||null;
    const outfit=composition.outfitNames[selected.outfit]||selected.outfit,face=selected.expression==='auto'?names.auto:expression.names[selected.expression]||selected.expression;
    const needsPose=needsFixedPose(draft,original,selected);
    const unavailable=({pose:names.noPose,expression:names.noFace,headwear:names.noItem})[draft.tab]||names.unavailable;
    const poseName=roleLabels.poses?.[draft.previewPose]||composition.poseNames?.[draft.previewPose]||draft.previewPose;
    const changingPose=draft.fixPose&&draft.dirty;
    const pendingMessage=view.pending?.status==='needs-review'?view.pending.error:view.pending?names.pending:view.outcome?.saveError||(view.applying||view.outcome?.syncPending?names.syncPending:needsPose?names.poseNeeded:status?names.busy:(draft.tab==='expression'&&appearance.composition.poses[previewPose]?.back?names.faceOnly:original.focusMode?names.focus:''));
    if(status||view.applying)endTryOn();
    window.webContents.send('wardrobe:update',{session,baseId,updateId:updateId+1,scene:!!scene,tab:draft.tab,title:names.title,summary:[outfit,face].filter(Boolean).join(' · '),message:pendingMessage,guideHint,previewCrop:draft.tab==='expression'?preview?.previewCrop:undefined,
      tabs:[['outfit',names.outfit],['headwear',names.headwear],['pose',names.pose],['expression',names.expression]].map(([id,label])=>({id,label})),cards,preview,
      labels:{close:names.close,guideDismiss:names.guideDismiss,loading:names.loading,retryPreview:names.retryPreview,unavailable,applied:names.applied,previewing:names.previewing,tryOn:names.tryOn,previewHint:names.previewHint,cancel:names.cancel,apply:view.pending?.status==='needs-review'?names.retry:view.pending?names.replace:status?names.later:names.apply,pose:names.pose,poseHelp:names.poseHelp,poseTip:names.poseTip,undoPose:names.undoPose,selected:names.selected,cancelPending:names.cancelPending,retrySave:names.retrySave,refresh:names.refresh,manage:names.manage},
      poseName,poseEffect:changingPose&&original.behaviorMode==='free'?names.stopWalking:'',
      files:baseId?undefined:assets(original,changes),assetRevision:changes?.revision||0,allowRestricted:!!original.adultMode,fixPose:changingPose,pending:!!view.pending,busy:!!status||!!view.applying,dirty:!needsPose&&!view.applying&&(draft.dirty||view.pending?.status==='needs-review'),saveError:!!view.outcome?.saveError,syncPending:!!(view.outcome?.syncPending||view.outcome?.refresh||view.pending?.status==='needs-review')});
    previousFrames = nextFrames;
    signature = key;
    updateId++;
  }
  function invalidateAccess(force=false){
    if(!window||window.isDestroyed())return;
    const settings=current(),changes=edits(),next=JSON.stringify([!!settings.adultMode,changes?.revision,changes?.assetPrivacy]);
    if(force||accessSignature&&next!==accessSignature){endTryOn();signature='';previousFrames.clear();frameCache.clear();frameCacheScope='';window.webContents.send('wardrobe:invalidate');}
    accessSignature=next;
  }
  function bounds(){
    const body=(scene||pet()).getBounds(),display=screen.getDisplayMatching(body),area=display.workArea;
    lastDisplay=JSON.stringify([display.id,area]);
    const width=Math.max(1,Math.min(480,area.width)),height=Math.max(1,Math.min(620,area.height));
    const right=area.x+area.width-(body.x+body.width),left=body.x-area.x;
    const preferred=right>=width||right>=left?body.x+body.width+8:body.x-width-8;
    return {x:Math.round(Math.max(area.x,Math.min(preferred,area.x+area.width-width))),y:Math.round(Math.max(area.y,Math.min(body.y,area.y+area.height-height))),width,height};
  }
  async function open(tab='outfit'){
    if(disposed)return;
    const started=Date.now(),companion=pet();if(!companion||companion.isDestroyed()||!companion.nativeFrames?.candidate){measure('open','failed',started,'native-unavailable');return fallback(tab);}
    model.open(tab);
    if(opening)return opening;
    if(window&&!window.isDestroyed()){signature='';if(!lastDisplay)window.setBounds(bounds());if(hidden()){hiddenWanted=true;deferWindow(window);refresh();}else{hiddenWanted=false;suppressed=false;window.show();refresh();window.focus();}return;}
    let candidate;
    try{
      const placement=bounds();candidate=new BrowserWindow({...placement,title:labels().title,minWidth:Math.min(240,placement.width),minHeight:Math.min(240,placement.height),show:false,alwaysOnTop:!!current().alwaysOnTop,skipTaskbar:true,desketYieldToCapture:true,desketNativeWardrobe:true,desketWardrobeOwner:companion.id,desketInstanceId:instanceId});
      window=candidate;accessSignature='';invalidateAccess();secure(candidate);
    }catch(error){
      if(window===candidate)window=null;if(candidate&&!candidate.isDestroyed())candidate.destroy();
      measure('open','failed',started,'creation-failed');
      if(!disposed)await fallback(model.view().draft?.tab||tab,error);return;
    }
    candidate.on('show',()=>{if(hidden()){candidate.hide();return;}hiddenWanted=false;suppressed=false;signature='';refresh();});
    candidate.on('close',event=>{if(!disposed){event.preventDefault();void close();}});
    candidate.on('closed',()=>{if(window===candidate){endTryOn();window=null;signature='';}});
    const openingSession=session;
    opening=(async()=>{try{await candidate.readyNativeSurface();if(disposed||candidate.isDestroyed()||!model.view().draft)return;signature='';if(!lastDisplay)candidate.setBounds(bounds());if(hidden()){hiddenWanted=true;deferWindow(candidate);refresh();}else{hiddenWanted=false;suppressed=false;candidate.show();refresh();candidate.focus();}return null;}
    catch(error){if(window===candidate)window=null;if(!candidate.isDestroyed())candidate.destroy();return error;}})();
    const failure=await opening;opening=null;measure('open',failure?'failed':'succeeded',started,failure?'creation-failed':undefined);if(failure&&!disposed&&session===openingSession)await fallback(model.view().draft?.tab||tab,failure);
  }
  async function close(){
    if(!window||window.isDestroyed())return;
    const owner=model,draft=model.view().draft;
    if(draft?.dirty&&!await labels().confirmDiscard())return false;
    if(owner!==model||disposed||!window||window.isDestroyed())return false;
    expressionPreview='';model.close();signature='';hiddenWanted=false;invalidateAccess(true);
    window.hide();
    return true;
  }
  function command(sender,action){
    if(disposed||!window||window.isDestroyed()||sender!==window.webContents||typeof action?.command!=='string')return;
    if((scene||action.session!==undefined)&&action.session!==session)return;
    if(action.command==='end-try-on')return endTryOn();
    if(!window.isVisible())return;
    const view=model.view();if(!view.draft)return;
    if(action.command==='try-on'){
      if(!scene||scene.isDestroyed()||view.applying||blocked()||tryingOn)return;
      const selected=validate(view.draft.patch,current());
      const pose=expressionPreview||view.draft.previewPose;
      tryingOn=true;
      scene.webContents.send('scene:wardrobe-preview',{
        pose,mode:selected.mode,outfit:selected.outfit,outfitSubstates:selected.outfitSubstates,headwear:selected.headwear,helmet:selected.helmet,
        waist:selected.waist,shoes:selected.shoes,expression:selected.expression,expressionEyes:selected.expressionEyes,
        expressionMouth:selected.expressionMouth,expressionBlush:selected.expressionBlush,
      });
      return;
    }
    endTryOn();
    if(action.command==='tab'&&['outfit','headwear','pose','expression'].includes(action.value))model.open(action.value);
    else if(action.command==='select'){
      const row=options.get(action.value);if(!row?.enabled)return;
      if(row.id==='front'&&row.previewPose){
        // Show faces without replacing a back-facing pose selected for application.
        expressionPreview=row.previewPose;
        return refresh();
      }
      // Only pose cards change activity. Other tabs can suggest a compatible preview.
      const fixed = view.draft.tab === 'pose';
      const preview = row.previewPose && (fixed || row.previewPose !== view.draft.previewPose)
        ? {pose:row.previewPose, fixed} : undefined;
      if (Object.keys(row.patch).length) model.edit(row.patch, preview);
      else if (preview) model.pose(preview.pose, preview.fixed);
    }else if(action.command==='undo-pose'&&view.draft.fixPose&&view.draft.dirty){
      const original=current(),selected=validate(view.draft.patch,original);
      const supported=appearance.composition.poses[original.pose]?.bodies?.[selected.outfit];
      model.pose(supported?original.pose:view.draft.previewPose,false);
    }else if(action.command==='fix')model.pose(view.draft.previewPose,action.value==='true');
    else if(action.command==='apply'){
      const original=current();
      if(view.applying||needsFixedPose(view.draft,original,validate(view.draft.patch,original)))return refresh();
      model.confirm({replace:!!view.pending});
    }
    else if(action.command==='cancel-pending')model.cancelPending();
    else if(action.command==='retry-preview'){signature='';frameCache.clear();refresh();}
    else if(action.command==='retry-save')model.reportOutcome(retrySave());
    else if(action.command==='refresh')refreshFrame();
    else if(action.command==='dismiss-guide'){dismissGuide();signature='';refresh();}
    else if(action.command==='manage')manage();
    else if(action.command==='close')void close();
  }
  function check(){
    if(window&&!window.isDestroyed()&&window.isVisible()&&Date.now()-lastDisplayCheck>=1000){
      lastDisplayCheck=Date.now();const display=screen.getDisplayMatching((scene||pet()).getBounds()),key=JSON.stringify([display.id,display.workArea]);
      if(lastDisplay&&key!==lastDisplay)window.setBounds(bounds());
    }
    if(scene&&window?.isVisible()&&!!blocked()!==lastBusy)refresh();
    return model.check();
  }
  function hide(){if(window&&!window.isDestroyed()){hiddenWanted=window.isVisible();suppressed=true;window.hide();signature='';invalidateAccess(true);}}
  function show(){if(hiddenWanted&&window&&!window.isDestroyed()&&!hidden()){hiddenWanted=false;suppressed=false;if(!lastDisplay)window.setBounds(bounds());window.showInactive();signature='';refresh();}}
  function didHide(){if(window&&!window.isDestroyed()&&!window.isVisible()){signature='';invalidateAccess(true);}}
  function dispose(){disposed=true;model.dispose();if(model!==desktop)desktop.dispose();if(window&&!window.isDestroyed()){invalidateAccess(true);window.destroy();}window=null;options.clear();previousFrames.clear();frameCache.clear();}
  function prepareClose({leavingScene=false}={}){
    const {draft,pending}=model.view();
    const desktopDirty=scene&&!leavingScene&&desktop.view().draft?.dirty;
    if(draft?.dirty||(scene&&pending)||desktopDirty)return labels().confirmDiscard();
    return true;
  }
  return {open,close,hide,show,didHide,setScene,prepareClose,command,refresh,invalidateAccess,check,cancelPending:()=>model.cancelPending(),view:()=>model.view(),window:()=>window,dispose};
}
module.exports={createWardrobeController};

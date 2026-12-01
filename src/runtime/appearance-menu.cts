// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Menus borrow the selected composition; its owner controls disposal.
function createAppearanceMenu({appearance,composition:C,expression=require('./expression.js'),rules,canExecute}={}){
  if(!appearance?.composition?.poses||!C||!C.defaults||!appearance.composition.poses[C.defaults.pose]||['clothingOptions','restricted','separatesWear','wearing','wearOptions','activeSubstate','appearanceOptions','appearance','bodyOptions'].some(key=>typeof C[key]!=='function')||!expression?.names)throw new TypeError('外观菜单缺少显式角色服务');
  const art=JSON.parse(JSON.stringify(appearance.composition)),E={names:{...expression.names}};
  const defaultText=(selector,values)=>require('./platform/native-dialog-i18n.cjs').text('zh-CN',selector,values);

function expressionMenu(settings,pose,apply,labels,text=defaultText){
  const info=art.poses[pose]||art.poses[C.defaults.pose];
  const choose=patch=>apply({mode:'original',...patch});
  return [{label:text(($) => $['native-automatic-expression-model-selects']),type:'radio',checked:!settings.expression||settings.expression==='auto',click:()=>choose({expression:'auto'})},
    {label:text(($) => $['native-expression-presets']),enabled:!info.back,submenu:Object.entries(E.names).map(([id,label])=>({label:labels?.presets?.[id]||label,type:'radio',checked:settings.expression===id,click:()=>choose({expression:id})}))},
    {label:text(($) => $['native-eyes']),enabled:!info.back,submenu:Object.keys(info.expressionEyes||{}).map(name=>({label:labels?.eyes?.[name]||name,type:'radio',checked:settings.expression==='custom'&&settings.expressionEyes===name,click:()=>choose({expression:'custom',expressionEyes:name})}))},
    {label:text(($) => $['native-mouth']),enabled:!info.back,submenu:Object.keys(info.expressionMouths||{}).map(name=>({label:labels?.mouths?.[name]||name,type:'radio',checked:settings.expression==='custom'&&settings.expressionMouth===name,click:()=>choose({expression:'custom',expressionMouth:name})}))},
    {label:text(($) => $['native-show-blush-custom-expression']),enabled:!info.back,type:'checkbox',checked:settings.expression==='custom'&&settings.expressionBlush===true,click:()=>choose({expression:'custom',expressionBlush:!settings.expressionBlush})}];
}

function clothingMenu(settings,edits,apply,openWorkshop,wake=()=>{},shownPose=settings.pose,localized={},text=defaultText,{validateChoices=true}={}){
  const available=patch=>!validateChoices||!canExecute||canExecute({...settings,pose:shownPose},edits,patch);
  const display=(kind,id,fallback)=>Object.hasOwn(localized[kind]||{},id)?localized[kind][id]:fallback;
  const wearLabels={full:($)=>$['native-wear-normal'],shirtless:($)=>$['native-remove-top']};
  const bodyLabels={normal:($)=>$['native-body-normal'],aroused:($)=>$['native-aroused'],sweaty:($)=>$['native-sweating'],wet:($)=>$['native-wet']};
  const bodyLabel=s=>{
    if(s.wear){
      const selector=s.opening==='open'?(s.bodyKind==='aroused'?($)=>$['native-open-aroused']:($)=>$['native-open-normal']):(Object.hasOwn(bodyLabels,s.bodyKind)?bodyLabels[s.bodyKind]:undefined);
      return selector?text(selector):s.name;
    }
    if(s.id==='original')return text(C.separatesWear(settings.outfit)?($)=>$['native-body-normal']:($)=>$['native-everyday-original']);
    return s.name;
  };
  const items=C.clothingOptions(settings).map(([outfit,label])=>{
    return {label:display('outfits',outfit,label),enabled:!C.restricted({outfit})||settings.adultMode,submenu:Object.entries(C.poseNames).filter(([pose])=>art.poses[pose]?.bodies[outfit]).map(([pose,name])=>{
      if(C.separatesWear(outfit)){
        const target={...settings,outfit,pose},wear=C.wearing(edits,target);
        return {label:display('poses',pose,name),submenu:C.wearOptions(edits,target).map(s=>({label:Object.hasOwn(wearLabels,s.id)?text(wearLabels[s.id]):s.name,type:'radio',checked:settings.outfit===outfit&&shownPose===pose&&wear===s.id,enabled:(!s.restricted||settings.adultMode)&&available({outfit,pose,wear:s.id,mode:'original'}),click:()=>{wake();apply({outfit,pose,wear:s.id,behaviorMode:'fixed',mode:'original'});}}))};
      }
      const active=C.activeSubstate(edits,settings,outfit,pose);
      return {label:display('poses',pose,name),submenu:C.appearanceOptions(edits,outfit,pose).map(s=>({
        label:(s.id==='original'?text(($)=>$['native-everyday-original']):s.name)+(s.restricted?text(($) => $['native-private-asset']):''),type:'radio',checked:settings.outfit===outfit&&shownPose===pose&&active===s.id,enabled:(!s.restricted||settings.adultMode)&&available({outfit,pose,mode:'original',outfitSubstates:{[outfit]:{[pose]:s.id}}}),
        click:()=>{wake();apply({outfit,pose,behaviorMode:'fixed',mode:'original',outfitSubstates:{[outfit]:{[pose]:s.id}}});}
      }))};
    })};
  });
  const selected=C.appearance(settings),info=art.poses[shownPose]||art.poses[C.defaults.pose];
  const current={...settings,pose:shownPose},active=C.activeSubstate(edits,current);
  items.push({type:'separator'},{label:text(($) => $['native-body-state-custom-combinations']),submenu:C.bodyOptions(edits,current).map(s=>({label:bodyLabel(s)+(s.restricted?text(($) => $['native-private-asset']):''),type:'radio',checked:active===s.id,enabled:(!s.restricted||settings.adultMode)&&available({pose:shownPose,outfitSubstates:{[settings.outfit]:{[shownPose]:s.id}}}),click:()=>{wake();apply({pose:shownPose,mode:'original',outfitSubstates:{[settings.outfit]:{[shownPose]:s.id}}});}}))},{label:text(($) => $['native-headwear']),submenu:Object.entries(C.headNames).map(([headwear,label])=>({
    label:display('headwear',headwear,rules?label:headwear==='towel'?'头巾（毛巾）':label),type:'radio',checked:selected.headwear===headwear,
    enabled:(headwear==='none'||!!info.headwear[headwear]&&(!rules?.headwearOutfits?.[headwear]||rules.headwearOutfits[headwear].includes(settings.outfit))&&(rules||headwear!=='helmet'||settings.outfit==='work'))&&available({headwear}),
    click:()=>apply({headwear})
  }))},{label:text(($) => $['native-manage-outfit-states']),click:openWorkshop},{label:text(($) => $['native-wear-helmet-work-outfit']),type:'checkbox',checked:settings.helmet,enabled:settings.outfit==='work',click:()=>apply({helmet:!settings.helmet})});
  return items;
}

return {clothingMenu,expressionMenu};
}
let legacy;
function current(){return legacy||=createAppearanceMenu({appearance:require('./character-pack.cjs').active().read('appearance'),composition:require('./composition.js')});}
module.exports={createAppearanceMenu,clothingMenu:(...args)=>current().clothingMenu(...args),expressionMenu:(...args)=>current().expressionMenu(...args)};

// @ts-nocheck — The owning role supplies validation and the application transaction.
const FIELDS=new Set(['outfit','wear','outfitSubstates','headwear','helmet','waist','shoes','expression','expressionEyes','expressionMouth','expressionBlush','mode']);
const clone=value=>structuredClone(value);

function createWardrobeDraft({current,blocked,apply,onChange=()=>{}}){
  let draft=null,pending=null,applying=null,outcome=null,disposed=false,serial=0;
  const changed=()=>onChange(view());
  function view(){return {draft:draft?clone(draft):null,pending:pending?clone(pending):null,applying:applying?{id:applying.id}:null,outcome:outcome?clone(outcome):null};}
  function open(tab='outfit'){
    if(disposed)throw Error('角色已停止');
    if(!draft){const settings=current();draft={patch:{},previewPose:settings.pose,fixPose:false,tab,dirty:false,patchDirty:false,revision:0};}
    else draft.tab=tab;
    changed();return view();
  }
  function edit(patch){
    if(!draft||disposed)throw Error('衣柜尚未打开');
    if(!patch||typeof patch!=='object'||Array.isArray(patch)||Object.keys(patch).some(key=>!FIELDS.has(key)))throw Error('搭配选项无效');
    const next=clone(patch),previous=draft.patch.outfitSubstates;
    if(next.outfitSubstates&&previous)next.outfitSubstates=Object.fromEntries([...new Set([...Object.keys(previous),...Object.keys(next.outfitSubstates)])].map(outfit=>[outfit,{...previous[outfit],...next.outfitSubstates[outfit]}]));
    draft.patch={...draft.patch,...next};draft.patchDirty=true;draft.dirty=true;draft.revision++;changed();return view();
  }
  function pose(value,fixPose=draft?.fixPose){
    if(!draft||disposed||typeof value!=='string'||!value)throw Error('预览姿态无效');
    const fixing=!!fixPose;draft.dirty=draft.patchDirty||fixing;draft.previewPose=value;draft.fixPose=fixing;draft.revision++;changed();return view();
  }
  function candidate(){
    if(!draft)return null;
    return {...clone(current()),...clone(draft.patch),pose:draft.previewPose};
  }
  function confirm({replace=false}={}){
    if(!draft||disposed)throw Error('衣柜尚未打开');
    if(pending&&!replace)return {status:'replace-required'};
    const patch=clone(draft.patch);
    if(draft.fixPose){patch.pose=draft.previewPose;patch.behaviorMode='fixed';}
    if(!Object.keys(patch).length)return {status:'unchanged'};
    pending={id:++serial,patch,status:'waiting',draftRevision:draft.revision};outcome=null;draft.patchDirty=false;draft.dirty=false;changed();
    void check();return {status:'accepted',id:serial};
  }
  async function check(){
    if(disposed||applying||!pending||pending.status!=='waiting')return;
    const reason=blocked();if(reason)return;
    const entry=pending;pending=null;applying=entry;changed();
    if(disposed||serial!==entry.id){applying=null;return;}
    let result;
    try{result=await apply(clone(entry.patch));}catch(error){result={error:error.message||'搭配应用失败'};}
    if(disposed)return;
    applying=null;
    outcome=result||{ok:true};
    if(result?.error&&entry.id===serial&&!pending)pending={...entry,status:'needs-review',error:result.error};
    else if(!result?.error&&draft?.revision===entry.draftRevision){draft.patch={};draft.fixPose=false;draft.patchDirty=false;draft.dirty=false;}
    changed();
    if(pending?.status==='waiting')void check();
    return result;
  }
  function cancelPending(){if(!pending)return false;pending=null;serial++;changed();return true;}
  function reportOutcome(value){outcome=clone(value);changed();}
  function close(){draft=null;changed();}
  function dispose(){disposed=true;draft=null;pending=null;serial++;}
  return {open,edit,pose,candidate,confirm,check,cancelPending,reportOutcome,close,dispose,view};
}
module.exports={createWardrobeDraft};

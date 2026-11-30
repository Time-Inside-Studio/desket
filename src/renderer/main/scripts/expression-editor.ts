// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(){
  const api=window.desket,L=window.DesketExpressionLabels,E=window.DesketExpression,C=window.DesketComposition,$=id=>document.getElementById('expression-name-'+id),entry=document.getElementById('expression-name-editor');
  let state,manifest,rig,active=false,dirty=false,busy=false,initializing,epoch=0,savedName='',statusText='',statusError=false,statusValues={};
  const tr = (value, values = {}) => typeof value === 'function' ? window.panelTranslate?.(value, values) ?? '' : String(value ?? '');
  const uiError=selector=>Object.assign(new Error(tr(selector)),{uiSelector:selector});
  const status=(text,error=false,values={})=>{statusText=text;statusError=error;statusValues=values;const translated=Object.fromEntries(Object.entries(values).map(([key,value])=>[key,typeof value==='function'?tr(value):value]));$('status').textContent=tr(text,translated);$('status').classList.toggle('error',error);};
  const kind=()=>$('kind').value,id=()=>$('id').value;
  const display=key=>L.label(state.expressionLabels,kind(),key,L.defaults(manifest,kind())[key]);
  function choices(){
    const previous=id(),info=manifest.composition.poses[$('pose').value],ids=kind()==='presets'?Object.keys(E.names):Object.keys(info[kind()==='eyes'?'expressionEyes':'expressionMouths']);
    window.renderWindowOptions('expression-name-id',ids.map(key=>({value:key,label:display(key)})));
    if(ids.includes(previous))$('id').value=previous;
  }
  function select(){
    savedName=display(id());$('input').value=savedName;dirty=false;
    original();
    status(state.expressionLabelError||(($) => $['panel-the-preview-uses-the-original-work-outfit-for-checking-only-it-is-not-applied']),!!state.expressionLabelError);void preview();
  }
  function original(){$('original').textContent=tr(($) => $['panel-internal-id-default-name'],{id:id(),name:L.defaults(manifest,kind())[id()]});}
  async function discard(){return !dirty||await api.workshopConfirm(tr(($) => $['panel-discard-this-unsaved-expression-name']));}
  async function preview(){
    if(!active||!entry.open||!rig)return;const serial=++epoch,pose=$('pose').value,key=id(),category=kind(),canvas=$('preview'),ctx=canvas.getContext('2d');ctx.clearRect(0,0,canvas.width,canvas.height);canvas.dataset.ready='false';
    const settings={mode:'original',outfit:'work',pose,headwear:'none',waist:'none',shoes:false,adultMode:state.settings.adultMode,expression:category==='presets'?key:'custom',expressionEyes:category==='eyes'?key:'',expressionMouth:category==='mouths'?key:'',expressionBlush:false};
    try{
      await rig.update({settings,appearanceEdits:{assetPrivacy:state.appearanceEdits?.assetPrivacy||{}}});if(serial!==epoch)return;
      const b=rig.bundle;if(!b||b.fallback)throw uiError(($)=>$['panel-the-original-image-could-not-be-loaded-a-fallback-image-cannot-be-used-for-checking']);
      const face=E.selected({emotion:'neutral',eyes:'eyes-neutral',mouth:'mouth-neutral'},settings);
      Object.assign(b.images,await rig.loadIds(C.faceFamily(b,face).filter(id=>!b.blocked[id])));if(serial!==epoch)return;
      const buffer=document.createElement('canvas');buffer.width=b.info.width;buffer.height=b.info.height;
      rig.draw(buffer.getContext('2d'),0,0,buffer.width,buffer.height,face);
      // Enlarge the head rather than asking users to inspect a tiny full-body face.
      const sw=buffer.width*.86,sh=buffer.height*.43,scale=Math.min(canvas.width/sw,canvas.height/sh),w=sw*scale,h=sh*scale;
      ctx.drawImage(buffer,buffer.width*.07,0,sw,sh,(canvas.width-w)/2,(canvas.height-h)/2,w,h);canvas.dataset.ready='true';canvas.dataset.selection=category+':'+key;
    }catch(error){if(serial===epoch)status((($) => $['panel-preview-failed']),true,{error:error.uiSelector||error.message});}
  }
  async function save(reset=false){
    if(busy)return;if(state.expressionLabelError){status(state.expressionLabelError,true);return;}
    if(reset&&!await api.workshopConfirm(tr(($) => $['panel-restore-the-default-name-for-this-item-only-other-names-are-retained'])))return;
    busy=true;$('form').inert=true;
    try{const result=await api.workshop('expression:rename',{kind:kind(),id:id(),name:reset?'':$('input').value});if(result.error)throw Error(result.error);
      state={...state,expressionLabels:result.expressionLabels};choices();select();status(reset?(($) => $['panel-default-name-restored-for-this-item']):(($) => $['panel-name-saved-and-updated-in-selectors-and-model-combination-descriptions']));
    }catch(error){status(error.message||(($) => $['panel-save-failed-the-entered-value-was-retained']),true);}
    finally{busy=false;$('form').inert=false;}
  }
  async function init(){
    [manifest,state]=await Promise.all([window.desket.characterResource('appearance').then(manifest=>window.DesketComposition.configureManifest(manifest)),api.get()]);
    entry.hidden=state.expressionEditorEnabled!==true;if(entry.hidden)return;
    rig=new C.Rig(manifest,file=>new Promise((resolve,reject)=>{const im=new Image();im.crossOrigin='anonymous';im.onload=()=>resolve(im);im.onerror=()=>reject(uiError(($)=>$['panel-image-could-not-be-read']));im.src=window.desket.characterAsset(file);}));
    choices();select();
    // Selection may also change when switching resource categories.
    for(const field of ['kind','pose','id']){$(field).dataset.previous=$(field).value;$(field).onchange=async()=>{const next=$(field).value;$(field).value=$(field).dataset.previous;if(!await discard())return;$(field).value=next;choices();select();for(const key of ['kind','pose','id'])$(key).dataset.previous=$(key).value;};}
    $('input').oninput=()=>{dirty=$('input').value!==savedName;status(dirty?(($) => $['panel-unsaved-name-changes']):(($) => $['panel-name-unchanged']));};
    $('form').onsubmit=e=>{e.preventDefault();void save();};$('reset').onclick=()=>void save(true);
    entry.ontoggle=()=>{if(entry.open)void preview();else epoch++;};
    api.onUpdate(next=>{const changed=JSON.stringify(state.expressionLabels)!==JSON.stringify(next.expressionLabels),privacy=JSON.stringify(state.appearanceEdits?.assetPrivacy)!==JSON.stringify(next.appearanceEdits?.assetPrivacy)||state.settings.adultMode!==next.settings.adultMode;state=next;entry.hidden=state.expressionEditorEnabled!==true;if(changed){choices();if(!dirty&&!busy)select();}if(privacy)void preview();});
    window.desketI18n?.on('languageChanged',()=>{original();if(statusText)status(statusText,statusError,statusValues);});
    window.__expressionEditorReady=true;
  }
  window.DesketExpressionEditor={activate(value){active=value;if(!value){epoch++;return;}if(!initializing)initializing=init().catch(error=>{status(error.message,true);initializing=null;});else if(rig)void preview();},hasUnsavedChanges:()=>dirty,isBusy:()=>busy};
})();

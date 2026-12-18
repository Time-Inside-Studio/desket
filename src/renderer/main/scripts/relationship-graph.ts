// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* oxlint-disable unicorn/no-useless-fallback-in-spread */
import { graphDirectoryView } from '../graph-directory';
import { graphDetailsView } from '../graph-details';
import { graphEditorView } from '../graph-editors';
import { publishOptions } from '../../shared/window-options';
import { graphText } from '../../shared/graph-text';
import { localizedGraphName, localizedGraphNotice, localizedGraphRole } from '../../shared/graph-display.mts';

export function createGraphController(root, {session,target}, vendor={}){
 const elements=new Map([...root.querySelectorAll('[id]')].map(element=>[element.id,element]));
 const $=id=>elements.get(id)||root.querySelector('#'+id);
 const api={read:window.platform.graph,write:input=>window.platform.graph('write',input)};
 function readPalette(){
  const style=getComputedStyle(root),value=name=>style.getPropertyValue(name).trim();
  return {
   canvas:value('--graph-canvas'),nodeFill:value('--graph-node-fill'),label:value('--graph-label'),
   dimLabel:value('--graph-label-dim'),secondaryLabel:value('--graph-label-secondary'),edgeLabel:value('--graph-edge-label'),
   installed:value('--graph-node-installed'),person:value('--graph-node-person'),background:value('--violet'),
   edges:Object.fromEntries(['family','work','story','social','local','other'].map(category=>[category,value('--graph-edge-'+category)])),
  };
 }
 let palette=readPalette();
 let graph=null,selected=null,detailEdgeId=null,detailBackground=null,flat=false,labels=false,closed=false,epoch=0,detailEpoch=0,renderEpoch=0,queue=Promise.resolve(),g2=null,g3=null,unavailable3d=false;
 const sprites=new Map(),textures=new Set(),viewports=new Map();
 const state={ready:false,view:'overview',disposed:false,renderers:{two:false,three:false},error:null};
 let draft=null,saving=false,choiceResolve=null,restoreCamera=null;
 let hoverEdge=null,hoverPointer=null,hoverFrame=0,pointerDown=null;
 let relationFilter='all';
 let positions={},savedView=null,spatialView=null,hiddenSelection=null,viewTimer=null,viewDirty=false,viewQueue=Promise.resolve(),layoutWorker=null,layoutResolve=null,layoutToken=0,restoringView=false;
 const avatarCache=new Map();
 function captureView(){
  if(!graph)return null;
  if(g2&&!three()){for(const n of graph.nodes){const p=g2.getElementPosition(n.id);if(p)positions[n.id]={point:[p[0],p[1]],fixed:positions[n.id]?.fixed||false};}viewports.set(graph.groupId,{zoom:g2.getZoom(),position:g2.getViewportByCanvas([0,0]).slice(0,2)});}
  if(g3&&three()){const c=g3.cameraPosition(),t=g3.controls().target;spatialView={camera:[c.x,c.y,c.z],target:[t.x,t.y,t.z],positions:{...(spatialView?.positions||{}),...Object.fromEntries(g3.graphData().nodes.map(n=>[n.id,[n.x,n.y,n.z]]))}};}
  return {groupId:graph.groupId,positions:structuredClone(positions),viewport:viewports.get(graph.groupId)||null,spatial:spatialView,selected:selected||hiddenSelection,flat,spoilers:$('spoilers').checked};
 }
 function viewChanged(){if(restoringView||closed||!graph)return;viewDirty=true;clearTimeout(viewTimer);viewTimer=setTimeout(()=>flushView().catch(error=>status(graphText(($) => $['graph-could-not-save-view'])+' '+error.message+graphText(($) => $['graph-select-save-view-to-retry']))),650);}
 async function flushView(){
  clearTimeout(viewTimer);if(!graph||closed)return;const value=captureView();if(!viewDirty&&savedView&&JSON.stringify(savedView)===JSON.stringify(value))return viewQueue;
  const input={session,action:'view-save',groupId:graph.groupId,value};viewDirty=false;
  const task=viewQueue.catch(()=>{}).then(async()=>{const result=await api.write(input);if(result?.error)throw Error(result.error);savedView=value;});viewQueue=task;
  try{await task;}catch(error){viewDirty=true;throw error;}
 }
 async function leave(){
  if(closed)return true;
  if(!await mayLeave())return false;
  try{if(graph)await queue.catch(()=>{});await flushView();return true;}
  catch(error){status(graphText(($) => $['graph-could-not-save-view'])+' '+error.message);return false;}
 }
 function cancelLayout(){layoutToken++;if(layoutWorker){layoutWorker.terminate();layoutWorker=null;}layoutResolve?.();layoutResolve=null;$('cancel-layout').hidden=true;}
 function arrange(reset=false){
  root.setAttribute('aria-busy','false');
  cancelLayout();const token=layoutToken;const locked=reset?[]:Object.keys(positions);if(reset)for(const n of graph?.nodes||[])if(!positions[n.id]?.fixed)delete positions[n.id];
  if(!graph?.nodes.length)return Promise.resolve();
  const missing=graph.nodes.some(n=>!positions[n.id]);if(!missing&&!reset)return Promise.resolve();
  $('cancel-layout').hidden=false;status(graphText(($) => $['graph-calculating-layout-you-can-cancel-or-switch-categories']));
  return new Promise(resolve=>{layoutResolve=resolve;const worker=new Worker('graph-layout-worker.js');layoutWorker=worker;
   const finish=result=>{if(token!==layoutToken)return;if(result)positions=result;worker.terminate();layoutWorker=null;layoutResolve=null;$('cancel-layout').hidden=true;resolve();};
   worker.onmessage=event=>finish(event.data.positions);worker.onerror=()=>finish(null);worker.postMessage({nodes:graph.nodes.map(n=>({id:n.id,name:n.name})),locked,edges:graph.edges.map(e=>({source:e.source,target:e.target})),positions,token});
  });
 }
 const kindNames={background:(($) => $['graph-identity-and-background']),trait:(($) => $['graph-personality-and-actions']),experience:(($) => $['graph-experiences-and-verified-facts']),world:(($) => $['graph-world-and-setting']),note:(($) => $['graph-personal-notes'])};
 const status=value=>{$('status').textContent=value;};
 const nodeById=id=>graph?.nodes.find(n=>n.id===id);
 const displayName=node=>node?localizedGraphName(node,window.desketI18n?.language||'zh-CN'):'';
 const graphNotice=value=>localizedGraphNotice(value,graphText);
 const nameData=node=>({name:node.name,localizedNames:node.localizedNames,userNameOverride:!!node.profileEdit?.fields?.name});
 const categories={family:(($) => $['graph-family']),work:(($) => $['graph-work']),story:(($) => $['graph-story']),social:(($) => $['graph-hometown-old-acquaintances']),local:(($) => $['graph-local-edits']),other:(($) => $['graph-other'])};
 const shownEdges=()=>graph?.edges.filter(e=>relationFilter==='all'||(e.categories||['other']).includes(relationFilter))||[];
 const edgeColor=e=>palette.edges[relationFilter==='all'?(e.categories||['other'])[0]:relationFilter]||palette.edges.other;
 const near=id=>new Set([id,...shownEdges().filter(e=>e.source===id||e.target===id).flatMap(e=>[e.source,e.target])]);
 const three=()=>!!selected&&!flat&&!unavailable3d;
 const color=n=>n.background?palette.background:n.installed?palette.installed:palette.person;
 async function read(command,input={}){const result=await api.read(command,{...input,session});if(result?.error)throw Error(result.error);if(closed)throw Error('视图已关闭');return result;}
 function graphLabel(text){const label=document.createElement('span');label.textContent=text;return label;}
 function avatar(node){
  if(node.avatar)return node.avatar;
  const initial=(displayName(node)||'?').codePointAt(0);
  if(!avatarCache.has(initial)){
   const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="80" height="80"><rect width="80" height="80" fill="#eef0e9"/><text x="40" y="52" fill="#263b42" text-anchor="middle" font-family="Microsoft YaHei,sans-serif" font-size="32">&#${initial};</text></svg>`;
   avatarCache.set(initial,URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'})));
  }
  return avatarCache.get(initial);
 }
 const draftDirty=()=>!!draft&&JSON.stringify(draft.patch)!==draft.initial;
 const draftInput=()=>draft?.type==='relation'?{session,action:'relation-save',groupId:draft.groupId,a:draft.a,b:draft.b,revision:draft.revision,patch:structuredClone(draft.patch)}:draft?{session,action:'save',groupId:draft.groupId,nodeId:draft.nodeId,anchor:draft.anchor,revision:draft.revision,patch:structuredClone(draft.patch)}:null;
 function changed(){if(draft){const relation=draft.type==='relation';$(relation?'relation-dirty':'editor-dirty').textContent=graphText(draftDirty()?(($) => $['graph-unsaved-changes']):(($) => $['graph-no-changes']));if(relation)for(const id of ['relation-a','relation-b'])$(id).disabled=draftDirty();}}
 function question(title,text,save=false){
  if(choiceResolve)return Promise.resolve('cancel');$('choice-title').textContent=title;$('choice-text').textContent=text;$('choice-save').hidden=!save;$('choice-discard').textContent=graphText(save?(($) => $['graph-discard-changes']):(($) => $['graph-confirm']));$('choice-cancel').textContent=graphText(save?(($) => $['graph-continue-editing']):(($) => $['graph-cancel']));$('draft-choice').showModal();
  return new Promise(resolve=>{choiceResolve=resolve;});
 }
 for(const [id,result]of [['choice-cancel','cancel'],['choice-discard','discard'],['choice-save','save']])$(id).addEventListener('click',()=>{$('draft-choice').close();const resolve=choiceResolve;choiceResolve=null;resolve?.(result);});
 $('draft-choice').addEventListener('cancel',event=>{event.preventDefault();$('choice-cancel').click();});
 function finishEditor(){draft=null;$('profile-editor').close();$('relation-editor').close();$('edit-profile')?.focus();}
 async function mayLeave(){if(saving)return false;if(!draft)return true;if(!draftDirty()){finishEditor();return true;}const answer=await question(graphText(($) => $['graph-unsaved-information']),graphText(($) => $['graph-save-to-continue-or-discard-these-changes-cancel-keeps-the-current-draft']),true);if(answer==='save')return saveDraft();if(answer==='discard'){finishEditor();return true;}return false;}
 let editorVersion=0,relationVersion=0;
 const editorField=(id,label,value,max,update,options={})=>({id,label,value,max,...options,change(next){update(next);changed();}});
 function conditionLines(item){return [item.conditionStatus,item.conditions?.length?graphText(($) => $['graph-story-conditions-source-conditions-do-not-mean-this-story-occurred'],{conditions:item.conditions.join('、')}):null].filter(Boolean);}
 function renderEditor(focus){
  const n=draft.node,patch=draft.patch;
  const fields=[
   editorField('name',(($) => $['graph-display-name']),patch.fields.name||n.original.name,100,value=>{if(value===n.original.name)delete patch.fields.name;else patch.fields.name=value;},{required:true}),
   editorField('aliases',(($) => $['graph-additional-aliases-one-per-line-original-names-remain-searchable']),(patch.fields.aliases||[]).join('\n'),3000,value=>{const aliases=[...new Set(value.split(/[\n,，、]+/).map(s=>s.trim()).filter(Boolean))];if(aliases.length)patch.fields.aliases=aliases;else delete patch.fields.aliases;},{multiline:true}),
   editorField('role',(($) => $['graph-identity-summary']),patch.fields.role||n.original.role,600,value=>{if(value===n.original.role)delete patch.fields.role;else patch.fields.role=value;},{multiline:true,required:true}),
  ];
  const additions=patch.additions.map(item=>({id:item.id,kind:item.kind,change(kind){item.kind=kind;changed();},fields:[
   editorField('title',(($) => $['graph-title']),item.title,160,value=>item.title=value),
   editorField('text',(($) => $['graph-information']),item.text,6000,value=>item.text=value,{multiline:true,required:true}),
  ],remove(){patch.additions=patch.additions.filter(row=>row.id!==item.id);renderEditor();changed();}}));
  const originals=n.original.details.map(item=>{
   const match=patch.changes.find(change=>change.key===item.editKey&&change.signature===item.editSignature);
   let hidden=!!match?.hidden,text=match?.text??item.text;
   function update(){
    patch.changes=patch.changes.filter(change=>change.key!==item.editKey||change.signature!==item.editSignature);
    if(hidden||text!==item.text)patch.changes.push({key:item.editKey,signature:item.editSignature,original:{title:item.title,text:item.text},...(text!==item.text?{text}:{}),...(hidden?{hidden:true}:{})});
    changed();
   }
   return {id:item.editKey,text:item.text,source:graphText(($) => $['graph-source'])+' '+(item.characterName||graphText(($) => $['graph-character-pack']))+' · '+(item.version||''),conditions:conditionLines(item),
     heading:(match?.hidden?graphText(($) => $['graph-hidden'])+' ':match?.text?graphText(($) => $['graph-edited'])+' ':'')+(item.characterName||graphText(($) => $['graph-character-pack']))+' · '+(item.title||(kindNames[item.kind]?graphText(kindNames[item.kind]):item.kind||''))+' · '+item.text.slice(0,34),
     hidden:{value:hidden,change(next){hidden=next;update();}},field:editorField('text',(($) => $['graph-local-revision']),text,6000,value=>{text=value;update();},{multiline:true}),
   };
  });
  const stale=patch.changes.filter(change=>!n.original.details.some(item=>item.editKey===change.key&&item.editSignature===change.signature)).length;
  graphEditorView.profile({version:editorVersion,fields,additions,originals,kinds:kindNames,stale,focus,add(){
   const id=crypto.randomUUID();patch.additions.push({id,kind:'note',title:'个人备注',text:''});renderEditor(id);changed();
  }});
 }
 function editProfile(){const n=nodeById(selected);if(!n||!graph.editable||draft)return;const p=n.profileEdit;draft={node:structuredClone(n),nodeId:n.id,groupId:graph.groupId,anchor:n.editAnchor,revision:graph.revision,patch:structuredClone({fields:p.fields,additions:p.additions,changes:p.changes})};draft.initial=JSON.stringify(draft.patch);$('editor-title').textContent=graphText(($) => $['graph-edit-information-for'],{name:displayName(n)});$('editor-error').hidden=true;$('editor-original').disabled=!n.userEdited;editorVersion++;renderEditor();changed();$('profile-editor').showModal();}
 async function saveDraft(){
  if(!draft||saving)return false;const relation=draft.type==='relation',saveId=relation?'relation-save':'editor-save',cancelId=relation?'relation-cancel':'editor-cancel',errorId=relation?'relation-error':'editor-error',pairIds=relation?[draft.a,draft.b]:null;saving=true;$(saveId).disabled=true;$(cancelId).disabled=true;
  try{const result=await api.write(draftInput());if(result?.error)throw Error(result.error);const groupId=draft.groupId;finishEditor();await load(groupId,true);if(relation){const e=graph?.edges.find(e=>pairIds.every(id=>[e.source,e.target].includes(id)));if(e)details(e);}status(graphText(relation?(($) => $['graph-relationship-and-attitudes-saved-for-the-relationship-graph-only']):(($) => $['graph-character-information-saved-for-the-relationship-graph-only'])));return true;}
  catch(error){$(errorId).hidden=false;$(errorId).textContent=graphText(($) => $['graph-the-draft-remains-on-this-page-copy-its-contents-before-canceling-and-refreshing-for-review'],{error:error.message});return false;}
  finally{saving=false;$(saveId).disabled=false;$(cancelId).disabled=false;}
 }
 async function resetProfile(nodeId,anchor){
  const answer=await question(graphText(($) => $['graph-restore-pack-data']),graphText(($) => $['graph-clear-all-local-edits-for-this-person-including-unapplied-old-revisions-original-pack-text-remains-intact']));if(answer==='cancel')return;
  try{const result=await api.write({session,action:'reset',groupId:graph.groupId,nodeId,anchor,revision:graph.revision});if(result?.error)throw Error(result.error);if(draft)finishEditor();$('profile-review').close();await load(graph.groupId,true);status(graphText(($) => $['graph-local-edits-cleared-original-pack-data-restored']));}
  catch(error){status(error.message);if(draft){$('editor-error').textContent=error.message;$('editor-error').hidden=false;}}
 }
 function reviewProfiles(){
  const rows=[...graph.profileReview,...(graph.relationReview||[])].map((row,index)=>{
   const relation=!!row.a;
   return {id:index,heading:relation?graphText(($) => $['graph-relationship-awaiting-review'])+' '+row.entry.label:row.entry.fields.name||row.nodeId,reason:row.reason,json:JSON.stringify(row.entry,null,2),
    button:relation?(($) => $['graph-clear-the-old-local-relationship-for-this-pair']):(($) => $['graph-clear-all-local-edits-for-this-person']),
    async remove(){
     if(!relation)return resetProfile(row.nodeId,row.entry.anchor);
     if(await question(graphText(($) => $['graph-clear-relationship-awaiting-review']),graphText(($) => $['graph-copy-anything-you-want-to-keep-first-confirming-clears-only-this-pair-s-old-local-relationship-and-leaves-original-material-intact']))==='cancel')return;
     try{const result=await api.write({session,action:'relation-discard-review',groupId:graph.groupId,a:row.a,b:row.b,anchors:row.entry.anchors,revision:graph.revision});if(result?.error)throw Error(result.error);$('profile-review').close();await load(graph.groupId,true);status(graphText(($) => $['graph-old-local-relationship-awaiting-review-cleared']));}catch(error){status(error.message);}
    },
   };
  });
  graphEditorView.review(rows);$('profile-review').showModal();
 }
 $('profile-form').addEventListener('submit',event=>{event.preventDefault();void saveDraft();});$('editor-cancel').addEventListener('click',()=>mayLeave());$('profile-editor').addEventListener('cancel',event=>{event.preventDefault();void mayLeave();});$('editor-original').addEventListener('click',()=>{if(!saving&&draft)void resetProfile(draft.nodeId,draft.anchor);});$('review-profiles').addEventListener('click',reviewProfiles);$('review-close').addEventListener('click',()=>$('profile-review').close());
 function relationSummary(edge,limit=0){
  const a=nodeById(edge.source),b=nodeById(edge.target);if(!a||!b)return null;
  const lines=[[a,b],[b,a]].map(([from,to])=>{const text=edge.attitudes?.[from.id]||graphText(($) => $['graph-not-provided']);return displayName(from)+' → '+displayName(to)+'：'+(limit&&text.length>limit?text.slice(0,limit)+'…':text);});
  return {title:displayName(a)+' ↔ '+displayName(b),label:edge.label,category:(edge.categories||['other']).map(c=>categories[c]?graphText(categories[c]):c).join(' · '),lines,note:edge.notes?graphText(($) => $['graph-note'])+' '+(limit?edge.notes.slice(0,limit):edge.notes):undefined,edited:edge.userEdited};
 }
 let hoveredRelation=null;
 function tooltip(edge,event){
  if(!edge){if(hoveredRelation){hoveredRelation=null;graphDirectoryView.tooltip(null);}return;}
  if(hoveredRelation!==edge){
   const summary=relationSummary(edge,160);if(!summary)return;
   hoveredRelation=edge;graphDirectoryView.tooltip(summary);
  }
  const box=$('relation-tooltip'),stage=$('stage').getBoundingClientRect(),p=event?.nativeEvent||event?.originalEvent||event;
  let x=p?.clientX,y=p?.clientY;if(!Number.isFinite(x)||!Number.isFinite(y)){x=stage.x+stage.width/2;y=stage.y+stage.height/2;}
  box.style.left=Math.max(8,Math.min(stage.width-box.offsetWidth-8,x-stage.x+14))+'px';
  box.style.top=Math.max(8,Math.min(stage.height-box.offsetHeight-8,y-stage.y+14))+'px';
 }
 // Pick in CSS pixels: canvas zoom and 3D tube meshes must not shrink the usable target.
 function segmentDistance(p,a,b){const dx=b[0]-a[0],dy=b[1]-a[1],length=dx*dx+dy*dy,t=length?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/length)):0;return Math.hypot(p[0]-a[0]-t*dx,p[1]-a[1]-t*dy);}
 function hoverGeometry(host,event){
  const rect=host.getBoundingClientRect(),point=[event.clientX-rect.x,event.clientY-rect.y];
  if(three()){
   if(!g3)return null;
   const camera=g3.camera(),ray=new vendor.THREE.Raycaster();ray.setFromCamera(new vendor.THREE.Vector2(point[0]/rect.width*2-1,1-point[1]/rect.height*2),camera);
   // Give the same visible node sprites priority over lines as the renderer does.
   if(ray.intersectObjects([...sprites.values()],false).length)return {point,paths:[]};
   const project=p=>{const v=new vendor.THREE.Vector3(p.x,p.y,p.z).project(camera);return v.z>=-1&&v.z<=1?[ (v.x+1)*rect.width/2,(1-v.y)*rect.height/2 ]:null;};
   const edgeIndex=new Map(graph.edges.map(e=>[e.id,e]));
   const paths=g3.graphData().links.filter(e=>!e.background).map(link=>{
    const points=(link.__curve?link.__curve.getPoints(32):[link.source,link.target]).map(project);
    return {edge:edgeIndex.get(link.id),points};
   }).filter(path=>path.edge);
   return {point,paths};
  }
  if(!g2)return null;const zoom=g2.getZoom(),points=new Map(graph.nodes.map(n=>[n.id,g2.getViewportByCanvas(g2.getElementPosition(n.id))]));
  for(const n of graph.nodes){const q=points.get(n.id),radius=(n.id===selected?31:27)*zoom;if(Math.hypot(point[0]-q[0],point[1]-q[1])<=radius+3)return {point,paths:[]};}
  return {point,paths:shownEdges().map(edge=>({edge,points:[points.get(edge.source),points.get(edge.target)]}))};
 }
 function clearHover(){if(closed)return;hoverEdge=null;hoverPointer=null;cancelAnimationFrame(hoverFrame);hoverFrame=0;tooltip(null);graphDirectoryView.highlight(null);for(const id of ['graph2d','graph3d'])$(id).style.cursor='';}
 function pickRelation(host,event){
  const geometry=hoverGeometry(host,event);if(!geometry)return null;let best=null;
  for(const path of geometry.paths){let distance=Infinity;for(let i=1;i<path.points.length;i++){const a=path.points[i-1],b=path.points[i];if(a&&b)distance=Math.min(distance,segmentDistance(geometry.point,a,b));}
   if(distance<=11&&(!best||distance<best.distance-0.5||Math.abs(distance-best.distance)<=0.5&&path.edge.id<best.edge.id))best={...path,distance};
  }
  return best;
 }
 function showHover(host,event){
  if(!state.ready||closed||draft||event.buttons){clearHover();return;}
  const hit=pickRelation(host,event);hoverEdge=hit?.edge||null;tooltip(hoverEdge,event);host.style.cursor=hit?'pointer':'';
  if(!hit){graphDirectoryView.highlight(null);return;}
  const rect=host.getBoundingClientRect();
  const points=hit.points.map(p=>p&&[...p]);if(points.every(Boolean)){const trim=three()?22:(27*g2.getZoom()+2);for(const reverse of [false,true]){if(reverse)points.reverse();let remaining=trim;while(points.length>2&&remaining>=Math.hypot(points[1][0]-points[0][0],points[1][1]-points[0][1])){remaining-=Math.hypot(points[1][0]-points[0][0],points[1][1]-points[0][1]);points.shift();}const a=points[0],b=points[1],length=Math.hypot(b[0]-a[0],b[1]-a[1]);if(length){const t=Math.min(.45,remaining/length);points[0]=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];}if(reverse)points.reverse();}}
  // The overlay never handles input; it simply makes the selected relationship unmistakable.
  let start=true,path='';for(const p of points){if(!p){start=true;continue;}path+=(start?'M':'L')+p[0]+','+p[1];start=false;}
  graphDirectoryView.highlight({width:rect.width,height:rect.height,path,stroke:edgeColor(hit.edge)});
 }
 function scheduleHover(host,event){hoverPointer={host,clientX:event.clientX,clientY:event.clientY,buttons:event.buttons};if(hoverFrame)return;hoverFrame=requestAnimationFrame(()=>{hoverFrame=0;if(hoverPointer)showHover(hoverPointer.host,hoverPointer);});}
 for(const id of ['graph2d','graph3d']){
  const host=$(id);host.addEventListener('pointermove',event=>{if(pointerDown&&Math.hypot(event.clientX-pointerDown.x,event.clientY-pointerDown.y)>5)pointerDown.moved=true;scheduleHover(host,event);});
  host.addEventListener('pointerleave',clearHover);host.addEventListener('pointercancel',()=>{pointerDown=null;clearHover();});
  host.addEventListener('pointerdown',event=>{pointerDown={x:event.clientX,y:event.clientY};clearHover();});
  host.addEventListener('wheel',clearHover,{passive:true});
  host.addEventListener('click',event=>{const down=pointerDown;pointerDown=null;if(event.button!==0||!down||down.moved||Math.hypot(event.clientX-down.x,event.clientY-down.y)>5||!state.ready||draft)return;const hit=pickRelation(host,event);if(hit){event.stopImmediatePropagation();details(hit.edge);showHover(host,event);}},true);
 }
 window.addEventListener('blur',clearHover);
 function configureRelation(){
  if(!draft||draft.type!=='relation')return;const ids=[$('relation-a').value,$('relation-b').value].sort();draft.a=ids[0];draft.b=ids[1];const edge=graph.edges.find(e=>ids.every(id=>[e.source,e.target].includes(id)));
  const hidden=edge?.hiddenLocal;const old=edge?.relationEdit;draft.patch={label:old?.label||edge?.label||'',attitudes:old?[...old.attitudes]:ids.map(id=>edge?.attitudes?.[id]||''),notes:old?.notes||'',spoiler:old?.spoiler||false};draft.initial=JSON.stringify(draft.patch);draft.existing=!!old;
  $('relation-error').hidden=!hidden;$('relation-error').textContent=hidden?graphText(($) => $['graph-this-relationship-contains-hidden-local-edits-enable-spoilers-to-edit-it']):'';
  const fields=[editorField('label',(($) => $['graph-relationship-name-summary']),draft.patch.label,120,value=>draft.patch.label=value,{required:true}),
   ...ids.map((id,index)=>editorField('attitude-'+index,nodeById(id).name+' → '+nodeById(ids[1-index]).name+' 的态度',draft.patch.attitudes[index],6000,value=>draft.patch.attitudes[index]=value,{multiline:true,direction:id,labelKey:(($) => $['graph-attitude']),labelNames:{from:nameData(nodeById(id)),to:nameData(nodeById(ids[1-index]))}})),
   editorField('notes',(($) => $['graph-notes']),draft.patch.notes,6000,value=>draft.patch.notes=value,{multiline:true}),
  ];
  graphEditorView.relation({version:++relationVersion,fields,spoiler:{value:draft.patch.spoiler,disabled:!$('spoilers').checked,change(checked){draft.patch.spoiler=checked;changed();}}});
  $('relation-original').disabled=!draft.existing;$('relation-save').disabled=hidden||ids[0]===ids[1];changed();
 }
 async function editRelation(a,b){
  if(!graph?.relationEditable||!await mayLeave())return;const ns=graph.nodes;if(ns.length<2)return;
  draft={type:'relation',groupId:graph.groupId,revision:graph.revision,patch:{}};
  for(const id of ['relation-a','relation-b']){publishOptions(id,ns.map(n=>({value:n.id,label:displayName(n)})));$(id).disabled=false;}
  $('relation-a').value=a||selected||ns[0].id;$('relation-b').value=b||ns.find(n=>n.id!==$('relation-a').value).id;
  configureRelation();$('relation-editor').showModal();
 }
 $('edit-relation').addEventListener('click',()=>editRelation());
 for(const id of ['relation-a','relation-b'])$(id).addEventListener('change',configureRelation);
 $('relation-form').addEventListener('submit',event=>{event.preventDefault();void saveDraft();});$('relation-cancel').addEventListener('click',()=>mayLeave());$('relation-editor').addEventListener('cancel',event=>{event.preventDefault();void mayLeave();});
 $('relation-original').addEventListener('click',async()=>{if(saving||!draft?.existing)return;if(await question(graphText(($) => $['graph-restore-original-relationship']),graphText(($) => $['graph-clear-this-pair-s-local-relationship-and-attitudes-locally-added-edges-are-removed-when-there-is-no-original-relationship']))==='cancel')return;try{const result=await api.write({...draftInput(),action:'relation-reset'});if(result?.error)throw Error(result.error);const groupId=draft.groupId;finishEditor();await load(groupId,true);status(graphText(($) => $['graph-local-relationship-edits-cleared-original-material-preserved']));}catch(error){$('relation-error').hidden=false;$('relation-error').textContent=error.message;}});
 const textLine=(text,className)=>({text,className});
 function claim(item,options={},index=0){
  const sources=(item.sources||[]).flatMap(id=>{const source=graph.sources[id];return source?[{id,label:source.characterName+' · '+source.version+' · '+source.title,show:()=>showSource(id)}]:[];});
  const context=[options.source&&textLine(options.source,'source'),options.local&&textLine(graphText(($) => $['graph-user-edit-local-information']),'local-label'),options.uncertain&&textLine(graphText(($) => $['graph-this-information-retains-uncertain-wording']),'condition'),...conditionLines(item).map(text=>textLine(text,'condition'))].filter(Boolean);
  return {id:item.id||index,title:options.title,text:item.text,context,sources,original:item.original&&claim(item.original)};
 }
 async function showSource(id){
  const revision=++detailEpoch,groupId=graph.groupId,graphRevision=graph.revision;
  $('evidence').hidden=false;graphDetailsView.evidence(null);
  try{const result=await read('evidence',{id,groupId,revision:graphRevision});if(revision!==detailEpoch||closed||graph?.revision!==graphRevision)return;graphDetailsView.evidence(result);}
  catch(error){if(revision===detailEpoch&&!closed)graphDetailsView.evidence({error:error.message});}
 }
 function details(edge){
  if(closed)return;
  detailEdgeId=edge?.id||null;detailBackground=null;
  detailEpoch++;$('evidence').hidden=true;
  if(edge){
   const summary=relationSummary(edge);if(!summary)return;
   const sections=(edge.claims||[edge]).map((entry,index)=>({heading:entry.label,claims:[claim(entry,{source:displayName(nodeById(entry.source))+' → '+displayName(nodeById(entry.target))+' · '+graphText(($) => $['graph-source'])+' '+(entry.characterName||graphText(($) => $['graph-character-pack']))+' '+(entry.version||''),uncertain:entry.uncertain},index)]}));
   const people=[edge.source,edge.target].map(id=>({id,name:displayName(nodeById(id)),show:()=>select(id)}));
   graphDetailsView.detail({type:'relation',summary,hidden:edge.hiddenLocal,edit:graph.relationEditable?()=>editRelation(edge.source,edge.target):undefined,sections,people});return;
  }
  const node=nodeById(selected);
  if(!node){graphDetailsView.detail({type:'empty',coverage:graphNotice(graph?.coverage)});return;}
  const lines=[];
  if(node.userEdited)lines.push(textLine(graphText(($) => $['graph-includes-local-edits-for-the-relationship-graph-only']),'local-label'));
  const associationNames={declared:(($) => $['graph-declared-in-pack']),reviewed:(($) => $['graph-reviewed-mapping']),manual:(($) => $['graph-manually-linked']),pending:(($) => $['graph-link-awaiting-confirmation']),stale:(($) => $['graph-link-no-longer-valid']),installed:(($) => $['graph-character-pack-identity']),canon:(($) => $['graph-original-material'])};
  if(node.aliases?.length>1)lines.push(textLine(graphText(($) => $['graph-names-in-the-source'])+' '+node.aliases.join('、'),'source'));
  const associations=[...new Set([node.associationStatus,...(node.associations||[]).map(association=>association.status)].filter(Boolean))];
  lines.push(textLine(graphText(($) => $['graph-identity-links'])+' '+associations.map(value=>associationNames[value]?graphText(associationNames[value]):value).join('、'),'source'));
  if(node.entityId==='example-work.player')lines.push(textLine(graphText(($) => $['graph-the-player-is-the-current-desktop-companion-user-the-following-relationships-are-shown-separately-according-to-each-character-s-settings-original-story-information-does-not-imply-that-you-experienced-it-or-change-current-relationship-progress']),'condition'));
  if(node.entityId==='example-work.protagonist')lines.push(textLine(graphText(($) => $['graph-this-is-the-protagonist-from-the-original-story-family-work-and-story-relationships-belong-to-the-original-work-and-are-separate-from-the-current-desktop-companion-user']),'condition'));
  const adjacent=edge=>edge.source===node.id||edge.target===node.id,shown=shownEdges().filter(adjacent),total=graph.edges.filter(adjacent).length;
  if(total===0)lines.push(textLine(graphText(node.hiddenRelationCount?(($) => $['graph-some-relationship-information-for-this-person-is-hidden-by-spoiler-settings']):(($) => $['graph-this-person-s-relationships-have-not-been-organized-this-does-not-imply-there-are-none-in-the-original-work'])),'relationship-notice'));
  else if(shown.length<total)lines.push(textLine(graphText(($) => $['graph-the-current-filter-hides-relationships-choose-all-relationships-to-view-them'],{count:total-shown.length}),'relationship-notice'));
  if(!node.details.length)lines.push(textLine(graphText(graph.canon&&!graph.canon.spoilers?(($) => $['graph-background-and-original-quotations-are-hidden-by-spoiler-settings']):(($) => $['graph-background-information-has-not-been-organized-verified-relationships-are-listed-below'])),'source'));
  const sections=['background','trait','experience','world','note'].map(kind=>({heading:kindNames[kind],localizedHeading:true,claims:node.details.filter(item=>item.kind===kind).map((item,index)=>claim(item,{title:kind==='world'||item.userEdited?item.title:undefined,local:item.userEdited,source:!item.userEdited&&item.characterName?graphText(($) => $['graph-source'])+' '+item.characterName+' · '+item.version:undefined},index))})).filter(section=>section.claims.length);
  const related=shown.map(edge=>{const target=nodeById(edge.source===node.id?edge.target:edge.source);return {id:target.id,name:target.name,localizedNames:target.localizedNames,userNameOverride:!!target.profileEdit?.fields?.name,label:edge.label,edge:edge.id,choose:()=>select(target.id),details:()=>details(edge)};});
  const canon=node.canonCount&&graph.canon?.spoilers?{count:node.canonCount,enabled:$('spoilers').checked,error:status,async fetch(offset){
    const generation=detailEpoch;
    const page=await read('canon-page',{groupId:graph.groupId,revision:graph.revision,entityId:node.entityId,offset});
    return generation===detailEpoch&&selected===node.id?page:null;
  }}:undefined;
  const original=node.userEdited?{heading:node.original.name+' · '+node.original.role,claims:node.original.details.map((item,index)=>claim(item,{},index))}:undefined;
  graphDetailsView.detail({type:'person',id:node.id,name:node.name,localizedNames:node.localizedNames,userNameOverride:!!node.profileEdit?.fields?.name,avatar:avatar(node),role:node.roleUiKey?localizedGraphRole(node.roleUiKey,graphText):node.role,label:node.installed?'已安装角色 · '+node.version:'资料人物 · 无需安装为桌宠',labelKey:node.installed?(($) => $['graph-installed-character']):(($) => $['graph-archived-person-installation-as-a-companion-is-not-required']),labelValues:{version:node.version||''},edit:graph.editable?editProfile:undefined,lines,sections,original,related,canon});
 }
 function backgroundDetails(item){detailEdgeId=null;detailBackground=item;detailEpoch++;$('evidence').hidden=true;graphDetailsView.detail({type:'background',title:item.title,claim:claim(item)});}
 function list(){
  const q=$('search').value.trim().toLocaleLowerCase(),nodes=(graph?.nodes||[]).filter(n=>(displayName(n)+' '+n.name+' '+n.role+' '+(n.aliases||[]).join(' ')).toLocaleLowerCase().includes(q));$('list-count').textContent=nodes.length;
  graphDirectoryView.directory({people:nodes.map(n=>({id:n.id,name:displayName(n),image:avatar(n)})),selected,choose:select,empty:nodes.length?undefined:graph?.nodes.length?(($) => $['graph-no-matching-people']):(($) => $['graph-no-people-in-this-category'])});
 }
 function data2(){
  const relatives=selected?near(selected):null,count=graph.nodes.length,radius=count>30?320:200;
  return {nodes:graph.nodes.map((n,i)=>{const active=!relatives||relatives.has(n.id),a=i*Math.PI*2/Math.max(count,1)-Math.PI/2,p=positions[n.id]?.point||[Math.cos(a)*radius,Math.sin(a)*radius*.8];return {id:n.id,style:{x:p[0],y:p[1],size:n.id===selected?62:54,fill:palette.nodeFill,stroke:color(n),lineWidth:n.id===selected?3:1,opacity:active?1:.18,iconSrc:avatar(n),iconWidth:45,iconHeight:45,labelText:count>100&&!active?'':displayName(n),labelFontSize:count>10&&count<=40?28:17,labelPlacement:'bottom',labelOffsetY:7,labelFill:active?palette.label:palette.dimLabel}};}),edges:shownEdges().map(e=>{const visible=!relatives||(relatives.has(e.source)&&relatives.has(e.target));return {id:e.id,source:e.source,target:e.target,style:{stroke:edgeColor(e),lineWidth:1.8,increasedLineWidthForHitTesting:0,lineDash:e.uncertain?[4,4]:undefined,opacity:visible?.85:.15,labelText:labels&&(count<=60||selected&&visible)?(e.label.length>18?e.label.slice(0,18)+'…':e.label):'',labelFontSize:12,labelFill:palette.edgeLabel,labelBackground:true,labelBackgroundFill:palette.canvas,labelBackgroundOpacity:.95,labelAutoRotate:true}};})};
 }
 async function draw2(fit,preserveViewport=false){
  const host=$('graph2d');if(!vendor.Graph)throw Error(graphText(($) => $['graph-the-2d-graph-could-not-load-use-the-directory-on-the-left-to-read-profiles']));
  if(!g2){g2=new vendor.Graph({container:host,width:host.clientWidth,height:host.clientHeight,animation:false,padding:[70,65,85,65],data:data2(),node:{type:'circle'},edge:{type:'line'},behaviors:['drag-canvas','zoom-canvas','drag-element']});g2.on('node:click',event=>select(event.target.id));await g2.render();const saved=viewports.get(graph.groupId);if(!fit&&saved){await g2.zoomTo(saved.zoom,false);const origin=g2.getViewportByCanvas([0,0]);await g2.translateBy(saved.position.map((v,i)=>v-origin[i]),false);}else await g2.fitView();}
  else{g2.setSize(host.clientWidth,host.clientHeight);g2.setData(data2());await g2.render();const saved=viewports.get(graph.groupId);if(fit)await g2.fitView();else if(saved&&(preserveViewport||!selected)){await g2.zoomTo(saved.zoom,false);const origin=g2.getViewportByCanvas([0,0]);await g2.translateBy(saved.position.map((v,i)=>v-origin[i]),false);}}
  if(!g2.__viewHooks){g2.__viewHooks=true;g2.on('node:dragend',event=>{const id=event.target.id,p=g2.getElementPosition(id);positions[id]={point:[p[0],p[1]],fixed:true};viewChanged();});g2.on('aftertransform',()=>{clearHover();viewChanged();});}
  state.renderers.two=true;
 }
 function sprite(n){
  const {THREE}=vendor,c=document.createElement('canvas');c.width=400;c.height=230;const x=c.getContext('2d'),name=displayName(n);x.textAlign='center';x.fillStyle=palette.nodeFill;x.beginPath();x.arc(200,70,40,0,Math.PI*2);x.fill();x.strokeStyle=color(n);x.lineWidth=3;x.stroke();x.fillStyle=color(n);x.font='30px Microsoft YaHei';x.fillText(name[0],200,81);x.fillStyle=palette.label;x.font=(n.background?'24':'32')+'px Microsoft YaHei';const title=name.length>13?name.slice(0,12)+'…':name;x.fillText(title,200,145);x.fillStyle=palette.secondaryLabel;x.font='20px Microsoft YaHei';x.fillText(graphText(n.background?(($) => $['graph-background-information']):n.installed?(($) => $['graph-role-installed']):(($) => $['graph-archived-person'])),200,180);
  const texture=new THREE.CanvasTexture(c);texture.colorSpace=THREE.SRGBColorSpace;const material=new THREE.SpriteMaterial({map:texture,transparent:true,depthTest:false,sizeAttenuation:false});const value=new THREE.Sprite(material);value.scale.set(.28,.161,1);sprites.set(n.id,value);textures.add(texture);texture.addEventListener('dispose',()=>textures.delete(texture));material.addEventListener('dispose',()=>{if(sprites.get(n.id)===value)sprites.delete(n.id);});
  if(n.avatar){const image=new Image();image.onload=()=>{if(closed||sprites.get(n.id)!==value)return;x.save();x.beginPath();x.arc(200,70,38,0,Math.PI*2);x.clip();x.drawImage(image,162,32,76,76);x.restore();texture.needsUpdate=true;};image.src=n.avatar;}
  return value;
 }
 function data3(){
  const ids=near(selected),people=graph.nodes.filter(n=>ids.has(n.id)),center=nodeById(selected);
  const ns=people.map(n=>({...n,x:0,y:0,z:0,fx:0,fy:0,fz:0}));
  const extras=['background','experience','world','trait','note'].map(kind=>center.details.find(d=>d.kind===kind)).filter(Boolean);
  for(const d of extras)ns.push({id:'background:'+d.id,name:d.kind==='world'?d.title:d.text.slice(0,14)+(d.text.length>14?'…':''),detail:d,background:true,x:0,y:0,z:0,fx:0,fy:0,fz:0});
  const surrounding=ns.filter(n=>n.id!==selected);surrounding.forEach((n,i)=>{const angle=-Math.PI/2+i*Math.PI*2/surrounding.length;n.x=n.fx=Math.cos(angle)*245;n.y=n.fy=Math.sin(angle)*190;n.z=n.fz=(i%3-1)*45;});
  for(const n of ns){const p=spatialView?.positions[n.id];if(p)[n.x,n.y,n.z,n.fx,n.fy,n.fz]=[...p,...p];}
  return {nodes:ns,links:[...shownEdges().filter(e=>ids.has(e.source)&&ids.has(e.target)).map(e=>({...e})),...extras.map(d=>({id:'background-edge:'+d.id,source:selected,target:'background:'+d.id,label:d.title,background:true}))]};
 }
 function focus(){const n=g3.graphData().nodes.find(n=>n.id===selected);if(n)g3.cameraPosition({x:25,y:15,z:680},n,matchMedia('(prefers-reduced-motion: reduce)').matches?0:500);}
 function draw3(){
  if(unavailable3d)throw Error(graphText(($) => $['graph-3d-unavailable']));const host=$('graph3d');
  if(!g3){
   const canvas=document.createElement('canvas');if(!canvas.getContext('webgl2'))throw Error(graphText(($) => $['graph-the-graphics-environment-does-not-support-3d-switched-to-2d-view']));
   if(!vendor.ForceGraph3D||!vendor.THREE)throw Error(graphText(($) => $['graph-the-3d-component-could-not-load-switched-to-2d-view']));
   g3=vendor.ForceGraph3D({controlType:'orbit',rendererConfig:{antialias:true}})(host).showNavInfo(false).enableNodeDrag(false).nodeId('id').nodeLabel(n=>graphLabel(displayName(n))).nodeThreeObject(sprite).nodeThreeObjectExtend(false).cooldownTicks(0).linkLabel(e=>e.background?graphLabel(e.label):'').linkColor(e=>e.background?palette.background:edgeColor(e)).linkOpacity(.82).linkWidth(1.4).linkHoverPrecision(4).linkCurvature(e=>e.background||e.source.id===selected||e.target.id===selected?0:.18)
    .onNodeClick(n=>{if(n.background){backgroundDetails(n.detail);return;}select(n.id);})
    ;
   g3.controls().enableDamping=false;g3.controls().addEventListener('change',clearHover);g3.controls().addEventListener('end',viewChanged);g3.renderer().domElement.addEventListener('webglcontextlost',event=>{event.preventDefault();release3();unavailable3d=true;flat=true;status(graphText(($) => $['graph-the-3d-context-was-lost-returned-to-2d-view']));render(false);});
  }
  g3.backgroundColor(palette.canvas).width(host.clientWidth).height(host.clientHeight).graphData(data3());g3.resumeAnimation();if(restoreCamera){g3.cameraPosition(restoreCamera,spatialView?{x:spatialView.target[0],y:spatialView.target[1],z:spatialView.target[2]}:{x:0,y:0,z:0},0);restoreCamera=null;}else focus();state.renderers.three=true;
 }
 function refreshGraphCaptions(){
  if(closed||!graph)return;
  $('coverage').textContent=graphNotice(graph.coverage)+' '+graphText(($) => $['graph-person-edits-and-views-are-stored-in-platform-data-and-are-excluded-from-single-character-backups']);
  const spatial=three(),data=spatial&&g3?g3.graphData():{nodes:graph.nodes,links:shownEdges()};
  $('flat').textContent=graphText(flat?(($) => $['graph-try-3d-view']):(($) => $['graph-2d-view']));
  $('view-title').textContent=graphText(($) => $['graph-message'],{name:selected?(displayName(nodeById(selected))||selected):graph.groupName,view:graphText(selected?(spatial?(($) => $['graph-3d-relationships']):(($) => $['graph-2d-relationships'])):(($) => $['graph-people-overview']))});
  $('hint').textContent=graphText(spatial?(($) => $['graph-drag-to-rotate-hover-over-a-line-to-preview-select-a-line-for-details']):(($) => $['graph-drag-to-move-hover-over-a-line-to-preview-select-a-line-for-details']));
  const counts={nodes:data.nodes.length,links:data.links.length,category:categories[relationFilter]?graphText(categories[relationFilter]):relationFilter};
  $('map-count').textContent=graphText(relationFilter==='all'?(($) => $['graph-nodes-edges']):(($) => $['graph-nodes-edges-filter']),counts);
  $('review-profiles').textContent=graphText(($) => $['graph-edits-awaiting-review'],{count:graph.profileReview.length+(graph.relationReview?.length||0)});
  if(draft?.type!=='relation'&&draft?.node)$('editor-title').textContent=graphText(($) => $['graph-edit-information-for'],{name:displayName(draft.node)});
  if(draft)changed();
 }
 function render(fit=false,appearanceChanged=false){const revision=++renderEpoch;state.ready=false;queue=queue.catch(()=>{}).then(async()=>{
  if(closed||revision!==renderEpoch||!graph)return;state.error=null;clearHover();$('engine-error').hidden=true;
  palette=readPalette();
  if(appearanceChanged){
   captureView();
   if(g3&&three())restoreCamera=g3.cameraPosition();
  }
  const spatial=three();$('graph2d').hidden=spatial;$('graph3d').hidden=!spatial;if(!spatial&&g3)g3.pauseAnimation();$('back').hidden=!selected;$('flat').hidden=!selected;
  $('view-kind').textContent=spatial?'SPATIAL RELATION NETWORK':'CLASSIFICATION OVERVIEW';$('edge-labels').disabled=spatial;refreshGraphCaptions();
  try{if(spatial)draw3();else await draw2(fit,appearanceChanged);if(closed||revision!==renderEpoch)return;state.view=spatial?'focused-3d':selected?'focused-2d':'overview';state.ready=true;refreshGraphCaptions();status(graph.warnings.length?graph.warnings.map(graphNotice).join('；'):graphNotice(graph.coverage));}
  catch(error){if(closed||revision!==renderEpoch)return;state.error=error.message;if(spatial){unavailable3d=true;flat=true;release3();$('graph3d').hidden=true;$('graph2d').hidden=false;try{await draw2(false);state.ready=true;state.view='focused-2d';}catch{}if(closed||revision!==renderEpoch)return;status(error.message);}else status(error.message);$('engine-error').hidden=false;$('engine-error').textContent=graphText(($) => $['graph-the-character-list-and-text-details-remain-available'],{error:error.message});}
  list();
 });return queue;}
 async function select(id){if(closed||!nodeById(id)||!await mayLeave())return;captureView();selected=id;hiddenSelection=null;spatialView=null;details();await render();viewChanged();}
 function release3(clear=true){if(clear)clearHover();if(g3){const old=g3;g3=null;old._destructor();}[...textures].forEach(t=>t.dispose());textures.clear();sprites.forEach(s=>s.material.dispose());sprites.clear();state.renderers.three=false;}
 function releaseGraphics(clear=true){release3(clear);if(g2){g2.destroy();g2=null;}state.renderers={two:false,three:false};}
 async function load(groupId,preserve=false,checkOnly=false){
  const priorGraph=graph,requestedGroup=$('group').value,requestedSpoilers=$('spoilers').checked;
  if(!checkOnly)state.ready=false;cancelLayout();if(graph)try{await flushView();}catch(error){if(graph===priorGraph){if($('group').value===requestedGroup)$('group').value=graph.groupId;if($('spoilers').checked===requestedSpoilers&&typeof graph.canon?.spoilers==='boolean')$('spoilers').checked=graph.canon.spoilers;}state.ready=true;status(graphText(($) => $['graph-could-not-save-view'])+' '+error.message);return;}
  const generation=++epoch,previous=preserve&&graph?.groupId===groupId?{selected,flat,unavailable3d,camera:g3&&three()?g3.cameraPosition():null}:null;
  if(!checkOnly){detailEpoch++;state.ready=false;state.error=null;$('evidence').hidden=true;root.setAttribute('aria-busy','true');status('');}
  if(previous&&!selected&&g2)viewports.set(groupId,{zoom:g2.getZoom(),position:g2.getViewportByCanvas([0,0]).slice(0,2)});
  try{const result=await read('group',{groupId,spoilers:$('spoilers').checked});if(closed||generation!==epoch)return;if(checkOnly&&graph?.revision===result.revision)return;++renderEpoch;detailEpoch++;await queue.catch(()=>{});if(closed||generation!==epoch)return;releaseGraphics();graph=result;
   savedView=await read('view',{groupId});if(closed||generation!==epoch)return;
   positions=structuredClone(savedView?.positions||{});const valid=new Set(graph.nodes.map(n=>n.id));if($('spoilers').checked)for(const id of Object.keys(positions))if(!valid.has(id)&&!['entity:example-work:example-work.shishido','entity:example-work:example-work.speaker-31e267066ca9'].includes(id))delete positions[id];
   if(savedView?.viewport)viewports.set(groupId,savedView.viewport);spatialView=savedView?.spatial||null;selected=previous&&nodeById(previous.selected)?previous.selected:nodeById(savedView?.selected)?savedView.selected:null;hiddenSelection=!selected&&savedView?.selected&&!$('spoilers').checked?savedView.selected:null;flat=previous?.flat??savedView?.flat??false;unavailable3d=previous?.unavailable3d||false;restoreCamera=selected?(previous?.camera|| (spatialView?{x:spatialView.camera[0],y:spatialView.camera[1],z:spatialView.camera[2]}:null)):null;
   $('coverage').textContent=graphNotice(graph.coverage)+' '+graphText(($) => $['graph-person-edits-and-views-are-stored-in-platform-data-and-are-excluded-from-single-character-backups']);const reviews=graph.profileReview.length+(graph.relationReview?.length||0);$('review-profiles').hidden=!reviews;refreshGraphCaptions();$('edit-relation').disabled=!graph.relationEditable;list();details();await arrange();if(generation!==epoch||closed)return;restoringView=true;try{await render(!previous&&!savedView?.viewport);}finally{restoringView=false;}viewChanged();}
  catch(error){if(generation===epoch&&!closed){++renderEpoch;await queue.catch(()=>{});if(closed||generation!==epoch)return;releaseGraphics();graph=null;graphDirectoryView.directory({people:[]});$('list-count').textContent='0';graphDetailsView.detail({type:'error',message:error.message});state.error=error.message;status(error.message);}}
  finally{if(generation===epoch&&!closed&&!checkOnly)root.setAttribute('aria-busy','false');}
 }
 let refreshing=false;
 async function initialize(checkOnly=false,destination){
  if(refreshing||draft&&checkOnly)return;if(!checkOnly&&!await mayLeave())return;refreshing=true;
  try{const result=await read('initialize');if(closed)return;const choice=$('group').value;publishOptions('group',result.groups.map(g=>({value:g.id,label:g.name})));if(result.groups.some(g=>g.id===choice))$('group').value=choice;if(destination?.groupId&&result.groups.some(g=>g.id===destination.groupId))$('group').value=destination.groupId;if(result.groups.length)await load($('group').value,true,checkOnly);else status(graphText(($) => $['graph-no-work-categories-yet']));if(destination?.nodeId&&graph?.nodes.some(n=>n.id===destination.nodeId)&&selected!==destination.nodeId)await select(destination.nodeId);}
  catch(error){if(!closed){state.error=error.message;status(error.message);}}
  finally{refreshing=false;if(!closed&&!checkOnly)root.setAttribute('aria-busy','false');}
 }
 $('group').addEventListener('change',async()=>{const next=$('group').value;if(await mayLeave())void load(next);else if(graph)$('group').value=graph.groupId;});$('search').addEventListener('input',list);$('reload').addEventListener('click',()=>initialize(false));
 const refocus=()=>{if(session&&graph&&state.ready&&!closed&&!saving)void initialize(true);};window.addEventListener('focus',refocus);
 $('back').addEventListener('click',async()=>{if(!await mayLeave())return;captureView();selected=null;hiddenSelection=null;flat=false;details();await render(false);viewChanged();});$('flat').addEventListener('click',async()=>{captureView();flat=!flat;if(!flat)unavailable3d=false;await render();viewChanged();});
 $('spoilers').addEventListener('change',async()=>{if(!await mayLeave()){$('spoilers').checked=!$('spoilers').checked;return;}if(graph)await load(graph.groupId,true);});
 $('save-view').addEventListener('click',()=>{viewDirty=true;flushView().then(()=>status(graphText(($) => $['graph-view-saved']))).catch(error=>status(graphText(($) => $['graph-save-failed'])+' '+error.message));});
 $('cancel-layout').addEventListener('click',cancelLayout);
 $('relayout').addEventListener('click',async()=>{if(!graph)return;await arrange(true);await render(true);viewChanged();});
 $('reset-view').addEventListener('click',async()=>{if(!graph||!await mayLeave())return;const groupId=graph.groupId;if(await question(graphText(($) => $['graph-reset-category-view']),graphText(($) => $['graph-clear-this-category-s-node-positions-and-camera-view-person-edits-are-retained']))==='cancel')return;const result=await api.write({session,action:'view-reset',groupId});if(result?.error){status(result.error);return;}savedView=null;viewDirty=false;clearTimeout(viewTimer);releaseGraphics();positions={};spatialView=null;selected=null;hiddenSelection=null;viewports.delete(groupId);await arrange(true);details();await render(true);viewChanged();});
 $('relation-filter').addEventListener('change',async()=>{if(!await mayLeave()){$('relation-filter').value=relationFilter;return;}captureView();relationFilter=$('relation-filter').value;restoreCamera=g3?g3.cameraPosition():null;details();await render(false);});
 $('reset').addEventListener('click',()=>{if(three()&&g3)focus();else g2?.fitView();});$('edge-labels').addEventListener('change',event=>{labels=event.target.checked;render();});
 let timer;const observer=new ResizeObserver(()=>{clearTimeout(timer);timer=setTimeout(()=>{if(state.ready&&!closed)render(true);},160);});observer.observe($('stage'));
 const visibility=()=>{if(g3){if(document.hidden||!three())g3.pauseAnimation();else g3.resumeAnimation();}};document.addEventListener('visibilitychange',visibility);
 const appearanceObserver=new MutationObserver(()=>{if(graph)void render(false,true);});
 appearanceObserver.observe(document.documentElement,{attributes:true,attributeFilter:['data-platform-appearance']});
 const onLanguageChange=()=>{refreshGraphCaptions();if(graph){list();if(!draft&&$('evidence').hidden){if(detailBackground)backgroundDetails(detailBackground);else details(detailEdgeId?graph.edges.find(edge=>edge.id===detailEdgeId):undefined);}if(draft?.type==='relation')for(const id of ['relation-a','relation-b']){const value=$(id).value;publishOptions(id,graph.nodes.map(n=>({value:n.id,label:displayName(n)})));$(id).value=value;}if(state.ready)void render(false,true);}};
 window.desketI18n?.on('languageChanged',onLanguageChange);
 async function dispose(){if(closed)return;closed=true;const resolve=choiceResolve;choiceResolve=null;resolve?.('cancel');cancelLayout();clearTimeout(viewTimer);epoch++;detailEpoch++;renderEpoch++;clearTimeout(timer);observer.disconnect();appearanceObserver.disconnect();window.desketI18n?.off('languageChanged',onLanguageChange);window.removeEventListener('focus',refocus);window.removeEventListener('blur',clearHover);cancelAnimationFrame(hoverFrame);graphDirectoryView.reset();graphDetailsView.reset();graphEditorView.reset();document.removeEventListener('visibilitychange',visibility);await queue.catch(()=>{});releaseGraphics(false);
  for(const url of avatarCache.values())URL.revokeObjectURL(url);
  avatarCache.clear();state.disposed=true;state.ready=false;graph=null;
 }
 void initialize(false,target);
 return Object.freeze({dispose,flushView,leave,inspection:()=>({...state,hoveredEdge:hoverEdge?.id||null,layoutRunning:!!layoutWorker,viewDirty,viewPositions:positions,canon:graph?.canon,editing:!!draft,editingRelation:draft?.type==='relation',dirty:draftDirty(),profileReview:graph?.profileReview.length,selected,relationFilter,visibleEdges:shownEdges().map(e=>({id:e.id,source:e.source,target:e.target,categories:e.categories})),groupId:graph?.groupId,revision:graph?.revision,declarationCount:graph?.declarationCount,nodes:graph?.nodes.map(n=>({id:n.id,name:n.name,entityId:n.entityId,installed:n.installed,aliases:n.aliases,userEdited:!!n.userEdited,detailCount:n.details.length})),edges:graph?.edges.map(e=>({id:e.id,source:e.source,target:e.target,uncertain:e.uncertain,claims:e.claims?.length,label:e.label,categories:e.categories,attitudes:e.attitudes,userEdited:e.userEdited,localOnly:e.localOnly})),visible:three()&&g3?g3.graphData().nodes.map(n=>n.id):graph?.nodes.map(n=>n.id),camera:g3?g3.cameraPosition():null,spatialPositions:g3&&three()?g3.graphData().nodes.map(n=>({id:n.id,background:!!n.background,...g3.graph2ScreenCoords(n.x,n.y,n.z)})):null,viewport:g2?{zoom:g2.getZoom(),position:g2.getViewportByCanvas([0,0]).slice(0,2)}:null,positions:g2&&!three()?graph?.nodes.map(n=>({id:n.id,point:g2.getViewportByCanvas(g2.getElementPosition(n.id))})):null})});
}

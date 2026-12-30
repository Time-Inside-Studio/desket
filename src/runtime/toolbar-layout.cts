// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const REGIONS=['inside','left','right','bottom'];

const BUTTON_WIDTH=80, BUTTON_MAX_WIDTH=136, BUTTON_GAP=6;
const BUTTON_DEPTHS=[78,102,102,78];
function depthsFor(count){
 if(count===1)return [78];
 if(count===2)return [86,86];
 if(count===3)return [78,102,78];
 if(count===5)return [74,96,106,96,74];
 if(count>=6)return [72,92,104,104,92,72].slice(0,count);
 return BUTTON_DEPTHS;
}
function estimateLabelWidth(text){
 if(typeof text!=="string"||!text)return 0;
 let width=0;
 for(const ch of text)width+=ch.charCodeAt(0)>127?13.5:7.5;
 return Math.ceil(width);
}
function buttonWidthFor(labels,actions){
 if(!labels||typeof labels!=="object")return BUTTON_WIDTH;
 const keys=Array.isArray(actions)&&actions.length?[...actions,...(actions.includes("rest")?["wake"]:[])]:["feed","rest","wake","chat","longChat","hide","wardrobe","journal"];
 let widest=0;
 for(const key of keys){
  const labelWidth=estimateLabelWidth(labels[key]);
  if(labelWidth>widest)widest=labelWidth;
 }
 if(!widest)return BUTTON_WIDTH;
 return clamp(widest+28,BUTTON_WIDTH,BUTTON_MAX_WIDTH);
}
const overlap=(a,b,gap=7)=>a.x<b.x+b.width+gap&&a.x+a.width+gap>b.x&&a.y<b.y+b.height+gap&&a.y+a.height+gap>b.y;
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
function validate(value,id){
 if(!value||value.format!=='pet-toolbar-layouts'||value.version!==1||value.characterId!==id||!value.layouts||typeof value.layouts!=='object'||Array.isArray(value.layouts))throw Error('徽章布局资料无效，原文件已保留');
 for(const [region,p]of Object.entries(value.layouts))if(!REGIONS.includes(region)||!p||!['left','right'].includes(p.side)||!['offsetX','offsetY'].every(k=>Number.isFinite(p[k])&&Math.abs(p[k])<=10000)||Object.keys(p).some(k=>!['side','offsetX','offsetY'].includes(k)))throw Error('徽章布局资料无效，原文件已保留');
 return structuredClone(value);
}
class Store{
 constructor(root,id){this.file=path.join(root,'toolbar-layout.json');this.id=id;this.error='';this.value={format:'pet-toolbar-layouts',version:1,characterId:id,layouts:{}};try{if(fs.existsSync(this.file)){if(fs.lstatSync(this.file).isSymbolicLink()||fs.statSync(this.file).size>16384)throw Error('徽章布局资料无效，原文件已保留');this.value=validate(JSON.parse(fs.readFileSync(this.file,'utf8')),id);}}catch(e){this.error=e.message;}}
 save(region,p){if(this.error)throw Error(this.error);if(fs.existsSync(this.file)&&fs.lstatSync(this.file).isSymbolicLink())throw Error('徽章布局资料包含链接');const next=structuredClone(this.value);if(p)next.layouts[region]=p;else delete next.layouts[region];validate(next,this.id);fs.mkdirSync(path.dirname(this.file),{recursive:true});const temp=this.file+'.tmp-'+require('node:crypto').randomUUID();let owned=false;try{const fd=fs.openSync(temp,'wx');owned=true;try{fs.writeFileSync(fd,JSON.stringify(next,null,2)+'\n');}finally{fs.closeSync(fd);}fs.renameSync(temp,this.file);owned=false;this.value=next;}finally{if(owned)try{fs.unlinkSync(temp);}catch{}}}
}
function regionFor(body,area,edge){if(REGIONS.includes(edge))return edge;const d=[['left',Math.abs(body.x-area.x)],['right',Math.abs(body.x+body.width-area.x-area.width)],['bottom',Math.abs(body.y+body.height-area.y-area.height)]].sort((a,b)=>a[1]-b[1]);return d[0][1]<=24?d[0][0]:'inside';}
function layout(body,area,{expanded=false,preference,obstacles=[],buttonWidth=BUTTON_WIDTH,labels,actions}={}){
 const actionCount=Array.isArray(actions)?(actions.length?clamp(actions.length,1,6):0):4;
 const baseDepths=actionCount===0?[]:depthsFor(actionCount);
 const widthCap=clamp(Math.round(labels?buttonWidthFor(labels,actions):buttonWidth),BUTTON_WIDTH,BUTTON_MAX_WIDTH);
 const safe={x:area.x+12,y:area.y+12,width:Math.max(1,area.width-24),height:Math.max(1,area.height-24)},center={x:body.x+body.width/2,y:body.y+body.height/2};
 const preferred=preference?.side||(body.x-area.x>=area.x+area.width-body.x-body.width?'left':'right');
 function make(side,compact=false){
  const sign=side==='left'?-1:1,depth=compact?baseDepths.map(()=>Math.round(74+(widthCap-BUTTON_WIDTH)/2)):baseDepths.map(d=>Math.round(d+(widthCap-BUTTON_WIDTH)/2)),step=actionCount>=6?(compact?37:41):actionCount===5?(compact?40:45):(compact?44:52);
  const midpoint=depth.length?(depth.length-1)/2:0,reach=depth.length?Math.max(...depth)+widthCap/2:26,half=midpoint*step+18;
  const lo=side==='left'?safe.x+reach:body.x+body.width+30,hi=side==='left'?body.x-30:safe.x+safe.width-reach;
  if(lo>hi||safe.height<half*2)return null;
  const wantedX=side===preference?.side?center.x+preference.offsetX:side==='left'?body.x-30:body.x+body.width+30;
  const wantedY=preference?center.y+preference.offsetY:body.y+body.height*.64,x=clamp(wantedX,lo,hi);
  const cy=clamp(wantedY,safe.y+half,safe.y+safe.height-half);
  const choices=[cy,...obstacles.flatMap(o=>[o.y-half-8,o.y+o.height+half+8])].filter(y=>y>=safe.y+half&&y<=safe.y+safe.height-half).sort((a,b)=>Math.abs(a-cy)-Math.abs(b-cy));
  for(const y of choices){const badge={x:Math.round(x-26),y:Math.round(y-26),width:52,height:52},buttons=depth.map((d,i)=>({x:Math.round(x+sign*d-widthCap/2),y:Math.round(y+(i-midpoint)*step-18),width:widthCap,height:36})),shown=expanded?[badge,...buttons]:[badge];
   if(shown.some(r=>obstacles.some(o=>overlap(r,o))))continue;
   const left=Math.min(...shown.map(r=>r.x))-3,top=Math.min(...shown.map(r=>r.y))-3,right=Math.max(...shown.map(r=>r.x+r.width))+3,bottom=Math.max(...shown.map(r=>r.y+r.height))+3;
   return {bounds:{x:left,y:top,width:right-left,height:bottom-top},badge,buttons,side,compact,center:{x:badge.x+26,y:badge.y+26},body,area,crowded:false};
  }return null;
 }
 for(const side of [preferred,preferred==='left'?'right':'left'])for(const compact of [false,true]){const result=make(side,compact);if(result)return result;}
 // Pathologically narrow work areas: keep every control reachable as a compact
 // grid. Never displace a pet or overwrite the saved preference for a fallback.
 const width=Math.min(3*(BUTTON_WIDTH+BUTTON_GAP)+BUTTON_GAP,safe.width);
 const columns=clamp(Math.floor(width/(BUTTON_WIDTH+BUTTON_GAP)),1,3);
 const rows=Math.max(1,Math.ceil(baseDepths.length/columns));
 const height=Math.min(expanded?64+rows*40:58,safe.height);
 const bounds={x:Math.round(clamp(center.x-width/2,safe.x,safe.x+safe.width-width)),y:Math.round(clamp(center.y-height/2,safe.y,safe.y+safe.height-height)),width:Math.round(width),height:Math.round(height)};
 const insetX=Math.min(3,Math.floor((bounds.width-1)/2)),insetY=Math.min(3,Math.floor((bounds.height-1)/2));
 const availableHeight=bounds.height-2*insetY;
 const badgeSize=Math.min(52,bounds.width-2*insetX,expanded?Math.max(1,availableHeight-rows*20,Math.floor(availableHeight/(rows+1))):availableHeight);
 const badge={x:bounds.x+insetX,y:bounds.y+insetY,width:badgeSize,height:badgeSize};
 const stepX=Math.min(BUTTON_WIDTH+BUTTON_GAP,Math.floor((bounds.width-2*insetX)/columns));
 const gap=Math.min(7,Math.max(0,Math.floor((bounds.height-2*insetY-badgeSize-rows)/(rows+1))));
 const stepY=Math.min(40,Math.max(0,Math.floor((bounds.height-2*insetY-badgeSize-gap)/rows)));
 const buttons=baseDepths.map((_,i)=>({x:bounds.x+insetX+(i%columns)*stepX,y:badge.y+badgeSize+gap+Math.floor(i/columns)*stepY,width:Math.min(BUTTON_WIDTH,stepX),height:Math.min(36,stepY)}));
 return {bounds,badge,buttons,side:preferred,compact:true,crowded:true,center:{x:badge.x+badge.width/2,y:badge.y+badge.height/2},body,area};
}
// Store/validate above remain solely for legacy backup compatibility. Runtime
// deliberately never opens or writes the former custom-position file.
const contains=(r,p)=>!!r&&p.x>=r.x&&p.x<r.x+r.width&&p.y>=r.y&&p.y<r.y+r.height;

function toward(point,origin,target){
 const x=target.x+target.width/2-origin.x,y=target.y+target.height/2-origin.y;
 const dx=point.x-origin.x,dy=point.y-origin.y,distance=Math.hypot(x,y);
 if(!distance)return false;
 const progress=(dx*x+dy*y)/(distance*distance);
 // Widen the pointer corridor as it approaches the target rectangle.
 const width=10+Math.min(target.width,target.height)/2*clamp(progress,0,1);
 return progress>=-10/distance&&progress<=1+10/distance&&Math.abs(dx*y-dy*x)<=width*distance;
}

class Runtime{
 constructor({screen,refresh,labels,actions}){this.screen=screen;this.refresh=refresh;this.labels=labels;this.actions=actions;this.expanded=false;this.window=null;this.packet=null;this.geometry=null;this.hovered=false;this.menuOpen=false;}
 attach(w){this.window=w;this.key=this.packet=this.ignored=undefined;w.on('blur',()=>{setTimeout(()=>{if(!w.isDestroyed()&&!w.isFocused()&&!this.menuOpen)this.collapse();},100);});w.on('closed',()=>{this.window=null;this.cancel(false);});}
 // The transparent window keeps the same bounds and badge position while the buttons animate.
 compute(body,area,obstacles,edge,badge,toolbar){this.region=regionFor(body,area,edge);const actions=this.actions?.();this.geometry=layout(body,area,{expanded:true,obstacles,labels:this.labels?.(),actions,preference:badge||toolbar?{side:(badge||toolbar).x<body.x+body.width/2?'left':'right',offsetX:(badge||toolbar).x-body.x-body.width/2+(badge&&toolbar?toolbar.x-body.x-body.width/2:0),offsetY:(badge||toolbar).y-body.y-body.height/2+(badge&&toolbar?toolbar.y-body.y-body.height:0)}:undefined});return this.geometry.bounds;}
 publish(){
  const w=this.window,g=this.geometry;if(!w||w.isDestroyed()||!g||!w.__ready)return;
  const actual=w.getBounds(),offsetX=w.setInputRegion?0:(g.bounds.width-actual.width)/2;
  const local=r=>({...r,x:r.x-g.bounds.x+offsetX,y:r.y-g.bounds.y});
  const actions=this.actions?.();
   const packet={expanded:this.expanded,editing:false,region:this.region,side:g.side,compact:g.compact,crowded:g.crowded,badge:local(g.badge),buttons:g.buttons.map(local),labels:this.labels?.()||{},...(Array.isArray(actions)?{actions}:{})};
   if(packet.expanded&&!packet.crowded&&packet.labels.more){packet.more={x:Math.round(packet.badge.x+(packet.badge.width-32)/2),y:Math.round(packet.badge.y+packet.badge.height+6),width:32,height:24};}
  const key=JSON.stringify(packet);this.packet=packet;
  if(key!==this.key){
   this.key=key;
   w.setInputRegion?.(packet.expanded?[packet.badge,...packet.buttons,...(packet.more?[packet.more]:[])]:[packet.badge]);
   w.webContents.send('toolbar:layout',packet);
  }
 }
 collapse(){if(!this.expanded)return;this.expanded=false;this.refresh();}
 cancel(refresh=true){this.expanded=false;this.clearPointer();if(refresh)this.refresh();}
 clearPointer(){this.origin=null;this.tracking=false;}
 command(command){if(command==='toggle'){if(this.expanded)this.collapse();else{this.expanded=true;this.refresh();}}else if(command==='collapse')this.collapse();else return {error:'徽章菜单操作无效'};return {ok:true};}
 tick(cursor=this.screen.getCursorScreenPoint()){
  const w=this.window,p=this.packet;
  this.hovered=false;
  if(!w||w.isDestroyed()||!w.isVisible()||!p)return;
  const b=w.getBounds(),local={x:cursor.x-b.x,y:cursor.y-b.y};
  this.hovered=contains(p.badge,local)||p.expanded&&(p.buttons.some(r=>contains(r,local))||contains(p.more,local));
  const pass=!this.hovered;
  if(!w.setInputRegion&&pass!==this.ignored){this.ignored=pass;w.setIgnoreMouseEvents(pass,{forward:true});}
 }
 trackPointer(cursor,onPet){
  if(onPet||this.hovered){
   this.origin={point:cursor,onPet};
   return this.tracking=true;
  }
  const g=this.geometry,origin=this.origin;
  if(!g||!origin)return this.tracking=false;
  const targets=this.expanded?[g.badge,...g.buttons,...(this.packet?.more?[{x:this.packet.more.x+g.bounds.x,y:this.packet.more.y+g.bounds.y,width:this.packet.more.width,height:this.packet.more.height}]:[])]:[g.badge];
  if(!origin.onPet){
   const x=clamp(g.badge.x+g.badge.width/2,g.body.x,g.body.x+g.body.width);
   const y=clamp(g.badge.y+g.badge.height/2,g.body.y,g.body.y+g.body.height);
   targets.push({x:x-14,y:y-14,width:28,height:28});
  }
  this.tracking=targets.some(target=>toward(cursor,origin.point,target));
  return this.tracking;
 }
}
module.exports={REGIONS,Store,validate,layout,buttonWidthFor,regionFor,Runtime};

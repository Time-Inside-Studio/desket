// @ts-nocheck — Legacy browser script or shared CommonJS module.
window.DesketChatAvatars=class {
  constructor(manifest,canvas,onLine=()=>{}){
    this.manifest=manifest;this.canvas=canvas;this.onLine=onLine;this.active=true;this.starts=0;
    this.player=new DesketPresentation.Player({policy:this.manifest.characterRules?.appearance?.expressionPolicy});this.idle=new DesketExpression.Player();
    this.rig=new DesketComposition.Rig(manifest,file=>new Promise((resolve,reject)=>{const image=new Image();image.crossOrigin='anonymous';image.onload=()=>resolve(image);image.onerror=reject;image.src=file.startsWith('desket-asset:')?file:window.desket.characterAsset(file);}));
    this.surface=document.createElement('canvas');this.surface.width=502;this.surface.height=760;this.ctx=this.surface.getContext('2d');
    this.tick=this.tick.bind(this);requestAnimationFrame(this.tick);
  }
  async update(state){
    if(this.state&&['expression','expressionEyes','expressionMouth','expressionBlush'].some(k=>this.state.settings[k]!==state.settings[k])){this.playing=false;this.player.face.stop();}
    this.state=state;const settings={...state.settings,pose:'standing',mode:'original'};
    if(!this.manifest.composition.poses.standing.bodies[settings.outfit])settings.outfit='work';
    const key=JSON.stringify([settings,state.appearanceEdits?.revision]);if(this.key===key)return;this.key=key;
    await this.rig.update({...state,settings,renderPose:'standing',sleeping:false,bathSession:null});this.paint(this.playing?this.face:null);
  }
  sync(rows){
    // An older in-flight history fetch must not overwrite a just-received reply.
    if(this.uncommittedId){if(!rows.some(row=>row.id===this.uncommittedId))return;this.uncommittedId=null;}
    const latest=rows.filter(row=>row.role==='assistant').at(-1);
    if(!latest){if(this.historyId)this.clear();return;}
    if(latest.id===this.historyId)return;this.historyId=latest.id;
    if(latest.id===this.row?.id)return;
    this.row=latest;this.playing=false;this.onLine(latest);this.paint();
  }
  receive(line){
    if(line.source!=='chat'||!line.text||line.id===this.receivedId)return;
    this.receivedId=line.id;this.row=line;this.uncommittedId=line.id;this.onLine(line);this.playing=this.active&&!document.hidden;
    if(this.playing){this.player.start(line,performance.now());this.starts++;}
    this.paint(this.playing?this.player.sample(performance.now()):null);
  }
  patch(update){if(this.playing&&this.row?.id===update.id)this.player.patch(update.id,update.segments,update.revision);}
  clear(){this.row=null;this.historyId=null;this.receivedId=null;this.uncommittedId=null;this.playing=false;this.player=new DesketPresentation.Player({policy:this.manifest.characterRules?.appearance?.expressionPolicy});this.onLine(null);this.paint();}
  pause(){this.active=false;this.player.last=null;}
  resume(){if(this.active)return;this.active=true;this.player.last=null;}
  paint(face){
    const b=this.rig.bundle;if(!b||this.disposed)return;
    if(this.state?.sleeping)face=null;
    face=DesketExpression.selected(face||this.idle.sample(performance.now(),this.state?.sleeping,this.state?.careEnabled===false?100:this.state?.energy),this.state?.settings);
    this.face=face;
    const now=Date.now(),effects=face.emotion==='awkward'&&face.segment?.sweat==='face'?{faceUntil:now+Math.max(0,3000-(face.segmentElapsed||0))}:{};
    this.ctx.clearRect(0,0,502,760);this.rig.draw(this.ctx,0,0,502,760,face,null,b,effects,now);
    const node=this.canvas,dpr=Math.min(2,window.devicePixelRatio||1),width=Math.round((node.clientWidth||104)*dpr),height=Math.round((node.clientHeight||114)*dpr);
    if(node.width!==width||node.height!==height){node.width=width;node.height=height;}
    const ctx=node.getContext('2d');ctx.clearRect(0,0,width,height);
    // Crop the original head, with a curved lower edge hiding the shoulders.
    ctx.save();ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(width,0);ctx.lineTo(width,height*.66);
    ctx.quadraticCurveTo(width*.95,height*.8,width*.8,height*.9);ctx.quadraticCurveTo(width*.65,height,width*.5,height);
    ctx.quadraticCurveTo(width*.35,height,width*.2,height*.9);ctx.quadraticCurveTo(width*.05,height*.8,0,height*.66);ctx.closePath();ctx.clip();
    ctx.drawImage(this.surface,164,0,140,154,0,0,width,height);ctx.restore();
    node.dataset.emotion=face.emotion;node.dataset.mouth=face.mouth;node.dataset.playing=String(!!this.playing);
  }
  tick(now){
    if(this.disposed)return;
    if(this.active&&!document.hidden&&(!this.lastFrame||now-this.lastFrame>=50)){
      let face;if(this.playing){face=this.player.sample(now);if(face.done){this.playing=false;face=null;}}
      this.paint(face);this.lastFrame=now;
    }else if(!this.active||document.hidden)this.player.last=null;
    requestAnimationFrame(this.tick);
  }
  dispose(){this.disposed=true;this.playing=false;this.rig.dispose();}
};

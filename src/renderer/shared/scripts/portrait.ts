// @ts-nocheck — Legacy browser script or shared CommonJS module.
/* Shared composition, expression timing and alpha picking for portrait windows. */
window.DesketPortrait=class {
  constructor(canvas,manifest){
    window.desket.onPresentation?.(update=>this.player?.patch(update.id,update.segments,update.revision+1,performance.now()));
    this.canvas=canvas;this.ctx=canvas.getContext('2d',{willReadFrequently:true});this.manifest=manifest;this.player=new window.DesketExpression.Player({policy:manifest.characterRules?.appearance?.expressionPolicy});
    this.rig=new window.DesketComposition.Rig(manifest,file=>new Promise((resolve,reject)=>{const im=new Image();im.crossOrigin='anonymous';im.onload=()=>resolve(im);im.onerror=()=>reject(new Error(file));im.src=window.desket.characterAsset(file);}),message=>{this.warning=message;});
    this.parts={};this.ready=false;this.disposed=false;this.lastFrame=0;this.tick=this.tick.bind(this);requestAnimationFrame(this.tick);
  }
  image(file){return this.rig.image(file);}
  async update(state){
    if(this.speechOwner&&this.speechOwner!==state.interactionOwner){this.player.stop();this.speechOwner=null;}
    if(this.state&&['expression','expressionEyes','expressionMouth','expressionBlush'].some(k=>this.state.settings[k]!==state.settings[k]))this.player.stop();
    this.state=state;this.warning='';const pending=this.rig.update(state);if(!this.rig.bundle)this.clear();
    await pending;if(this.state!==state||this.disposed)return;
    const b=this.rig.bundle;this.ready=!!b;this.error=this.rig.error;
    if(b){this.parts=b.images;this.info=b.info;this.pose=b.pose;this.draw(performance.now());}else this.clear();
  }
  speak(line){if(!line.system){this.speechOwner=line.interactionOwner||null;this.player.start(line,performance.now());}}
  clear(){this.ctx.clearRect(0,0,this.canvas.width,this.canvas.height);this.box=null;this.onDraw?.();}
  drawCover(){
    // Always paint an opaque base before the folds. Never sample the actor.
    const {canvas,ctx}=this,{width,height}=canvas;
    this.box=null;
    canvas.classList.remove('appearance-arrive');
    canvas.dataset.transition='covered';
    ctx.save();
    ctx.globalAlpha=1;
    ctx.fillStyle='#353756';
    ctx.fillRect(0,0,width,height);
    const fabric=ctx.createLinearGradient(0,0,width,0);
    for(let fold=0;fold<10;fold++){
      fabric.addColorStop(fold/10,'#373854');
      fabric.addColorStop((fold+.58)/10,'#5c6084');
    }
    fabric.addColorStop(1,'#373854');
    ctx.fillStyle=fabric;
    ctx.fillRect(0,0,width,height);
    ctx.fillStyle='#f6eacd';
    ctx.fillRect(0,height*.86,width,Math.max(1,height*.004));
    ctx.fillRect(0,height*.88,width,Math.max(1,height*.008));
    ctx.font='500 '+Math.max(12,Math.round(width*.055))+'px system-ui';
    ctx.textAlign='center';
    ctx.fillText(this.coverLabel?.()||'',width/2,height*.5,width*.84);
    ctx.restore();
  }
  draw(now){
    const b=this.previewBundle||this.rig.bundle;if(this.cover){this.drawCover();return;}this.canvas.dataset.transition=this.previewBundle?'clothing':'stable';if(!this.state||!b){this.clear();return;}const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;
    const dpr=Math.min(devicePixelRatio||1,2),width=Math.round(r.width*dpr),height=Math.round(r.height*dpr);if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}this.clear();
    const scale=Math.min(width/b.info.width,height/b.info.height),w=b.info.width*scale,h=b.info.height*scale*window.DesketExpression.breathingScale(now,this.state.sleeping),x=(width-w)/2,y=height-h;
    const face=window.DesketExpression.selected(this.player.sample(now,this.state.sleeping,this.state.careEnabled===false?100:this.state.energy),this.state.settings);this.face=face;
    this.rig.draw(this.ctx,x,y,w,h,face,this.previewFace,b,this.state.visualEffects);this.info=b.info;this.pose=b.pose;
    this.box={x:r.x+x/dpr,y:r.y+y/dpr,width:w/dpr,height:h/dpr};
    this.canvas.dataset.emotion=b.info.back?'none':face.emotion;this.canvas.dataset.mouth=b.info.back?'none':face.mouth;
    this.anchors=window.DesketAnchors.project(this.manifest,{...this.state.settings,pose:this.pose,substate:this.state.settings.outfitSubstates?.[this.state.settings.outfit]?.[this.pose]||'original'},this.box);this.onDraw?.();
  }
  tick(now){if(this.disposed)return;if(this.active===false||document.hidden){setTimeout(()=>requestAnimationFrame(this.tick),500);return;}if(now-this.lastFrame>30){if(this.canvas.getClientRects().length)this.draw(now);this.lastFrame=now;}requestAnimationFrame(this.tick);}
  containsPoint(x,y){if(this.cover||!this.ready||!this.box)return false;const r=this.canvas.getBoundingClientRect(),px=Math.floor((x-r.x)/r.width*this.canvas.width),py=Math.floor((y-r.y)/r.height*this.canvas.height);return px>=0&&py>=0&&px<this.canvas.width&&py<this.canvas.height&&this.ctx.getImageData(px,py,1,1).data[3]>20;}
  partAt(x,y){if(!this.containsPoint(x,y))return null;return window.DesketInteraction.partAt(x,y,this.box,this.info.contentTop||0,false,this.pose);}
  dispose(){this.player.stop();this.disposed=true;this.rig.dispose();this.clear();}
};

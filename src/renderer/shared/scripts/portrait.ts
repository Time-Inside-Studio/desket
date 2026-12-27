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
  installAppearance(prepared,animate){
    this.cancelCrossfade();
    const {canvas,rig}=this;
    if(animate&&this.ready&&this.box&&canvas.width&&canvas.height){
      const previous=document.createElement('canvas');
      previous.width=canvas.width;previous.height=canvas.height;
      const context=previous.getContext('2d');
      if(context){
        context.drawImage(canvas,0,0);
        const duration=getComputedStyle(canvas).getPropertyValue('--motion-enter').trim();
        const durationMs=parseFloat(duration)*(duration.endsWith('ms')?1:1000);
        if(durationMs>0)this.crossfade={previous,start:null,durationMs};
      }
    }
    rig.serial++;rig.bundle=prepared.bundle;rig.key=prepared.key;rig.pending=Promise.resolve();
    prepared.dispose();
  }
  cancelCrossfade(){
    this.crossfade=null;
    this.canvas.dataset.transition='stable';
  }
  blendAppearance(now){
    const fade=this.crossfade;
    if(!fade)return;
    const {ctx,canvas:{width,height}}=this;
    fade.start??=now;
    const t=Math.max(0,(now-fade.start)/fade.durationMs);
    if(t>=1||fade.previous.width!==width||fade.previous.height!==height){this.cancelCrossfade();return;}
    this.canvas.dataset.transition='crossfade';
    // Add weighted premultiplied pixels so overlapping opaque areas stay opaque.
    ctx.save();
    ctx.globalAlpha=1-t*t*(3-2*t);
    ctx.globalCompositeOperation='destination-out';
    ctx.fillStyle='#000';ctx.fillRect(0,0,width,height);
    ctx.globalCompositeOperation='lighter';
    ctx.drawImage(fade.previous,0,0);
    ctx.restore();
  }
  draw(now){
    const rig=this.wardrobeRig||this.rig,b=rig.bundle;
    if(!this.state||!b){this.clear();return;}
    const r=this.canvas.getBoundingClientRect();if(!r.width||!r.height)return;
    const dpr=Math.min(devicePixelRatio||1,2),width=Math.round(r.width*dpr),height=Math.round(r.height*dpr);if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}this.clear();
    const scale=Math.min(width/b.info.width,height/b.info.height),w=b.info.width*scale,h=b.info.height*scale*window.DesketExpression.breathingScale(now,this.state.sleeping),x=(width-w)/2,y=height-h;
    const settings=this.wardrobeRig?b.settings:this.state.settings;
    const sample=this.wardrobeRig?{emotion:'neutral',eyes:'eyes-neutral',mouth:'mouth-neutral'}:this.player.sample(now,this.state.sleeping,this.state.careEnabled===false?100:this.state.energy);
    const face=window.DesketExpression.selected(sample,settings);this.face=face;
    rig.draw(this.ctx,x,y,w,h,face,this.previewFace,b,this.state.visualEffects);
    this.blendAppearance(now);this.info=b.info;this.pose=b.pose;
    this.box={x:r.x+x/dpr,y:r.y+y/dpr,width:w/dpr,height:h/dpr};
    this.canvas.dataset.emotion=b.info.back?'none':face.emotion;this.canvas.dataset.mouth=b.info.back?'none':face.mouth;
    this.anchors=window.DesketAnchors.project(this.manifest,{...settings,pose:this.pose,substate:settings.outfitSubstates?.[settings.outfit]?.[this.pose]||'original'},this.box);this.onDraw?.();
  }
  tick(now){if(this.disposed)return;if(this.active===false||document.hidden){setTimeout(()=>requestAnimationFrame(this.tick),500);return;}if(this.crossfade||now-this.lastFrame>30){if(this.canvas.getClientRects().length)this.draw(now);this.lastFrame=now;}requestAnimationFrame(this.tick);}
  containsPoint(x,y){if(this.crossfade||!this.ready||!this.box)return false;const r=this.canvas.getBoundingClientRect(),px=Math.floor((x-r.x)/r.width*this.canvas.width),py=Math.floor((y-r.y)/r.height*this.canvas.height);return px>=0&&py>=0&&px<this.canvas.width&&py<this.canvas.height&&this.ctx.getImageData(px,py,1,1).data[3]>20;}
  partAt(x,y){if(!this.containsPoint(x,y))return null;return window.DesketInteraction.partAt(x,y,this.box,this.info.contentTop||0,false,this.pose);}
  dispose(){this.cancelCrossfade();this.player.stop();this.disposed=true;this.rig.dispose();this.clear();}
};

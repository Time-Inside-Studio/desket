// @ts-nocheck — Existing JavaScript contracts need explicit types.
const P=require('./edge-peek.js'),Motion=require('./edge-emerge-motion.js');
const ids=new Set(['example-work.bunji','example-work.tojiro','example-work.kumade']);
const supported=(id,points)=>ids.has(id)||['edgeLeft','edgeRight','edgeBottom'].some(k=>points?.[k]),short=id=>ids.has(id)?id.split('.').at(-1):'bunji';
class Emerge extends P.Peek{
  constructor(options){
    super(options);this.origin={...options.bounds};this.created=options.now??Date.now();this.autonomous=false;this.progress=1;this.pending=true;this.emerging=true;this.targetPoint=this.target();
    this.current={...this.targetPoint};const b=P.box(this.transform(),this.source),a=this.area;
    this.distance=this.side==='left'?b.x+b.width-a.x+2:this.side==='right'?a.x+a.width-b.x+2:a.y+a.height-b.y+2;
    this.sample=Motion.sample(short(this.id),0);this.project(0);
  }
  get hidden(){return this.pending||this.emerging&&this.sample.reveal===0;}
  project(reveal,inward=0){const offset=(1-reveal)*this.distance-inward;this.current={...this.targetPoint};if(this.side==='left')this.current.tx-=offset;else if(this.side==='right')this.current.tx+=offset;else this.current.ty+=offset;return P.Peek.prototype.visible.call(this);}
  confirmHide(now){if(!this.pending)return false;this.pending=false;this.started=now;return true;}
  tick(now){
    // Peek's constructor calls tick before Emerge initializes its own fields.
    if(this.emerging===undefined)return P.Peek.prototype.tick.call(this,now);
    if(this.pending)return this;
    if(this.emerging){this.sample=Motion.sample(short(this.id),now-this.started);this.project(this.sample.reveal,this.sample.inward);if(this.sample.done)this.emerging=false;return this;}
    return P.Peek.prototype.tick.call(this,now);
  }
  visible(){return this.hidden?{x:this.area.x,y:this.area.y,width:0,height:0}:super.visible();}
  window(){if(this.pending)return {...this.origin};if(!this.hidden)return super.window();const a=this.area,b=P.intersect(P.box({...this.targetPoint,px:this.px,py:this.py},this.source),a),clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));return {...this.size,x:Math.round(clamp(b.x-8,a.x,a.x+a.width-this.size.width)),y:Math.round(clamp(b.y-64,a.y,a.y+a.height-this.size.height))};}
  view(bounds){const b=bounds||this.window(),view={...super.view(b),hidden:!!this.hidden,emerging:this.emerging,emergePhase:this.sample.phase,hideToken:this.pending?this.hideToken:null};
    if(this.emerging&&!this.pending&&this.started)view.nativeEmerge={character:short(this.id),side:this.side,startAt:this.started,targetX:this.targetPoint.tx-b.x,targetY:this.targetPoint.ty-b.y,distance:this.distance};
    return view;}
  grab(point,now){this.tick(now);if(this.hidden)return false;this.emerging=false;this.pending=false;return super.grab(point,now);}
  restored(){return this.pending||this.emerging?{...this.origin}:super.restored();}
}
function choose(options,{allowed=()=>true,blocked=()=>false}={}){
  if(!supported(options.id,options.anchorPoints))return null;
  const {area:a,shape:s,bounds:b}=options,candidates=[],seated=options.pose.endsWith('sitting'),origin={x:b.x+s.x+s.width/2,y:b.y+s.y+s.height*(short(options.id)==='tojiro'?(seated?.14:.10):(seated?.16:.115))};
  for(const [order,side]of ['left','right','bottom'].entries()){
    if(!allowed(side))continue;
    const bottom=side==='bottom',min=bottom?a.x+s.width/2+8:a.y+s.width/2+12,max=bottom?a.x+a.width-s.width/2-8:a.y+a.height-s.width/2-12;
    if(max<min)continue;
    const ideal=Math.max(min,Math.min(max,bottom?origin.x:origin.y)),anchors=[ideal];for(let v=min;v<=max;v+=12)anchors.push(v);
    for(const anchor of anchors){
      const p=new Emerge({...options,side,anchor,bounds:bottom?{...b,x:anchor-s.x-s.width/2}:b});p.origin={...b};let safe=true;
      for(let i=0;i<=20;i++){const box=p.project(i/20,short(options.id)==='tojiro'?8:0);if(box.width&&box.height&&blocked(box)){safe=false;break;}}
      if(!safe)continue;
      const score=Math.hypot(p.targetPoint.tx-origin.x,p.targetPoint.ty-origin.y);p.project(0);candidates.push({p,score,order,anchor});
    }
  }
  candidates.sort((x,y)=>x.score-y.score||x.order-y.order||x.anchor-y.anchor);return candidates[0]?.p||null;
}
module.exports={Emerge,choose,supported};

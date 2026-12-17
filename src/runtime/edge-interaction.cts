const G=require('./geometry.cjs');
const PRESS=18,LIFT=28,RELEASE=10,HOLD=60000;
class EdgeInteraction{
  readonly initialPose:string;
  pose:string;
  liftY:number;
  bottomY:number|null=null;
  readonly latched=new Set<string>();
  event:string|null=null;
  changed=false;
  constructor(pose:string,cursor:{y:number}){this.initialPose=pose;this.pose=pose;this.liftY=cursor.y;}
  step({bounds,area,visible,cursor,canPose=(_pose:string)=>true,sleeping=false}){
    const next=G.clampVisible(bounds,area,visible);
    const pressure={left:Math.max(0,next.x-bounds.x),right:Math.max(0,bounds.x-next.x),top:Math.max(0,next.y-bounds.y),bottom:Math.max(0,bounds.y-next.y)};
    const seated=this.pose.endsWith('sitting'),prefix=this.pose.startsWith('back-')?'back-':'';
    let pose=null,event=null;
    if(seated){
      this.liftY=Math.max(this.liftY,cursor.y);
      if(!sleeping&&this.liftY-cursor.y>LIFT&&canPose(prefix+'standing')){pose=prefix+'standing';event='edge-lift';}
    }else if(!sleeping&&pressure.bottom>PRESS&&canPose(prefix+'sitting')){pose=prefix+'sitting';event='edge-sit';}
    if(pose){this.pose=pose;this.changed=true;this.liftY=cursor.y;this.bottomY=cursor.y;this.event=event;}
    const squash={x:0,y:0,horizontal:null,vertical:null};
    for(const side of ['bottom','left','right','top']){
      const p=pressure[side];if(p<RELEASE){if(side==='bottom'&&this.latched.has(side))this.bottomY=null;this.latched.delete(side);}
      // Sitting consumes the first push; require another deliberate push after the pose change.
      if(side==='bottom'&&(!seated||pose||this.bottomY!==null&&cursor.y-this.bottomY<=PRESS))continue;
      if(p>PRESS){
        const amount=side==='bottom'?Math.min(.06,(p-PRESS)/600):Math.min(.03,(p-PRESS)/120*.03);
        if(side==='top'||side==='bottom'){squash.y=amount;squash.vertical=side;}
        else if(amount>=squash.x){squash.x=amount;squash.horizontal=side;}
        // Preserve the sit response until mouse-up; bottom pressure needs a new seated drag.
        if(!this.latched.has(side)){this.latched.add(side);if(!event&&(side!=='bottom'||!this.changed)){event='edge-'+side;this.event=event;}}
      }
    }
    return {bounds:next,pose,event,squash};
  }
}
class PoseHold{
  pose:string|null=null;
  until=0;
  clear(){this.pose=null;this.until=0;}
  set(pose:string,now:number){this.pose=pose;this.until=now+HOLD;}
  get(now:number){if(now>=this.until)this.clear();return this.pose;}
}
module.exports={EdgeInteraction,PoseHold,PRESS,LIFT,RELEASE,HOLD};

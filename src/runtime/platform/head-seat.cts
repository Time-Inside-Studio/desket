// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {randomUUID}=require('node:crypto'),G=require('./world-geometry.cjs');
function onHead(upper,lower,clearance=false){
  const body=G.bodyAt(lower),head=lower.anchors?.head||{x:body.x+body.width/2,y:body.y},feet=upper.anchors?.feet;
  const footX=feet?feet.x-upper.bounds.x:upper.shape.x+upper.shape.width/2,footY=feet?feet.y-upper.bounds.y:upper.shape.y+upper.shape.height;
  const y=head.y-footY;
  return {...upper.bounds,x:Math.round(head.x-footX),y:Math.floor(clearance?Math.min(y,body.y-upper.shape.y-upper.shape.height):y)};
}
function clearPath(upper,from,to,obstacles){
  const body=G.bodyAt(upper,to),sweep={x:Math.min(body.x,from.x+upper.shape.x),y:Math.min(body.y,from.y+upper.shape.y),width:body.width+Math.abs(from.x-to.x),height:body.height+Math.abs(from.y-to.y)};
  return G.inArea(sweep,upper.area)&&!obstacles.some(row=>G.overlaps(sweep,G.bodyAt(row)));
}
function rideRoute(upper,lower,obstacles){
  const start=upper.bounds,end=onHead(upper,lower,true),direct=Math.min(start.y,end.y);
  const higher=obstacles.map(row=>Math.floor(G.bodyAt(row).y-upper.shape.y-upper.shape.height-4)).filter(y=>y<direct&&y+upper.shape.y>=upper.area.y);
  for(const y of [direct,...[...new Set(higher)].sort((first,second)=>second-first)]){
    const points=[start,{...start,y},{...end,y},end];
    if(points.slice(1).every((point,index)=>clearPath(upper,points[index],point,obstacles)))return points.slice(1);
  }
  return null;
}
class HeadSeats{
  constructor(world){this.world=world;this.seats=new Map();this.candidates=new Map();}
  clearPreview(id){if(this.candidates.delete(id))this.world.changed();}
  held(id){return [...this.seats.values()].some(s=>s.upper===id||s.lower===id);}
  view(id){const s=[...this.seats.values()].find(s=>s.upper===id||s.lower===id),c=this.candidates.get(id);return {seat:s?{upper:s.upper,lower:s.lower,phase:s.phase}:null,seatPreview:c?{lower:c.lower,ready:this.world.now()-c.since>=160}:null};}
  preview(id){
    const w=this.world,a=w.read(id),old=this.candidates.get(id);let lower=null;
    if(a?.canSit&&!a.peek&&!a.sleeping&&!a.locked&&!this.held(id)&&!w.locks.has(id)){
      const upper=G.bodyAt(a);
      const foot=a.anchors?.feet||{x:upper.x+upper.width/2,y:upper.y+upper.height};
      lower=w.rows().find(row=>{
        if(row.id===id||row.peek||row.sleeping||row.locked||row.busy||row.dragging||!row.enabled||this.held(row.id)||w.locks.has(row.id)||row.displayId!==a.displayId)return false;
        const body=G.bodyAt(row),head=row.anchors?.head||{x:body.x+body.width/2,y:body.y};
        const gap=body.y-upper.y-upper.height;
        return upper.y<body.y&&Math.abs(foot.x-head.x)<body.width*.42&&
          (Math.abs(foot.y-head.y)<38||gap>=-1&&gap<=2);
      });
    }
    if(lower)this.candidates.set(id,{lower:lower.id,since:old?.lower===lower.id?old.since:w.now()});else this.candidates.delete(id);
    if(old?.lower!==lower?.id)w.changed();return this.view(id).seatPreview;
  }
  async commit(id){
    const w=this.world,c=this.candidates.get(id);if(!c||w.now()-c.since<160)return false;this.candidates.delete(id);
    const upper=w.read(id),lower=w.read(c.lower);if(!upper||!lower||upper.dragging||lower.dragging||upper.busy||lower.busy||!upper.canSit||this.held(id)||this.held(c.lower))return false;
    // Clear the old contact dialogue before acquiring the persistent support.
    w.interrupt(id,'准备坐到头顶');w.interrupt(c.lower,'准备头顶承托');
    return this.prepare(this.hold(w.read(id),w.read(c.lower),'preparing'));
  }
  planRide(id,target){
    const w=this.world;
    try{
      const [upper,lower]=w.admit([id,target]);
      if(this.held(id)||this.held(target)||upper.peek||lower.peek||!upper.canSit||upper.poseReady===false||lower.poseReady===false)return null;
      const obstacles=w.rows().filter(row=>row.id!==id);
      if(upper.pose==='sitting'&&!clearPath(upper,onHead(upper,lower),onHead(upper,lower),obstacles.filter(row=>row.id!==target)))return null;
      const route=rideRoute(upper,lower,obstacles);
      return route?{upper,lower,route}:null;
    }catch{return null;}
  }
  ride(id,target){
    const plan=this.planRide(id,target);if(!plan)return false;
    const w=this.world;w.interrupt(id,'准备骑乘');w.interrupt(target,'准备头顶承托');
    const upper=w.read(id),lower=w.read(target),s=this.hold(upper,lower,'approaching',{original:upper,lowerBounds:{...lower.bounds},route:plan.route,from:{...upper.bounds},started:w.now()});
    const length=plan.route.reduce((sum,point,index)=>{const from=plan.route[index-1]||upper.bounds;return sum+Math.hypot(point.x-from.x,point.y-from.y);},0);
    s.speed=length/Math.min(950,Math.max(320,length*1.5))||1;return true;
  }
  hold(upper,lower,phase,extra={}){
    const w=this.world,s={token:randomUUID(),upper:upper.id,lower:lower.id,phase,generation:[upper.generation,lower.generation],display:upper.displayId,...extra};
    this.seats.set(s.upper,s);
    if(s.original)w.roles.get(s.upper)?.adapter.seatHold?.(s.token,upper.pose);
    w.roles.get(s.lower)?.adapter.seatHold?.(s.token,lower.pose);w.changed();return s;
  }
  valid(s,upper,lower){
    return [upper,lower].every((row,index)=>row?.visible&&row.enabled&&!row.busy&&!row.sleeping&&!row.peek&&!row.dragging&&!row.locked&&row.generation===s.generation[index]&&row.displayId===s.display);
  }
  async prepare(s){
    const w=this.world,id=s.upper; s.phase='preparing';w.changed();
    try{
      const prepare=w.roles.get(id)?.adapter.seatPrepare;if(!prepare)throw Error('此角色没有坐姿准备能力');await prepare(s.token);
      if(this.seats.get(id)!==s)throw Error('承托已被打断');
      const a=w.read(id),b=w.read(s.lower);if(!this.valid(s,a,b))throw Error('角色状态已改变');
      const p=G.bodyAt(b),target=onHead(a,b),body=G.bodyAt(a,target);
      if(!G.inArea(body,a.area)||w.rows().some(r=>r.id!==id&&(r.id!==s.lower||!(a.anchors?.feet||b.anchors?.head))&&G.overlaps(body,G.bodyAt(r))))throw Error('头顶空间不足或被其他角色占用');
      s.phase='aligning';s.from={...a.bounds};s.target=target;s.started=w.now();s.expected={upper:{...body},lower:{...p}};w.changed();
      return true;
    }catch(error){if(this.seats.get(id)===s){this.release(s);w.roles.get(id)?.adapter.notice?.('未能坐到头顶：'+error.message);}return false;}
  }
  release(s,{draggingUpper=false}={}){
    if(this.seats.get(s.upper)!==s)return;this.seats.delete(s.upper);
    for(const session of Array.from(this.world.sessions.values()))if(session.contactKey==='seat:'+s.token)this.world.finish(session,'cancelled','头顶承托已解除');
    const w=this.world,adapter=w.roles.get(s.upper)?.adapter,upper=w.read(s.upper);
    adapter?.seatClear?.(s.token,!draggingUpper?s.original?.pose:null);
    w.roles.get(s.lower)?.adapter.seatClear?.(s.token);
    if(s.original&&upper&&!draggingUpper&&upper.displayId===s.display){
      const rows=w.rows({include:s.upper}).map(row=>row.id===s.upper?{...row,shape:s.original.shape}:row);
      const restored=G.settle(rows,s.upper,s.original.bounds);
      if(restored)adapter.apply(restored,{source:'head-seat-return'});else w.reconcile(s.upper);
      w.changed();return;
    }
    // Restore a legal standalone position using the currently acknowledged shape.
    this.world.reconcile(s.upper);this.world.changed();
  }
  interrupt(id,reason){this.candidates.delete(id);for(const [key,c]of this.candidates)if(c.lower===id)this.candidates.delete(key);const released=[];for(const s of Array.from(this.seats.values()))if(s.upper===id||s.lower===id){released.push(s);this.release(s,{draggingUpper:s.upper===id&&reason==='用户拖动角色'});}return released;}
  tick(){for(const s of Array.from(this.seats.values())){const w=this.world,a=w.read(s.upper),b=w.read(s.lower);if(!this.valid(s,a,b)||s.lowerBounds&&(b.bounds.x!==s.lowerBounds.x||b.bounds.y!==s.lowerBounds.y)||s.phase==='seated'&&[G.bodyAt(a).x-s.expected.upper.x,G.bodyAt(a).y-s.expected.upper.y,G.bodyAt(b).x-s.expected.lower.x,G.bodyAt(b).y-s.expected.lower.y].some(n=>Math.abs(n)>3)){this.release(s);continue;}
    if(s.phase==='approaching'){
      const next=s.route[0],length=Math.hypot(next.x-s.from.x,next.y-s.from.y),progress=Math.min(1,(w.now()-s.started)*s.speed/(length||1)),point={...next,x:Math.round(s.from.x+(next.x-s.from.x)*progress),y:Math.round(s.from.y+(next.y-s.from.y)*progress)};
      if(!clearPath(a,a.bounds,point,w.rows().filter(row=>row.id!==s.upper))){this.release(s);w.roles.get(s.upper)?.adapter.notice?.('骑乘路线被挡住了');continue;}
      w.roles.get(s.upper).adapter.apply(point,{source:'head-seat'});
      if(progress===1){s.from=s.route.shift();s.started=w.now();if(!s.route.length)void this.prepare(s);}
    }
    if(s.phase==='aligning'){
      const t=Math.min(1,Math.max(0,(w.now()-s.started)/240)),e=t*t*(3-2*t),target={...s.target,x:Math.round(s.from.x+(s.target.x-s.from.x)*e),y:Math.round(s.from.y+(s.target.y-s.from.y)*e)},body=G.bodyAt(a,target);
      const obstacles=w.rows().filter(r=>r.id!==s.upper&&(r.id!==s.lower||!(a.anchors?.feet||b.anchors?.head)));
      if(s.original?!clearPath(a,a.bounds,target,obstacles):!G.inArea(body,a.area)||obstacles.some(r=>G.overlaps(body,G.bodyAt(r)))){this.release(s);continue;}
      w.roles.get(s.upper).adapter.apply(target,{source:'head-seat'});
      if(t===1){s.phase='seated';try{const result=w.start({instanceIds:[s.upper,s.lower],kind:'contact',contactKey:'seat:'+s.token,event:'above-pressure'}),session=w.sessions.get(result.sessionId);if(session)session.degraded=session.degraded.filter(text=>!text.includes('普通上下接触姿态'));if(result.generic&&session?.genericDone){Promise.resolve(session.genericDone).then(outcome=>{if(outcome?.status==='completed'&&this.seats.get(s.upper)===s&&s.phase==='seated'){const due=w.now()+15000;s.genericReady=true;s.holdDue=due;s.holdExpires=due+30000;s.holdSent=false;}},()=>{});}}catch(error){this.release(s);w.roles.get(s.upper)?.adapter.notice?.(error.message);}w.changed();}
    }
    // One optional response to a stable hold, never a per-frame pressure
    // event. A busy or interrupted pair is never commandeered for it.
    if(s.phase==='seated'&&s.holdDue&&!s.holdSent&&w.now()>s.holdExpires)s.holdSent=true;
    if(s.phase==='seated'&&s.holdDue&&!s.holdSent&&w.now()>=s.holdDue&&!w.speaker&&!w.locks.has(s.upper)&&!w.locks.has(s.lower)&&w.contactHandler){
      s.holdSent=true;try{const task=w.contactHandler({instanceIds:[s.upper,s.lower],contactKey:'seat:'+s.token,event:'above-pressure',phase:'hold',deadline:w.now()+90000});task?.done?.catch(()=>{});}catch{/* Optional secondary reaction must not break physical support. */}
    }
  }}
}
module.exports={HeadSeats};

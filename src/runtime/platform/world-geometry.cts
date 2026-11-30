// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Global Electron DIP throughout. Bodies exclude transparent window padding.
const EPS=0.01;
const right=r=>r.x+r.width,bottom=r=>r.y+r.height;
const valid=r=>r&&['x','y','width','height'].every(k=>Number.isFinite(r[k]))&&r.width>0&&r.height>0;
const overlaps=(a,b)=>a.x<right(b)-EPS&&right(a)>b.x+EPS&&a.y<bottom(b)-EPS&&bottom(a)>b.y+EPS;
function bodyAt(row,bounds=row.bounds){return {x:bounds.x+row.shape.x,y:bounds.y+row.shape.y,width:row.shape.width,height:row.shape.height};}
function inArea(body,area){return body.x>=area.x-EPS&&body.y>=area.y-EPS&&right(body)<=right(area)+EPS&&bottom(body)<=bottom(area)+EPS;}
function orthogonal(a,b,axis){return axis==='x'?a.y<bottom(b)-EPS&&bottom(a)>b.y+EPS:a.x<right(b)-EPS&&right(a)>b.x+EPS;}
function gap(a,b,axis,sign){return sign>0?b[axis]-(a[axis]+a[axis==='x'?'width':'height']):a[axis]-(b[axis]+b[axis==='x'?'width':'height']);}
function wall(r,area,axis,sign){return Math.max(0,sign>0?area[axis]+area[axis==='x'?'width':'height']-r[axis]-r[axis==='x'?'width':'height']:r[axis]-area[axis]);}

// Sweep both axes; horizontal pushing propagates through a bounded contact
// chain. Capacity is calculated before mutation so a blocked branch cannot
// partially move another role. Vertical contact never pushes a role through
// the floor or lifts it into a different activity area.
function solveMove(rows,id,target,{push=true}={}){
  const map=new Map(rows.map(r=>[r.id,{...r,bounds:{...r.bounds}}])),source=map.get(id),contacts=[];
  if(!source||!valid(source.bounds)||!valid(source.shape)||!valid(source.area)||!Number.isFinite(target.x)||!Number.isFinite(target.y))throw Error('world-invalid-geometry');
  const original=new Map([...map].map(([key,r])=>[key,{...r.bounds}]));
  const obstacles=(row,axis,sign)=>[...map.values()].filter(other=>other.id!==row.id&&orthogonal(bodyAt(row),bodyAt(other),axis)&&gap(bodyAt(row),bodyAt(other),axis,sign)>=-EPS).sort((a,b)=>gap(bodyAt(row),bodyAt(a),axis,sign)-gap(bodyAt(row),bodyAt(b),axis,sign)||a.id.localeCompare(b.id));
  function capacity(row,axis,sign,seen=new Set()){
    if(seen.has(row.id))return 0;
    const chain=new Set(seen).add(row.id),body=bodyAt(row);let result=wall(body,row.area,axis,sign);
    for(const other of obstacles(row,axis,sign)){
      const distance=Math.max(0,gap(body,bodyAt(other),axis,sign));
      const available=axis==='x'&&push&&other.movable&&!chain.has(other.id)?capacity(other,axis,sign,chain):0;
      result=Math.min(result,distance+available);
    }
    return Math.max(0,result);
  }
  function advance(row,amount,axis,sign,seen=new Set()){
    if(amount<=EPS||seen.has(row.id))return;
    const chain=new Set(seen).add(row.id);
    for(const other of obstacles(row,axis,sign)){
      const distance=Math.max(0,gap(bodyAt(row),bodyAt(other),axis,sign)),needed=amount-distance;
      if(needed>EPS&&axis==='x'&&push&&other.movable)advance(other,needed,axis,sign,chain);
    }
    row.bounds[axis]+=sign*amount;
  }
  for(const axis of ['x','y']){
    const intended=target[axis]-source.bounds[axis];if(Math.abs(intended)<EPS)continue;
    const sign=Math.sign(intended),amount=Math.min(Math.abs(intended),capacity(source,axis,sign));
    const before=obstacles(source,axis,sign).map(other=>({other,distance:Math.max(0,gap(bodyAt(source),bodyAt(other),axis,sign))}));
    advance(source,amount,axis,sign);
    for(const {other,distance}of before)if(distance<=Math.abs(intended)+EPS&&gap(bodyAt(source),bodyAt(other),axis,sign)<=2){
      contacts.push({a:id,b:other.id,axis,sign,pressure:Math.max(0,Math.abs(intended)-amount),pushed:other.bounds[axis]!==original.get(other.id)[axis]});
    }
    // Include pressure reaching a third role at the screen edge.
    if(Math.abs(intended)-amount>EPS)for(const row of map.values())if(row.id!==id&&row.bounds[axis]!==original.get(row.id)[axis])for(const other of obstacles(row,axis,sign))if(gap(bodyAt(row),bodyAt(other),axis,sign)<=2)contacts.push({a:row.id,b:other.id,axis,sign,pressure:Math.abs(intended)-amount,pushed:true});
  }
  const moves=[...map.values()].filter(r=>r.bounds.x!==original.get(r.id).x||r.bounds.y!==original.get(r.id).y).map(r=>({id:r.id,bounds:r.bounds}));
  return {bounds:source.bounds,moves,contacts,blocked:Math.abs(source.bounds.x-target.x)>1||Math.abs(source.bounds.y-target.y)>1};
}

// Deterministic nearest placement for spawn, shape/size changes and monitors.
// Candidate edges suffice for these small (<=8) axis-aligned body sets.
function settle(rows,id,desired){
  const row=rows.find(r=>r.id===id);if(!row)return null;
  const peers=rows.filter(r=>r.id!==id),shape=row.shape,area=row.area;
  if(shape.width>area.width||shape.height>area.height)return null;
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const xs=[desired.x,area.x-shape.x,right(area)-shape.x-shape.width],ys=[desired.y,area.y-shape.y,bottom(area)-shape.y-shape.height];
  for(const peer of peers){const b=bodyAt(peer);xs.push(b.x-shape.x-shape.width,right(b)-shape.x);ys.push(b.y-shape.y-shape.height,bottom(b)-shape.y);}
  const choices=[];
  for(const x of xs)for(const y of ys){const b={...desired,x:clamp(x,area.x-shape.x,right(area)-shape.x-shape.width),y:clamp(y,area.y-shape.y,bottom(area)-shape.y-shape.height)};
    if(row.bottomOnly)b.y=bottom(area)-shape.y-shape.height;
    const body=bodyAt(row,b);if(inArea(body,area)&&!peers.some(p=>overlaps(body,bodyAt(p))))choices.push(b);
  }
  choices.sort((a,b)=>Math.hypot(a.x-desired.x,a.y-desired.y)-Math.hypot(b.x-desired.x,b.y-desired.y)||a.x-b.x||a.y-b.y);
  return choices[0]||null;
}
module.exports={EPS,valid,overlaps,bodyAt,inArea,solveMove,settle,gap,orthogonal};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {clampBounds}=require('./geometry.cjs');
const intersects=(a,b,gap=8)=>a.x<b.x+b.width+gap&&a.x+a.width+gap>b.x&&a.y<b.y+b.height+gap&&a.y+a.height+gap>b.y;
function floatingLayout(b,anchors,area,{speechHeight=142,composerHeight=58,body,toolbarVisible=true,composerVisible=true,speechVisible=true,speechObstacles=[]}={}){
  const sx=b.width/(anchors?.frame?.width||b.width),sy=b.height/(anchors?.frame?.height||b.height);
  const rect=r=>({x:b.x+r.x*sx,y:b.y+r.y*sy,width:r.width*sx,height:r.height*sy});
  const head=rect(anchors?.points?.speech?{...anchors.points.speech,width:0,height:0}:anchors?.head||{x:b.width*.35,y:64,width:b.width*.3,height:70});
  const local=body||{x:8,y:64,width:b.width-16,height:b.height-115};
  const figure={...local,x:b.x+local.x,y:b.y+local.y};
  const safe={x:area.x+Math.min(8,area.width/4),y:area.y+Math.min(8,area.height/4),width:Math.max(1,area.width-16),height:Math.max(1,area.height-16)};
  const controls=[['toolbar',toolbarVisible,284,48],['composer',composerVisible,340,composerHeight],['speech',speechVisible,320,speechHeight]];
  function pack(dx,dy,obstacles=[]){
    const shape={...figure,x:figure.x+dx,y:figure.y+dy},face={...head,x:head.x+dx,y:head.y+dy};
    function candidates([name,visible,width,height],occupied){
      const choices=[];
      for(const w of new Set([Math.min(width,safe.width),Math.min(name==='toolbar'?148:240,safe.width)])){
        const h=Math.min(name==='toolbar'&&w<250?84:height,safe.height),cx=shape.x+(shape.width-w)/2;
        const sideY=name==='speech'?face.y:shape.y+shape.height-h;
        const sides=[{x:shape.x+shape.width+10,y:sideY},{x:shape.x-w-10,y:sideY}];
        if(shape.x+shape.width/2>safe.x+safe.width/2)sides.reverse();
        const custom=anchors?.points?.[name],target=custom?rect({...custom,width:0,height:0}):null;const preferred=target?[{x:target.x-w/2,y:name==='speech'?target.y-h-10:target.y+10},...sides]:name==='speech'?[{x:face.x+face.width/2-w/2,y:face.y-h-10},...sides]:[{x:cx,y:shape.y+shape.height+10},...sides,{x:cx,y:shape.y-h-10}];
        const clamp=p=>clampBounds({...p,width:w,height:h},safe);
        if(!visible)return [{bounds:clamp(preferred[0]),score:0}];
        const xs=new Set([safe.x,safe.x+safe.width-w,...preferred.map(p=>clamp(p).x),...occupied.flatMap(r=>[r.x-w-10,r.x+r.width+10])]);
        const ys=new Set([safe.y,safe.y+safe.height-h,...preferred.map(p=>clamp(p).y),...occupied.flatMap(r=>[r.y-h-10,r.y+r.height+10])]);
        const seen=new Set();
        for(const p of [...preferred.map(clamp),...Array.from(xs).flatMap(x=>Array.from(ys,y=>({x,y,width:w,height:h})))]){
          const key=p.x+':'+p.y;if(seen.has(key))continue;seen.add(key);
          if(p.x<safe.x||p.y<safe.y||p.x+w>safe.x+safe.width||p.y+h>safe.y+safe.height||visible&&occupied.some(r=>intersects(p,r)))continue;
          const score=Math.min(...preferred.map((anchor,i)=>Math.hypot(p.x-anchor.x,p.y-anchor.y)+i*24))+(w<Math.min(width,safe.width)?60:0);
          choices.push({bounds:p,score});
        }
      }
      return choices.sort((a,b)=>a.score-b.score);
    }
    // Try nearby placements first, but backtrack before displacing the pet.
    function place(index,occupied,result){
      if(index===controls.length)return {...result,petShift:{x:dx,y:dy}};
      const control=controls[index],[name,visible]=control;
      for(const choice of candidates(control,name==='speech'?occupied.concat(obstacles):occupied)){
        const next=place(index+1,visible?[...occupied,choice.bounds]:occupied,{...result,[name]:choice.bounds});
        if(next)return next;
        if(!visible)break;
      }
      return null;
    }
    return place(0,[shape],{});
  }
  const initial=pack(0,0);
  if(initial){
    if(speechVisible&&speechObstacles.some(obstacle=>intersects(initial.speech,obstacle)))return pack(0,0,speechObstacles)||initial;
    return initial;
  }
  // Only shift the pet if its current edge position leaves no collision-free layout.
  const widths=controls.filter(c=>c[1]).flatMap(([name,,w])=>[w,name==='toolbar'?148:240]);
  const heights=controls.filter(c=>c[1]).flatMap(([name,,,h])=>name==='toolbar'?[h,84]:[h]);
  const shifts=new Set([0,safe.x-figure.x,safe.x+safe.width-figure.x-figure.width,(safe.x+safe.width/2)-(figure.x+figure.width/2),...widths.flatMap(w=>[safe.x+w+10-figure.x,safe.x+safe.width-w-10-figure.x-figure.width])]);
  const vertical=new Set([0,safe.y-figure.y,safe.y+safe.height-figure.y-figure.height,(safe.y+safe.height/2)-(figure.y+figure.height/2),...heights.flatMap(h=>[safe.y+h+10-figure.y,safe.y+safe.height-h-10-figure.y-figure.height])]);
  for(const [dx,dy] of Array.from(shifts).flatMap(x=>Array.from(vertical,y=>[x,y])).sort((a,b)=>Math.hypot(...a)-Math.hypot(...b))){
    if(figure.x+dx<area.x||figure.y+dy<area.y||figure.x+dx+figure.width>area.x+area.width||figure.y+dy+figure.height>area.y+area.height)continue;
    const result=pack(dx,dy);if(result)return result;
  }
  // Degenerate work areas may not fit a full pet plus three windows.
  const fallback=(x,y,width,height)=>clampBounds({x,y,width:Math.min(width,safe.width),height:Math.min(height,safe.height)},safe);
  return {toolbar:fallback(figure.x,figure.y+figure.height+10,148,84),composer:fallback(figure.x,figure.y-composerHeight-10,240,composerHeight),speech:fallback(head.x,head.y-speechHeight-10,240,speechHeight),petShift:{x:0,y:0},crowded:true};
}
module.exports={floatingLayout,intersects};

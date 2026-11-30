function clampBounds(bounds, area) {
  return {...bounds,x:Math.round(Math.max(area.x, Math.min(bounds.x,area.x+Math.max(0,area.width-bounds.width)))),y:Math.round(Math.max(area.y,Math.min(bounds.y,area.y+Math.max(0,area.height-bounds.height))))};
}
function sizeFor(height, area) {
  const h=Math.min(height,Math.max(120,area.height-125));
  return {width:Math.min(area.width,Math.max(240,Math.round(h*1.12))),height:Math.round(h+115)};
}
function viewport(bounds,area){
  if(bounds.x>=area.x&&bounds.y>=area.y&&bounds.x+bounds.width<=area.x+area.width&&bounds.y+bounds.height<=area.y+area.height)return null;
  return {left:Math.max(0,area.x-bounds.x),right:Math.min(bounds.width,area.x+area.width-bounds.x),top:Math.max(0,area.y-bounds.y),bottom:Math.min(bounds.height,area.y+area.height-bounds.y)};
}
function hitTest(point, bounds, hit, transform) {
  if(!hit||transform?.hidden)return false;
  let x=point.x-bounds.x,y=point.y-bounds.y;
  if(x<0 || y<0 || x>=bounds.width || y>=bounds.height)return false;
  if(hit.regions.some(r=>x>=r.x && x<=r.x+r.width && y>=r.y && y<=r.y+r.height))return true;
  if(transform?.side){
    const Peek=require('./edge-peek.js'),clip=transform.clip;
    if(x<clip.x||y<clip.y||x>=clip.x+clip.width||y>=clip.y+clip.height)return false;
    const sample=(x,y)=>{if(x<clip.x||y<clip.y||x>=clip.x+clip.width||y>=clip.y+clip.height)return false;const p=Peek.inverse(transform,x,y),r=hit.canvas,mx=Math.floor((p.x-r.x)/r.width*hit.width),my=Math.floor((p.y-r.y)/r.height*hit.height);return mx>=0&&my>=0&&mx<hit.width&&my<hit.height&&hit.mask[my*hit.width+mx]>20;};
    return sample(x,y)||[4,8].some(radius=>Array.from({length:12},(_,i)=>i*Math.PI/6).some(a=>sample(x+radius*Math.cos(a),y+radius*Math.sin(a))));
  }
  if(transform){x=transform.pivot.x+(x-transform.pivot.x-transform.x)/transform.scale;y=transform.pivot.y+(y-transform.pivot.y-transform.y)/transform.scale;}
  const r=hit.canvas;
  if(!r || x<r.x || y<r.y || x>=r.x+r.width || y>=r.y+r.height)return false;
  const mx=Math.min(hit.width-1,Math.floor((x-r.x)/r.width*hit.width));
  const my=Math.min(hit.height-1,Math.floor((y-r.y)/r.height*hit.height));
  return hit.mask[my*hit.width+mx]>20;
}
const silhouettes=new WeakMap();
function silhouette(hit,bounds){
  if(!hit?.canvas||!hit.frame||!hit.mask?.length)return {x:8,y:64,width:Math.max(1,bounds.width-16),height:Math.max(1,bounds.height-115)};
  let box=silhouettes.get(hit);
  if(!box){
    let left=hit.width,top=hit.height,right=-1,bottom=-1;
    for(let y=0;y<hit.height;y++)for(let x=0;x<hit.width;x++)if(hit.mask[y*hit.width+x]>20){left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);}
    const r=hit.canvas;box=right<left?{x:0,y:0,width:hit.frame.width,height:hit.frame.height}:{x:r.x+left/hit.width*r.width,y:r.y+top/hit.height*r.height,width:(right-left+1)/hit.width*r.width,height:(bottom-top+1)/hit.height*r.height};silhouettes.set(hit,box);
  }
  const sx=bounds.width/hit.frame.width,sy=bounds.height/hit.frame.height;
  return {x:box.x*sx,y:box.y*sy,width:box.width*sx,height:box.height*sy};
}
function displayForBounds(displays,bounds){
  let best=null,score=-1,nearest=Infinity;
  for(const d of displays){const a=d.bounds||d.workArea,overlap=Math.max(0,Math.min(bounds.x+bounds.width,a.x+a.width)-Math.max(bounds.x,a.x))*Math.max(0,Math.min(bounds.y+bounds.height,a.y+a.height)-Math.max(bounds.y,a.y));
    const cx=bounds.x+bounds.width/2,cy=bounds.y+bounds.height/2,distance=Math.hypot(cx-Math.max(a.x,Math.min(cx,a.x+a.width)),cy-Math.max(a.y,Math.min(cy,a.y+a.height)));
    if(overlap>score||overlap===score&&distance<nearest){best=d;score=overlap;nearest=distance;}
  }return best;
}
function clampVisible(bounds,area,visible){
  return {...bounds,x:Math.round(Math.max(area.x-visible.x,Math.min(bounds.x,area.x+area.width-visible.x-visible.width))),y:Math.round(Math.max(area.y-visible.y,Math.min(bounds.y,area.y+area.height-visible.y-visible.height)))};
}
function roamRange(bounds,area,mode='screen',anchor=bounds.x,visible={x:0,width:bounds.width}){const lo=area.x-visible.x,hi=Math.max(lo,area.x+area.width-visible.x-visible.width);anchor=Math.min(hi,Math.max(lo,anchor));return mode==='nearby'?{min:Math.max(lo,anchor-180),max:Math.min(hi,anchor+180)}:{min:lo,max:hi};}
function anchoredResize(bounds,size,area,visible,foot){const next={...size,x:bounds.x+(foot?foot.x*(1-size.width/bounds.width):(bounds.width-size.width)/2),y:bounds.y+(foot?foot.y*(1-size.height/bounds.height):bounds.height-size.height)};return visible?clampVisible(next,area,visible):clampBounds(next,area);}
module.exports={clampBounds,sizeFor,viewport,hitTest,roamRange,anchoredResize,silhouette,clampVisible,displayForBounds};

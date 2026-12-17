// Deterministic bounded layout; saved/fixed nodes never move during incremental loads.
type LayoutNodeInput = { id: string; name?: string };
type LayoutEdgeInput = { source: string; target: string };
type SavedPosition = { point: [number, number]; fixed?: boolean };
type LayoutRequest = { nodes: LayoutNodeInput[]; edges: LayoutEdgeInput[]; positions?: Record<string, SavedPosition>; locked?: string[]; token?: number };
type LayoutNode = { id: string; x: number; y: number; fixed: boolean; locked: boolean; width: number };

self.onmessage = ({ data }: MessageEvent<LayoutRequest>) => {
 const {nodes,edges,positions={},locked=[],token}=data;if(!Array.isArray(nodes)||nodes.length>300||!Array.isArray(edges)||edges.length>2000)return;
 const count=nodes.length,index=new Map(nodes.map((n,i)=>[n.id,i])),locks=new Set(locked);
 const ns: LayoutNode[] = nodes.map((n,i)=>{const p=positions[n.id];return {id:n.id,x:p?.point[0]??Math.cos(i*2.399963)*Math.sqrt((i+1)/Math.max(count,1))*Math.max(240,Math.sqrt(count)*100),y:p?.point[1]??Math.sin(i*2.399963)*Math.sqrt((i+1)/Math.max(count,1))*Math.max(240,Math.sqrt(count)*100),fixed:!!p?.fixed,locked:!!p?.fixed||locks.has(n.id),width:Math.max(110,Math.min(210,(n.name?.length||4)*15))};});
 const links=edges.map(e=>[index.get(e.source),index.get(e.target)]).filter(e=>e.every(i=>i!==undefined)),degree=new Uint16Array(count);for(const [a,b]of links){degree[a]++;degree[b]++;}
 const steps=count<=40?340:220;
 for(let step=0;step<steps;step++){
  const dx=new Float64Array(count),dy=new Float64Array(count),cool=1-step/(steps+30);
  for(let i=0;i<count;i++)for(let j=i+1;j<count;j++){
   let x=ns[i].x-ns[j].x,y=ns[i].y-ns[j].y;if(Math.abs(x)+Math.abs(y)<.01){x=(i%2?1:-1)*.1;y=.1;}
   const d2=Math.max(1,x*x+y*y),d=Math.sqrt(d2),f=Math.min(9,22000/d2);dx[i]+=x/d*f;dy[i]+=y/d*f;dx[j]-=x/d*f;dy[j]-=y/d*f;
   const minX=(ns[i].width+ns[j].width)/2+24,minY=122;
   if(Math.abs(x)<minX&&Math.abs(y)<minY){if(Math.abs(x)/minX>Math.abs(y)/minY){const push=Math.sign(x)*(minX-Math.abs(x))*.12;dx[i]+=push;dx[j]-=push;}else{const push=Math.sign(y||1)*(minY-Math.abs(y))*.12;dy[i]+=push;dy[j]-=push;}}
  }
  for(const [i,j]of links){const x=ns[j].x-ns[i].x,y=ns[j].y-ns[i].y,d=Math.max(1,Math.hypot(x,y)),f=(d-195)*.014;dx[i]+=x/d*f;dy[i]+=y/d*f;dx[j]-=x/d*f;dy[j]-=y/d*f;}
  ns.forEach((n,i)=>{if(!n.locked){n.x+=Math.max(-15,Math.min(15,dx[i]-n.x*.0008))*cool;n.y+=Math.max(-15,Math.min(15,dy[i]-n.y*.0008))*cool;}});
 }
 const connected=ns.filter((n,i)=>degree[i]),orphans=ns.filter((n,i)=>!degree[i]&&!n.locked);
 if(connected.length&&orphans.length){const top=Math.min(...connected.map(n=>n.y)),left=Math.max(...connected.map(n=>n.x))+220,cols=Math.max(1,Math.ceil(Math.sqrt(orphans.length*.6)));orphans.forEach((n,i)=>{n.x=left+i%cols*210;n.y=top+Math.floor(i/cols)*145;});}
 self.postMessage({token,positions:{...positions,...Object.fromEntries(ns.map(n=>[n.id,{point:[n.x,n.y],fixed:n.fixed}]))}});
};

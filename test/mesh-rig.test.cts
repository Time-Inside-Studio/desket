// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const R=require('../dist/runtime/mesh-rig.js'),config=require('../assets/rigs/work-front-v1.json');
const mesh=R.build(config),near=(a,b)=>assert.ok(Math.abs(a-b)<1e-8,`${a} != ${b}`);
test('mesh weights are finite, nonnegative and sum to one',()=>{
  for(const v of mesh.vertices){assert.ok(v.weights.every(w=>Number.isFinite(w.weight)&&w.weight>=0));near(v.weights.reduce((sum,w)=>sum+w.weight,0),1);}
  for(const tri of mesh.triangles)assert.ok(tri.every(i=>i>=0&&i<mesh.vertices.length));
});
test('neutral skinning preserves every source point and feet stay planted at idle',()=>{
  const f=R.deform(mesh,{});f.vertices.forEach((p,i)=>p.forEach((v,j)=>near(v,mesh.vertices[i].source[j])));
  const idle=R.deform(mesh,R.sample(config,{time:1}));
  mesh.vertices.forEach((v,i)=>{if(v.source[1]>=740)idle.vertices[i].forEach((p,j)=>near(p,v.source[j]));});
});
test('head is rigid and hip hand follows pelvis, not loose arm',()=>{
  assert.deepEqual(R.weights(config,250,120),[{bone:'head',weight:1}]);
  const a=R.matrices(config,{pelvis:{x:2},looseArm:{angle:.2}});
  near(R.point(a.hipArm,[395,400])[0],397);
  assert.notDeepEqual(a.looseArm,a.hipArm);
});
test('phase depends on displacement; pause freezes phase, amount and breathing',()=>{
  const p=new R.Player(config);p.step({dt:.1,walking:true,distance:3});near(p.phase,.25);
  p.step({dt:.1,walking:true,distance:0});near(p.phase,.25);
  const before=[p.time,p.phase,p.amount],pose=p.step({dt:.1,distance:5,walking:true,paused:true});
  assert.deepEqual([p.time,p.phase,p.amount],before);assert.deepEqual(pose,R.sample(config,{time:p.time,phase:p.phase,amount:p.amount}));
  p.step({dt:.1,distance:-3,walking:true});near(p.phase,0);
});
test('gait eases out without advancing phase; speed scales with displayed size',()=>{
  const p=new R.Player(config);for(let i=0;i<4;i++)p.step({dt:.1,walking:true,distance:.3});
  const phase=p.phase;for(let i=0;i<4;i++)p.step({dt:.1,walking:false});near(p.amount,0);near(p.phase,phase);
  near(p.speed(.5),5);near(p.speed(0),0);assert.deepEqual(p.step({neutral:true}),{});
});
test('animation loop closes and triangles retain positive area at maximum motion',()=>{
  for(let i=0;i<=24;i++){
    const f=R.deform(mesh,R.sample(config,{phase:i/24,time:i/24,amount:1}));
    for(const tri of mesh.triangles){const [a,b,c]=tri.map(n=>f.vertices[n]);assert.ok((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0,'inverted triangle');}
  }
  const a=R.deform(mesh,R.sample(config,{phase:0,amount:1,idle:false})),b=R.deform(mesh,R.sample(config,{phase:1,amount:1,idle:false}));
  a.vertices.forEach((p,i)=>p.forEach((v,j)=>near(v,b.vertices[i][j])));
});
test('triangle affine maps all source vertices exactly',()=>{
  const a=[[0,0],[2,0],[0,3]],b=[[10,20],[14,20],[10,29]],m=R.affine(a,b);
  a.forEach((p,i)=>R.point(m,p).forEach((v,j)=>near(v,b[i][j])));
  assert.equal(R.affine([[0,0],[0,0],[0,0]],b),null);
});
test('each support foot cancels window displacement at full gait amplitude',()=>{
  for(const [id,offset,x] of [['leftFoot',0,157],['rightFoot',.5,332]]){
    const positions=[.1,.2,.3,.4].map(p=>{
      const phase=p+offset,pose=R.sample(config,{phase,amount:1,idle:false});
      const foot=R.point(R.matrices(config,pose)[id],[x,750]);near(foot[1],750);
      return foot[0]+config.motion.stridePixels*phase;
    });positions.forEach(v=>near(v,positions[0]));
  }
});
test('right foot eases into lift and landing without changing the established left leg',()=>{
  const old=structuredClone(config);delete old.legChains[1].swing;
  const footAt=phase=>{
    const bone=config.bones.find(b=>b.id==='rightFoot');
    return R.point(R.matrices(config,R.sample(config,{phase,amount:1,idle:false})).rightFoot,bone.contact);
  };
  const e=1e-6;
  for(const phase of [0,.5,1]){
    const before=footAt(phase-e),p=footAt(phase),after=footAt(phase+e);
    const incoming=p.map((v,j)=>(v-before[j])/e),outgoing=p.map((v,j)=>(after[j]-v)/e);
    for(let j=0;j<2;j++)assert.ok(Math.abs(incoming[j]-outgoing[j])<.001,'foot velocity jumped at contact');
    assert.ok(Math.abs(incoming[1])<.001&&Math.abs(outgoing[1])<.001,'vertical speed at contact');
  }
  const ankle=config.bones.find(b=>b.id==='rightFoot');
  near(footAt(.25)[1],ankle.contact[1]-config.motion.amplitude.footLift*.8);
  let peak=0,oldPeak=0;
  for(let i=0;i<=120;i++){
    const params={phase:i/120,amount:1,idle:false},a=R.sample(config,params),b=R.sample(old,params);
    for(const id of ['leftLeg','leftShin','leftFoot'])assert.deepEqual(a[id],b[id]);
    peak=Math.max(peak,Math.abs(a.rightShin.angle));oldPeak=Math.max(oldPeak,Math.abs(b.rightShin.angle));
  }
  assert.ok(peak<oldPeak,'right knee should not compensate with a larger bend');
});
test('only narrow knee and ankle bands blend; leg interiors have one bone',()=>{
  for(const leg of config.legChains){
    const knee=config.bones.find(b=>b.id===leg.shin).pivot[1],ankle=config.bones.find(b=>b.id===leg.foot).pivot[1];
    const zones=[[leg.thigh,leg.hipBlend[1],knee-leg.kneeBand],[leg.shin,knee+leg.kneeBand,ankle-leg.ankleBand],[leg.foot,ankle+leg.ankleBand,config.height]];
    for(const [id,lo,hi] of zones){
      for(const x of [leg.x[1],(leg.x[1]+leg.x[2])/2,leg.x[2]])for(const y of [lo,(lo+hi)/2,hi])assert.deepEqual(R.weights(config,x,y),[{bone:id,weight:1}]);
    }
    const x=(leg.x[1]+leg.x[2])/2;
    assert.equal(R.weights(config,x,knee).length,2);assert.equal(R.weights(config,x,ankle).length,2);
    for(const y of [knee-leg.kneeBand,knee+leg.kneeBand,ankle-leg.ankleBand,ankle+leg.ankleBand])assert.ok(mesh.vertices.some(v=>v.source[1]===y),'missing joint boundary row');
  }
});
test('actual rigid mesh triangles preserve all edge lengths under gait and manual joint rotations',()=>{
  const ids=config.legChains.flatMap(l=>[l.thigh,l.shin,l.foot]),counts=Object.fromEntries(ids.map(id=>[id,0]));
  const tris=mesh.triangles.filter(tri=>{
    const ws=tri.map(i=>mesh.vertices[i].weights),id=ws[0][0].bone;
    if(!ids.includes(id)||!ws.every(w=>w.length===1&&w[0].bone===id&&w[0].weight===1))return false;
    counts[id]++;return true;
  });
  assert.ok(Object.values(counts).every(n=>n>0),'every rigid segment must contain rendered triangles');
  const poses=Array.from({length:25},(_,i)=>R.sample(config,{phase:i/24,amount:1}));
  poses.push({root:{angle:.1,x:3,y:-2},pelvis:{angle:-.04},leftLeg:{angle:.03},leftShin:{angle:-.08},leftFoot:{angle:.04},rightShin:{angle:.07},rightFoot:{angle:-.03}});
  for(const pose of poses){
    const f=R.deform(mesh,pose);
    for(const tri of tris)for(let j=0;j<3;j++){
      const i=tri[j],k=tri[(j+1)%3],a=mesh.vertices[i].source,b=mesh.vertices[k].source,p=f.vertices[i],q=f.vertices[k];
      near(Math.hypot(p[0]-q[0],p[1]-q[1]),Math.hypot(a[0]-b[0],a[1]-b[1]));
    }
  }
});
test('IK keeps joint attachments connected, bone lengths fixed and feet level throughout blending',()=>{
  for(const amount of [0,.2,.6,1])for(let i=0;i<=120;i++){
    const pose=R.sample(config,{phase:i/120,amount,idle:false}),m=R.matrices(config,pose);
    for(const leg of config.legChains){
      const [h,k,a]=[leg.thigh,leg.shin,leg.foot].map(id=>config.bones.find(b=>b.id===id).pivot);
      const hip=R.point(m[leg.thigh],h),knee=R.point(m[leg.shin],k),ankle=R.point(m[leg.foot],a);
      R.point(m[leg.thigh],k).forEach((v,j)=>near(v,knee[j]));R.point(m[leg.shin],a).forEach((v,j)=>near(v,ankle[j]));
      near(Math.hypot(knee[0]-hip[0],knee[1]-hip[1]),Math.hypot(k[0]-h[0],k[1]-h[1]));
      near(Math.hypot(ankle[0]-knee[0],ankle[1]-knee[1]),Math.hypot(a[0]-k[0],a[1]-k[1]));
      [1,0,0,1].forEach((v,j)=>near(m[leg.foot][j],v));
      assert.ok(Math.hypot(pose[leg.thigh].x||0,pose[leg.thigh].y||0)<1e-8,'default targets must be reachable without hip correction');
    }
  }
});
test('unsupported appearance is rejected instead of changing outfit',()=>{
  const s={pose:'standing',outfit:'work',waist:'none',shoes:false};assert.ok(R.compatible(config,s));
  for(const patch of [{pose:'sitting'},{pose:'back-standing'},{outfit:'casual'},{waist:'toolbag'},{shoes:true},{mode:'custom'}])assert.equal(R.compatible(config,{...s,...patch}),false);
});
test('invalid grid, hierarchy, region and motion fail fast',()=>{
  for(const mutate of [c=>c.grid.rows=0,c=>c.bones[1].parent='unknown',c=>c.bones[1].parent=null,c=>c.regions[0].radius[0]=0,c=>c.motion.stridePixels=0,c=>c.motion.amplitude.footLift=-1,c=>delete c.legChains,c=>c.legChains[0].kneeBand=0,c=>c.legChains[0].ankleBand=200,c=>c.legChains[0].shin='head',c=>c.legChains[0].x[3]=300,c=>c.bones.find(b=>b.id==='leftFoot').parent='root',c=>c.legChains[1].swing.liftScale=-1,c=>c.legChains[1].swing.smoothContacts='yes']){const c=structuredClone(config);mutate(c);assert.throws(()=>R.build(c),/Invalid mesh rig/);}
  assert.throws(()=>new R.Player(config).step({distance:NaN}),/Invalid animation step/);
});
test('source file matches logical canvas and no production integration is enabled',()=>{
  const png=fs.readFileSync(path.join(__dirname,'../assets',config.source));assert.equal(png.readUInt32BE(16),config.width);assert.equal(png.readUInt32BE(20),config.height);
  assert.equal(config.status,'prototype-not-production-approved');
});
test('neutral draw bypasses the GPU; unavailable graphics reports failure to caller',()=>{
  let draws=0;
  const ctx={drawImage(){draws++;},canvas:{ownerDocument:{createElement(){return {getContext(){return null;}};}}}};
  R.draw(ctx,{},mesh,R.deform(mesh,{}));assert.equal(draws,1);
  assert.throws(()=>R.draw(ctx,{},mesh,R.deform(mesh,R.sample(config,{time:1}))),/WebGL unavailable/);
});
test('editable clips loop or return to neutral with bounded, smooth key sampling',()=>{
  for(const [id,clip] of Object.entries(config.clips)){
    for(const time of [0,clip.duration,clip.duration*2])for(const channels of Object.values(R.sampleClip(config,id,time)))for(const value of Object.values(channels))near(value,0);
    if(clip.loop)assert.deepEqual(R.sampleClip(config,id,.2*clip.duration),R.sampleClip(config,id,1.2*clip.duration));
    else for(const channels of Object.values(R.sampleClip(config,id,clip.duration+1)))for(const value of Object.values(channels))near(value,0);
    for(const track of clip.tracks)for(const [phase,value] of track.keys){
      near(R.sampleClip(config,id,phase*clip.duration)[track.bone][track.channel],value);
      const e=1e-6,a=R.sampleClip(config,id,phase*clip.duration-e)[track.bone][track.channel],b=R.sampleClip(config,id,phase*clip.duration+e)[track.bone][track.channel];
      assert.ok(Math.abs((b-a)/(2*e))<.001,'keyframe velocity should ease to zero');
    }
  }
  assert.deepEqual(R.sampleClip(config,'missing',1),{});
});
test('clip playback freezes, seeks, restarts and blends out without a switch jump',()=>{
  const p=new R.ClipPlayer(config);p.select('tail-happy');for(let i=0;i<4;i++)p.step({dt:.1});
  const before={pose:p.pose(),time:p.time,blend:p.blend};assert.deepEqual(p.step({dt:.1,paused:true}),before.pose);near(p.time,before.time);near(p.blend,before.blend);
  p.select('nod');assert.deepEqual(R.matrices(config,p.pose()),R.matrices(config,before.pose));
  for(let i=0;i<4;i++)p.step({dt:.1});
  assert.equal(p.pose().tail,undefined);p.seek(.35);near(p.progress(),.35);near(p.pose().head.y,1.5);
  p.select('nod',true);near(p.time,0);near(p.blend,0);
  p.select('missing');for(let i=0;i<4;i++)p.step({dt:.1});assert.deepEqual(p.pose(),{});
  const optional=structuredClone(config);delete optional.clips;assert.deepEqual(new R.ClipPlayer(optional).step({dt:.1}),{});
});
test('clip overlays preserve gait, rigid face and planted feet; all combinations keep mesh orientation',()=>{
  const original=R.sample(config,{phase:.25,amount:1}),copy=structuredClone(original);
  R.overlay(original,R.sampleClip(config,'nod',.56));assert.deepEqual(original,copy);
  for(const [id,clip] of Object.entries(config.clips))for(const amount of [0,1])for(let i=0;i<=60;i++){
    const base=R.sample(config,{phase:i/60,amount,time:i/60}),pose=R.overlay(base,R.sampleClip(config,id,i/60*clip.duration));
    for(const leg of config.legChains)for(const bone of [leg.thigh,leg.shin,leg.foot])assert.deepEqual(pose[bone],base[bone]);
    const f=R.deform(mesh,pose);
    for(const tri of mesh.triangles){const [a,b,c]=tri.map(n=>f.vertices[n]);assert.ok((b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0])>0,`${id}: inverted triangle`);}
    for(const v of mesh.vertices.filter(v=>v.source[1]<180))assert.deepEqual(v.weights,[{bone:'head',weight:1}]);
    const b=R.bounds(f);assert.ok(b.left>=-16&&b.right<=config.width+16&&b.top>=-16&&b.bottom<=config.height+16,'clip exceeds padded surface');
  }
});
test('malformed clips fail fast',()=>{
  for(const mutate of [c=>c.clips=null,c=>c.clips.nod.duration=0,c=>c.clips.nod.tracks[0].bone='missing',c=>c.clips.nod.tracks[0].channel='scale',c=>c.clips.nod.tracks[0].keys[1][1]=.5,c=>c.clips.nod.tracks[0].keys[1][0]=0,c=>c.clips.nod.tracks[0].keys[0][1]=1]){
    const c=structuredClone(config);mutate(c);assert.throws(()=>R.validate(c),/Invalid mesh rig/);
  }
});

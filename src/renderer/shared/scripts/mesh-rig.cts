// @ts-nocheck — Legacy browser script or shared CommonJS module.
(function(root,factory){
  if(typeof module==='object'&&module.exports)module.exports=factory();else root.DesketMeshRig=factory();
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  const identity=()=>[1,0,0,1,0,0],clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
  function multiply(a,b){return [a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]];}
  function point(m,p){return [m[0]*p[0]+m[2]*p[1]+m[4],m[1]*p[0]+m[3]*p[1]+m[5]];}
  function validate(config){
    const fail=message=>{throw new Error('Invalid mesh rig: '+message);};
    if(config?.version!==1||![config.width,config.height].every(v=>Number.isFinite(v)&&v>0))fail('size/version');
    if(!config.grid||![config.grid.columns,config.grid.rows].every(v=>Number.isInteger(v)&&v>=2&&v<=64))fail('grid');
    if(!config.motion||!['cycleSeconds','stridePixels','blendSeconds'].every(k=>Number.isFinite(config.motion[k])&&config.motion[k]>0))fail('motion');
    if(!config.motion.amplitude||!['pelvisSway','bodyRise','breath','headCounterSway','looseArmRadians','footLift','tailRadians'].every(k=>Number.isFinite(config.motion.amplitude[k])&&config.motion.amplitude[k]>=0))fail('amplitude');
    if(!Array.isArray(config.bones)||!config.bones.length)fail('bones');
    const seen=new Set();
    for(const b of config.bones){
      if(!b.id||seen.has(b.id)||b.parent!==null&&!seen.has(b.parent)||!Array.isArray(b.pivot)||b.pivot.length!==2||!b.pivot.every(Number.isFinite))fail('bone hierarchy');
      seen.add(b.id);
    }
    if(config.bones[0].id!=='root'||config.bones[0].parent!==null||config.bones.slice(1).some(b=>b.parent===null))fail('root');
    for(const id of ['root','pelvis','chest','head','looseArm','hipArm','leftLeg','rightLeg','leftFoot','rightFoot','tail'])if(!seen.has(id))fail('missing '+id);
    if(!Array.isArray(config.regions))fail('regions');
    for(const r of config.regions)if(!seen.has(r.bone)||!Array.isArray(r.center)||r.center.length!==2||!r.center.every(Number.isFinite)||!Array.isArray(r.radius)||r.radius.length!==2||!r.radius.every(v=>Number.isFinite(v)&&v>0)||!Number.isFinite(r.strength)||r.strength<=0)fail('region');
    if(!Array.isArray(config.legChains)||config.legChains.length!==2)fail('leg chains');
    const used=new Set();
    for(const leg of config.legChains){
      const bones=[leg.thigh,leg.shin,leg.foot].map(id=>config.bones.find(b=>b.id===id));
      if(bones.some(b=>!b||used.has(b.id)))fail('leg bones');
      bones.forEach(b=>used.add(b.id));
      const [hip,knee,ankle]=bones;
      if(hip.parent!=='pelvis'||knee.parent!==hip.id||ankle.parent!==knee.id)fail('leg hierarchy');
      if(!Array.isArray(leg.x)||leg.x.length!==4||!leg.x.every((v,i)=>Number.isFinite(v)&&v>=0&&v<=config.width&&(!i||v>=leg.x[i-1]))||leg.x[1]>=leg.x[2])fail('leg envelope');
      if(!Array.isArray(leg.hipBlend)||leg.hipBlend.length!==2||!leg.hipBlend.every(Number.isFinite)||leg.hipBlend[0]>=leg.hipBlend[1]||!['kneeBand','ankleBand'].every(k=>Number.isFinite(leg[k])&&leg[k]>0)||leg.hipBlend[1]>=knee.pivot[1]-leg.kneeBand||knee.pivot[1]+leg.kneeBand>=ankle.pivot[1]-leg.ankleBand||ankle.pivot[1]+leg.ankleBand>config.height)fail('joint bands');
      const u=[knee.pivot[0]-hip.pivot[0],knee.pivot[1]-hip.pivot[1]],v=[ankle.pivot[0]-knee.pivot[0],ankle.pivot[1]-knee.pivot[1]];
      if(Math.abs(u[0]*v[1]-u[1]*v[0])<1e-6||!Number.isFinite(leg.offset))fail('leg rest bend');
      if(!Array.isArray(ankle.contact)||ankle.contact.length!==2||!ankle.contact.every(Number.isFinite))fail('foot contact');
      if(leg.swing&&(!Number.isFinite(leg.swing.liftScale)||leg.swing.liftScale<0||leg.swing.liftScale>1||typeof leg.swing.smoothContacts!=='boolean'))fail('leg swing');
    }
    const envelopes=config.legChains.map(l=>l.x).sort((a,b)=>a[0]-b[0]);
    if(envelopes[0][3]>envelopes[1][0])fail('overlapping leg envelopes');
    if(config.clips!==undefined){
      if(!config.clips||typeof config.clips!=='object'||Array.isArray(config.clips))fail('clips');
      for(const [id,clip] of Object.entries(config.clips)){
        if(!id||id==='none'||!clip||!Number.isFinite(clip.duration)||clip.duration<=0||typeof clip.loop!=='boolean'||!Array.isArray(clip.tracks)||!clip.tracks.length)fail('clip');
        const channels=new Set();
        for(const track of clip.tracks){
          if(!track||typeof track!=='object')fail('clip track');
          const key=track.bone+':'+track.channel;
          if(!seen.has(track.bone)||!['x','y','angle'].includes(track.channel)||channels.has(key)||!Array.isArray(track.keys)||track.keys.length<2)fail('clip track');channels.add(key);
          if(!track.keys.every((k,i)=>Array.isArray(k)&&k.length===2&&k.every(Number.isFinite)&&k[0]>=0&&k[0]<=1&&(!i||k[0]>track.keys[i-1][0])&&Math.abs(k[1])<=(track.channel==='angle'?0.08:4)))fail('clip keys');
          const first=track.keys[0],last=track.keys[track.keys.length-1];
          if(first[0]!==0||last[0]!==1||first[1]!==0||last[1]!==0)fail('clip neutral endpoints');
        }
      }
    }
    return config;
  }
  const ease=t=>t*t*(3-2*t);
  function sampleClip(config,id,time=0){
    if(!Number.isFinite(time))throw new Error('Invalid clip time');
    const clip=Object.hasOwn(config.clips||{},id)?config.clips[id]:null;
    if(!clip)return {};
    const t=clip.loop?((time/clip.duration%1)+1)%1:clamp(time/clip.duration,0,1),pose={};
    for(const track of clip.tracks){
      const i=track.keys.findIndex(k=>k[0]>=t),b=track.keys[Math.max(0,i)],a=track.keys[Math.max(0,i-1)];
      const value=a===b?a[1]:a[1]+(b[1]-a[1])*ease((t-a[0])/(b[0]-a[0]));
      (pose[track.bone]||={})[track.channel]=value;
    }
    return pose;
  }
  function overlay(base,addition,strength=1){
    const pose={...base};strength=clamp(strength,0,1);
    for(const [id,values] of Object.entries(addition)){
      pose[id]={...pose[id]};for(const [channel,value] of Object.entries(values))pose[id][channel]=(pose[id][channel]||0)+value*strength;
    }
    return pose;
  }
  class ClipPlayer{
    constructor(config){this.config=validate(config);this.id='none';this.time=0;this.blend=1;this.from={};}
    pose(){
      const next=sampleClip(this.config,this.id,this.time),mix=ease(this.blend),result={};
      for(const id of new Set([...Object.keys(this.from),...Object.keys(next)])){
        const a=this.from[id]||{},b=next[id]||{};result[id]={};
        for(const key of new Set([...Object.keys(a),...Object.keys(b)]))result[id][key]=(a[key]||0)*(1-mix)+(b[key]||0)*mix;
      }
      return result;
    }
    select(id,restart=false){
      id=Object.hasOwn(this.config.clips||{},id)?id:'none';if(id===this.id&&!restart)return;
      this.from=this.pose();this.id=id;this.time=0;this.blend=0;
    }
    seek(phase){
      if(!Number.isFinite(phase))throw new Error('Invalid clip phase');
      this.time=clamp(phase,0,1)*(this.config.clips?.[this.id]?.duration||0);this.blend=1;this.from={};
    }
    step({dt=0,paused=false}={}){
      if(!Number.isFinite(dt))throw new Error('Invalid clip step');
      if(!paused){dt=clamp(dt,0,.1);this.time+=dt;this.blend=Math.min(1,this.blend+dt/this.config.motion.blendSeconds);if(this.blend===1)this.from={};}
      return this.pose();
    }
    progress(){const clip=this.config.clips?.[this.id];return clip?(clip.loop?this.time%clip.duration/clip.duration:clamp(this.time/clip.duration,0,1)):0;}
  }
  function ramp(value,start,end){return start===end?(value>=end?1:0):clamp((value-start)/(end-start),0,1);}
  function weights(config,x,y){
    // Keep the whole face rigid; blend into the chest only below the neck.
    if(y<=180)return [{bone:'head',weight:1}];
    const head=clamp((250-y)/70,0,1),scores=new Map([['root',0.015]]),rigid=[];
    const legBones=new Set(config.legChains.flatMap(l=>[l.thigh,l.shin,l.foot]));
    // Gaussian falloff is useful for cloth, but never for a rigid leg segment.
    for(const r of config.regions){if(legBones.has(r.bone))continue;const d=((x-r.center[0])/r.radius[0])**2+((y-r.center[1])/r.radius[1])**2;scores.set(r.bone,(scores.get(r.bone)||0)+r.strength*Math.exp(-d*2)*(1-ramp(y,720,738)));}
    let covered=0;
    for(const leg of config.legChains){
      const knee=config.bones.find(b=>b.id===leg.shin).pivot[1],ankle=config.bones.find(b=>b.id===leg.foot).pivot[1];
      const envelope=ramp(x,leg.x[0],leg.x[1])*(1-ramp(x,leg.x[2],leg.x[3]))*ramp(y,...leg.hipBlend);
      const k=ramp(y,knee-leg.kneeBand,knee+leg.kneeBand),a=ramp(y,ankle-leg.ankleBand,ankle+leg.ankleBand);
      rigid.push({bone:leg.thigh,weight:envelope*(1-k)},{bone:leg.shin,weight:envelope*k*(1-a)},{bone:leg.foot,weight:envelope*a});covered+=envelope;
    }
    const sum=[...scores.values()].reduce((a,b)=>a+b,0),result=[];
    for(const [bone,value] of scores)result.push({bone,weight:value/sum*(1-head)*(1-covered)});
    result.push({bone:'head',weight:head*(1-covered)},...rigid);
    return result.filter(w=>w.weight>0);
  }
  function build(config){
    validate(config);const vertices=[],triangles=[],{columns,rows}=config.grid;
    // Put edges exactly on joint-band boundaries: triangles inside a calf or
    // foot then have one rigid transform, including their interpolated pixels.
    const sorted=values=>[...new Set(values)].sort((a,b)=>a-b);
    const xs=sorted([...Array.from({length:columns+1},(_,i)=>i/columns*config.width),...config.legChains.flatMap(l=>l.x)]);
    const ys=sorted([...Array.from({length:rows+1},(_,i)=>i/rows*config.height),180,720,738,...config.legChains.flatMap(l=>{
      const knee=config.bones.find(b=>b.id===l.shin).pivot[1],ankle=config.bones.find(b=>b.id===l.foot).pivot[1];return [...l.hipBlend,knee-l.kneeBand,knee+l.kneeBand,ankle-l.ankleBand,ankle+l.ankleBand];
    })]);
    for(const y of ys)for(const x of xs)vertices.push({source:[x,y],weights:weights(config,x,y)});
    for(let y=0;y<ys.length-1;y++)for(let x=0;x<xs.length-1;x++){const a=y*xs.length+x,b=a+1,c=a+xs.length,d=c+1;triangles.push([a,b,d],[a,d,c]);}
    return {config,vertices,triangles};
  }
  function matrices(config,pose={}){
    const result={};
    for(const b of config.bones){
      const p=pose[b.id]||{},angle=p.angle||0,c=Math.cos(angle),s=Math.sin(angle),[x,y]=b.pivot;
      const local=[c,s,-s,c,x-c*x+s*y+(p.x||0),y-s*x-c*y+(p.y||0)];
      result[b.id]=multiply(b.parent===null?identity():result[b.parent],local);
    }
    return result;
  }
  function deform(mesh,pose={}){
    const transforms=matrices(mesh.config,pose),vertices=mesh.vertices.map(v=>{
      const p=[0,0];for(const w of v.weights){const q=point(transforms[w.bone],v.source);p[0]+=q[0]*w.weight;p[1]+=q[1]*w.weight;}return p;
    });return {vertices,transforms};
  }
  function solveLeg(config,leg,pelvis,target){
    const [h,k,a]=[leg.thigh,leg.shin,leg.foot].map(id=>config.bones.find(b=>b.id===id).pivot);
    const u=[k[0]-h[0],k[1]-h[1]],v=[a[0]-k[0],a[1]-k[1]],l1=Math.hypot(...u),l2=Math.hypot(...v);
    const hip=[h[0]+pelvis.x,h[1]+pelvis.y],end=[a[0]+target.x,a[1]+target.y];
    let dx=end[0]-hip[0],dy=end[1]-hip[1],d=Math.hypot(dx,dy);
    // Keep bone lengths fixed even if a future target exceeds reach. Move the
    // thigh attachment slightly, rather than scaling the calf or detaching foot.
    const rest=Math.hypot(a[0]-h[0],a[1]-h[1]),direction=d>1e-9?[dx/d,dy/d]:[(a[0]-h[0])/rest,(a[1]-h[1])/rest];
    const reach=clamp(d,Math.abs(l1-l2)+1e-6,l1+l2-1e-6),correction=[dx-direction[0]*reach,dy-direction[1]*reach];
    dx-=correction[0];dy-=correction[1];d=reach;
    const bend=Math.sign(u[0]*v[1]-u[1]*v[0]);
    const upper=Math.atan2(dy,dx)-bend*Math.acos(clamp((l1*l1+d*d-l2*l2)/(2*l1*d),-1,1));
    const lower=Math.atan2(dy-l1*Math.sin(upper),dx-l1*Math.cos(upper));
    const thighAngle=upper-Math.atan2(u[1],u[0]),shinAngle=lower-Math.atan2(v[1],v[0])-thighAngle;
    return {[leg.thigh]:{x:correction[0],y:correction[1],angle:thighAngle},[leg.shin]:{angle:shinAngle},[leg.foot]:{angle:-thighAngle-shinAngle}};
  }
  function sample(config,{time=0,phase=0,amount=0,idle=true}={}){
    amount=clamp(amount,0,1);const s=Math.sin(phase*Math.PI*2),breath=idle?Math.sin(time*Math.PI*2/4.8):0,g=config.motion.amplitude;
    const foot=leg=>{
      const q=((phase+leg.offset)%1+1)%1,L=config.motion.stridePixels;
      if(q<.5)return {x:(L/4-L*q)*amount,y:0};
      const t=(q-.5)*2,lift=Math.sin(t*Math.PI),swing=leg.swing;
      // Match support velocity at both ends, and touch down with zero vertical
      // speed. Keep the other leg's established trajectory unchanged.
      if(swing?.smoothContacts)return {x:(-L/4+L/2*(-t+6*t*t-4*t*t*t))*amount,y:-lift*lift*g.footLift*swing.liftScale*amount};
      return {x:(-L/4+L/2*t-L/(Math.PI*2)*Math.sin(t*Math.PI*2))*amount,y:-lift*g.footLift*(swing?.liftScale??1)*amount};
    };
    const pelvis={x:s*g.pelvisSway*amount,y:-Math.abs(s)*g.bodyRise*amount};
    return {
      pelvis,
      chest:{y:-breath*g.breath,angle:breath*0.001+s*0.0015*amount},
      head:{x:-s*g.headCounterSway*amount,angle:-s*0.0015*amount},
      looseArm:{angle:s*g.looseArmRadians*amount},hipArm:{},
      ...Object.assign({},...config.legChains.map(leg=>amount?solveLeg(config,leg,pelvis,foot(leg)):{[leg.thigh]:{},[leg.shin]:{},[leg.foot]:{}})),
      tail:{angle:(idle?Math.sin(time*1.7)*0.003:0)+Math.sin(phase*Math.PI*2-0.7)*g.tailRadians*amount}
    };
  }
  class Player{
    constructor(config){this.config=validate(config);this.phase=0;this.amount=0;this.time=0;}
    step({dt=0,distance=0,gaitScale=1,walking=false,paused=false,neutral=false}={}){
      if(![dt,distance,gaitScale].every(Number.isFinite))throw new Error('Invalid animation step');
      if(neutral)return {};
      if(paused)return sample(this.config,{time:this.time,phase:this.phase,amount:this.amount});
      dt=clamp(dt,0,0.1);this.time+=dt;
      const target=walking?1:0,change=dt/this.config.motion.blendSeconds;
      this.amount+=clamp(target-this.amount,-change,change);
      if(walking)this.phase=((this.phase+distance/(this.config.motion.stridePixels*Math.max(.05,gaitScale)))%1+1)%1;
      return sample(this.config,{time:this.time,phase:this.phase,amount:this.amount});
    }
    speed(scale=1){return this.config.motion.stridePixels/this.config.motion.cycleSeconds*Math.max(0,scale);}
  }
  function compatible(config,s){return !!s&&Object.entries(config.compatible).every(([key,value])=>s[key]===value)&&s.mode!=='custom';}
  function affine(src,dst){
    const [a,b,c]=src,[p,q,r]=dst,den=(b[0]-a[0])*(c[1]-a[1])-(c[0]-a[0])*(b[1]-a[1]);
    if(Math.abs(den)<1e-9)return null;
    const u=[(c[1]-a[1])/den,-(b[1]-a[1])/den,-(c[0]-a[0])/den,(b[0]-a[0])/den];
    const dx=q[0]-p[0],ex=r[0]-p[0],dy=q[1]-p[1],ey=r[1]-p[1];
    const m=[dx*u[0]+ex*u[1],dy*u[0]+ey*u[1],dx*u[2]+ex*u[3],dy*u[2]+ey*u[3],0,0];
    m[4]=p[0]-m[0]*a[0]-m[2]*a[1];m[5]=p[1]-m[1]*a[0]-m[3]*a[1];return m;
  }
  class Surface{
    constructor(mesh,document){
      this.mesh=mesh;this.padding=16;this.canvas=document.createElement('canvas');
      this.canvas.width=mesh.config.width+32;this.canvas.height=mesh.config.height+32;
      const gl=this.canvas.getContext('webgl',{alpha:true,premultipliedAlpha:true,antialias:false,preserveDrawingBuffer:true});
      if(!gl)throw new Error('WebGL unavailable; use the original drawing');this.gl=gl;
      const compile=(type,source)=>{const shader=gl.createShader(type);gl.shaderSource(shader,source);gl.compileShader(shader);if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS))throw new Error('Mesh shader compile failed');return shader;};
      this.program=gl.createProgram();
      const vs=compile(gl.VERTEX_SHADER,'attribute vec2 p;attribute vec2 uv;uniform vec2 size;varying vec2 tex;void main(){tex=uv;gl_Position=vec4(p.x/size.x*2.0-1.0,1.0-p.y/size.y*2.0,0.0,1.0);}');
      const fs=compile(gl.FRAGMENT_SHADER,'precision mediump float;varying vec2 tex;uniform sampler2D image;void main(){gl_FragColor=texture2D(image,tex);}');
      gl.attachShader(this.program,vs);gl.attachShader(this.program,fs);gl.linkProgram(this.program);gl.deleteShader(vs);gl.deleteShader(fs);
      if(!gl.getProgramParameter(this.program,gl.LINK_STATUS))throw new Error('Mesh shader link failed');
      gl.useProgram(this.program);this.vertexBuffer=gl.createBuffer();this.indexBuffer=gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER,this.vertexBuffer);this.data=new Float32Array(mesh.vertices.length*4);
      for(const [name,offset] of [['p',0],['uv',8]]){const location=gl.getAttribLocation(this.program,name);gl.enableVertexAttribArray(location);gl.vertexAttribPointer(location,2,gl.FLOAT,false,16,offset);}
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,this.indexBuffer);gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(mesh.triangles.flat()),gl.STATIC_DRAW);
      gl.uniform2f(gl.getUniformLocation(this.program,'size'),this.canvas.width,this.canvas.height);
      gl.uniform1i(gl.getUniformLocation(this.program,'image'),0);
      this.texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,this.texture);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,true);
    }
    draw(ctx,image,frame){
      const gl=this.gl,{width,height}=this.mesh.config;
      if(gl.isContextLost())throw new Error('Mesh graphics context lost');
      frame.vertices.forEach((p,i)=>{this.data[i*4]=p[0]+this.padding;this.data[i*4+1]=p[1]+this.padding;this.data[i*4+2]=this.mesh.vertices[i].source[0]/width;this.data[i*4+3]=this.mesh.vertices[i].source[1]/height;});
      gl.bindBuffer(gl.ARRAY_BUFFER,this.vertexBuffer);gl.bufferData(gl.ARRAY_BUFFER,this.data,gl.DYNAMIC_DRAW);
      gl.bindTexture(gl.TEXTURE_2D,this.texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
      gl.viewport(0,0,this.canvas.width,this.canvas.height);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT);
      // GPU triangle edge rules avoid both AA cracks and double-painted alpha
      // in the original semitransparent floor shadow. No overlapping clips.
      gl.drawElements(gl.TRIANGLES,this.mesh.triangles.length*3,gl.UNSIGNED_SHORT,0);
      ctx.drawImage(this.canvas,-this.padding,-this.padding);
    }
  }
  const surfaces=new WeakMap();
  function draw(ctx,image,mesh,frame){
    if(frame.vertices.every((p,i)=>Math.abs(p[0]-mesh.vertices[i].source[0])<1e-8&&Math.abs(p[1]-mesh.vertices[i].source[1])<1e-8)){ctx.drawImage(image,0,0);return;}
    let surface=surfaces.get(ctx);if(!surface||surface.mesh!==mesh){surface=new Surface(mesh,ctx.canvas.ownerDocument);surfaces.set(ctx,surface);}
    surface.draw(ctx,image,frame);
  }
  function bounds(frame){const xs=frame.vertices.map(p=>p[0]),ys=frame.vertices.map(p=>p[1]);return {left:Math.min(...xs),right:Math.max(...xs),top:Math.min(...ys),bottom:Math.max(...ys)};}
  return {identity,multiply,point,validate,weights,build,matrices,deform,sample,sampleClip,overlay,ClipPlayer,Player,compatible,affine,draw,bounds};
});

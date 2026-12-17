// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {randomUUID}=require('node:crypto');
const G=require('./world-geometry.cjs');
const Content=require('./world-content.cjs');
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const keyFor=(a,b)=>[a,b].sort().join('|');
const abortError=()=>Object.assign(Error('共同互动已取消'),{code:'world-cancelled'});
const phases={positioning:'正在靠近',ready:'已就位',acting:'共同动作','ai-owned':'正在准备互动',speaking:'轮流说话',paused:'暂停，等待恢复',completed:'已完成',cancelled:'已中断',failed:'未完成'};

class WorldCoordinator{
  constructor({onChange=()=>{},audio=null,now=Date.now,autoTick=true,contactHandler=null,releaseHandler=null,quiet=()=>false}={}){

    this.roles=new Map();this.sessions=new Map();this.locks=new Map();this.contacts=new Map();this.cooldowns=new Map();this.history=[];
    this.seats=new (require('./head-seat.cjs').HeadSeats)(this);
    this.onChange=onChange;this.audio=audio;this.now=now;this.autoTick=autoTick;this.contactHandler=contactHandler;this.releaseHandler=releaseHandler;this.quiet=quiet;this.releases=new Map();this.timer=null;this.speaker=null;this.suspended=false;this.closed=false;this.serial=0;

  }
  changed(){this.serial++;this.onChange();}
  read(id){const row=this.roles.get(id);if(!row)return null;try{const value=row.adapter.read();return value&&G.valid(value.bounds)&&G.valid(value.shape)&&G.valid(value.area)?{...value,id,generation:row.generation,revision:row.revision}:null;}catch{return null;}}
  rows({include=null}={}){return [...this.roles.keys()].map(id=>this.read(id)).filter(r=>r&&(r.visible||r.id===include)).map(r=>({...r,movable:r.enabled&&!r.busy&&!r.dragging&&!r.locked&&!this.locks.has(r.id)&&!this.seats.held(r.id)}));}
  register(id,adapter){
    if(this.closed||this.roles.has(id)||typeof adapter?.read!=='function'||typeof adapter?.apply!=='function')throw Error('共同世界角色登记无效');
    const row={adapter,generation:randomUUID(),revision:0};this.roles.set(id,row);
    if(this.autoTick&&!this.timer){this.timer=setInterval(()=>this.tick(),40);this.timer.unref?.();}
    this.changed();let released=false;
    return Object.freeze({
      move:(target,options)=>this.move(id,target,options),reconcile:()=>this.reconcile(id),
      canResize:bounds=>this.canResize(id,bounds),
      interrupt:reason=>this.interrupt(id,reason),busy:()=>this.locks.has(id)||this.seats.held(id),seatPreview:()=>this.seats.preview(id),seatCommit:()=>this.seats.commit(id),seatCancel:()=>this.seats.clearPreview(id),

      canRide:target=>!!this.seats.planRide(id,target),ride:target=>this.seats.ride(id,target),
      view:()=>this.roleView(id),
      release:()=>{if(released)return;released=true;this.interrupt(id,'角色已停止');this.roles.delete(id);for(const key of this.cooldowns.keys())if(key.split('|').includes(id))this.cooldowns.delete(key);if(!this.roles.size){clearInterval(this.timer);this.timer=null;}this.changed();}
    });
  }
  roleView(id){const session=this.sessions.get(this.locks.get(id));return {...this.seats.view(id),sessionId:session?.id||null,phase:session?.phase||null,held:this.locks.has(id)||this.seats.held(id),contacts:[...this.contacts.values()].filter(c=>c.a===id||c.b===id).map(c=>({event:c.event,other:c.a===id?c.b:c.a,pressure:Math.min(100,c.pressure)}))};}
  move(id,target,{source='movement',push=source==='drag'}={}){
    const row=this.read(id);if(!row)return null;
    const rows=this.rows({include:id}),sourceRow=rows.find(r=>r.id===id),targetArea=source==='drag'?this.roles.get(id)?.adapter.areaAt?.(target):null;
    if(sourceRow&&G.valid(targetArea))sourceRow.area=targetArea;
    const result=G.solveMove(rows,id,{x:Math.round(target.x),y:Math.round(target.y)},{push});
    for(const item of result.moves){const live=this.roles.get(item.id);if(live)live.adapter.apply(item.bounds,{source:item.id===id?source:'push'});}
    for(const contact of result.contacts)this.contact({...contact,requested:Math.round(target[contact.axis])});
    return result;
  }
  reconcile(id){
    const row=this.read(id);if(!row)return false;
    const next=G.settle(this.rows({include:id}),id,row.bounds);
    if(!next){this.roles.get(id)?.adapter.notice?.('当前屏幕没有足够空间容纳这个角色，请缩小角色或移开其他角色。');return false;}
    if(distance(next,row.bounds)>.5)this.roles.get(id)?.adapter.apply(next,{source:'placement'});
    return true;
  }
  canResize(id,bounds){
    const rows=this.rows({include:id}),row=rows.find(r=>r.id===id);if(!row)return false;
    const sx=bounds.width/row.bounds.width,sy=bounds.height/row.bounds.height;
    row.shape={x:Math.floor(row.shape.x*sx),y:Math.floor(row.shape.y*sy),width:Math.ceil(row.shape.width*sx),height:Math.ceil(row.shape.height*sy)};row.bounds={...bounds};
    return !!G.settle(rows,id,bounds);
  }
  interrupt(id,reason='用户操作'){
    for(const [key,release] of this.releases)if(release.ids.includes(id))this.releases.delete(key);
    const released=this.seats.interrupt(id,reason);this.roles.get(id)?.adapter.interrupted?.(reason);
    const row=this.roles.get(id);if(row)row.revision++;
    for(const s of Array.from(this.sessions.values()))if(s.ids.includes(id))this.finish(s,'cancelled',reason);

    for(const [key,c]of Array.from(this.contacts))if(c.a===id||c.b===id)this.clearContact(key,c);

    if(this.releaseHandler&&['用户拖动角色','用户恢复位置'].includes(reason))for(const seat of released){
      const ids=[seat.upper,seat.lower],rows=ids.map(who=>this.read(who));
      if(!seat.genericReady||rows.some(r=>!r)||this.releases.size>=8||[...this.releases.values()].some(r=>r.ids.some(who=>ids.includes(who))))continue;
      const key='release:'+randomUUID();this.releases.set(key,{key,ids,versions:rows.map(r=>({generation:r.generation,revision:r.revision})),deadline:this.now()+8000,needsDrag:reason==='用户拖动角色',dragId:id,sawDrag:false,stableSince:null,position:null,state:'waiting'});
    }
  }
  validRelease(record,{allowDragging=false}={}){
    if(!record||this.closed||this.suspended||this.releases.get(record.key)!==record)return false;
    const rows=record.ids.map(id=>this.read(id));
    if(rows.some((r,i)=>!r||!r.visible||!r.enabled||r.busy||r.sleeping||r.locked||r.peek||!allowDragging&&r.dragging||r.generation!==record.versions[i].generation||r.revision!==record.versions[i].revision||this.seats.held(r.id)))return false;
    return rows[0].displayId===rows[1].displayId&&distance({x:rows[0].bounds.x+rows[0].shape.x+rows[0].shape.width/2,y:rows[0].bounds.y+rows[0].shape.y+rows[0].shape.height/2},{x:rows[1].bounds.x+rows[1].shape.x+rows[1].shape.width/2,y:rows[1].bounds.y+rows[1].shape.y+rows[1].shape.height/2})<430;
  }
  tickReleases(){
    for(const [key,r] of Array.from(this.releases)){

      if(!this.validRelease(r,{allowDragging:r.state==='waiting'})||r.state==='waiting'&&this.now()>r.deadline){this.releases.delete(key);for(const session of Array.from(this.sessions.values()))if(session.releaseKey===key)this.finish(session,'cancelled','解除回应已失效');continue;}

      if(r.state!=='waiting')continue;
      const rows=r.ids.map(id=>this.read(id));if(rows.some(row=>row.dragging)){if(this.read(r.dragId)?.dragging)r.sawDrag=true;r.stableSince=null;continue;}
      if(r.needsDrag&&!r.sawDrag)continue;
      if(this.speaker||r.ids.some(id=>this.locks.has(id))){r.stableSince=null;continue;}
      const position=rows.map(row=>[row.bounds.x,row.bounds.y,row.bounds.width,row.bounds.height].join(',')).join('|');
      if(position!==r.position){r.position=position;r.stableSince=this.now();continue;}
      if(r.stableSince===null||this.now()-r.stableSince<300)continue;
      r.state='dispatching';try{const task=this.releaseHandler({instanceIds:[...r.ids],releaseKey:key,deadline:this.now()+90000});if(!task){this.releases.delete(key);continue;}r.state='active';Promise.resolve(task.done).finally(()=>{if(this.releases.get(key)===r)this.releases.delete(key);}).catch(()=>{});}catch{this.releases.delete(key);}
    }
  }
  contact(input){
    const key=keyFor(input.a,input.b),now=this.now();let c=this.contacts.get(key);
    const origin={id:input.a,sign:input.sign};
    if(c&&c.a===input.b)input={...input,a:input.b,b:input.a,sign:-input.sign};
    const axisChanged=c&&(c.axis!==input.axis||c.a!==input.a||c.sign!==input.sign);
    if(axisChanged){this.clearContact(key,c);c=null;}
    if(!c){c={...input,key,since:now,lastPush:now,pressureSince:null,blockedDistance:0,blockedAt:null,requestedAt:null,requestedBy:null,squeezed:false,triggered:new Set(),event:'contact'};this.contacts.set(key,c);this.changed();}
    // Sustained pressure needs recent repeated samples. A single stale contact
    // must not become a new press while the pointer is stationary.
    if(input.pressure>18){if(c.pressureSince===null||now-c.lastPush>220)c.pressureSince=now;}else c.pressureSince=null;
    if(input.axis==='x'){
      const requested=Number.isFinite(input.requested),sameOrigin=c.requestedBy===origin.id;
      const delta=requested&&sameOrigin&&c.requestedAt!==null?(input.requested-c.requestedAt)*origin.sign:null;
      let stationaryExpired=false;
      // The solver reports distance from the fixed window, so an unmoving
      // pointer can keep reporting pressure after the last actual movement.
      if(delta===0&&(c.blockedAt===null||now-c.blockedAt>220)){
        stationaryExpired=true;c.squeezed=false;input={...input,pressure:0,pushed:false};
      }
      const progress=input.pressure>0?Math.min(input.pressure,delta===null?input.pressure:Math.max(0,delta)):0;
      if(requested){c.requestedAt=input.requested;c.requestedBy=origin.id;}else{c.requestedAt=null;c.requestedBy=null;}
      if(!stationaryExpired&&(input.pressure<=0||delta!==null&&delta<0)){c.blockedDistance=0;c.blockedAt=null;c.squeezed=false;}
      if(progress>0){const continued=c.blockedAt!==null&&now-c.blockedAt<=220&&(!requested||sameOrigin);c.blockedDistance=Math.min(28,(continued?c.blockedDistance:0)+Math.min(8,progress));c.blockedAt=now;if(!continued)c.squeezed=false;}
      if(!stationaryExpired&&(input.pressure>18||c.blockedDistance>18))c.squeezed=true;
      c.stationaryExpired=stationaryExpired;
    }
    Object.assign(c,input,{lastPush:now});
    c.initiator=origin.id;c.event=c.axis==='y'?(origin.sign>0?'above-pressure':'below-pressure'):c.squeezed?'edge-squeeze':'side-contact';
    const side=c.axis==='x'?(c.sign>0?'right':'left'):(c.sign>0?'bottom':'top');
    const opposite={right:'left',left:'right',bottom:'top',top:'bottom'};
    const amount=c.axis==='x'&&c.squeezed?Math.min(.035,Math.max(.012,c.blockedDistance/800,c.pressure/800)):c.pressure>8?Math.min(.035,c.pressure/800):c.axis==='x'&&input.pushed ? .008 : 0;
    if(amount||c.visualPressure)for(const [id,edge]of [[c.a,side],[c.b,opposite[side]]])this.roles.get(id)?.adapter.pressure?.({key,axis:c.axis,side:edge,amount});
    c.visualPressure=amount;
  }
  touching(c){
    const a=this.read(c.a),b=this.read(c.b);if(!a?.visible||!b?.visible)return false;
    return G.orthogonal(G.bodyAt(a),G.bodyAt(b),c.axis)&&Math.abs(G.gap(G.bodyAt(a),G.bodyAt(b),c.axis,c.sign))<=3;
  }
  clearContact(key,c){
    this.contacts.delete(key);for(const id of [c.a,c.b])this.roles.get(id)?.adapter.pressure?.({key,amount:0});
    for(const s of Array.from(this.sessions.values()))if(s.contactKey===key)this.finish(s,'cancelled','接触已解除');

    this.changed();
  }
  admit(ids,{contact=false}={}){
    if(this.closed||this.suspended)throw Error('共同世界暂不可用');
    if(!Array.isArray(ids)||ids.length<2||ids.length>4||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'))throw Error('请选择2–4个不同的运行角色');
    const rows=ids.map(id=>this.read(id));
    for(const row of rows)if(!row||!row.visible||!row.enabled||row.busy||row.sleeping||row.locked||!contact&&row.dragging||this.locks.has(row.id))throw Error('参与角色正在忙碌、隐藏、锁定或没有可用互动能力');
    if(!rows.every(r=>r.displayId===rows[0].displayId))throw Error('请先将参与角色移到同一屏幕');
    return rows;
  }
  // Reserve the same world leases for an externally orchestrated interaction.
  // Admission, geometry preparation and duplicate checks precede all mutation.
  reserveExternal({id,instanceIds,signal,deadline,kind='greet',phase='ai-owned',contactKey=null,prepare}={}){
    if(typeof id!=='string'||!id||this.sessions.has(id))throw Error('共同互动会话身份无效或已存在');
    if(!signal||typeof signal.addEventListener!=='function'||typeof signal.removeEventListener!=='function'||signal.aborted)throw Error('共同互动已取消');
    if(!Number.isFinite(deadline)||deadline<=this.now())throw Error('共同互动期限无效或已过期');
    if(!['greet','contact'].includes(kind)||kind==='contact'&&typeof contactKey!=='string'||kind!=='contact'&&contactKey!==null)throw Error('共同互动类型或接触身份无效');
    const contact=kind==='contact';
    const validateContact=rows=>{
      if(!contact){if(rows.some(r=>this.seats.held(r.id)))throw Error('角色正在承托互动');return;}
      if(rows.length!==2)throw Error('接触互动需要两个角色');
      const seat=[...this.seats.seats.values()].find(s=>'seat:'+s.token===contactKey&&s.phase==='seated'&&s.upper===rows[0].id&&s.lower===rows[1].id);
      if(seat)return;
      const c=this.contacts.get(contactKey);
      if(rows.some(r=>this.seats.held(r.id))||!c||keyFor(c.a,c.b)!==keyFor(rows[0].id,rows[1].id)||!this.touching(c))throw Error('接触已解除或不属于这两个角色');
    };
    const rows=this.admit(instanceIds,{contact});
    validateContact(rows);
    const expected=new Map(rows.map(r=>[r.id,{generation:this.roles.get(r.id).generation,revision:this.roles.get(r.id).revision}]));
    const targets=prepare?prepare(rows):new Map();
    if(signal.aborted)throw Error('共同互动已取消');
    if(deadline<=this.now())throw Error('共同互动期限无效或已过期');
    if(this.sessions.has(id))throw Error('共同互动会话身份无效或已存在');
    const current=this.admit(instanceIds,{contact});validateContact(current);
    if(current.some(r=>this.roles.get(r.id).generation!==expected.get(r.id).generation||this.roles.get(r.id).revision!==expected.get(r.id).revision))throw Error('角色状态已改变');
    const s={id,ids:rows.map(r=>r.id),names:rows.map(r=>r.name),kind,phase,contactKey,turn:0,turns:[],deadline,controller:new AbortController(),expected:new Map(),controls:new Map(),degraded:[],targets};
    for(const r of rows){const live=this.roles.get(r.id);s.expected.set(r.id,{generation:live.generation,revision:live.revision});this.locks.set(r.id,id);}
    this.sessions.set(id,s);
    const abort=()=>{if(this.sessions.get(id)===s)this.finish(s,'cancelled','共同互动已结束');};
    s.detachExternal=()=>signal.removeEventListener('abort',abort);signal.addEventListener('abort',abort,{once:true});
    if(signal.aborted)abort();
    this.changed();return s;
  }
  reserveObserver(parent,id){
    if(this.closed||this.suspended||!parent||this.sessions.get(parent.id)!==parent||!(parent.kind==='contact'||parent.kind==='greet'&&parent.releaseKey&&this.validRelease(this.releases.get(parent.releaseKey)))||parent.ids.length!==2||parent.ids.some(who=>this.locks.get(who)!==parent.id)||parent.controller.signal.aborted||parent.deadline<=this.now())throw Error('直接互动已结束');
    const row=this.read(id),direct=parent.ids.map(who=>this.read(who));
    if(!row||parent.ids.includes(id)||!row.visible||!row.enabled||row.busy||row.sleeping||row.locked||row.dragging||this.locks.has(id)||this.seats.held(id)||direct.some(r=>!r)||!direct.some(r=>r.displayId===row.displayId&&distance({x:row.bounds.x+row.shape.x+row.shape.width/2,y:row.bounds.y+row.shape.y+row.shape.height/2},{x:r.bounds.x+r.shape.x+r.shape.width/2,y:r.bounds.y+r.shape.y+r.shape.height/2})<430))throw Error('旁观角色不可用');
    const live=this.roles.get(id),s={id:randomUUID(),ids:[id],names:[row.name],kind:'contact',phase:'ai-owned',contactKey:parent.contactKey,parentId:parent.id,turn:0,turns:[],deadline:parent.deadline,controller:new AbortController(),expected:new Map([[id,{generation:live.generation,revision:live.revision}]]),controls:new Map(),degraded:[],targets:new Map()};
    this.locks.set(id,s.id);this.sessions.set(s.id,s);
    const abort=()=>{if(this.sessions.get(s.id)===s)this.finish(s,'cancelled','直接互动已结束');};
    s.detachExternal=()=>parent.controller.signal.removeEventListener('abort',abort);parent.controller.signal.addEventListener('abort',abort,{once:true});
    if(parent.controller.signal.aborted)abort();this.changed();return s;
  }
  start({instanceIds,kind='greet',contactKey=null,event=null,pressure=0}={}){
    if(!['greet','together','contact'].includes(kind)||kind==='contact'&&!contactKey)throw Error('共同互动类型无效');
    if(Array.isArray(instanceIds)&&instanceIds.some(id=>this.seats.held(id))&&![...this.seats.seats.values()].some(s=>contactKey==='seat:'+s.token&&s.phase==='seated'))throw Error('角色正在头顶承托，请先拖开解除');
    const rows=this.admit(instanceIds,{contact:kind==='contact'});
    for(const s of Array.from(this.sessions.values()))if(s.phase==='paused'&&s.ids.some(id=>instanceIds.includes(id)))this.finish(s,'cancelled','角色开始了另一场互动');

    const id=randomUUID(),s={id,ids:[...instanceIds],kind,event,contactKey,phase:kind==='contact'?'speaking':'positioning',started:this.now(),deadline:this.now()+90000,controller:new AbortController(),turn:0,turns:[],pending:null,actionUntil:0,blockedSince:0,expected:new Map(),controls:new Map(),degraded:[],targets:new Map()};
    // Plan before acquiring anything; invalid geometry must leave no leases.
    if(kind!=='contact')s.targets=this.plan(rows);
    const names=new Map(rows.map(r=>[r.id,r.name]));s.names=s.ids.map(id=>names.get(id));
    for(const row of rows){const peers=rows.filter(r=>r.id!==row.id).map(r=>names.get(r.id)).join('、');
      const known=kind!=='contact'&&this.roles.get(row.id).adapter.knows?.(rows.filter(r=>r.id!==row.id).map(r=>r.characterId));
      const text=kind==='contact'?(event==='above-pressure'?'……上面有点重，慢一点。':event==='below-pressure'?'……下面顶到了，慢一点。':event==='edge-squeeze'?'……到边上了，留一点地方。':'碰到了，慢一点。'):known?`${peers}，过来打个招呼吧。`:`${peers}，你好。`;
      s.turns.push({id:row.id,text,source:'world-'+(kind==='contact'?'contact':'greeting')});
    }
    if(kind==='together')for(const row of rows)s.turns.push({id:row.id,text:'好，一起活动一下。',source:'world-together'});
    if(event==='above-pressure'){
      const content=Content.contactContent(event,rows,(id,ids)=>!!this.roles.get(id)?.adapter.knows?.(ids));
      if(content){s.turns=content.turns;s.contentId=content.id;s.degraded.push(content.notice);}
      else s.degraded.push('此上下角色组合或系列绑定不满足原作“骑”对白条件，使用通用接触回应。');
    }
    // An installed contact handler can reserve this interaction through the
    // same world leases. Keep the attributed original lines on their existing
    // path; unavailable handlers fall back to the existing local response.
    if(kind==='contact'&&!s.contentId&&this.contactHandler){
      const initiator=this.contacts.get(contactKey)?.initiator;
      const handled=this.contactHandler({instanceIds:[...instanceIds],contactKey,event,pressure,initiator:instanceIds.includes(initiator)?initiator:null,deadline:s.deadline});
      if(handled){const owned=this.sessions.get(handled.sessionId);if(!owned||owned.kind!=='contact'||owned.contactKey!==contactKey||owned.ids.length!==instanceIds.length||owned.ids.some((id,i)=>id!==instanceIds[i]||this.locks.get(id)!==owned.id))throw Error('接触互动处理器未取得对应世界租约');owned.genericDone=handled.done;return {ok:true,sessionId:handled.sessionId,degraded:[],generic:true};}
    }
    for(const row of rows){const live=this.roles.get(row.id);s.expected.set(row.id,{generation:live.generation,revision:live.revision});this.locks.set(row.id,id);}
    this.sessions.set(id,s);
    try{for(const row of rows)this.control(s,row.id,{direction:row.bounds.x<=rows.reduce((n,r)=>n+r.bounds.x,0)/rows.length?1:-1,action:null});}
    catch(error){this.finish(s,'failed','角色表现未能准备：'+error.message);throw error;}
    this.changed();return {ok:true,sessionId:id,degraded:[...s.degraded]};
  }
  plan(rows){
    const ordered=[...rows].sort((a,b)=>G.bodyAt(a).x-G.bodyAt(b).x||a.id.localeCompare(b.id)),area=rows[0].area,gap=24;
    const width=ordered.reduce((n,r)=>n+r.shape.width,0)+(ordered.length-1)*gap;
    if(width>area.width)throw Error('屏幕横向空间不足，请缩小角色或减少参与人数');
    const center=rows.reduce((n,r)=>n+G.bodyAt(r).x+r.shape.width/2,0)/rows.length;
    let x=Math.min(area.x+area.width-width,Math.max(area.x,center-width/2));
    const foot=Math.min(area.y+area.height,Math.max(area.y+Math.max(...rows.map(r=>r.shape.height)),...rows.map(r=>G.bodyAt(r).y+r.shape.height)));
    const targets=new Map();for(const row of ordered){targets.set(row.id,{x:Math.round(x-row.shape.x),y:Math.round(foot-row.shape.y-row.shape.height)});x+=row.shape.width+gap;}
    const all=this.rows(),participants=new Set(rows.map(r=>r.id));
    for(const row of rows)if(all.some(other=>!participants.has(other.id)&&G.overlaps(G.bodyAt(row,{...row.bounds,...targets.get(row.id)}),G.bodyAt(other))))throw Error('就位区域被其他角色占用，请先移开或选择其他位置');
    return targets;
  }
  control(s,id,value){
    if(this.locks.get(id)!==s.id)return;
    const seat=s.kind==='contact'&&this.seats.seats.get(s.ids[0]);
    const preservePose=seat?.phase==='seated'&&seat.lower===id&&s.ids[1]===id&&s.contactKey==='seat:'+seat.token;
    const token=s.controls.get(id)||randomUUID();s.controls.set(id,token);this.roles.get(id)?.adapter.control?.({...value,token,sessionId:s.id,preservePose});
  }
  release(s){
    for(const id of s.ids){if(this.locks.get(id)===s.id)this.locks.delete(id);const token=s.controls.get(id);if(token)try{this.roles.get(id)?.adapter.restore?.(token);}catch{s.degraded.push('部分临时表现未能恢复，请手动重置该角色。');}}
    s.controls.clear();
  }
  finish(s,phase='cancelled',reason='用户取消'){
    if(!this.sessions.has(s.id))return;
    s.detachExternal?.();s.controller.abort();this.release(s);this.sessions.delete(s.id);
    this.history.unshift({id:s.id,instanceIds:s.ids,names:s.names,kind:s.kind,event:s.event,contentId:s.contentId||null,phase,label:phases[phase],reason,turn:s.turn,total:s.turns.length,degraded:[...s.degraded],ended:this.now()});this.history.length=Math.min(12,this.history.length);this.changed();try{s.onFinished?.({phase,reason});}catch{}
  }
  // Convert an already-owned contact lease to the ordinary local response.
  // The supplied validity check keeps a delayed fallback bound to the contact
  // and to the same user operation that originally acquired the lease.
  fallbackContact(s,event,valid){
    if(!s||s.kind!=='contact'||this.sessions.get(s.id)!==s||s.phase!=='ai-owned'||typeof valid!=='function'||!valid())throw Error('接触回应已失效');
    const text=event==='above-pressure'?'……上面有点重，慢一点。':event==='below-pressure'?'……下面顶到了，慢一点。':event==='edge-squeeze'?'……到边上了，留一点地方。':'碰到了，慢一点。';
    s.event=event;s.turns=s.ids.map(id=>({id,text,source:'world-contact'}));s.turn=0;s.phase='speaking';s.fallbackValid=valid;s.degraded.push('角色档案暂不可用，使用本地接触回应。');
    const done=new Promise(resolve=>{s.onFinished=({phase,reason})=>resolve({status:phase==='completed'?'fallback-completed':phase==='failed'?'failed':'cancelled',reason});});
    try{for(const id of s.ids){const row=this.read(id),other=this.read(s.ids.find(peer=>peer!==id));this.control(s,id,{direction:row.bounds.x<=other.bounds.x?1:-1,action:null});}}
    catch{this.finish(s,'failed','角色表现未能准备');}

    this.changed();return done;
  }
  cancel(id){const s=this.sessions.get(id);if(!s)throw Error('这场互动已经结束');this.finish(s);return {ok:true};}
  pause(){
    if(this.suspended)return;this.suspended=true;this.releases.clear();
    for(const id of this.roles.keys()){this.seats.interrupt(id);this.roles.get(id)?.adapter.interrupted?.('系统暂停');}
    for(const s of Array.from(this.sessions.values())){if(s.kind==='contact'||s.releaseKey||s.externalPlugin){this.finish(s,'cancelled','系统暂停，解除互动');continue;}s.controller.abort();s.pending=null;this.release(s);s.phase='paused';s.pausedAt=this.now();}

    for(const [key,c]of Array.from(this.contacts))this.clearContact(key,c);this.changed();

  }
  resume(){
    if(!this.suspended)return;this.suspended=false;
    for(const s of Array.from(this.sessions.values()))if(s.phase==='paused'){

      try{
        if(this.now()-s.pausedAt>120000)throw Error('暂停已超时');
        this.admit(s.ids);
        for(const id of s.ids){const live=this.roles.get(id),expected=s.expected.get(id);if(live.generation!==expected.generation||live.revision!==expected.revision)throw Error('角色状态已改变');}
        s.targets=this.plan(s.ids.map(id=>this.read(id)));s.controller=new AbortController();s.phase='positioning';s.actionUntil=0;s.deadline=this.now()+90000;
        for(const id of s.ids){this.locks.set(id,s.id);this.control(s,id,{direction:this.read(id).bounds.x<=s.targets.get(id).x?1:-1,action:null});}
      }catch(error){this.finish(s,'cancelled','无法接续：'+error.message);}
    }
    this.changed();
  }
  tick(){
    if(this.closed||this.suspended)return;const now=this.now();
    this.seats.tick();this.tickReleases();
    // Catch stopped/hidden/busy roles even when the initiating operation came
    // from another host window or an automatic sleep/plugin transition.
    for(const s of Array.from(this.sessions.values())){

      if(s.phase==='paused')continue;
      if(this.quiet()&&s.kind==='contact'){this.finish(s,'cancelled','桌面免打扰已开启');continue;}

      if(s.fallbackValid&&!s.fallbackValid()){this.finish(s,'cancelled','接触已解除');continue;}
      const invalid=s.ids.some(id=>{const r=this.read(id),live=this.roles.get(id),e=s.expected.get(id);return !r||!live||!r.visible||!r.enabled||r.busy||r.sleeping||r.locked||s.kind!=='contact'&&r.dragging||live.generation!==e.generation||live.revision!==e.revision;});
      if(invalid){this.finish(s,'cancelled','参与角色状态已改变');continue;}
      if(now>s.deadline){this.finish(s,'failed','互动等待超时');continue;}
      if(s.phase==='positioning'){
        let all=true,moved=false;
        for(const id of s.ids){const row=this.read(id),target=s.targets.get(id),d=distance(row.bounds,target);if(d>2){all=false;const scale=Math.min(1,12/d),result=this.move(id,{x:row.bounds.x+(target.x-row.bounds.x)*scale,y:row.bounds.y+(target.y-row.bounds.y)*scale},{source:'session',push:false});moved||=!!result?.moves.length;}}
        if(all){s.phase='acting';s.actionUntil=now+(s.kind==='together'?1400:450);for(const id of s.ids)this.control(s,id,{direction:this.read(id).bounds.x<=this.read(s.ids.find(other=>other!==id)).bounds.x?1:-1,action:s.kind==='together'?'bounce':null});this.changed();}
        else if(moved)s.blockedSince=0;else if(!s.blockedSince)s.blockedSince=now;else if(now-s.blockedSince>2500)this.finish(s,'failed','靠近路线被阻挡，请移开角色后重试');
      }else if(s.phase==='acting'&&now>=s.actionUntil){for(const id of s.ids)this.control(s,id,{action:null});s.phase='speaking';this.changed();}
      if(s.phase==='speaking'&&!s.pending&&!this.speaker)this.nextTurn(s);
    }
    for(const [key,c]of Array.from(this.contacts)){

      if(this.seats.held(c.a)||this.seats.held(c.b))continue;
      // Always release stale geometry and visuals before suppressing a new
      // vertical reaction; a continued drag can otherwise retain both.
      if(!this.touching(c)){this.clearContact(key,c);continue;}
      if(now-c.lastPush>220)for(const id of [c.a,c.b])this.roles.get(id)?.adapter.pressure?.({key,amount:0});
      if(c.stationaryExpired||this.quiet())continue;

      if(c.event==='edge-squeeze'&&Number.isFinite(c.requested)&&(c.blockedAt===null||now-c.blockedAt>220))continue;
      const dragging=[c.a,c.b].map(id=>this.read(id)).filter(r=>r?.dragging),draggedSitter=c.event==='above-pressure'&&dragging.some(r=>r.canSit);
      const pressureEnabled=this.contactHandler?.sustainedPressure===true;
      if(draggedSitter&&!pressureEnabled)continue;
      const vertical=c.event==='above-pressure'||c.event==='below-pressure';
      if(pressureEnabled&&vertical&&(draggedSitter||dragging.length&&c.pressure>8)&&(c.pressureSince===null||now-c.pressureSince<600||now-c.lastPush>220))continue;
      if(now-c.since<180||c.triggered.has(c.event))continue;
      const upper=c.event==='above-pressure'?c.initiator:c.event==='below-pressure'?(c.initiator===c.a?c.b:c.a):null;
      const cooldown=key+'|'+c.event+(upper?'|'+upper:'');if(now-(this.cooldowns.get(cooldown)??-Infinity)<6000)continue;
      try{const ids=upper&&(c.event==='above-pressure'||pressureEnabled)?[upper,upper===c.a?c.b:c.a]:[c.a,c.b];this.start({instanceIds:ids,kind:'contact',contactKey:key,event:c.event,pressure:c.pressure});c.triggered.add(c.event);this.cooldowns.set(cooldown,now);}
      catch{/* A busy role still collides; retry only while the contact remains. */}
    }
  }
  nextTurn(s){
    if(s.turn>=s.turns.length){this.finish(s,'completed','互动完成');return;}
    const turn=s.turns[s.turn],adapter=this.roles.get(turn.id)?.adapter,controller=s.controller,token=randomUUID();
    let releaseAudio;try{releaseAudio=this.audio?.(turn.id)||(()=>{});}catch(error){this.finish(s,'failed',error.message||'音频暂不可用');return;}
    this.speaker={token,id:turn.id,sessionId:s.id};
    const task=new Promise((resolve,reject)=>{
      let timer;const abort=()=>done(reject,abortError());
      function done(fn,value){clearTimeout(timer);controller.signal.removeEventListener('abort',abort);fn(value);}
      controller.signal.addEventListener('abort',abort,{once:true});timer=setTimeout(()=>done(reject,Error('共同发言回执超时')),require('./world-speech-timing.cjs').receiptTimeout(turn.text)+1000);timer.unref?.();
      Promise.resolve().then(()=>{if(controller.signal.aborted)throw abortError();return adapter.say({...turn,id:randomUUID(),signal:controller.signal,sessionId:s.id});}).then(value=>done(resolve,value),error=>done(reject,error));
    });
    s.pending=task;this.changed();
    task.then(receipt=>{
      if(this.sessions.get(s.id)!==s||controller!==s.controller||controller.signal.aborted)return;
      if(receipt?.status!=='presented'){this.finish(s,'failed','发言未收到完整展示回执');return;}
      s.turn++;this.changed();
    },error=>{if(this.sessions.get(s.id)===s&&controller===s.controller&&!controller.signal.aborted)this.finish(s,'failed',error.message||'共同发言失败');})
      .finally(()=>{let failure;try{releaseAudio();}catch(error){failure=error;}if(this.speaker?.token===token)this.speaker=null;if(s.pending===task)s.pending=null;if(failure&&this.sessions.get(s.id)===s)this.finish(s,'failed','共同发言音频未能完整恢复');this.changed();});
  }
  view(){return {revision:this.serial,suspended:this.suspended,roles:this.roles.size,participants:this.locks.size,speaker:this.speaker?{...this.speaker,token:undefined}:null,sessions:[...this.sessions.values()].map(s=>({id:s.id,instanceIds:[...s.ids],kind:s.kind,event:s.event,contentId:s.contentId||null,phase:s.phase,label:phases[s.phase],turn:s.turn,total:s.turns.length,degraded:[...s.degraded]})),contacts:[...this.contacts.values()].map(c=>({a:c.a,b:c.b,event:c.event,pressure:Math.min(100,c.pressure)})),history:this.history.map(s=>({...s})),riding:{available:true,contentId:Content.riding.id,upper:Content.riding.upper,lower:Content.riding.lower,requiresSeriesBinding:true,animation:false,reason:'示例角色B在上、示例角色在下且双方系列身份已绑定时，播放原作对白彩蛋；其他组合使用通用回应。'}};}
  close(){if(this.closed)return;this.releases.clear();for(const id of this.roles.keys())this.seats.interrupt(id);for(const s of Array.from(this.sessions.values()))this.finish(s,'cancelled','平台退出');for(const [key,c]of Array.from(this.contacts))this.clearContact(key,c);clearInterval(this.timer);this.timer=null;this.closed=true;}

}
module.exports={WorldCoordinator,createWorldCoordinator:options=>new WorldCoordinator(options)};

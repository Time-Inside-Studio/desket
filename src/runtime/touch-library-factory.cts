// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
function createTouchLibrary({pack,canon:Canon,dialogue:Dialogue,composition:C,interaction,substates,presets}){
  if(!pack||typeof pack.read!=='function'||!['bunji-v1','layered-v1'].includes(pack.manifest?.runtime?.adapter))throw new TypeError('台词库缺少角色包');
  for(const [service,methods] of [[Canon,['companionStory','fingerprint','validateResponse']],[Dialogue,['partBank']],[C,['restricted','wearing','activeSubstate']],[interaction,['availableParts','canonicalPart']],[substates,['current','list']]])if(!service||methods.some(key=>typeof service[key]!=='function'))throw new TypeError('台词库缺少显式角色服务');
  if(!presets||typeof presets!=='object')throw new TypeError('台词库缺少外观预设');
  const manifest=structuredClone(pack.manifest),Relationship=structuredClone(pack.read('relationship'));
  const art=structuredClone(pack.read('appearance').composition),defaultPresets=structuredClone(presets);
  const partLabels=structuredClone(interaction.labels),availableParts=pose=>interaction.availableParts(pose),canonicalPart=part=>interaction.canonicalPart(part);

const Edge=require('./edge-events-factory.cjs').createEdgeEvents({behavior:pack.read('behavior')});
const labels={...partLabels,...Edge.labels};
const targetsFor=pose=>availableParts(pose);
const EDGE_ID='screen-edges';
const edgeGroup={id:EDGE_ID,scope:'edge',pose:'standing',outfit:'work',helmet:false,scene:'desktop',restricted:false,parts:Object.keys(Edge.labels),label:'屏幕边缘互动 · 所有衣装通用'};
const edgeContext=context=>({...context,scope:'edge',pose:edgeGroup.pose,outfit:edgeGroup.outfit,helmet:false,scene:edgeGroup.scene,key:hash(JSON.stringify(['screen-edges',context.profile])),parts:[...edgeGroup.parts]});
const defaultCount=part=>Edge.isEdge(part)?0:3;
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const textId=text=>hash(text.normalize('NFC').replace(/\s+/g,' ').trim());
const dayOf=(now=Date.now())=>{const d=new Date(now);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const SCENES={work:'工地',break:'工地休息处',home:'家中',festival:'祭典',bath:'浴室'};
const DAILY_LIMIT=200;
// Generic generation now follows the selected identity/premise. Existing caches
// use the same review gate as earlier prompt upgrades; ExampleCharacter's prompt is intact.
const PROMPT_REVISION=manifest.runtime.adapter==='bunji-v1'?8:9;
const catalog=Object.entries(art.poses).flatMap(([pose,info])=>Object.keys(info.bodies).filter(outfit=>Object.hasOwn(C.outfitNames,outfit)).flatMap(outfit=>(outfit==='work'?[true,false]:[false]).map(helmet=>{
  const scene=outfit==='work'?(helmet?'work':'break'):outfit==='matsuri'?'festival':['zenra','exposed'].includes(outfit)?'bath':'home';
  return {id:`${pose}:${outfit}:${helmet?'helmet':'bare'}`,pose,outfit,helmet,scene,restricted:C.restricted({outfit}),parts:targetsFor(pose),label:`${SCENES[scene]} / ${C.outfitNames[outfit]}${outfit==='work'?(helmet?'·安全帽':'·摘帽'):''} / ${C.poseNames[pose]}`};
}))).concat(edgeGroup);
const byId=new Map(catalog.map(combo=>[combo.id,combo]));
function defaultSettings(comboId=catalog[0].id){const combo=byId.get(comboId)||catalog[0];return {enabled:false,combos:[{id:combo.id,counts:Object.fromEntries(combo.parts.map(part=>[part,defaultCount(part)]))}]};}
function empty(comboId){return {version:2,promptRevision:PROMPT_REVISION,needsReview:false,revision:0,settings:defaultSettings(comboId),day:'',plan:null,drafts:[],retained:[],usedSpecial:[],specialIds:[],last:{}};}
function contextFor(state,pose,config,scene){
  const settings={...state.settings,pose},edits=state.appearanceEdits||defaultPresets;
  const row=substates.current(edits,settings);
  const original=substates.list(edits,settings).find(r=>r.id==='original');
  const ordinary=!!row?.traits.known&&JSON.stringify(row.traits)===JSON.stringify(original?.traits);
  const appearance={wear:settings.wear||C.wearing(edits,settings),substate:ordinary?'original':C.activeSubstate(edits,settings),traits:row?.traits||null};
  const context={appearance,relationship:Relationship.id,pose,outfit:state.settings.outfit,helmet:state.settings.outfit==='work'&&!!state.settings.helmet,scene,story:Canon.companionStory(state.story),adultMode:!!state.settings.adultMode};
  const profile=hash(JSON.stringify({prompt:config.prompt,persona:config.persona,notes:config.notes,address:config.address,relationship:config.relationship,catchphrase:config.catchphrase,characterProfile:config.characterProfile,styleSamples:config.styleSamples,canonVersion:Canon.fingerprint(),story:context.story,adultMode:context.adultMode,promptVersion:PROMPT_REVISION}));
  return {...context,profile,key:hash(JSON.stringify([profile,context])),parts:targetsFor(pose),relationshipLabel:Relationship.label,relationshipInstruction:Relationship.instruction};
}
function validateSettings(input){
  if(!input||typeof input.enabled!=='boolean'||!Array.isArray(input.combos)||input.combos.length>catalog.length)throw new Error('每日台词设置格式无效。');
  const seen=new Set(),legacyEdges={};let total=0;
  const combos=input.combos.map(row=>{
    const combo=byId.get(row?.id);if(!combo||seen.has(row.id)||!row.counts||typeof row.counts!=='object')throw new Error('生成组合无效或重复。');
    seen.add(row.id);const counts={};
    for(const part of combo.parts){const count=row.counts[part]??0;if(!Number.isInteger(count)||count<0||count>10)throw new Error('每部位每日条数须为 0–10 的整数。');counts[part]=count;total+=count;}
    if(combo.id!==EDGE_ID)for(const part of edgeGroup.parts){const n=row.counts[part]??0;if(!Number.isInteger(n)||n<0||n>10)throw new Error('边缘事件每日条数须为 0–10 的整数。');legacyEdges[part]=Math.max(legacyEdges[part]||0,n);}
    return {id:row.id,counts};
  });
  if(Object.values(legacyEdges).some(n=>n>0)){
    let group=combos.find(row=>row.id===EDGE_ID);if(!group){group={id:EDGE_ID,counts:Object.fromEntries(edgeGroup.parts.map(part=>[part,0]))};combos.push(group);}
    for(const part of edgeGroup.parts){const n=Math.max(group.counts[part],legacyEdges[part]||0);total+=n-group.counts[part];group.counts[part]=n;}
  }
  if(total>DAILY_LIMIT)throw new Error(`每天最多生成 ${DAILY_LIMIT} 条候选，请减少组合或条数。`);
  return {enabled:input.enabled,combos};
}
function batchPrompt(context,targets){
  const sceneDescription=context.scope==='edge'?'场景：桌面屏幕边缘互动。与衣装、安全帽、正背朝向无关；只按各事件描述坐下、起立或受压，不提及衣物或工地等服装关联场景。':`姿态：${context.pose}；衣装：${context.outfit}；穿着：${context.appearance?.wear}；子状态特征：${JSON.stringify(context.appearance?.traits)}；安全帽：${context.helmet?'戴着':'未戴'}；场景：${context.scene}`;
  const premise=manifest.runtime.adapter==='bunji-v1'?'为示例角色桌宠生成当天可直接用于互动的候选台词，玩家喜欢后可手动加入长期本地语库。此任务不是正在发生的对话。按已交往、同居中的固定前情生成。':`为${manifest.identity.actor}生成当天可直接用于互动的候选台词，玩家喜欢后可手动加入长期本地语库。此任务不是正在发生的对话。只按角色包声明的关系前情生成。`;
  return `${premise}\n关系：${context.relationshipLabel}；${context.relationshipInstruction}\n${Relationship.sceneInstruction}\n${sceneDescription}\n生成清单：${JSON.stringify(targets.map(row=>({...row,label:labels[row.part]})))}\nedge- 开头是屏幕边缘事件，不是身体部位；edge-sit 是底边下压后刚坐下；edge-lift 是被向上提起后刚站起；edge-bottom 是已经坐下又继续下压，不能重复说刚坐下；edge-top 是头顶受挤，edge-left 和 edge-right 分别是左右侧受挤。不要编造受伤或额外剧情。\n每项严格按count给出不同的一轮回应，每条尽量不超过60字，可含简短态度转折，不只留下拒绝的前半句。也允许自然答应、具体关心和主动亲近，不套每次先拒绝再妥协的模板。只写符合角色、部位或事件、关系、剧情、世界观和衣装的回应，不虚构当前未发生的即时事件。自行建议分类category=normal（日常轮换）或special（值得只说一次的特别台词）；suitable只表示角色、关系、剧情和场景是否一致，不作道德或敏感词审查。\n只输出合法JSON，不要围栏或解释：{"parts":[{"part":"部位或事件ID","lines":[{"text":"台词原文","category":"normal或special","suitable":true}]}]}。`;
}
function parseBatch(content,targets,context={},evidenceIds=[]){
  const data=JSON.parse(content),allowed=new Map(targets.map(t=>[t.part,t.count])),result=[];
  if(!Array.isArray(data?.parts))throw new Error('候选台词返回格式无效。');
  const seenParts=new Set();
  for(const row of data.parts){
    if(!allowed.has(row?.part)||seenParts.has(row.part)||!Array.isArray(row.lines))continue;
    seenParts.add(row.part);const seen=new Set();let count=0;
    for(const line of row.lines.slice(0,20)){
      if(typeof line?.text!=='string'||!line.text.trim()||!['normal','special'].includes(line.category)||typeof line.suitable!=='boolean')continue;
      const text=line.text.trim().slice(0,2000),tid=textId(text);if(seen.has(tid))continue;seen.add(tid);
      const check=Canon.validateResponse(text,context);result.push({part:row.part,text,textId:tid,category:line.category,suitable:line.suitable,canon:{version:Canon.VERSION,status:check.ok?'candidate':'ooc',reason:check.reason,evidenceKind:check.reason==='verified-quote'?'verified-quote':'retrieved-style-reference',sourceIds:check.sourceIds||evidenceIds}});if(++count>=allowed.get(row.part))break;
    }
  }
  return result;
}
class TouchLibrary{
  constructor(file,{defaultCombo}={}){this.file=file;this.clock=()=>Date.now();this.data=empty(defaultCombo);this.error='';this.blocked=false;this.load();}
  load(){
    if(!this.file)return;
    for(const file of [this.file,this.file+'.bak'])try{
      if(fs.statSync(file).size>8*1024*1024)throw new Error('large library');
      let d=JSON.parse(fs.readFileSync(file,'utf8'));
      if(d?.version===1&&d.contexts&&Array.isArray(d.usedSpecial)&&Array.isArray(d.specialIds)){
        // Old auto-generated content is unapproved, never silently retained.
        const migrated=empty(this.data.settings.combos[0]?.id),day=dayOf();migrated.usedSpecial=d.usedSpecial;migrated.specialIds=d.specialIds;
        for(const [key,entry] of Object.entries(d.contexts))for(const [part,lines] of Object.entries(entry.parts||{}))for(const line of lines){
          if(typeof line?.text!=='string'||!line.text.trim()||!['normal','special'].includes(line.category))continue;
          const context={...entry.context,key,profile:'legacy'},text=line.text.slice(0,2000),tid=textId(text);
          migrated.drafts.push({id:hash(JSON.stringify([day,key,part,tid])),day,context,comboId:`${context.pose}:${context.outfit}:${context.helmet?'helmet':'bare'}`,part,text,textId:tid,category:line.category,suitable:true});
        }
        migrated.needsReview=true;d=migrated;
      }
      if(d?.version!==2||!Array.isArray(d.drafts)||!Array.isArray(d.retained)||!Array.isArray(d.usedSpecial)||!Array.isArray(d.specialIds)||!d.last||typeof d.last!=='object'||typeof d.day!=='string'||d.day!==''&&!/^\d{4}-\d{2}-\d{2}$/.test(d.day)||[...d.usedSpecial,...d.specialIds].some(id=>typeof id!=='string'))throw new Error('invalid library');
      d.settings=validateSettings(d.settings);
      d.localOverrides??={};
      for(const [comboId,parts] of Object.entries(d.localOverrides)){
        const combo=byId.get(comboId);if(!combo||!parts||typeof parts!=='object')throw new Error('invalid local bank');
        for(const [part,lines] of Object.entries(parts))if(!(combo.parts.includes(part)||combo.id!==EDGE_ID&&Edge.isEdge(part))||!Array.isArray(lines)||!lines.length&&combo.id!==EDGE_ID||lines.length>30||lines.some(text=>typeof text!=='string'||!text.trim()||text.length>500))throw new Error('invalid local lines');
      }
      if(d.promptRevision!==PROMPT_REVISION)d.needsReview=true;
      for(const row of [...d.drafts,...d.retained])if(typeof row?.text!=='string'||!row.text.trim()||row.text.length>2000||row.textId!==textId(row.text)||typeof row.id!=='string'||!row.context?.key||!Object.hasOwn(labels,row.part)||!['normal','special'].includes(row.category))throw new Error('invalid row');
      if(d.plan){
        if(!Array.isArray(d.plan.jobs)||d.plan.jobs.length>200||d.plan.day!==d.day||typeof d.plan.profile!=='string')throw new Error('invalid plan');
        const ids=new Set();
        for(const job of d.plan.jobs){const combo=byId.get(job.comboId);if(!combo||typeof job.id!=='string'||ids.has(job.id)||!['pending','running','done','failed','interrupted'].includes(job.status)||job.context?.profile!==d.plan.profile||job.context?.pose!==combo.pose||job.context?.outfit!==combo.outfit||job.context?.helmet!==combo.helmet||(combo.id===EDGE_ID?job.context?.scene!=='desktop':!Object.hasOwn(SCENES,job.context?.scene))||!Array.isArray(job.targets)||!job.targets.length||job.targets.some(t=>!(combo.parts.includes(t?.part)||combo.id!==EDGE_ID&&Edge.isEdge(t?.part))||!Number.isInteger(t.count)||t.count<1)||job.targets.reduce((n,t)=>n+t.count,0)>6)throw new Error('invalid job');ids.add(job.id);}
        for(const job of d.plan.jobs)if(job.status==='running'){job.status='interrupted';d.plan.paused=true;}
        if(d.plan.jobs.some(job=>job.comboId!==EDGE_ID&&job.status!=='done'&&job.targets.some(t=>Edge.isEdge(t.part)))){
          d.plan.edgeScopeLegacy=true;d.plan.paused=true;d.plan.error='边缘互动已独立分类，今日旧边缘计划保留并暂停；明日按独立参数生成，不重跑收费批次。';
        }
      }
      this.data=d;this.error='';return;
    }catch(e){if(e.code!=='ENOENT')this.error='台词库读取失败，已尝试备份。';}
    if(this.error){this.blocked=true;this.error='台词库与备份无法读取，暂用本地台词，避免重复触发特别台词。';}
  }
  save(next){
    if(this.blocked)return false;
    try{
      next.revision=(this.data.revision||0)+1;
      if(this.file){
        const text=JSON.stringify(next);if(Buffer.byteLength(text)>8*1024*1024)throw new Error('large library');
        fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',text,'utf8');
        // Commit consumed special IDs to both copies before speaking.
        fs.renameSync(this.file+'.tmp',this.file);fs.writeFileSync(this.file+'.bak.tmp',text,'utf8');fs.renameSync(this.file+'.bak.tmp',this.file+'.bak');
      }
      this.data=next;this.error='';return true;
    }catch{this.blocked=true;this.error='台词库保存失败，已暂停库读写以避免特别台词重复。请检查磁盘后重启；本地台词仍可使用。';return false;}
  }
  commit(next){if(!this.save(next))throw new Error(this.error);}
  rollover(day){
    if(this.data.needsReview)return false;
    if(day<=this.data.day)return false;
    const next=structuredClone(this.data);next.day=day;next.plan=null;next.drafts=next.drafts.filter(row=>row.day>=day);this.commit(next);return true;
  }
  settings(input){const next=structuredClone(this.data);next.settings=validateSettings(input);this.commit(next);return structuredClone(next.settings);}
  edgeLocal(part){
    const global=this.data.localOverrides?.[EDGE_ID]?.[part];
    if(global!==undefined)return [...global];
    // Keep old per-outfit edits intact, but pool them for clothing-independent playback.
    return [...new Set(Object.entries(this.data.localOverrides||{}).filter(([id])=>id!==EDGE_ID).flatMap(([,parts])=>parts[part]||[]))];
  }
  localBank(comboId,part,stats){
    const combo=byId.get(comboId);if(!combo||!combo.parts.includes(part))throw new Error('请选择可用的组合与部位／事件。');
    const defaults=Edge.isEdge(part)?[Edge.local[part]]:Dialogue.partBank({...stats,settings:{...stats.settings,outfit:combo.outfit,pose:combo.pose,helmet:combo.helmet,wear:undefined,outfitSubstates:{[combo.outfit]:{[combo.pose]:'original'}}}},part,combo.pose).lines.map(line=>typeof line==='string'?line:line.text);
    const custom=Edge.isEdge(part)?this.edgeLocal(part):this.data.localOverrides?.[comboId]?.[part];
    return structuredClone({lines:custom?.length?custom:defaults,defaults,custom:!!custom?.length});
  }
  saveLocal({comboId,part,lines,reset=false}={}){
    const combo=byId.get(comboId);if(!combo||!combo.parts.includes(part))throw new Error('请选择可用的组合与部位／事件。');
    if(!reset&&(!Array.isArray(lines)||!lines.length||lines.length>30||lines.some(text=>typeof text!=='string'||!text.trim()||text.length>500)))throw new Error('每项填写 1–30 条台词，每条不超过 500 字。');
    const next=structuredClone(this.data);next.localOverrides??={};next.localOverrides[comboId]??={};
    if(reset){if(comboId===EDGE_ID)next.localOverrides[comboId][part]=[];else delete next.localOverrides[comboId][part];}else next.localOverrides[comboId][part]=lines.map(text=>text.trim());
    this.commit(next);
  }
  pickLocal(context,part,random=Math.random){
    const comboId=Edge.isEdge(part)?EDGE_ID:`${context.pose}:${context.outfit}:${context.helmet?'helmet':'bare'}`,lines=Edge.isEdge(part)?this.edgeLocal(part):this.data.localOverrides?.[comboId]?.[canonicalPart(part)];
    if(this.blocked||!lines?.length||!Edge.isEdge(part)&&context.appearance?.substate!=='original')return null;
    const slot=`local:${comboId}:${part}`,last=this.data.last[slot],fresh=lines.filter(text=>textId(text)!==last),pool=fresh.length?fresh:lines;
    const text=pool[Math.min(pool.length-1,Math.floor(random()*pool.length))],next=structuredClone(this.data);next.last[slot]=textId(text);
    return this.save(next)?{text,source:'local-edited'}:null;
  }
  edit({id,view,text,category}={}){
    if(!['drafts','retained'].includes(view)||typeof text!=='string'||!text.trim()||text.length>2000||!['normal','special'].includes(category))throw new Error('台词编辑内容无效。');
    const next=structuredClone(this.data),row=next[view].find(row=>row.id===id);if(!row)throw new Error('台词已变更，请刷新后重试。');
    text=text.trim();const tid=textId(text);
    if(next[view].some(other=>other.id!==id&&other.context.key===row.context.key&&other.part===row.part&&other.textId===tid))throw new Error('该组合已有相同台词。');
    // A consumed special cannot be reset by editing its text or classification.
    const used=next.usedSpecial.includes(row.textId),once=category==='special'||used||next.specialIds.includes(row.textId)||next.specialIds.includes(tid);
    const check=Canon.validateResponse(text,row.context);
    Object.assign(row,{text,textId:tid,category:once?'special':'normal',suitable:true,editedAt:Date.now(),canon:{version:Canon.VERSION,status:check.ok?'candidate':'ooc',reason:check.reason,sourceIds:[]}});
    if(once)next.specialIds=[...new Set([...next.specialIds,tid])];if(used)next.usedSpecial=[...new Set([...next.usedSpecial,tid])];
    this.commit(next);
  }
  review(ids,action){
    if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string')||!['normal','special','discard','delete'].includes(action))throw new Error('台词操作无效。');
    const selected=new Set(ids),next=structuredClone(this.data);
    if(action==='delete')next.retained=next.retained.filter(row=>!selected.has(row.id));
    else{
      for(const row of next.drafts.filter(row=>selected.has(row.id)))if(action!=='discard'){
        const category=action==='special'||next.specialIds.includes(row.textId)?'special':'normal';
        const prior=next.retained.find(item=>item.context.key===row.context.key&&item.part===row.part&&item.textId===row.textId);
        if(prior){if(category==='special')prior.category='special';}
        else next.retained.push({...row,category,retainedAt:Date.now()});
        if(category==='special'&&!next.specialIds.includes(row.textId))next.specialIds.push(row.textId);
      }
      next.drafts=next.drafts.filter(row=>!selected.has(row.id));
    }
    this.commit(next);
  }
  playable(context){
    if(this.data.needsReview)return [];
    const seen=new Set(),day=dayOf(this.clock());
    return structuredClone([...this.data.retained.map(row=>({...row,librarySource:'retained'})),...this.data.drafts.filter(row=>row.day===day).map(row=>({...row,librarySource:'candidate'}))].filter(row=>{
      const relevant=Edge.isEdge(row.part)?row.context.profile===context.profile:!!row.context.appearance&&row.context.key===context.key;
      if(!relevant||row.canon?.status==='ooc'||!Canon.validateResponse(row.text,Edge.isEdge(row.part)?edgeContext(context):context).ok)return false;
      const key=row.part+':'+row.textId;if(seen.has(key))return false;seen.add(key);return true;
    }));
  }
  pick(context,part,random=Math.random,{excludeIds=[]}={}){
    if(this.blocked)return null;part=canonicalPart(part);
    const excluded=new Set(excludeIds),lines=this.playable(context).filter(row=>row.part===part&&!excluded.has(row.id));
    const once=row=>row.category==='special'||this.data.specialIds.includes(row.textId);
    const special=lines.filter(row=>once(row)&&!this.data.usedSpecial.includes(row.textId));
    const normal=lines.filter(row=>!once(row));
    let pool=special.length&&(!normal.length||random()<.15)?special:normal;
    const slot=`${Edge.isEdge(part)?edgeContext(context).key:context.key}:${part}`,last=this.data.last[slot];
    if(pool.length>1)pool=pool.filter(row=>row.textId!==last);
    if(!pool.length)return null;
    const line=pool[Math.min(pool.length-1,Math.floor(random()*pool.length))],next=structuredClone(this.data),isOnce=once(line);
    next.last[slot]=line.textId;if(isOnce){next.specialIds=[...new Set([...next.specialIds,line.textId])];next.usedSpecial=[...new Set([...next.usedSpecial,line.textId])];}
    if(!this.save(next))return null;
    return structuredClone({...line,category:isOnce?'special':'normal'});
  }
  summary(context){
    const lines=this.playable(context),plan=this.data.plan;
    return {revision:this.data.revision,day:this.data.day,drafts:this.data.drafts.length,retained:this.data.retained.length,readyParts:new Set(lines.filter(row=>!this.data.usedSpecial.includes(row.textId)).map(row=>row.part)).size,totalParts:context.parts.length+edgeGroup.parts.length,normal:lines.filter(row=>row.category!=='special'&&!this.data.specialIds.includes(row.textId)).length,special:lines.filter(row=>(row.category==='special'||this.data.specialIds.includes(row.textId))&&!this.data.usedSpecial.includes(row.textId)).length,completed:plan?.jobs.filter(job=>job.status==='done').length||0,jobs:plan?.jobs.length||0,failed:plan?.jobs.filter(job=>['failed','interrupted'].includes(job.status)).length||0,planned:!!plan,paused:!!plan?.paused||!!this.data.needsReview,enabled:this.data.settings.enabled,relationship:Relationship.id,error:this.error||(this.data.needsReview?'关系规则已更新，旧候选保留但不再使用；请手动点击生成以确认继续，不会自动重跑收费任务。':plan?.error)||''};
  }
  list({view='drafts',comboId='',part='',category='',page=0}={}){
    const source=(view==='retained'?this.data.retained:this.data.drafts).map(row=>({...row,comboId:Edge.isEdge(row.part)?EDGE_ID:row.comboId,category:this.data.specialIds.includes(row.textId)?'special':row.category}));
    const rows=source.filter(row=>(!comboId||row.comboId===comboId)&&(!part||row.part===part)&&(!category||row.category===category));
    const index=Math.max(0,Math.floor(Number(page)||0)),start=index*30;
    const displayCatalog=catalog.map(combo=>combo.scope==='edge'?combo:{...combo,display:{scene:SCENES[combo.scene],outfit:C.outfitNames[combo.outfit],pose:C.poseNames[combo.pose],localized:Object.fromEntries(Object.entries(manifest.presentation?.localized||{}).map(([language,value])=>[language,{outfit:value.labels?.outfits?.[combo.outfit],pose:value.labels?.poses?.[combo.pose]}]))}});
    return structuredClone({settings:this.data.settings,catalog:displayCatalog,labels,defaults:Object.fromEntries(Object.keys(labels).map(id=>[id,defaultCount(id)])),revision:this.data.revision,total:rows.length,page:index,rows:rows.slice(start,start+30).map(row=>({...row,librarySource:view==='retained'?'retained':'candidate',consumed:this.data.usedSpecial.includes(row.textId)}))});
  }
}
function makePlan(library,options,day){
  const {stats,config}=options,jobs=[];
  for(const selected of library.data.settings.combos){
    const combo=byId.get(selected.id);if(combo.restricted&&!stats.settings.adultMode)continue;
    const settings={...stats.settings,outfit:combo.outfit,pose:combo.pose,helmet:combo.helmet,outfitSubstates:{[combo.outfit]:{[combo.pose]:'original'}}};delete settings.wear;
    const state={...stats,settings};
    const scene=options.context?.scene||config.scene||stats.sceneLocation||'home';
    const base=contextFor(state,combo.pose,config,scene),context=combo.id===EDGE_ID?edgeContext(base):base;
    let targets=[],size=0;
    const flush=()=>{if(size)jobs.push({id:String(jobs.length),comboId:combo.id,context,targets,status:'pending',imported:0});targets=[];size=0;};
    for(const part of combo.parts){let count=selected.counts[part]||0;while(count){const take=Math.min(count,6-size);targets.push({part,count:take});size+=take;count-=take;if(size===6)flush();}}
    flush();
  }
  return {day,relationship:Relationship.id,profile:contextFor(stats,stats.settings.pose,config,'').profile,paused:false,error:'',jobs};
}
class LibraryGenerator{
  constructor(library,reply,onChange=()=>{},clock=()=>Date.now()){this.clock=clock;library.clock=clock;this.library=library;this.reply=reply;this.onChange=onChange;this.current=null;this.epoch=0;this.error='';}
  rollover(now=this.clock()){
    if(this.library.data.needsReview)return false;
    if(dayOf(now)<=this.library.data.day)return false;
    this.cancel();const changed=this.library.rollover(dayOf(now));this.error='';this.onChange();return changed;
  }
  cancel(){
    this.epoch++;const active=this.current;this.current=null;active?.controller.abort();
    const plan=this.library.data.plan;
    if(active&&plan){const next=structuredClone(this.library.data);for(const job of next.plan.jobs)if(job.status==='running')job.status='interrupted';next.plan.paused=true;next.plan.error='生成已暂停，可手动继续；已完成批次不会重复请求。';this.library.save(next);this.onChange();}
  }
  async run(options,now=this.clock(),{retryFailed=false}={}){
    const lib=this.library;
    // Upgrades never authorize paid plans or discard old drafts on scheduler rollover.
    if(lib.data.needsReview){
      if(!retryFailed||lib.blocked||dayOf(now)<lib.data.day||!lib.data.settings.enabled||!options.config.baseUrl?.trim()||!options.config.model?.trim())return;
      const next=structuredClone(lib.data);next.promptRevision=PROMPT_REVISION;next.needsReview=false;
      try{lib.commit(next);this.onChange();}catch(e){this.error=e.message;return;}
    }
    try{this.rollover(now);}catch(e){this.error=e.message;return;}
    if(this.current)return this.current.promise;
    const day=dayOf(now);
    if(lib.blocked||day<lib.data.day||!lib.data.settings.enabled||!options.config.baseUrl?.trim()||!options.config.model?.trim())return;
    if(lib.data.plan?.edgeScopeLegacy)return;
    const profile=contextFor(options.stats,options.stats.settings.pose,options.config,'').profile;
    if(lib.data.plan&&lib.data.plan.profile!==profile){
      if(lib.data.plan.paused&&lib.data.plan.error?.startsWith('角色设定已改变'))return;
      const next=structuredClone(lib.data);next.plan.paused=true;next.plan.error='角色设定已改变，今日计划暂停；新设定将在明日生成时使用。';lib.save(next);this.onChange();return;
    }
    if(!lib.data.plan){const next=structuredClone(lib.data);next.plan=makePlan(lib,options,day);try{lib.commit(next);this.onChange();}catch(e){this.error=e.message;return;}}
    if(lib.data.plan.paused&&!retryFailed)return;
    if(retryFailed){const next=structuredClone(lib.data);for(const job of next.plan.jobs)if(['failed','interrupted'].includes(job.status)){job.status='pending';delete job.error;}next.plan.paused=false;next.plan.error='';lib.commit(next);}
    if(!lib.data.plan.jobs.some(job=>job.status==='pending'))return;
    const active={controller:new AbortController(),epoch:++this.epoch,day};this.current=active;this.error='';
    active.promise=this.process(active,options).finally(()=>{if(this.current===active){this.current=null;this.onChange();}});
    return active.promise;
  }
  async process(active,options){
    const lib=this.library,valid=()=>this.current===active&&active.epoch===this.epoch&&lib.data.day===active.day&&!active.controller.signal.aborted;
    try{
      while(valid()){
        const job=lib.data.plan.jobs.find(row=>row.status==='pending');if(!job)break;
        const combo=byId.get(job.comboId);
        if(combo.restricted&&!options.stats.settings.adultMode)throw new Error('成人素材已关闭，今日相关组合暂停。');
        let next=structuredClone(lib.data);next.plan.jobs.find(row=>row.id===job.id).status='running';lib.commit(next);this.onChange();
        const stats={...options.stats,settings:{...options.stats.settings,outfit:combo.outfit,pose:combo.pose,helmet:combo.helmet,wear:job.context.appearance?.wear,outfitSubstates:{[combo.outfit]:{[combo.pose]:job.context.appearance?.substate||'original'}}}};
        let canonResult;
        const content=await this.reply({config:{...options.config,scene:job.context.scene,libraryScope:combo.scope,retrievalQuery:job.targets.map(target=>labels[target.part]).join(' ')},key:options.key,history:[],stats,mode:'touch-library',text:batchPrompt(job.context,job.targets),maxTokens:2048,signal:active.controller.signal,onResult:result=>{canonResult=result;}});
        if(!valid())return;
        // Real-time rollover is handled by the scheduler; also guard network completions at midnight.
        if(dayOf(this.clock())>active.day){this.rollover();return;}
        const rows=parseBatch(content,job.targets,job.context,canonResult?.sourceIds||[]);if(!rows.length)throw new Error('本批次未返回有效候选，已暂停，避免反复消耗接口费用。');
        next=structuredClone(lib.data);let imported=0;
        for(const row of rows){
          const id=hash(JSON.stringify([active.day,job.context.key,row.part,row.textId]));
          if(next.drafts.some(item=>item.id===id)||next.retained.some(item=>item.context.key===job.context.key&&item.part===row.part&&item.textId===row.textId))continue;
          next.drafts.push({...row,id,day:active.day,context:job.context,comboId:job.comboId});imported++;
        }
        Object.assign(next.plan.jobs.find(row=>row.id===job.id),{status:'done',imported,returned:rows.length});lib.commit(next);this.onChange();
      }
    }catch(e){
      if(!valid())return;this.error=e.message||'候选生成失败。';const next=structuredClone(lib.data);next.plan.paused=true;next.plan.error=this.error;
      const job=next.plan.jobs.find(row=>row.status==='running');if(job){job.status='failed';job.error=this.error;}lib.save(next);this.onChange();
    }
  }
}
return {TouchLibrary,LibraryGenerator,contextFor,edgeContext,EDGE_ID,dayOf,get catalog(){return structuredClone(catalog);},validateSettings,defaultSettings,batchPrompt,parseBatch,makePlan,DAILY_LIMIT,PROMPT_REVISION,textId,get labels(){return {...labels};}};
}
module.exports={createTouchLibrary};

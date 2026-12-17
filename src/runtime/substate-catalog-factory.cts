// @ts-nocheck — Existing JavaScript contracts need explicit types.
function createSubstateCatalog({pack,composition:C}){
  if(!pack||typeof pack.read!=='function'||typeof pack.catalog!=='function'||typeof pack.file!=='function'||!C||['resolve','appearanceOptions','activeSubstate'].some(key=>typeof C[key]!=='function'))throw new TypeError('子状态目录缺少显式角色服务');
  const manifest=structuredClone(pack.read('appearance'));
  const profile=pack.manifest?.name?structuredClone(pack.read('profile')):null;
  const actorNames=[pack.manifest?.name,profile?.identity?.name,profile?.identity?.nameJa,...(profile?.identity?.aliases||[])].filter(Boolean);
  if(!actorNames.length)actorNames.push('示例角色');
  const others=(profile?.relationships||[]).flatMap(r=>[r.name,r.name?.replace(/(?:亲方|先生|师傅)$/,''),...(r.aliases||[])]).filter(n=>n&&!actorNames.includes(n));
  function actorText(input){let text=String(input||'').normalize('NFKC');if(require('./appearance-actor.cjs').otherTarget(text,{characterName:pack.manifest?.name,otherNames:others}))return '';for(const name of [...actorNames].sort((a,b)=>b.length-a.length))text=text.split(name).join('当前角色');return text;}
  const sources=new Map(structuredClone(pack.catalog().assets).map(a=>[a.id,a]));
const signature=project=>JSON.stringify(project||null);
const cleanName=value=>String(value).normalize('NFKC').replace(/\s+/g,'').replace(/（/g,'(').replace(/）/g,')');
function traits(project,settings,item={}){
  const base=C.resolve(manifest,settings).body;
  const layers=project?.states?.flatMap(s=>s.layers.filter(l=>l.visible!==false&&(!l.follow||l.slot==='body')).map(l=>l.follow?{...l,frames:[base]}:l))||[{frames:[base]}];
  const names=layers.flatMap(l=>l.frames).map(id=>sources.get(id)?.source||manifest.composition.assets[id]?.file||'');
  const text=names.join('\n'),organs=names.filter(n=>/性器/.test(n));
  const arousal=organs.length?(organs.some(n=>/勃起/.test(n))?'aroused':'normal'):/勃起/.test(text)?'aroused':'normal';
  return {opening:['open','closed'].includes(item.opening)?item.opening:/股间.*张开/.test(text)?'open':'closed',arousal:['normal','aroused'].includes(item.bodyKind)?item.bodyKind:arousal,
    surface:['sweaty','wet'].includes(item.bodyKind)?item.bodyKind:/湿身/.test(text)?'wet':/汗.*(?:全裸|半裸|衬衫)/.test(text)?'sweaty':'dry',
    faceSweat:/汗.*脸/.test(text),stain:/精液/.test(text)?'fluid':'none',
    phase:/射精/.test(text)?'emission':/忍耐/.test(text)?'restraint':'none',
    accessories:['水','湿泳装','钉袋','泡沫'].filter(n=>names.some(f=>f.includes(n)&&!/湿身/.test(f))),
    exposed:/全裸外露/.test(text),wear:item.wear||(settings.outfit==='hanra'?'shirtless':'full'),
    shoes:typeof item.shoes==='boolean'?item.shoes:/身体|股间/.test(text)?/_鞋\./.test(text):!!settings.shoes,
    fixed:!!project&&!project.states.some(s=>s.layers.some(l=>l.follow&&['eyes','mouth'].includes(l.slot))),
    known:!layers.some(l=>l.frames.some(id=>!sources.has(id)&&!manifest.composition.assets[id]))};
}
function group(name){return name.startsWith('脱上衣')?'shirtless':name.startsWith('材质 ·')?'material':name.startsWith('配件 ·')?'accessory':name.startsWith('原图 ·')?'original':/固定原图/.test(name)?'fixed':'body';}

function list(edits,settings){
  const scope=C.editKey(settings.outfit,settings.pose),items=C.appearanceOptions(edits,settings.outfit,settings.pose);
  if(edits.entries?.[scope])items.push({id:'default',name:'工坊默认',restricted:C.projectRestricted(edits,edits.entries[scope])});
  return items.map(item=>{
    const project=item.id==='original'?null:edits.entries?.[C.editKey(settings.outfit,settings.pose,item.id)];
    const files=[...new Set(project?.states?.flatMap(s=>s.layers.filter(l=>l.visible!==false&&!l.follow).flatMap(l=>l.frames))||[])];
    const complete=item.id==='original'||!!project?.states?.length&&project.states.every(s=>s.layers.some(l=>l.visible!==false&&(l.slot==='body'||l.frames?.some(id=>sources.get(id)?.category==='body')))&&s.layers.every(l=>l.follow||l.frames?.length));
    const missing=files.filter(id=>!manifest.composition.assets[id]&&!/^user-[a-f0-9]{32}$/.test(id));
    const t=traits(project,settings,item);
    if(!project)t.shoes=!!settings.shoes;
    return {...item,scope,project,traits:t,signature:signature(project),category:group(item.name),
      available:complete&&!missing.length&&(!item.restricted||settings.adultMode),
      reason:!complete?'incomplete-project':missing.length?'missing-asset':item.restricted&&!settings.adultMode?'restricted':'ok',
      automatic:complete&&!missing.length&&t.known};
  });
}
function available(edits,settings){return list(edits,settings).filter(r=>r.available);}
function current(edits,settings){return list(edits,settings).find(r=>r.id===C.activeSubstate(edits,settings));}
function named(rows,value,preferred){
  const exact=rows.find(r=>r.id===value);if(exact)return exact;
  if(preferred?.wear==='shirtless'&&!String(value).startsWith('脱上衣')){

    const aliases=rows.filter(r=>r.traits.wear==='shirtless'&&r.traits.shoes===preferred.shoes&&cleanName(r.name.replace(/^脱上衣\s*·\s*/,'').replace(/（穿鞋）$/,''))===cleanName(value));
    if(aliases.length===1)return aliases[0];
  }
  const matches=rows.filter(r=>cleanName(r.name)===cleanName(value));
  return matches.length&&matches.every(r=>r.signature===matches[0].signature)?matches[0]:matches.length===1?matches[0]:null;
}
function resolve(edits,settings,wanted){
  const rows=available(edits,settings);
  if(wanted.substate)return named(rows,wanted.substate);
  const prior=current(edits,settings)?.traits;
  const target={...prior,...wanted};delete target.substate;
  return rows.filter(r=>r.automatic&&Object.entries(target).every(([k,v])=>['fixed','known'].includes(k)||JSON.stringify(r.traits[k])===JSON.stringify(v)))
    .sort((a,b)=>Number(b.id===C.activeSubstate(edits,settings))-Number(a.id===C.activeSubstate(edits,settings))||Number(a.category==='material')-Number(b.category==='material')||Number(b.id==='original')-Number(a.id==='original'))[0]||null;
}
function validate(row,edits,settings){return !!row&&available(edits,settings).some(r=>r.id===row.id&&r.signature===row.signature);}
function preflight(row){
  if(!row?.available)return false;
  const files=row.project?.states?.flatMap(s=>s.layers.flatMap(l=>l.follow?[]:l.frames))||[];
  return files.every(id=>{
    const file=manifest.composition.assets[id]?.file;
    if(!file)return /^user-[a-f0-9]{32}$/.test(id);
    try{pack.file(file);return true;}catch{return false;}
  });
}
// The action field supplies current actions; quoted, hypothetical and other actors stay inert.
function actionClauses(text){
  const result=[],quotes={'“':'”','「':'」','『':'』','"':'"'};let start=0,quote=null;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quote){if(c===quote)quote=null;continue;}
    if(quotes[c]){quote=quotes[c];continue;}
    if(/[。！!？?\n；;]/.test(c)){result.push({text:text.slice(start,i),question:/[？?]/.test(c)});start=i+1;}
  }
  result.push({text:text.slice(start),question:false});return result;
}
function explicitSelection(clause,rows,preferred){
  const selected=(row,value)=>({substate:row.id,...(value!==row.id?{selectionName:row.name,selectionScope:row.scope}:{})});
  const direct=named(rows,clause,preferred);if(direct)return selected(direct,clause);
  const set=clause.match(/^(?:切换(?:到|成|为)?|切回|恢复(?:到|成|为)?|设为|变为)\s*(.+)$/);if(!set)return null;
  let value=set[1].trim();const closing={'“':'”','「':'」','『':'』','"':'"'}[value[0]];
  if(closing){if(!value.endsWith(closing))return null;value=value.slice(1,-1).trim();}
  const row=named(rows,value,preferred);if(row)return selected(row,value);
  if(/^(正常|正常状态|常态)$/.test(value))return {reset:true};
  if(/^(默认|默认搭配|工坊默认)$/.test(value))return {substate:'default'};
  if(/^(原版|原图|原版状态)$/.test(value))return {substate:'original'};
  return {substate:value};
}
function actions(input,rows,preferred){
  const text=actorText(input),result=[];
  for(const raw of actionClauses(text)){
    if(raw.question||/[吗么]\s*[）)]?$/.test(raw.text.trim()))continue;
    let clause=raw.text.trim().replace(/^\*+|\*+$/g,'');if(clause.startsWith('(')&&clause.endsWith(')'))clause=clause.slice(1,-1).trim();
    const selection=explicitSelection(clause,rows,preferred);
    if(selection){result.push({...selection,signal:'neutral',basis:'action',timing:'start',local:true});continue;}
    if(!clause||/[“”「」『』"]|如果|假如|要是|曾经|昨天|之前|回忆|打算|准备|将要|明天|不要|不想|没有|并未|没把|没拉|没脱|没穿|并不|未曾|不拉|不脱|不穿|不能|不许|是否|别|取消|希望|想要|可以|能不能|问/.test(clause))continue;
    if(/(?:我的|自己的)(?:裤|拉链|上衣|衣服)|(?:别人|对方的朋友)/.test(clause))continue;
    const tokens=[];
    // A request governs the following action, not an earlier completed action.
    const requested=at=>/(?:让|叫)(?:当前角色|他|对方)(?:把)?[^，,。；;]*$/.test(clause.slice(0,at));
    for(const m of clause.matchAll(/(拉下|拉开|解开|打开|拉上|合上|关上)(?:(?:了|他的|当前角色的|你的|当前角色|他|你|的|一下|轻轻|把|裤子|裤子的)\s*){0,6}(裤链|裤裆拉链|裤子拉链|裤子的拉链|拉链)/g))if(!requested(m.index)&&!/背包|包包|外套|夹克|上衣/.test(clause.slice(Math.max(0,m.index-8),m.index+m[0].length)))tokens.push({at:m.index,opening:/拉上|合上|关上/.test(m[1])?'closed':'open'});
    const actor='(?:(?:了|他的|当前角色的|你的|当前角色|他|你|的|一下|轻轻|把)\\s*){0,6}';
    for(const m of clause.matchAll(new RegExp('(脱下|脱掉|脱去|穿上|穿回|穿好)'+actor+'上衣','g')))if(!requested(m.index))tokens.push({at:m.index,wear:m[1].startsWith('脱')?'shirtless':'full'});

    // The session decides whether the current shirtless outfit can become underwear.
    for(const m of clause.matchAll(new RegExp('(脱下|脱掉|脱去|脱|拉下|褪下|穿上|穿回|穿好)'+actor+'(裤子(?!拉链)|长裤(?!拉链)|下装)','g')))if(!requested(m.index))tokens.push(m[1].startsWith('穿')?{at:m.index,meaning:{actor:'character',mode:'action',operation:'restore-pants'}}:{at:m.index,meaning:{actor:'character',mode:'action',operation:'remove-pants'}});

    for(const m of clause.matchAll(/(?:裤子|长裤|下装)(?:给|也|继续|再|先|都|已经|完全|他|当前角色|的|\s){0,6}(?:脱了|脱掉(?:了)?|脱下(?:了)?)/g))if(!requested(m.index))tokens.push({at:m.index,meaning:{actor:'character',mode:'action',operation:'remove-pants'}});
    const outfitLabels=Object.entries(C.clothingNames).map(([id,name])=>({id,name}));
    for(const item of outfitLabels)for(const m of clause.matchAll(new RegExp('(换上|换回|换成|穿上)'+actor+item.name,'g')))if(!requested(m.index))tokens.push({at:m.index,outfit:item.id});
    for(const m of clause.matchAll(/(?:把|将)?(?:当前角色|他|对方)(?:的身体|身上)?(?:淋湿|弄湿|浇湿)(?:了)?|(?:当前角色|他|对方)(?:已经)?(?:浑身湿透|全身湿透)|(?:擦干|擦掉)(?:(?:了|当前角色|他|的|身上|身体|全身)\s*){0,5}(?:水|汗水|汗)/g))if(!requested(m.index))tokens.push({at:m.index,surface:/擦/.test(m[0])?'dry':'wet'});
    for(const m of clause.matchAll(/(?:当前角色|他|对方)(?:已经|浑身|全身)?(?:出汗了|出了汗|汗流浃背)/g))if(!requested(m.index))tokens.push({at:m.index,surface:'sweaty'});
    for(const m of clause.matchAll(/(?:让|使|令)(?:当前角色|他|对方)(?:已经|立刻|马上|变得)?(勃起|恢复(?:到)?正常|恢复(?:到)?常态|软下来)(?:了)?/g)){
      if(/(?:想|试图|尝试|要求|请|叫|命令)(?:要)?\s*$/.test(clause.slice(0,m.index))||/^[吗么]/.test(clause.slice(m.index+m[0].length)))continue;
      tokens.push({at:m.index,end:m.index+m[0].length,arousal:m[1]==='勃起'?'aroused':'normal'});
    }
    for(const m of clause.matchAll(/(?:当前角色|他|对方)(?:已经)?(?:释放完|射精完|恢复常态|恢复正常)(?:了|毕)?/g))if(!tokens.some(t=>t.at<=m.index&&t.end>m.index)&&!/(?:想|试图|尝试|要求|请|叫|命令)\s*$/.test(clause.slice(0,m.index)))tokens.push({at:m.index,arousal:'normal'});
    const set=clause.match(/(?:切换(?:到|成|为)?|切回|恢复(?:到|成|为)?|设为|变为)\s*[「『]?(.+?)\s*[」』]?$/);
    if(set&&!requested(set.index)&&!tokens.some(t=>t.at<=set.index&&t.end>set.index)){const value=set[1].trim(),row=named(rows,value);if(row)tokens.push({at:set.index,substate:row.id});else if(/^(正常|正常状态|常态)$/.test(value))tokens.push({at:set.index,reset:true});else if(/^(默认|默认搭配|工坊默认)$/.test(value))tokens.push({at:set.index,substate:'default'});else if(/^(原版|原图|原版状态)$/.test(value))tokens.push({at:set.index,substate:'original'});}
    const combined=[];
    for(const token of tokens.sort((a,b)=>a.at-b.at)){
      const previous=combined.at(-1);
      // Simultaneous explicit changes select one complete recipe, without an intermediate state.
      if(previous&&(previous.opening&&!previous.arousal&&token.arousal||previous.arousal&&!previous.opening&&token.opening)&&!previous.substate&&!previous.reset&&!/然后|接着|随后|之后|再/.test(clause.slice(previous.at,token.at)))Object.assign(previous,token,{at:previous.at});
      else combined.push({...token});
    }
    result.push(...combined.map(item=>{const {at:_at,end:_end,...value}=item;return {...value,signal:'neutral',basis:'action',timing:'start',local:true};}));

  }
  return result.length>16?[{invalid:'too-many-actions'}]:result;
}
function clothingRequest(input){
  const text=actorText(input);
  if(/[“”「」『』"]|如果|假如|要是|昨天|之前|回忆|打算|明天|以后|等会|不要|不想|没有|没脱|不脱|不许|别|我的裤|自己的裤|别人/.test(text))return null;
  return /(?:脱下|脱掉|脱去|脱|褪下|拉下)[^，,。！？?!；;\n]{0,12}(?:裤子(?!拉链)|长裤(?!拉链)|下装)|(?:裤子|长裤|下装)[^，,。！？?!；;\n]{0,8}(?:脱下|脱掉|脱了)/.test(text)?'remove-pants':null;
}
function visualRequest(input){return /(?:脱|穿|换|拉下|拉上|切换|恢复).{0,12}(?:上衣|裤子|裤链|服|状态)|(?:上衣|裤子|裤链).{0,8}(?:脱|穿|拉下|拉上)/.test(String(input||''));}
function report(edits){
  return Object.keys(edits.substates||{}).flatMap(scope=>{const [pose,outfit]=scope.split(':');return list(edits,{outfit,pose,adultMode:true,shoes:false}).map(r=>({scope,id:r.id,name:r.name,category:r.category,traits:r.traits,available:r.available,automatic:r.automatic,explicit:r.available,reason:r.reason,filesPresent:preflight(r)}));});
}
return {signature,cleanName,list,available,current,named,resolve,validate,preflight,actions,clothingRequest,visualRequest,report};
}
module.exports={createSubstateCatalog};

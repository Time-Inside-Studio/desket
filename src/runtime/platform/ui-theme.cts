const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const FORMAT='pet-ui-theme',HOST_VERSION=1;
const ID=/^[a-z][a-z0-9]*(?:[.-][a-z0-9]+)+$/;
const GROUP=/^[a-z][a-z0-9.-]{0,99}$/;
const imageTypes={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp'},fontTypes={'.woff2':'font/woff2'};
type ThemeAsset = { file:string; kind:'image'|'font'; sha256:string };
function check(condition,message){if(!condition)throw Error('UI主题：'+message);}
function object(value){return value&&typeof value==='object'&&!Array.isArray(value);}
function keys(value,allowed){check(object(value),'对象格式无效');check(Object.keys(value).every(k=>allowed.includes(k)),'含有未支持的字段');}
function text(value,max=120){check(typeof value==='string'&&value.length>0&&value.length<=max&&!/[\x00-\x1f]/.test(value),'文字无效');return value;}
function assetId(value,assets){check(typeof value==='string'&&Object.hasOwn(assets,value),'素材引用不存在');}
function validate(raw,characterId,groupId){
  const collection=groupId!==undefined;
  keys(raw,['format','version','id','name','hostVersion','scope','credit','tokens','assets','components','runtime','scene','collectionLayer',...(collection?['collectionId','desktop']:[])]);
  check(raw.format===FORMAT&&raw.version===1&&raw.hostVersion===HOST_VERSION,'格式或宿主版本不兼容');
  check(ID.test(raw.id),'主题ID无效');text(raw.name,60);text(raw.credit,160);
  keys(raw.scope,collection?['collectionId']:['characterId','collectionId']);
  if(collection)check(GROUP.test(groupId)&&raw.scope.collectionId===groupId&&(raw.collectionId===undefined||raw.collectionId===groupId),'主题不属于此集合');
  else check(raw.scope.characterId===characterId,'主题不属于此角色');
  if(raw.scope.collectionId!==undefined)check(typeof raw.scope.collectionId==='string'&&GROUP.test(raw.scope.collectionId),'作品ID无效');
  keys(raw.tokens||{},['accent','background','foreground','muted','font']);
  for(const [key,value]of Object.entries((raw.tokens||{}) as Record<string,string>))if(key!=='font')check(/^#[a-f0-9]{6}$/i.test(value),'颜色必须为六位十六进制');
  check(object(raw.assets)&&Object.keys(raw.assets).length<=48,'素材数量无效');
  for(const [id,asset]of Object.entries(raw.assets as Record<string,ThemeAsset>)){
    check(/^[a-z][a-z0-9-]{0,50}$/.test(id),'素材ID无效');keys(asset,['file','kind','sha256']);
    require('../resource-path.cjs').relativeFile(asset.file);check(['image','font'].includes(asset.kind),'素材种类无效');
    check(/^[a-f0-9]{64}$/.test(asset.sha256),'素材校验值无效');
    check(!!(asset.kind==='font'?fontTypes:imageTypes)[path.extname(asset.file).toLowerCase()],'素材格式不支持');
  }
  if(raw.tokens?.font){assetId(raw.tokens.font,raw.assets);check(raw.assets[raw.tokens.font].kind==='font','字体引用无效');}
  keys(raw.components,['button','card','surface']);
  for(const [slot,allowed]of Object.entries({button:['default','sign','stamp'],card:['default','notice','ticket'],surface:['default','worksite','paper']}))check(allowed.includes(raw.components[slot]),'组件槽位不兼容');
  let nodes=0;
  function tree(node,depth=0){
    keys(node,['component','text','binding','asset','action','variant','children']);check(++nodes<=80&&depth<=6,'组件树过深或过大');
    check(['Stack','Grid','Frame','Title','Text','Image','Action','Status','Separator'].includes(node.component),'组件未注册');
    if(node.text!==undefined)text(node.text,300);
    if(node.binding!==undefined)check(['role.name','role.version','runtime.phase','runtime.description'].includes(node.binding),'数据绑定未注册');
    if(node.asset!==undefined)assetId(node.asset,raw.assets);
    if(node.component==='Image')check(raw.assets[node.asset]?.kind==='image','图片组件缺少图片素材');
    if(node.component==='Action')check(typeof node.action==='string','动作组件缺少动作');
    if(node.action!==undefined)check(node.component==='Action'&&['show','stop','launch','assets','library'].includes(node.action),'动作未注册');
    if(node.variant!==undefined)check(['default','quiet','accent'].includes(node.variant),'组件变体无效');
    if(node.children!==undefined){check(Array.isArray(node.children)&&node.children.length<=20,'子组件无效');node.children.forEach(child=>tree(child,depth+1));}
  }
  if(!collection||raw.runtime!==undefined)tree(raw.runtime);
  function image(id){assetId(id,raw.assets);check(raw.assets[id].kind==='image','场景素材必须为图片');}
  if(raw.desktop!==undefined){
    keys(raw.desktop,['badge','actions']);
    if(raw.desktop.badge!==undefined)image(raw.desktop.badge);
    if(raw.desktop.actions!==undefined){
      keys(raw.desktop.actions,require('../character-presentation.cjs').toolbarActions);
      for(const asset of Object.values(raw.desktop.actions))image(asset);
    }
  }
  function mask(value){check(typeof value==='string'&&/^[A-Za-z0-9+/]+={0,2}$/.test(value)&&Buffer.from(value,'base64').length===4050,'人物点击区域无效');}
  if(raw.collectionLayer!==undefined){
    check(!collection&&raw.scope.collectionId&&!raw.scene,'人物图层须属于一个集合');
    keys(raw.collectionLayer,['asset','mask']);image(raw.collectionLayer.asset);mask(raw.collectionLayer.mask);
  }
  if(collection)check(raw.scene,'集合主题缺少场景');
  if(raw.scene){
    keys(raw.scene,['width','height','background','logo','credit',collection?'layerOrder':'layers']);
    check(raw.scene.width===1920&&raw.scene.height===1080,'场景画布必须为1920×1080');image(raw.scene.background);
    for(const key of ['logo','credit']){
      const box=raw.scene[key];if(collection&&box===undefined)continue;
      keys(box,['asset','x','y','width','height']);image(box.asset);
      for(const p of ['x','y','width','height'])check(Number.isFinite(box[p])&&Math.abs(box[p])<=3840,'场景位置无效');
      check(box.width>0&&box.height>0,'场景尺寸无效');
    }
    if(collection){
      const order=raw.scene.layerOrder??[];
      check(Array.isArray(order)&&order.length<=24&&new Set(order).size===order.length&&order.every(id=>typeof id==='string'&&ID.test(id)),'人物图层顺序无效');
    }else{
      check(Array.isArray(raw.scene.layers)&&raw.scene.layers.length<=24,'人物层数量无效');const ids=new Set();
      for(const layer of raw.scene.layers){keys(layer,['characterId','name','asset','mask']);check(ID.test(layer.characterId)&&!ids.has(layer.characterId),'人物身份无效或重复');ids.add(layer.characterId);text(layer.name,60);image(layer.asset);mask(layer.mask);}
    }
  }
  return structuredClone(raw);
}
function readThemeAsset(source,name,limit){
  if(source.readAsset){
    const asset=source.readAsset(name,limit);check(asset,'素材超过容量限制');return asset;
  }
  const file=source.file(name),stat=fs.statSync(file);
  check(stat.isFile()&&stat.size<=limit,'素材超过容量限制');
  return {file,data:fs.readFileSync(file)};
}
function loadTheme(source,relative,characterId,groupId,includeData,layerOnly=false){
  const {data}=readThemeAsset(source,relative,128*1024);
  const theme=validate(JSON.parse(data.toString('utf8')),characterId,groupId);let total=0;
  if(layerOnly&&!theme.collectionLayer)return {theme:null,warning:null};
  const resources:Record<string,string>={};for(const [id,asset]of Object.entries(theme.assets as Record<string,ThemeAsset>)){
    if(layerOnly&&id!==theme.collectionLayer.asset)continue;
    const {file,data:bytes}=readThemeAsset(source,asset.file,2*1024*1024);total+=bytes.length;check(total<=12*1024*1024,'素材超过容量限制');
    check(crypto.createHash('sha256').update(bytes).digest('hex')===asset.sha256,'素材内容与清单不一致');
    const ext=path.extname(file).toLowerCase();
    if(ext==='.png')check(bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))&&bytes.readUInt32BE(16)>0&&bytes.readUInt32BE(16)<=4096&&bytes.readUInt32BE(20)>0&&bytes.readUInt32BE(20)<=4096,'PNG素材格式或尺寸无效');
    if(ext==='.jpg'||ext==='.jpeg')check(bytes.length>=4&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255,'JPEG素材无效');
    if(ext==='.webp')check(bytes.length>=16&&bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP','WEBP素材无效');
    if(ext==='.woff2')check(bytes.length>=48&&bytes.toString('ascii',0,4)==='wOF2','WOFF2字体无效');
    if(includeData)resources[id]=require('../window-media.cjs').url(file,imageTypes[ext]||fontTypes[ext],bytes);
  }
  return {theme:{...theme,resources},warning:null};
}
function load(pack,{includeData=true,layerOnly=false}={}){
  const relative=pack.manifest.presentation.ui;if(!relative)return {theme:null,warning:null};
  const result=loadTheme(pack.themeSource||pack,relative,pack.manifest.characterId,undefined,includeData,layerOnly);
  if(result.theme?.collectionLayer&&pack.manifest.presentation.collectionId)check(
    result.theme.scope.collectionId===pack.manifest.presentation.collectionId,'人物图层与角色集合不一致');
  return result;
}
function loadCollection(source,relative,groupId,{includeData=true}={}){
  return loadTheme(source,relative,undefined,groupId,includeData);
}
function resolve(library,input){try{return load(library.collectionRole?.(input.characterId,input.version)??library.resolve(input.characterId,input.version));}catch(error){return {theme:null,warning:'此角色主题未能加载，已使用默认界面。'+(String(error.message).startsWith('UI主题：')?error.message:'请检查主题资源。')};}}
function resolvePanelTheme(pack, collectionTheme, loadRoleTheme = () => load(pack).theme) {
  let collection, role;
  try { collection = collectionTheme?.(); } catch {}
  try { role = loadRoleTheme(); } catch {}
  if (!role && !collection) return null;
  const fontSource = role?.tokens?.font ? role : collection;
  const font = fontSource?.tokens?.font;
  const badge = collection?.desktop?.badge;
  const roleComponents = role?.collectionLayer
    ? Object.fromEntries(Object.entries(role.components).filter(([, variant]) => variant !== 'default'))
    : role?.components;
  return {
    id: role?.id ?? collection.id,
    tokens: { ...collection?.tokens, ...role?.tokens },
    components: { ...collection?.components, ...roleComponents },
    resources: font ? { [font]: fontSource.resources[font] } : {},
    ...(badge && collection.resources?.[badge] ? { badge:collection.resources[badge] } : {}),
  };
}
function resolveCollection(library,content,{groupId,roles}){
  check(typeof groupId==='string'&&GROUP.test(groupId)&&Array.isArray(roles)&&roles.length<=24,'集合查询无效');
  let shared=null,warning=null;
  try{shared=library.collectionTheme?.(groupId)||null;}catch{warning='集合主题素材校验失败，已使用角色卡片。';}
  const seen=new Set(),members=new Set(),layers=[];
  let legacy=null;
  for(const role of roles){
    if(typeof role?.characterId!=='string'||typeof role.version!=='string'||seen.has(role.characterId))continue;
    seen.add(role.characterId);
    try{
      const pack=library.collectionRole?.(role.characterId,role.version)??library.resolve(role.characterId,role.version);
      if(content.groupFor(role.characterId,pack.manifest.presentation)!==groupId)continue;
      members.add(role.characterId);
      const {theme}=load(pack,{layerOnly:!!shared});
      if(theme?.scope.collectionId!==groupId)continue;
      if(shared&&theme.collectionLayer){
        const {asset,mask}=theme.collectionLayer;
        layers.push({characterId:role.characterId,name:pack.manifest.name,imageUrl:theme.resources[asset],mask});
      }else if(!shared&&theme.scene&&!legacy)legacy=theme;
    }catch{warning??='部分角色主题素材校验失败。';}
  }
  if(shared){
    const order=new Map<string,number>((shared.scene.layerOrder??[]).map((id,index)=>[id,index]));
    layers.sort((a,b)=>(order.get(a.characterId)??order.size)-(order.get(b.characterId)??order.size));
  }else if(legacy){
    for(const layer of legacy.scene.layers){
      if(members.has(layer.characterId))layers.push({...layer,imageUrl:legacy.resources[layer.asset]});
    }
  }
  return {theme:shared||legacy,layers,warning};
}
module.exports={FORMAT,HOST_VERSION,validate,load,loadCollection,resolve,resolveCollection,resolvePanelTheme};

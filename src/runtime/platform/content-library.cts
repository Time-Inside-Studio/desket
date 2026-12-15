// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
const image=/\.(png|jpg|jpeg|webp|gif)$/i,audio=/\.(ogg|wav|mp3)$/i;
function contained(root,file){const rel=path.relative(path.resolve(root),path.resolve(file));return rel!==''&&!rel.startsWith('..')&&!path.isAbsolute(rel);}
function inspect(root){
  root=path.resolve(root);if(fs.lstatSync(root).isSymbolicLink())throw Error('素材文件夹不能是目录链接');const files=[];let bytes=0;
  function walk(folder){for(const item of fs.readdirSync(folder,{withFileTypes:true})){
    const file=path.join(folder,item.name);if(item.isSymbolicLink())throw Error('素材不能包含符号链接或目录联接');
    if(item.isDirectory())walk(file);else if(item.isFile()&&(image.test(item.name)||audio.test(item.name))){
      const relative=path.relative(root,file).replace(/\\/g,'/');if(relative.split('/').some(p=>!p||p==='.'||p==='..'||/[\x00-\x1f<>:"|?*%#]/.test(p)||/[ .]$/.test(p)))throw Error('素材路径无效');
      const stat=fs.statSync(file);bytes+=stat.size;if(stat.size>32*1024*1024||files.length>=10000||bytes>512*1024*1024)throw Error('素材包最多 10000 个文件、512 MB，单文件最多 32 MB');
      files.push({path:relative,kind:image.test(item.name)?'image':'music',bytes:stat.size,sha256:digest(fs.readFileSync(file))});
    }
  }}walk(root);if(!files.length)throw Error('文件夹中没有支持的图片或音乐素材');return {root,files,bytes};
}
class ContentLibrary{
  constructor({settings,library}){this.settings=settings;this.library=library;this.previews=new Map();}
  groups(items=this.library.view().items,{data,revision}=this.settings.core()){
    let name='示例作品';
    try{name=this.settings.collectionBook?.().read().workspace.displayName||name;}catch{}
    const groups=[{id:'example-work',name},{id:'ungrouped',name:'未分组'},...(data.groups||[])];
    const known=new Set(groups.map(group=>group.id));
    for(const collection of this.library.collections?.({refresh:false})||[])if(!known.has(collection.collectionId)){
      known.add(collection.collectionId);groups.push({id:collection.collectionId,name:collection.name});
    }
    for(const {presentation}of items){
      const id=presentation?.collectionId;
      if(!id||known.has(id))continue;
      known.add(id);groups.push({id,name:presentation.collectionName||id});
    }
    return {groups,revision};
  }
  groupFor(characterId,presentation,data=this.settings.core().data){

    if(data.characterGroups?.[characterId])return data.characterGroups[characterId];
    presentation??=this.library.view().items.find(item=>item.characterId===characterId)?.presentation;
    return presentation?.collectionId||(characterId.startsWith('example-work.')?'example-work':'ungrouped');
  }
  decorate(view,core=this.settings.core()){
    const {groups}=this.groups(view.items,core);
    return {...view,groups,items:view.items.map(item=>{
      const groupId=this.groupFor(item.characterId,item.presentation??{},core.data);
      return {...item,groupId,groupName:groups.find(group=>group.id===groupId)?.name||'未分组'};
    })};
  }
  saveGroup(input){const {data,revision}=this.settings.core();if(input.revision!==revision)throw Error('分组已改变，请重新载入');if(typeof input.name!=='string'||!input.name.trim()||input.name.length>60)throw Error('分组名称须为 1–60 字');if(this.groups().groups.some(g=>g.name===input.name.trim()))throw Error('分组名称已存在');data.groups=[...(data.groups||[]),{id:'group.'+crypto.randomUUID(),name:input.name.trim()}];this.settings.writeCore(data,revision);return this.groups();}
  assign(input){
    const {data,revision}=this.settings.core();if(revision!==input.revision)throw Error('分组已改变，请重新载入');this.library.resolve(input.characterId,input.version);if(!this.groups().groups.some(g=>g.id===input.groupId))throw Error('分组不存在');
    data.characterGroups={...data.characterGroups,[input.characterId]:input.groupId};this.settings.writeCore(data,revision);return this.decorate(this.library.view());
  }
  view(characterId){
    const view=this.library.view(),core=this.settings.core(),catalogue=this.decorate(view,core);
    return {revision:core.revision,groups:catalogue.groups,items:this.assetItems(view,core.data,characterId),roles:catalogue.items};
  }
  assetItems(view,data,characterId){
    const groupByRole=new Map();
    for(const row of view.items)if(!groupByRole.has(row.characterId))groupByRole.set(row.characterId,this.groupFor(row.characterId,row.presentation??{},data));
    const category=id=>groupByRole.get(id)??this.groupFor(id,{},data);
    const group=characterId?category(characterId):null;
    const visible=a=>!characterId||(a.scope==='role'?a.characterId===characterId:a.groupId===group);
    const items=(data.assets||[]).filter(visible).map(a=>({...a,builtin:false})),seen=new Set();
    for(const item of view.items){
      if(seen.has(item.characterId))continue;
      seen.add(item.characterId);
      const groupId=item.characterId.startsWith('example-work.')?'example-work':category(item.characterId);
      if(characterId&&item.characterId!==characterId&&groupId!==group)continue;
      const pack=this.library.sourcePack?.(item.characterId,item.version,{refresh:false})??this.library.resolve(item.characterId,item.version);
      const appearance=pack.read('appearance');
      if(visible({scope:'role',characterId:item.characterId})){
        const available=this.library.settingsAppearance?.(pack)?.read('appearance')??appearance;
        items.push({id:'builtin-role:'+item.characterId,name:item.name+' · 角色立绘与短语音',scope:'role',characterId:item.characterId,kind:'role',builtin:true,files:[],count:Object.keys(available.composition.assets).length});
      }
      if(characterId&&groupId!==group)continue;
      for(const [scene,asset] of Object.entries(appearance.scenes||{})){
        const id='builtin-scene:'+groupId+':'+(pack.digest?.(asset.file)??digest(fs.readFileSync(pack.file(asset.file))));
        if(items.some(i=>i.id===id))continue;
        items.push({id,name:({work:'材料场',break:'休息处',home:'居所',festival:'祭典',bath:'浴室'})[scene]||scene,scope:'group',groupId,kind:'image',builtin:true,sourceCharacterId:item.characterId,sourceVersion:item.version,sourceFile:asset.file,files:[],count:1});
      }
    }
    for(const extension of view.extensions.filter(e=>e.current&&(!characterId||e.targetCharacterId===characterId)))items.push({id:'extension:'+extension.packageId,name:extension.name,scope:'role',characterId:extension.targetCharacterId,kind:'extension',builtin:false,files:[],count:0,version:extension.packageVersion});
    return items;
  }
  available(characterId){return this.assetItems(this.library.view(),this.settings.core().data,characterId);}
  preview(folder,input){
    if(!['role','group'].includes(input.scope)||typeof input.name!=='string'||!input.name.trim()||input.name.length>80)throw Error('素材名称或归属无效');
    if(input.scope==='role')this.library.resolve(input.characterId,input.version);else if(!this.groups().groups.some(g=>g.id===input.groupId))throw Error('请选择作品分组');
    const inventory=inspect(folder),token=crypto.randomUUID();this.previews.clear();this.previews.set(token,{inventory,binding:{name:input.name.trim(),scope:input.scope,...(input.scope==='role'?{characterId:input.characterId}:{groupId:input.groupId})}});return {token,files:inventory.files.length,bytes:inventory.bytes,...this.previews.get(token).binding};
  }
  install(token){
    const preview=this.previews.get(token);if(!preview)throw Error('请重新预览素材');const now=inspect(preview.inventory.root);if(JSON.stringify(now)!==JSON.stringify(preview.inventory))throw Error('预览后的素材已改变，请重新选择');
    const {data,revision}=this.settings.core(),id=crypto.randomUUID(),base=path.join(this.settings.root,'platform-assets'),target=path.join(base,id);
    if(!contained(this.settings.root,target)||!contained(base,target))throw Error('素材目标路径越界');
    let cursor=this.settings.root;for(const part of ['platform-assets',id]){cursor=path.join(cursor,part);if(fs.existsSync(cursor)&&fs.lstatSync(cursor).isSymbolicLink())throw Error('素材存储目录包含链接');}
    fs.mkdirSync(target,{recursive:true});
    for(const row of now.files){const file=path.join(target,row.path);if(!contained(target,file))throw Error('素材路径越界');fs.mkdirSync(path.dirname(file),{recursive:true});fs.copyFileSync(path.join(now.root,row.path),file,fs.constants.COPYFILE_EXCL);if(digest(fs.readFileSync(file))!==row.sha256)throw Error('素材复制校验失败');}
    const asset={id,...preview.binding,kind:now.files.every(f=>f.kind==='music')?'music':now.files.every(f=>f.kind==='image')?'image':'mixed',files:now.files,count:now.files.length};data.assets=[...(data.assets||[]),asset];this.settings.writeCore(data,revision);this.previews.delete(token);return this.view();
  }
  choice(characterId,reference,assets){
    if(reference===null||reference==='')return null;
    assets??=this.available(characterId);
    const [id,relative]=String(reference).split('|');const asset=assets.find(a=>a.id===id);if(!asset)throw Error('素材不属于此角色或当前作品分组');
    if(asset.builtin&&asset.sourceFile)return {asset,kind:'image',url:'desket-asset://content/'+encodeURIComponent(id)+'/builtin'};
    const file=asset.files.find(f=>f.path===relative);if(!file)throw Error('素材文件不存在');const url='desket-asset://content/'+id+'/'+file.path.split('/').map(encodeURIComponent).join('/');this.file(characterId,url,assets);return {asset,kind:file.kind,url};
  }
  file(characterId,requestURL,assets=this.available(characterId)){
    const url=new URL(requestURL);if(url.hostname!=='content')throw Error('素材地址无效');const parts=url.pathname.slice(1).split('/').map(decodeURIComponent),id=parts.shift();
    const asset=assets.find(a=>a.id===id);if(!asset)throw Error('素材访问不属于当前角色或分组');
    if(asset.builtin&&asset.sourceFile){
      const pack=this.library.sourcePack?.(asset.sourceCharacterId,asset.sourceVersion)??this.library.resolve(asset.sourceCharacterId,asset.sourceVersion);
      const indexed=pack.readAsset?.(asset.sourceFile,Infinity);
      const file=indexed?.file??pack.file(asset.sourceFile);
      if(!asset.id.endsWith(':'+(indexed?pack.digest(asset.sourceFile):digest(fs.readFileSync(file)))))throw Error('素材完整性验证失败');
      return file;
    }
    const rel=parts.join('/'),row=asset.files.find(f=>f.path===rel);if(!row)throw Error('素材不存在');
    const base=path.join(this.settings.root,'platform-assets',asset.id),file=path.join(base,rel);if(!contained(base,file)||fs.lstatSync(file).isSymbolicLink())throw Error('素材路径异常');
    const real=fs.realpathSync(file);if(!contained(base,real)||digest(fs.readFileSync(real))!==row.sha256)throw Error('素材完整性验证失败');return real;
  }
}
module.exports={ContentLibrary,inspect};

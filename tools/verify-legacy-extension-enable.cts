// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
const path=require('node:path');
module.exports=async({fixture,main,check})=>{
 const result=await main.js(`(async()=>{
  const req=process.mainModule.require.bind(process.mainModule),path=req('node:path'),fs=req('original-fs'),base=req('electron').app.getAppPath(),load=file=>req(path.join(base,'dist/runtime',file));
  const root=${JSON.stringify(path.join(path.dirname(fixture.pub),'legacy-enable'))},image=${JSON.stringify(path.join(path.dirname(fixture.pub),'image.png'))},data=path.join(root,'data'),role=path.join(root,'role'),other=path.join(root,'other'),extension=path.join(root,'extension');fs.mkdirSync(root);
  const make=load('creative-workbench/create-static-pack.cjs').createStaticPack;make({root:role,image,characterId:'qa.legacy-target',name:'目标角色'});make({root:other,image,characterId:'qa.legacy-other',name:'其他角色'});
  fs.mkdirSync(extension);fs.copyFileSync(image,path.join(extension,'coat.png'));fs.writeFileSync(path.join(extension,'character-pack.json'),JSON.stringify({formatVersion:2,packageType:'extension',packageId:'qa.legacy-coat',targetCharacterId:'qa.legacy-target',packageVersion:'1.0.0',compatibleMajor:1,name:'测试外套',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}}));
  fs.writeFileSync(path.join(extension,'appearance.json'),JSON.stringify({composition:{assets:{coat:{file:'coat.png',x:0,y:0,width:512,height:512,order:10}},poses:{standing:{bodies:{coat:{default:'coat'}}}}}}));fs.writeFileSync(path.join(extension,'rules.json'),JSON.stringify({outfitNames:{coat:'外套'}}));
  const old=new (load('character-library.cjs').CharacterLibrary)(data,{builtinRoot:null});old.install(old.preview(role).token);old.install(old.preview(extension).token);old.select('qa.legacy-target','1.0.0');old.enable('qa.legacy-coat',false);old.install(old.preview(other).token);old.select('qa.legacy-other','1.0.0');
  const roleFile=path.join(old.versionRoot('qa.legacy-target','1.0.0'),'appearance.json'),original=fs.readFileSync(roleFile),a=JSON.parse(original);a.composition.assets['qa.legacy-coat.coat']=structuredClone(a.composition.assets.body);fs.writeFileSync(roleFile,JSON.stringify(a));
  const {PackageService}=load('platform/package-service.cjs'),service=new PackageService({root:data,hostVersion:'0.3.0-preview.8',empty:true,settings:{root:data,core:()=>({data:{groups:[],assets:[]},revision:'test'})}});try{
   const library=service.library;await library.enable('qa.legacy-coat',false);const before=fs.readFileSync(library.selectionFile),beforeRole=fs.readFileSync(roleFile),beforeRegistry=fs.readFileSync(old.file);let rejected=false;try{await library.enable('qa.legacy-coat',true);}catch(e){rejected=e.message.includes('扩展素材标识与已有资源冲突');}
   const preserved=before.equals(fs.readFileSync(library.selectionFile))&&beforeRole.equals(fs.readFileSync(roleFile))&&beforeRegistry.equals(fs.readFileSync(old.file));fs.writeFileSync(roleFile,original);await library.enable('qa.legacy-coat',true);
   const reopened=new (load('platform/package-library.cjs').ManagedCharacterLibrary)(data,{builtinRoot:null},service.registry);return {rejected,preserved,retry:!!reopened.resolve('qa.legacy-target','1.0.0').read('appearance').composition.assets['qa.legacy-coat.coat']&&reopened.registry.packages['qa.legacy-coat'].enabled===true};
  }finally{await service.close();}
 })()`);
 check('legacy extension collision is rejected before preference commit',result.rejected);
 check('legacy extension rejection preserves role, registry and selection bytes',result.preserved);
 check('corrected legacy extension can be enabled and reopened',result.retry);
};

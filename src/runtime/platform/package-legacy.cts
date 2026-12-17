const path=require('node:path');
const C=require('./package-contract.cjs');
const P=require('./package-files.cjs');
// Old sources are read-only. The generated envelope lives only in managed
// storage; no manifest, asset or original role index is rewritten here.
async function inspectFolder(folder,{publisherId='local.content',binding,signal,manifest}:{publisherId?:string;binding?:{name:string;packageId:string;version:string;license?:string;characterId?:string;groupId?:string};signal?:AbortSignal;manifest?:Record<string,unknown>}={}){
 folder=path.resolve(folder);P.safe(folder,{directory:true});
 const roleFile=path.join(folder,'character-pack.json');let m,type,info;
 if(manifest){m=manifest;type=m.packageType;C.need(type!=='function-plugin','pkg-plugin-signature-required');info={packageId:m.packageId,packageVersion:m.version,name:m.name};}
 else if(P.fs.existsSync(roleFile)){
  const raw=C.parse(P.read(roleFile));
  if(raw.packageType==='extension'){
   info=require('../character-library.cjs').extensionManifest(folder);type='asset-extension';
   m={packageType:type,packageId:info.packageId,publisherId,version:info.packageVersion,name:info.name,license:raw.license||'LicenseRef-Local-Content',host:'*',contentKind:'appearance',contentManifest:'payload/character-pack.json',
    target:{characterId:info.targetCharacterId,compatibleMajor:info.compatibleMajor},dependencies:[{packageType:'character',packageId:info.targetCharacterId,range:`>=${info.compatibleMajor}.0.0-0 <${info.compatibleMajor+1}.0.0-0`,optional:false,allowPrerelease:true}]};
  }else{
   const pack=new (require('../character-pack.cjs').CharacterPack)(folder);pack.validate();info=pack.summary();type='character';
   m={packageType:type,packageId:info.characterId,publisherId,version:info.packageVersion,name:info.name,license:raw.license||'LicenseRef-Local-Content',host:'*',contentKind:'character',contentManifest:'payload/character-pack.json',dependencies:[]};
  }
 }else{
  C.need(binding&&typeof binding.name==='string'&&binding.packageId&&binding.version,'pkg-media-binding-required');
  type='asset-extension';m={packageType:type,packageId:binding.packageId,publisherId,version:binding.version,name:binding.name,license:binding.license||'LicenseRef-Local-Content',host:'*',contentKind:'media',target:binding.characterId?{characterId:binding.characterId}:{groupId:binding.groupId},dependencies:binding.characterId?[{packageType:'character',packageId:binding.characterId,range:'*',optional:false,allowPrerelease:true}]:[]};
  info={packageType:'extension',packageId:m.packageId,packageVersion:m.version,name:m.name,targetCharacterId:binding.characterId};
 }
 // Use the author checker for exactly the same privacy and pure-content policy.
 const result=await require('./package-author.cjs').plan({source:folder,manifest:m,signal});
 if(result.manifest.contentKind==='media')C.need(result.index.every(r=>/\.(?:png|jpg|jpeg|webp|gif|ogg|wav|mp3)$/i.test(r.path)),'pkg-media-file');
 const normalized=C.metadata(result.raw),sourceHash=C.digest(C.bytes(result.index));
 return {...normalized,raw:result.raw,source:folder,sourceKind:'folder',sourceHash,archiveHash:sourceHash,legacy:'folder-v2',info};
}
module.exports={inspectFolder};

'use strict';

const fs=require('node:fs');
const path=require('node:path');
const {fileURLToPath}=require('node:url');
const {withDefaults}=require('./platform/collection-scenes.cjs');

const publicEntry=({id,group,name,opening,collectionId,layout,script})=>({id,group,name,opening,
 ...(collectionId?{collectionId,seats:layout?.seats?.map(seat=>seat.characterId)}:{}),
 ...(script?{scriptCast:[...new Set(script.map(step=>step.speaker))]}:{})});

function createCatalog(scenes=[], character, defaults){
 const shared=(character?scenes.filter(scene=>!scene.script):scenes)
  .map(scene=>({...scene,location:scene.id,id:scene.collectionId+':'+scene.id}));
 const own=character?.scenes().map(scene=>({...withDefaults(scene,defaults,character.manifest.characterId),id:'character:'+character.manifest.characterId+':'+scene.id}))||[];
 const catalog=[...shared,...own];
 const index=new Map(catalog.map(entry=>[entry.id,entry]));
 return {
  list(){return catalog.map(publicEntry);},
  exits(current){
   const exits=current?.context?.exits;
   if(!exits)return catalog.filter(entry=>entry.id!==current?.id&&!entry.script).map(({id,name})=>({sceneId:id,label:name}));
   const prefix=current.id.slice(0,current.id.lastIndexOf(':')+1);
   return exits.map(exit=>({...exit,sceneId:prefix+exit.sceneId})).filter(({sceneId})=>{
    const entry=index.get(sceneId);
    return entry&&!entry.script&&sceneId!==current.id;
   });
  },
  forLocation(location){return location&&(own.find(scene=>scene.location===location)||shared.find(scene=>scene.location===location))||null;},
  get(id){
   const entry=index.get(id);
   if(!entry)throw Error('请选择已启用集合包中的场景');
   return entry;
  },
  image(id){
   const entry=this.get(id);
   try{
    const file=fileURLToPath(entry.scenery.background);
    const mime={'.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.gif':'image/gif'}[path.extname(file).toLowerCase()];
    return mime&&fs.statSync(file).size<=32*1024*1024?require('./window-media.cjs').url(file,mime):null;
   }
   catch{return null;}
  },
 };
}

module.exports={createCatalog,publicEntry};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const assert=require('node:assert/strict');
const Packs=require('../dist/runtime/character-pack.cjs');

// Works against directory, ASAR and final ZIP inventories, after privacy filtering.
function verifyCharacterResources(read,exists){
  const json=file=>{
    assert.ok(exists(file),'Missing packaged character resource: '+file);
    return JSON.parse(read(file).toString('utf8'));
  };
  const manifest=Packs.validateManifest(json('assets/character-pack.json'));
  for(const file of Object.values(manifest.entrypoints))json('assets/'+file);
  const media=new Set([manifest.presentation.avatar,manifest.presentation.voice,manifest.presentation.badge].filter(Boolean));
  function collect(value){
    if(typeof value==='string'&&/\.(?:png|jpg|jpeg|webp|gif|ogg|wav|mp3)$/i.test(value))media.add(value);
    else if(value&&typeof value==='object')Object.values(value).forEach(collect);
  }
  collect(json('assets/'+manifest.entrypoints.appearance));
  if(manifest.entrypoints.archive)for(const row of json('assets/'+manifest.entrypoints.archive).files)media.add(row.file);
  for(const file of media){Packs.relativeFile(file);assert.ok(exists('assets/'+file),'Missing packaged character resource: assets/'+file);}
  return {resources:media.size};
}
module.exports={verifyCharacterResources};

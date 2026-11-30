// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';
// Explicit new package copies; never modify installed or original versions.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {CharacterPack}=require('../dist/runtime/character-pack.cjs');
const categories={work:'ordinary',casual:'ordinary',suit:'ordinary',shirt:'ordinary',matsuri:'ordinary',yukata:'ordinary',swim:'skin',towel:'skin',underwear:'underwear',hanra:'trousers',zenra:'nude',exposed:'explicit'};
function upgrade(source,destination,version){
  source=fs.realpathSync(source);destination=path.resolve(destination);
  if(fs.existsSync(destination)||path.relative(source,destination).split(path.sep)[0]!=='..')throw Error('Choose a new sibling package directory');
  const pack=new CharacterPack(source);pack.validate();
  const rules=structuredClone(pack.read('appearanceRules'));
  if(rules.transitions)throw Error('Package already declares transitions');
  if(!/^\d+\.\d+\.\d+$/.test(version))throw Error('Invalid version');
  rules.transitions={version:1,holdMs:1200,categories:Object.fromEntries(Object.keys(rules.outfitNames).map(id=>{if(!categories[id])throw Error('Unreviewed outfit: '+id);return [id,categories[id]];})),accessoryOutfits:{'钉袋':['work'],...(rules.outfitNames.swim?{'湿泳装':['swim']}:{})}};
  fs.cpSync(source,destination,{recursive:true,errorOnExist:true,force:false,dereference:false});
  const write=(relative,data)=>fs.writeFileSync(path.join(destination,relative),JSON.stringify(data,null,2)+'\n');
  write(pack.manifest.entrypoints.appearanceRules,rules);
  write('character-pack.json',{...pack.manifest,packageVersion:version});
  const next=new CharacterPack(destination);next.validate();
  const files=new Set([pack.manifest.presentation.avatar,...Object.values(pack.read('appearance').composition.assets).map(a=>a.file)]);
  const sha=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  for(const file of files)if(sha(pack.file(file))!==sha(next.file(file)))throw Error('Artwork changed: '+file);
  const result={characterId:next.manifest.characterId,from:pack.manifest.packageVersion,to:version,unchangedMedia:files.size,transitions:rules.transitions};
  write('制作记录/外观适配升级.json',result);return result;
}
module.exports={upgrade};
if(require.main===module){const [source,destination,version]=process.argv.slice(2);console.log(JSON.stringify(upgrade(source,destination,version),null,2));}

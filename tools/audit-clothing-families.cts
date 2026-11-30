// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const P=require('../dist/runtime/resource-presets.cjs'),States=require('../dist/runtime/substate-catalog.cjs'),pack=require('../dist/runtime/character-pack.cjs').active();
const output=path.resolve(__dirname,'../qa/clothing-state-audit-20261103');fs.mkdirSync(output,{recursive:true});
const catalog=pack.catalog().assets,manifest=pack.read('appearance'),rules=pack.read('appearanceRules');
const hashes=new Map();
for(const asset of catalog.filter(a=>['body','private'].includes(a.category))){
  const file=manifest.composition.assets[asset.id]?.file;if(!file)continue;
  const sha256=crypto.createHash('sha256').update(fs.readFileSync(pack.file(file))).digest('hex');
  if(!hashes.has(sha256))hashes.set(sha256,[]);hashes.get(sha256).push({id:asset.id,source:asset.source,file});
}
const rows=States.report(P),groups=[];
for(const outfit of Object.keys(rules.outfitNames))for(const [pose,info] of Object.entries(manifest.composition.poses)){
  if(!info.bodies[outfit])continue;
  const family=rules.clothingFamilies?.[outfit]||{trousers:null};
  const scoped=rows.filter(row=>row.scope===pose+':'+outfit);
  groups.push({outfit,pose,trouserFamily:family.trousers,shirtlessBody:family.shirtlessBody||null,states:scoped.map(r=>({id:r.id,name:r.name,traits:r.traits,complete:r.available&&r.filesPresent})),missingSource:!family.shirtlessBody?'没有此衣装独立的脱上衣身体原图':info.back?'背面没有正面裤链开合原图':null});
}
const report={ok:rows.every(r=>r.available&&r.filesPresent),presets:Object.values(P.substates).reduce((n,a)=>n+a.length,0),states:rows.length,families:rules.clothingFamilies,exactDuplicateImages:[...hashes].filter(([,a])=>a.length>1).map(([sha256,assets])=>({sha256,assets})),groups};
fs.writeFileSync(path.join(output,'resource-families.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify({ok:report.ok,presets:report.presets,states:report.states,groups:groups.length,exactDuplicateGroups:report.exactDuplicateImages.length}));
if(!report.ok)process.exitCode=1;

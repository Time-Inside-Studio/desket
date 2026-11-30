// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const root=path.resolve(__dirname,'..');
function exportWorkshop(source){
  const data=JSON.parse(fs.readFileSync(path.join(source,'appearance-edits.json'),'utf8'));
  if(data.version!==3)throw new Error('Only workshop v3 can be bundled.');
  const target=path.join(root,'assets','workshop');fs.mkdirSync(target,{recursive:true});
  const manifestFile=path.join(root,'assets','manifest.json'),manifest=JSON.parse(fs.readFileSync(manifestFile));
  const images=[];
  for(const name of fs.readdirSync(path.join(source,'images'))){
    if(!/^user-[a-f0-9]{32}\.png$/.test(name))continue;
    const buffer=fs.readFileSync(path.join(source,'images',name)),size=require('./legacy-workshop.cts').png(buffer),id=name.slice(0,-4);
    fs.copyFileSync(path.join(source,'images',name),path.join(target,name));
    manifest.composition.assets[id]={file:'workshop/'+name,x:0,y:0,...size,order:10,restricted:data.assetPrivacy?.[id]===true};images.push(id);
  }
  // Only these resource fields may enter a distributable; never copy a user-data directory.
  const bundle={version:3,bundleVersion:1,revision:0,entries:data.entries,substates:data.substates,assetPrivacy:data.assetPrivacy||{},images};
  fs.writeFileSync(path.join(root,'assets','workshop-defaults.json'),JSON.stringify(bundle,null,2));
  fs.writeFileSync(manifestFile,JSON.stringify(manifest,null,2));
  return {entries:Object.keys(bundle.entries).length,substates:Object.values(bundle.substates).flat().length,images:images.length};
}
if(require.main===module){if(!process.argv[2])throw new Error('Pass the workshop directory explicitly.');console.log(exportWorkshop(path.resolve(process.argv[2])));}
module.exports={exportWorkshop};

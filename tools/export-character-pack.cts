// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const {CharacterPack}=require('../dist/runtime/character-pack.cjs');
function exportPack(source,destination,{generic=false,includeTheme=true}={}){
  const pack=new CharacterPack(source);pack.validate();destination=path.resolve(destination);
  if(fs.existsSync(destination))throw Error('导出目录已存在，不覆盖已有文件。');
  const files=new Set(['character-pack.json',...Object.values(pack.manifest.entrypoints)]);
  function collect(value){
    if(typeof value==='string'&&/\.(?:png|jpg|jpeg|webp|gif|ogg|wav|mp3)$/i.test(value)&&fs.existsSync(path.join(pack.root,value)))files.add(value);
    else if(Array.isArray(value))value.forEach(collect);
    else if(value&&typeof value==='object')Object.values(value).forEach(collect);
  }
  collect(pack.manifest.presentation);for(const name of Object.keys(pack.manifest.entrypoints))collect(pack.read(name));
  if(includeTheme&&pack.manifest.presentation.ui){
    const relative=pack.manifest.presentation.ui,theme=JSON.parse(fs.readFileSync(pack.file(relative),'utf8'));
    files.add(relative);for(const asset of Object.values(theme.assets))files.add(asset.file);
  }
  const manifest=structuredClone(pack.manifest),written={};
  if(!includeTheme)delete manifest.presentation.ui;
  if(generic&&manifest.runtime.adapter!=='layered-v1'){
    manifest.formatVersion=2;manifest.packageType='character';manifest.runtime.adapter='layered-v1';
    for(const name of ['appearanceRules','interactionRules','behavior']){
      if(manifest.entrypoints[name])continue;
      const target='generic-'+name+'.json';manifest.entrypoints[name]=target;written[target]=pack.read(name);
    }
  }
  for(const row of pack.read('archive').files)files.add(row.file);
  for(const file of files)pack.file(file);
  fs.mkdirSync(destination,{recursive:true});
  for(const file of files){const target=path.join(destination,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(pack.file(file),target);}
  if(generic||!includeTheme){
    for(const [file,data]of Object.entries(written))fs.writeFileSync(path.join(destination,file),JSON.stringify(data,null,2)+'\n',{flag:'wx'});
    fs.writeFileSync(path.join(destination,'character-pack.json'),JSON.stringify(manifest,null,2)+'\n');
  }
  return {root:destination,files:files.size,...new CharacterPack(destination).validate()};
}
module.exports={exportPack};
if(require.main===module)try{
  const [source,destination,...options]=process.argv.slice(2);
  if(!source||!destination||options.length>1||options.some(arg=>arg!=='--generic'))throw Error('用法：bun tools/export-character-pack.cts <角色包根目录> <新的导出目录> [--generic]');
  console.log(JSON.stringify(exportPack(source,destination,{generic:options.includes('--generic')}),null,2));
}catch(error){console.error(error.message);process.exitCode=1;}

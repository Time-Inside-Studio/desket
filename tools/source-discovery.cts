const fs=require('node:fs'),path=require('node:path');
const EXCLUDED=new Set(['.git','node_modules','.venv','venv','__pycache__','qa','output','dist','history','work-in-progress','art-runtime','coverage']);
const compare=(a,b)=>a<b?-1:a>b?1:0;
function discover(project: string,{roots,match,exclude=[]}: { roots: string[]; match: (file: string) => boolean; exclude?: string[] }){
  if(fs.lstatSync(project).isSymbolicLink())throw Error('Project root must not be a link');
  const base=fs.realpathSync(project),files=[],skipped=[],ignored=new Set([...EXCLUDED,...exclude]);
  const contained=file=>{const relative=path.relative(base,fs.realpathSync(file));return relative!==''&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);};
  function walk(relative){
    const folder=path.join(base,relative);
    if(fs.lstatSync(folder).isSymbolicLink()||!contained(folder))throw Error('Invalid discovery root: '+relative);
    for(const entry of fs.readdirSync(folder,{withFileTypes:true}).sort((a,b)=>compare(a.name,b.name))){
      const name=relative+'/'+entry.name,full=path.join(base,name),stat=fs.lstatSync(full);
      if(stat.isSymbolicLink()){skipped.push({path:name,reason:'link'});continue;}
      if(stat.isDirectory()){
        if(ignored.has(entry.name)){skipped.push({path:name,reason:'excluded-directory'});continue;}
        walk(name);
      }else if(stat.isFile()&&match(name)){
        if(!contained(full))throw Error('Discovery path leaves project: '+name);
        files.push(name);
      }
    }
  }
  for(const root of [...new Set(roots)].sort(compare)){
    if(!['src','tools','test'].includes(root))throw Error('Unsupported discovery root');
    walk(root);
  }
  return {files:files.sort(compare),skipped:skipped.sort((a,b)=>compare(a.path,b.path))};
}
module.exports={discover};

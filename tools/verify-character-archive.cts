// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
async function run(){
  const root=path.resolve(__dirname,'..'),out=path.resolve(process.argv[2]||path.join(root,'output','archive-integration-'+Date.now())),exe=process.argv[3]?path.resolve(process.argv[3]):require('electron');
  if(!out.startsWith(path.join(root,'output')+path.sep)||fs.existsSync(out))throw Error('Choose a new output subdirectory.');fs.mkdirSync(out,{recursive:true});
  for(const [key,folder]of [['kumade','示例角色C-1.1.0'],['tojiro','示例角色B-1.2.0']])fs.cpSync(path.join(root,'..','角色包',folder),path.join(out,'fixtures',key),{recursive:true});
  const image=path.join(out,'fixture.png');fs.copyFileSync(path.join(root,'assets','icon.png'),image);require('./create-character-pack.cts').createStaticPack({root:path.join(out,'fixtures','new'),image,characterId:'test.archive.new',name:'新导入档案伙伴'});
  const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;for(const key of ['APPDATA','LOCALAPPDATA','TEMP','TMP']){env[key]=path.join(out,'environment',key);fs.mkdirSync(env[key],{recursive:true});}
  for(const stage of ['first','restart']){
    const fd=fs.openSync(path.join(out,stage+'.log'),'w'),args=[...(process.argv[3]?[]:[root]),'--smoke-test','--archive-probe','--qa-dir='+out,...(stage==='restart'?['--archive-restart']:[])];
    const child=spawn(exe,args,{cwd:root,env,stdio:['ignore',fd,fd],windowsHide:true});fs.closeSync(fd);
    const timer=setTimeout(()=>child.kill(),180000);const code=await new Promise((resolve,reject)=>{child.once('error',reject);child.once('exit',resolve);});clearTimeout(timer);
    const report=JSON.parse(fs.readFileSync(path.join(out,stage+'-report.json'),'utf8'));if(code!==0||!report.ok)throw Error('Archive verification failed at '+stage+'; inspect '+out);console.log(stage+': '+report.checks.length+' checks, errors '+report.errors.length);
  }
  console.log('Verified archive: '+out);
}
run().catch(error=>{console.error(error.message);process.exitCode=1;});

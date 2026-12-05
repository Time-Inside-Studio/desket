// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Full portable distribution: build -> public docs -> final ZIP scan -> checksum.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawnSync}=require('node:child_process');
const privacy=require('./package-privacy.cts');
const {verifyZip}=require('./verify-private-zip.cts');
const root=path.resolve(__dirname,'..');
function run(command,args){const result=spawnSync(command,args,{cwd:root,stdio:'inherit'});if(result.error)throw result.error;if(result.status!==0)throw Error('Packaging command failed');}
async function main(){
  // Keep staging outside dist, never re-zip an old application or a used install.
  const args=process.argv.slice(2);
  if(args.some(arg=>arg!=='--candidate'&&arg!=='--engine-only'&&!arg.startsWith('--out=')&&!arg.startsWith('--electron-zip-dir=')&&!arg.startsWith('--build-id=')))throw Error('Supported options: --candidate --engine-only --out=<directory> --electron-zip-dir=<directory> --build-id=<candidate-id>');
  const buildId=args.find(a=>a.startsWith('--build-id='))?.slice(11);
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-portable-'));
  const output=path.resolve(root,args.find(a=>a.startsWith('--out='))?.slice(6)||'dist/electron-release');
  const {productName,version:baseVersion}=require('../package.json');
  const version=require('./build-version.cts').buildVersion(root,baseVersion);
  const name=`${productName}-${version}-Windows-x64-完整便携版`;
  const zipFile=path.join(output,name+'.zip');
  const pending=path.join(temporary,name+'.zip');
  try{
    run(process.execPath,[path.join(__dirname,'build.cts'),...args.filter(a=>!a.startsWith('--out=')),'--out='+path.join(temporary,'build')]);
    const delivery=path.join(temporary,name);fs.mkdirSync(delivery);
    const application=path.join(temporary,'build','Desket-win32-x64');
    console.log('Public engine layout: '+JSON.stringify(await require('./prepare-update-distribution.cts').prepareDistribution({sourceRoot:application,outputRoot:path.join(delivery,'engine'),buildId,engineOnly:args.includes('--engine-only')})));
    const asar=require('@electron/asar'),archive=path.join(application,'resources/app.asar');
    const packagedFiles=new Set(asar.listPackage(archive).map(file=>file.replace(/^[/\\]+/,'').replaceAll('\\','/')));
    for(const file of privacy.PUBLIC_DOCS){if(!packagedFiles.has('docs/'+file))continue;const target=path.join(delivery,'使用文档',file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,asar.extractFile(archive,path.normalize('docs/'+file)));}
    // The outer README lives one level above 使用文档, unlike its source copy.
    const introduction='# Desket\n\n解压后运行安装器，选择程序目录和外部资料目录。更多构建与使用说明见 `使用文档/source-sharing.md`。\n';
    fs.writeFileSync(path.join(delivery,'README.md'),introduction);
    console.log('Portable installer: '+JSON.stringify(require('./prepare-portable-installer.cts').prepareInstaller(delivery)));
    console.log('Delivery privacy: '+JSON.stringify(privacy.scanDirectory(delivery)));
    run('python',[path.join(__dirname,'package-zip.py'),delivery,pending]);
    const report=await verifyZip(pending,{roleFree:true});
    console.log(`ZIP privacy: checked ${report.files} entries`);
    // Publish on the destination volume only after checking the actual ZIP.
    run('python',[path.join(__dirname,'package-zip.py'),'--publish',pending,zipFile]);
    console.log(`Verified ${report.files} ZIP entries: ${zipFile}`);
    require('./build-retention.cts').afterVerified(zipFile);
  }finally{
    // Python handles long Unicode directory trees reliably on Windows.
    const cleanup=spawnSync('python',['-c','import shutil,sys; shutil.rmtree(sys.argv[1])',temporary],{stdio:'inherit'});
    if(cleanup.status!==0)console.error('Could not remove packaging staging directory: '+temporary);
  }
}
main().catch(error=>{console.error(error.message);process.exitCode=1;});

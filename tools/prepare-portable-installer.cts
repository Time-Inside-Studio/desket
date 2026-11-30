// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const privacy=require('./package-privacy.cts');
function prepareInstaller(delivery){
  if(fs.existsSync(path.join(delivery,'engine/engine-distribution.json'))){
    for(const [name,args] of [['启动桌宠.cmd',''],['启动显示兼容模式.cmd',' --software-rendering'],['打开安全恢复.cmd',' --recovery']])fs.writeFileSync(path.join(delivery,name),'@echo off\r\nsetlocal\r\nset "ELECTRON_RUN_AS_NODE="\r\nset "ELECTRON_NO_ASAR="\r\n"%~dp0engine\\PlatformLauncher.exe"'+args+'\r\nendlocal\r\n');
  }
  const compiler=path.join(process.env.WINDIR||'C:\\Windows','Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  const result=spawnSync(compiler,['/nologo','/target:winexe','/platform:x64','/optimize+','/debug-','/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/out:'+path.join(delivery,'安装 Desket.exe'),path.join(__dirname,'PortableInstaller.cs')],{encoding:'utf8'});
  if(result.error||result.status!==0)throw Error('Portable installer compilation failed: '+(result.stdout||result.error?.message||''));
  const lines=[];privacy.walk(delivery,file=>{lines.push(crypto.createHash('sha256').update(fs.readFileSync(path.join(delivery,file))).digest('hex')+'  '+file);});
  fs.writeFileSync(path.join(delivery,'安装文件校验.sha256'),lines.sort().join('\n')+'\n');
  return {files:lines.length};
}
module.exports={prepareInstaller};

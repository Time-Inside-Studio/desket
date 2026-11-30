// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path');
const {complete}=require('./napcat-bundle.cjs');
const DEFAULT_URL='http://127.0.0.1:6099/webui';
async function listProcesses(){
  const {execFile}=require('node:child_process');
  const command="$ErrorActionPreference='Stop'; Get-CimInstance Win32_Process -Filter \"Name = 'node.exe'\" | Select-Object ProcessId,ExecutablePath,CommandLine | ConvertTo-Json -Compress";
  const text=await new Promise((resolve,reject)=>execFile('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],{windowsHide:true,timeout:6000,maxBuffer:1024*1024},(error,stdout)=>error?reject(error):resolve(stdout)));
  const rows=text.trim()?JSON.parse(text):[];return Array.isArray(rows)?rows:[rows];
}
function matchesProcess(row,folder){
  const normalize=value=>String(value||'').replace(/\//g,'\\').toLowerCase();
  return normalize(row.ExecutablePath)===normalize(path.join(folder,'node.exe'))&&/\b(index\.js|napcat\.mjs)\b/i.test(row.CommandLine||'');
}
function probe(url){
  return new Promise(resolve=>{
    const target=new URL(adminURL(url)),transport=require(target.protocol==='https:'?'node:https':'node:http');
    let done=false;const finish=result=>{if(done)return;done=true;clearTimeout(timer);resolve(result);};
    const request=transport.get(target,response=>{response.destroy();finish({reachable:response.statusCode<500,status:response.statusCode});});
    const timer=setTimeout(()=>{finish({reachable:false});request.destroy();},1500);
    request.on('error',()=>finish({reachable:false}));
  });
}
async function launch(folder,log,account=''){
  const {spawn}=require('node:child_process'),fd=fs.openSync(log,'a');
  try{
    // Launch the existing Node entry point without a shell; keep NapCat independent of the pet.
    const env={...process.env};delete env.ELECTRON_RUN_AS_NODE;
    const args=[path.join(folder,'index.js')];
    if(/^[1-9][0-9]{4,14}$/.test(account))args.push('--qq',account);
    const child=spawn(path.join(folder,'node.exe'),args,{cwd:folder,env,detached:true,windowsHide:true,stdio:['ignore',fd,fd]});
    await new Promise((resolve,reject)=>{child.once('spawn',resolve);child.once('error',reject);});child.unref();
    return child.pid;
  }finally{fs.closeSync(fd);}
}
function adminURL(value=DEFAULT_URL){
  let url;try{url=new URL(value);}catch{throw Error('NapCat 管理地址无效');}
  if(!['http:','https:'].includes(url.protocol)||!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.username||url.password||url.search||url.hash||url.href.length>500)throw Error('管理地址仅允许本机 HTTP/HTTPS，不要包含令牌、账号或查询参数');
  return url.href;
}
class NapcatAdmin{
  constructor({electron,file,folder,installer=null,getBoundAccount=()=>'',getBridgeStatus=async()=>({state:'unconfigured'}),processes=listProcesses,checkURL=probe,startProcess=launch,clock=Date.now}){this.e=electron;this.file=file;this.folder=path.resolve(folder);this.installer=installer;this.installTask=null;this.getBoundAccount=getBoundAccount;this.getBridgeStatus=getBridgeStatus;this.processes=processes;this.checkURL=checkURL;this.startProcess=startProcess;this.clock=clock;this.launchUntil=0;this.startTask=null;this.checkTask=null;this.url=DEFAULT_URL;this.autoStart=true;this.startupError='';try{const saved=JSON.parse(fs.readFileSync(file,'utf8'));if(typeof saved.autoStart==='boolean')this.autoStart=saved.autoStart;this.url=adminURL(saved.url);}catch{}}
  status(){return {...(this.installer?.status()||{bundled:false}),url:this.url,autoStart:this.autoStart,startupError:this.startupError,downloaded:fs.existsSync(path.join(this.folder,'napcat.bat')),ready:complete(this.folder),installing:!!this.installTask,folder:this.folder};}
  assertActive(){if(this.stopped)throw Error('角色连接已停止');}
  stop(){this.stopped=true;}
  async drain(){await Promise.allSettled([this.installTask,this.startTask,this.checkTask]);}
  install(){
    if(this.stopped)return Promise.reject(Error('角色连接已停止'));
    if(this.installTask)return this.installTask;
    if(!this.installer)return Promise.reject(Error('此程序包未提供 NapCat 离线安装包。'));
    if(this.startTask||this.clock()<this.launchUntil)return Promise.reject(Error('NapCat 正在启动，请稍后再安装。'));
    if(complete(this.folder))return Promise.resolve({...this.status(),alreadyInstalled:true});
    this.installTask=(async()=>{
      const result=await this.installer.install();this.assertActive();this.folder=this.installer.folder;this.checkTask=null;this.startupError='';
      return {...this.status(),installed:!!result.installed,alreadyInstalled:!!result.alreadyInstalled,installing:false};
    })().finally(()=>{this.installTask=null;});return this.installTask;
  }
  async restore(){
    this.assertActive();
    if(!this.autoStart||!/^[1-9][0-9]{4,14}$/.test(this.getBoundAccount()))return;
    try{return await this.start();}catch(error){if(!this.stopped)this.startupError=error.message||'NapCat 自动启动失败';}
  }
  inspect(){
    if(this.stopped)return Promise.reject(Error('角色连接已停止'));
    if(this.checkTask)return this.checkTask;
    this.checkTask=Promise.all([
      this.processes().then(rows=>({state:rows.some(row=>matchesProcess(row,this.folder))?'running':'stopped'})).catch(()=>({state:'unknown'})),
      this.checkURL(adminURL(this.url)).catch(()=>({reachable:false})),
      this.getBridgeStatus().catch(()=>({state:'offline'}))
    ]).then(([process,admin,bridge])=>({...this.status(),process,admin,bridge,starting:this.clock()<this.launchUntil,log:path.join(path.dirname(this.file),'napcat-launch.log')})).finally(()=>{this.checkTask=null;});
    return this.checkTask;
  }
  start(){
    if(this.stopped)return Promise.reject(Error('角色连接已停止'));
    if(this.installTask)return Promise.reject(Error('NapCat 正在安装，请等待完成后再启动。'));
    if(this.startTask)return this.startTask;
    this.startTask=(async()=>{
      const value=await this.inspect();
      this.assertActive();
      if(value.process.state==='running'||value.admin.reachable||value.bridge.state==='connected')return {...value,alreadyRunning:true};
      if(value.process.state==='unknown')throw Error('无法确认 NapCat 进程状态，为避免重复启动，请先打开目录手动检查。');
      if(value.starting)return value;
      if(!['napcat.bat','node.exe','index.js','napcat/napcat.mjs'].every(file=>fs.existsSync(path.join(this.folder,file))))throw Error('NapCat 启动文件不完整，请打开目录检查。');
      fs.mkdirSync(path.dirname(this.file),{recursive:true});
      const account=String(this.getBoundAccount()||'');
      await this.startProcess(this.folder,value.log,/^[1-9][0-9]{4,14}$/.test(account)?account:'');this.assertActive();this.launchUntil=this.clock()+30000;this.startupError='';
      return {...value,startupError:'',starting:true};
    })().finally(()=>{this.startTask=null;});return this.startTask;
  }
  async command(action,input={}){
    this.assertActive();
    if(action==='status')return this.status();
    if(action==='install')return this.install();
    if(action==='check')return this.inspect();
    if(action==='start')return this.start();
    if(action==='folder'){
      if(!this.status().downloaded)throw Error('未找到已安装的 NapCat，请先点击“一键安装 NapCat”');
      const error=await this.e.shell.openPath(this.folder);if(error)throw Error('NapCat 目录无法打开');return this.status();
    }
    if(action==='save'){
      const url=adminURL(input.url??this.url),autoStart=input.autoStart??this.autoStart;if(typeof autoStart!=='boolean')throw Error('自动启动设置无效');fs.mkdirSync(path.dirname(this.file),{recursive:true});fs.writeFileSync(this.file+'.tmp',JSON.stringify({url,autoStart}));fs.renameSync(this.file+'.tmp',this.file);this.url=url;this.autoStart=autoStart;return this.status();
    }
    if(action==='open'){await this.e.shell.openExternal(adminURL(this.url));return this.status();}
    throw Error('不支持的 NapCat 管理操作');
  }
}
module.exports={NapcatAdmin,adminURL,DEFAULT_URL,matchesProcess,probe};

// @ts-nocheck — Existing JavaScript contracts need explicit types.
// A staged app.asar is an opaque file. Electron's patched fs interprets it as a
// virtual directory, so updater I/O must use the unpatched native filesystem.
const fs=process.versions.electron?require('original-fs'):require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {need,fault}=require('./update-contract.cjs');
function absolute(file){
  need(typeof file==='string'&&path.isAbsolute(file)&&!/[\x00-\x1f"<>|?*]/.test(file)&&!file.startsWith('\\\\')&&path.resolve(file)!==path.parse(path.resolve(file)).root,'update-path');
  if(process.platform==='win32')need(/^[A-Za-z]:[\\/]/.test(file)&&!file.slice(2).includes(':')&&file.slice(3).split(/[\\/]/).every(p=>p&&p!=='.'&&p!=='..'&&!/[ .]$/.test(p)&&!/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)),'update-path');
  return path.resolve(file);
}
function safe(file,{missing=false,directory=false}={}){
  file=absolute(file);let at=file;
  while(true){try{const s=fs.lstatSync(at);need(!s.isSymbolicLink()&&(!s.isFile()||s.nlink===1),'update-link');if(at!==file||directory)need(s.isDirectory(),'update-path');}catch(e){if(!(missing&&e.code==='ENOENT'))throw e;}const parent=path.dirname(at);if(parent===at)break;at=parent;}
  return file;
}
function overlap(a,b){a=path.resolve(a).toLowerCase();b=path.resolve(b).toLowerCase();return a===b||a.startsWith(b+path.sep)||b.startsWith(a+path.sep);}
function identity(stat){return [stat.dev,stat.ino,stat.size,stat.mtimeMs,stat.ctimeMs].join(':');}
function openRead(file){safe(file);const fd=fs.openSync(file,fs.constants.O_RDONLY|(fs.constants.O_NOFOLLOW||0));const stat=fs.fstatSync(fd);try{need(stat.isFile()&&stat.nlink===1&&identity(stat)===identity(fs.lstatSync(file)),'update-link');}catch(e){fs.closeSync(fd);throw e;}return {fd,stat};}
async function* readChunks(fd,start=0,end=fs.fstatSync(fd).size){
  let position=start;while(position<end){const buffer=Buffer.allocUnsafe(Math.min(65536,end-position));const n=await new Promise((resolve,reject)=>fs.read(fd,buffer,0,buffer.length,position,(error,count)=>error?reject(error):resolve(count)));need(n>0,'update-source-changed');position+=n;yield buffer.subarray(0,n);}
}
async function hashFile(file){const {fd,stat}=openRead(file);try{const h=crypto.createHash('sha256');for await(const b of readChunks(fd))h.update(b);need(identity(stat)===identity(fs.fstatSync(fd))&&identity(stat)===identity(fs.lstatSync(file)),'update-source-changed');return h.digest('hex');}finally{fs.closeSync(fd);}}
function mkdir(file){safe(file,{missing:true,directory:true});fs.mkdirSync(file,{recursive:true});safe(file,{directory:true});}
function writeNew(file,bytes){safe(path.dirname(file),{directory:true});safe(file,{missing:true});const fd=fs.openSync(file,'wx');try{fs.writeFileSync(fd,bytes);fs.fsyncSync(fd);}finally{fs.closeSync(fd);}}
function volume(root){
  need(process.platform==='win32','update-filesystem');
  const {spawnSync}=require('node:child_process');
  const r=spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','$d=New-Object System.IO.DriveInfo($env:PET_UPDATE_VOLUME); if($d.DriveFormat -eq "NTFS" -and $d.DriveType -eq "Fixed"){exit 0}else{exit 1}'],{env:{...process.env,PET_UPDATE_VOLUME:path.parse(root).root},windowsHide:true,timeout:15000});
  need(r.status===0,'update-filesystem');
}
function freeBytes(root){const s=fs.statfsSync(root);return s.bavail*s.bsize;}
function cancelled(signal){if(signal?.aborted)throw fault('update-cancelled');}
module.exports={fs,absolute,safe,overlap,identity,openRead,readChunks,hashFile,mkdir,writeNew,volume,freeBytes,cancelled};

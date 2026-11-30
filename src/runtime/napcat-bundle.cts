// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {pipeline}=require('node:stream/promises');
const VERSION='4.18.41';
const ARCHIVE='assets/installers/napcat-v4.18.41-win-x64.zip';
const LICENSE='assets/installers/NapCat-LICENSE.txt';
const LICENSE_SHA256='2bbc0dba0c62fcde4adfe38ebadad0b7d4e23b06b88d9551904bbe07769dc46f';
const SHA256='51fbb10e7bcd56b0c2a6de86c37811e7518330e48a137ac689ab1e4d8627d3f0';
const SIZE=124089498;
const SOURCE='https://github.com/NapNeko/NapCatQQ/releases/download/v4.18.41/NapCat.Shell.Windows.Node.zip';
const REQUIRED=['napcat.bat','node.exe','index.js','napcat/napcat.mjs','wrapper.node','config.json','package.json'];
function complete(folder){
  try{
    if(!fs.lstatSync(folder).isDirectory()||fs.lstatSync(folder).isSymbolicLink())return false;
    return REQUIRED.every(file=>{let at=folder;for(const part of file.split('/')){at=path.join(at,part);if(fs.lstatSync(at).isSymbolicLink())return false;}return fs.lstatSync(at).isFile();});
  }catch{return false;}
}
const selectFolder=(managed,legacy=[])=>[managed,...legacy].find(complete)||managed;
const artifactPath=file=>String(file).replaceAll('\\','/').replace(/^\/+/, '').replace(/^(?:[^/]+\/)?(?:Desket|ExampleCharacterPet)-win32-x64\/resources\/app\//,'');
const bundleFile=file=>artifactPath(file)===ARCHIVE;
const licenseFile=file=>artifactPath(file)===LICENSE;
function assertLicense(bytes){if(crypto.createHash('sha256').update(bytes).digest('hex')!==LICENSE_SHA256)throw Error('NapCat 许可文件缺失或不完整。');}
function assertLicensePresent(files){if(files.has(ARCHIVE)&&!files.has(LICENSE))throw Error('NapCat redistribution license is missing');}
function assertPinned(bytes){
  if(bytes.length!==SIZE||crypto.createHash('sha256').update(bytes).digest('hex')!==SHA256)throw Error('NapCat 离线安装包校验失败，请重新获取完整桌宠包。');
}
function entryPath(entry){
  const name=entry.fileName,relative=name.replace(/\/$/,'');
  if(!relative||name.includes('\\')||relative.length>240||relative.split('/').some(p=>!p||p==='.'||p==='..'||/[<>:"|?*\x00-\x1f]/.test(p)||/[. ]$/.test(p)||/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)))throw Error('NapCat 安装包包含不安全路径。');
  if(((entry.externalFileAttributes>>>16)&0xf000)===0xa000||(entry.generalPurposeBitFlag&1)||entry.uncompressedSize>256*1024*1024)throw Error('NapCat 安装包包含不支持的条目。');
  return relative;
}
function walkArchive(bytes,visit){
  return new Promise((resolve,reject)=>{
    require('yauzl').fromBuffer(bytes,{lazyEntries:true,validateEntrySizes:true,strictFileNames:true},(error,zip)=>{
      if(error)return reject(Error('NapCat 安装包无法读取。'));
      let closed=false,count=0,total=0;const seen=new Set(),files=new Set();
      const fail=()=>{if(!closed){closed=true;zip.close();reject(Error('NapCat 安装包检查或解压失败，未替换现有安装。'));}};
      zip.on('error',fail);
      zip.on('end',()=>{if(!closed){closed=true;resolve({entries:count,bytes:total,files});}});
      zip.on('entry',entry=>{(async()=>{
        const relative=entryPath(entry),key=relative.toLowerCase();
        if(seen.has(key)||++count>5000||(total+=entry.uncompressedSize)>1024*1024*1024)throw Error('Invalid archive inventory');
        seen.add(key);if(!entry.fileName.endsWith('/'))files.add(relative);
        const open=()=>new Promise((yes,no)=>zip.openReadStream(entry,(e,stream)=>e?no(e):yes(stream)));
        await visit(entry,relative,open);if(!closed)zip.readEntry();
      })().catch(fail);});
      zip.readEntry();
    });
  });
}
async function auditBundle(bytes){
  assertPinned(bytes);
  const inventory=await walkArchive(bytes,async(entry,name,open)=>{
    if(entry.fileName.endsWith('/'))return;
    // Only the pristine upstream release is accepted, never a used installation.
    if(/(?:^|\/)(?:logs?|cache|nt_data|sessions?|user-?data)(?:\/|$)|\.(?:log|jsonl|db|sqlite3?|pem|pfx|key|bak|tmp)$/i.test(name)||name.startsWith('napcat/config/')&&name!=='napcat/config/napcat.json')throw Error('Runtime data in archive');
    if(['config.json','napcat/config/napcat.json'].includes(name)){
      if(entry.uncompressedSize>65536)throw Error('Oversized default config');
      const chunks=[];for await(const chunk of await open())chunks.push(chunk);
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8'));
      function check(value){if(!value||typeof value!=='object')return;for(const [key,v]of Object.entries(value)){if(/^(?:token|password|secret|apiKey|player|self|binding)$/i.test(key)&&v)throw Error('Populated default config');check(v);}}
      check(data);
    }
  });
  if(inventory.entries!==833||inventory.bytes!==361466126||!REQUIRED.every(file=>inventory.files.has(file)))throw Error('NapCat 离线安装包内容不完整。');
  return {version:VERSION,entries:inventory.entries,bytes:inventory.bytes};
}
function ensureOwnedParent(folder){
  for(const candidate of [folder,path.dirname(folder)])if(fs.existsSync(candidate)&&fs.lstatSync(candidate).isSymbolicLink())throw Error('NapCat 安装目录不能是目录链接。');
}
class NapcatInstaller{
  constructor({archive=path.join(__dirname,'../..',ARCHIVE),folder}){this.archive=archive;this.folder=path.resolve(folder);this.task=null;}
  status(){return {version:VERSION,bundled:fs.existsSync(this.archive),installing:!!this.task,installFolder:this.folder};}
  install(){
    if(this.task)return this.task;
    this.task=this.perform().finally(()=>{this.task=null;});return this.task;
  }
  async perform(){
    ensureOwnedParent(this.folder);
    if(complete(this.folder))return {...this.status(),alreadyInstalled:true};
    if(fs.existsSync(this.folder))throw Error('NapCat 安装目录已有不完整文件，请先备份并检查该目录；未覆盖原文件。');
    const bytes=await fs.promises.readFile(this.archive).catch(()=>{throw Error('未找到随包 NapCat 安装包，请重新完整解压桌宠。');});
    await auditBundle(bytes);
    const parent=path.dirname(this.folder);fs.mkdirSync(parent,{recursive:true});ensureOwnedParent(this.folder);
    const temporary=fs.mkdtempSync(path.join(parent,'.install-'+VERSION+'-'));
    try{
      await walkArchive(bytes,async(entry,name,open)=>{
        const target=path.join(temporary,...name.split('/'));
        if(entry.fileName.endsWith('/')){fs.mkdirSync(target,{recursive:true});return;}
        fs.mkdirSync(path.dirname(target),{recursive:true});await pipeline(await open(),fs.createWriteStream(target,{flags:'wx'}));
      });
      if(!complete(temporary))throw Error('NapCat 解压后启动文件不完整。');
      // Same-volume rename publishes only a complete installation; existing data is never removed.
      ensureOwnedParent(this.folder);if(fs.existsSync(this.folder))throw Error('安装目录已被其他操作创建，未覆盖原文件。');
      fs.renameSync(temporary,this.folder);
      return {...this.status(),installed:true};
    }finally{fs.rmSync(temporary,{recursive:true,force:true});}
  }
}
module.exports={VERSION,ARCHIVE,LICENSE,SHA256,SIZE,SOURCE,REQUIRED,bundleFile,licenseFile,assertLicense,assertLicensePresent,assertPinned,auditBundle,entryPath,walkArchive,complete,selectFolder,NapcatInstaller};

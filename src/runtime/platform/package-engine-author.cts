// Runtime producer shared by desktop and CLI. Requires two immutable standard
// builds; scans both ASAR entries and all outer files before signing anything.
const path=require('node:path'),crypto=require('node:crypto'),yazl=require('yazl'),{pipeline}=require('node:stream/promises');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs,privacy=require('../../../tools/package-privacy.cts'),trust=require('./update-trust.cjs');
async function inventory(root){
 root=F.safe(path.resolve(root),{directory:true});const index=[];let bytes=0;
 async function walk(dir){for(const entry of fs.readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:1)){
  const file=F.safe(path.join(dir,entry.name)),name=path.relative(root,file).replaceAll('\\','/');
  C.need(!privacy.isPrivate(name),'update-private-file');if(entry.isDirectory())await walk(file);else{C.need(entry.isFile(),'update-file');const size=fs.statSync(file).size;bytes+=size;C.need(size<=C.LIMITS.file&&bytes<=C.LIMITS.payload&&index.length<C.LIMITS.files,'update-index-size');
   privacy.assertClean(name,fs.readFileSync(file));index.push({path:'payload/'+name,bytes:size,sha256:await F.hashFile(file)});
  }
 }}await walk(root);const raw=Buffer.from(JSON.stringify(index));C.need(raw.length<=C.LIMITS.metadata&&require('./contracts.cjs').validateIndex(index,{maxBytes:C.LIMITS.payload}).status==='accepted','update-index-path');return {index,raw,bytes,buildId:C.digest(raw)};
}
function audit(root){
 const file=F.safe(path.join(root,'resources','app.asar')),asar=require('@electron/asar'),entries=new Set();
 for(const name of asar.listPackage(file)){const relative=name.replace(/^[/\\]+/,'').replaceAll('\\','/'),stat=asar.statFile(file,name.replace(/^[/\\]+/,''));C.need(!stat.link,'update-link');if(stat.files)continue;
  C.need(privacy.included(relative),'update-private-file');const bytes=asar.extractFile(file,path.normalize(relative));privacy.assertClean(relative,bytes);entries.add(relative);
 }
 const read=name=>asar.extractFile(file,path.normalize(name)),pkg=JSON.parse(read('package.json'));
 const validEntrypoint=pkg.name==='desket'&&['src/electron/main.js','dist/electron/main.cjs'].includes(pkg.main)||pkg.name==='bunji-desktop-pet'&&pkg.main==='src/main.cjs';
 C.need(validEntrypoint&&entries.has(pkg.main),'update-product');
 const modern=pkg.main==='dist/electron/main.cjs',uiRoot=modern?'dist/renderer/platform/':'src/vendor/';
 const ui=JSON.parse(read(uiRoot+'platform-ui-manifest.json'));for(const [name,key]of [['platform-ui.js','sha256'],['platform-ui.css','cssSha256']])C.need(C.digest(read(uiRoot+name))===ui[key],'update-build-integrity');
 const release=JSON.parse(read('assets/release.json'));C.need(release.version===pkg.version&&typeof release.build==='string','update-build-integrity');return pkg;
}
async function sourceReceipt(root){root=F.safe(path.resolve(root),{directory:true});const pkg=audit(root),content=await inventory(root);return C.sourceReceipt({format:'pet-platform-update-source',schemaVersion:1,productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',version:pkg.version,buildId:content.buildId,dataReadVersion:1,dataWriteVersion:1});}
async function create({sourceRoot,targetRoot,outputRoot,privateKey,keyId='self-use.stable-v1',entrypoint}){
 sourceRoot=F.safe(path.resolve(sourceRoot),{directory:true});targetRoot=F.safe(path.resolve(targetRoot),{directory:true});outputRoot=F.safe(path.resolve(outputRoot),{missing:true,directory:true});privateKey=F.safe(path.resolve(privateKey));
 C.need(!fs.existsSync(outputRoot)&&![sourceRoot,targetRoot,privateKey].some(p=>F.overlap(outputRoot,p))&&!F.overlap(privateKey,targetRoot)&&!F.overlap(privateKey,sourceRoot),'update-root-overlap');
 C.need(Object.hasOwn(trust,keyId)&&fs.statSync(privateKey).size<=4096,'update-trust');const rawKey=fs.readFileSync(privateKey),key=crypto.createPrivateKey(rawKey[0]===0x30?{key:rawKey,format:'der',type:'pkcs8'}:rawKey);
 C.need(key.asymmetricKeyType==='ed25519'&&crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64')===trust[keyId].spki,'update-trust');
 const source=await sourceReceipt(sourceRoot),pkg=audit(targetRoot),target=await inventory(targetRoot);
 C.need(typeof entrypoint==='string'&&target.index.some(r=>r.path==='payload/'+entrypoint)&&entrypoint.endsWith('.exe'),'update-entrypoint');
 const manifest={packageFormatVersion:1,packageType:'engine-update',packageId:C.PRODUCT,version:pkg.version,compatibility:{engine:{minVersion:source.version,maxExclusiveVersion:'0.4.0'}},fileIndex:{path:'files.json',sha256:target.buildId},platform:'win32',arch:'x64'},raw={'manifest.json':Buffer.from(JSON.stringify(manifest)),'files.json':target.raw};
 raw['engine-update.json']=Buffer.from(JSON.stringify({formatVersion:1,productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',targetVersion:pkg.version,targetBuildId:target.buildId,sourceBuildIds:[source.buildId],entrypoint:'payload/'+entrypoint,dataReadVersion:1,dataWriteVersion:1,requiresMigration:false,mode:'full',manifestSha256:C.digest(raw['manifest.json']),filesSha256:target.buildId}));
 raw['signature.json']=Buffer.from(JSON.stringify({schemaVersion:1,algorithm:'ed25519',keyId,signature:crypto.sign(null,C.signedBytes(raw),key).toString('base64')}));C.validate(raw,source,trust);
 F.mkdir(outputRoot);const archive=path.join(outputRoot,'offline-update.zip'),partial=archive+'.partial',zip=new yazl.ZipFile(),add=require('./package-zip.cjs').attach(zip),out=fs.createWriteStream(partial,{flags:'wx'}),done=pipeline(zip.outputStream,out);done.catch(()=>{});
 try{for(const name of Object.keys(raw).sort())zip.addBuffer(raw[name],name,{mtime:new Date('2000-01-01Z'),mode:0o100644,forceDosTimestamp:true});for(const row of target.index)add(targetRoot,row,{mtime:new Date('2000-01-01Z'),mode:0o100644,forceDosTimestamp:true});zip.end();await done;
  await require('./update-verifier.cjs').verifyArchive(partial,{source});fs.linkSync(partial,archive);fs.unlinkSync(partial);
  F.writeNew(path.join(outputRoot,'update-source.json'),Buffer.from(JSON.stringify(source,null,2)+'\n'));const result={format:'pet-platform-update-package-build',schemaVersion:1,sourceBuildId:source.buildId,targetBuildId:target.buildId,targetVersion:pkg.version,files:target.index.length,bytes:target.bytes,archiveSha256:await F.hashFile(archive),activationAllowed:false};F.writeNew(path.join(outputRoot,'report.json'),Buffer.from(JSON.stringify(result,null,2)+'\n'));F.writeNew(archive+'.sha256',Buffer.from(result.archiveSha256+'  offline-update.zip\n'));return result;
 }catch(error){out.destroy();zip.outputStream.destroy();await done.catch(()=>{});throw error;}finally{if(fs.existsSync(partial)){F.safe(partial);fs.unlinkSync(partial);}}
}
module.exports={inventory,audit,sourceReceipt,create};

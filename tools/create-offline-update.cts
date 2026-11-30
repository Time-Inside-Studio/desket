// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Local full-package producer. Signing keys are read directly and never copied
// into the package tree. The standard application build must already be valid.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const C=require('../dist/runtime/platform/update-contract.cjs'),F=require('../dist/runtime/platform/update-files.cjs'),trust=require('../dist/runtime/platform/update-trust.cjs'),privacy=require('./package-privacy.cts');
async function inventory(root){
  root=F.safe(root,{directory:true});const index=[];let total=0;
  async function scan(directory){for(const entry of fs.readdirSync(directory,{withFileTypes:true}).sort((a,b)=>a.name<b.name?-1:a.name>b.name?1:0)){
    const file=F.safe(path.join(directory,entry.name)),relative=path.relative(root,file).replaceAll('\\','/');
    if(entry.isDirectory())await scan(file);else{
      C.need(entry.isFile()&&!privacy.isPrivate(relative),'update-private-file');const bytes=fs.statSync(file).size;total+=bytes;
      C.need(bytes<=C.LIMITS.file&&total<=C.LIMITS.payload&&index.length<C.LIMITS.files,'update-index-size');index.push({path:'payload/'+relative,bytes,sha256:await F.hashFile(file)});
    }
  }}await scan(root);const raw=Buffer.from(JSON.stringify(index));C.need(raw.length<=C.LIMITS.metadata&&require('../dist/runtime/platform/contracts.cjs').validateIndex(index,{maxBytes:C.LIMITS.payload}).status==='accepted','update-index-path');return {index,raw,buildId:C.digest(raw),bytes:total};
}
function embedded(root){const file=path.join(root,'resources','app.asar');F.safe(file);return JSON.parse(require('@electron/asar').extractFile(file,'package.json'));}
async function sourceReceipt(root){const pkg=embedded(root),content=await inventory(root);return C.sourceReceipt({format:'pet-platform-update-source',schemaVersion:1,productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',version:pkg.version,buildId:content.buildId,dataReadVersion:1,dataWriteVersion:1});}
async function create({sourceRoot,targetRoot,outputRoot,privateKey,keyId='self-use.stable-v1',entrypoint}){
  sourceRoot=F.safe(sourceRoot,{directory:true});targetRoot=F.safe(targetRoot,{directory:true});outputRoot=F.safe(outputRoot,{missing:true,directory:true});privateKey=F.safe(privateKey);
  C.need(!fs.existsSync(outputRoot)&&!F.overlap(outputRoot,targetRoot)&&!F.overlap(outputRoot,sourceRoot)&&!F.overlap(outputRoot,privateKey)&&!F.overlap(privateKey,targetRoot),'update-root-overlap');
  C.need(Object.hasOwn(trust,keyId)&&fs.statSync(privateKey).size<=4096,'update-trust');
  const keyBytes=fs.readFileSync(privateKey),key=crypto.createPrivateKey(keyBytes[0]===0x30?{key:keyBytes,format:'der',type:'pkcs8'}:keyBytes),publicKey=crypto.createPublicKey(key).export({type:'spki',format:'der'}).toString('base64');C.need(key.asymmetricKeyType==='ed25519'&&publicKey===trust[keyId].spki,'update-trust');
  const archiveFile=path.join(targetRoot,'resources','app.asar'),release=JSON.parse(require('@electron/asar').extractFile(archiveFile,'assets/release.json'));
  // Candidate labels are frozen in the standard build. Validate that label and
  // every other byte against the source, just as prepareDistribution does.
  C.need(typeof release.build==='string'&&/^[a-zA-Z0-9.-]+$/.test(release.build),'update-build-label');
  require('./verify_package.cts').verifyPackage(archiveFile,undefined,{buildId:release.build});
  const source=await sourceReceipt(sourceRoot),target=await inventory(targetRoot),pkg=embedded(targetRoot);
  const manifest={packageFormatVersion:1,packageType:'engine-update',packageId:C.PRODUCT,version:pkg.version,compatibility:{engine:{minVersion:source.version,maxExclusiveVersion:'0.4.0'}},fileIndex:{path:'files.json',sha256:target.buildId},platform:'win32',arch:'x64'};
  const raw={'files.json':target.raw,'manifest.json':Buffer.from(JSON.stringify(manifest))};
  raw['engine-update.json']=Buffer.from(JSON.stringify({formatVersion:1,productId:C.PRODUCT,channel:C.CHANNEL,platform:'win32',arch:'x64',targetVersion:pkg.version,targetBuildId:target.buildId,sourceBuildIds:[source.buildId],entrypoint:'payload/'+entrypoint,dataReadVersion:1,dataWriteVersion:1,requiresMigration:false,mode:'full',manifestSha256:C.digest(raw['manifest.json']),filesSha256:target.buildId}));
  raw['signature.json']=Buffer.from(JSON.stringify({schemaVersion:1,algorithm:'ed25519',keyId,signature:crypto.sign(null,C.signedBytes(raw),key).toString('base64')}));C.validate(raw,source,trust);
  F.mkdir(outputRoot);const content=path.join(outputRoot,'package-content');F.mkdir(content);
  for(const [name,bytes] of Object.entries(raw))F.writeNew(path.join(content,name),bytes);
  for(const row of target.index){const relative=row.path.slice(8),from=path.join(targetRoot,relative),to=path.join(content,row.path);F.safe(from);F.mkdir(path.dirname(to));fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);C.need(fs.statSync(to).size===row.bytes&&await F.hashFile(to)===row.sha256,'update-source-changed');}
  // Match the production desktop author's deterministic framing, compression,
  // timestamps and checked native ASAR streams. Keep package-content for the
  // independent verifier's existing inspection workflow.
  const archive=path.join(outputRoot,'offline-update.zip'),zip=new(require('yazl').ZipFile)(),add=require('../dist/runtime/platform/package-zip.cjs').attach(zip),output=fs.createWriteStream(archive,{flags:'wx'}),done=require('node:stream/promises').pipeline(zip.outputStream,output);done.catch(()=>{});
  try{for(const name of Object.keys(raw).sort())zip.addBuffer(raw[name],name,{mtime:new Date('2000-01-01Z'),mode:0o100644,forceDosTimestamp:true});for(const row of target.index)add(targetRoot,row,{mtime:new Date('2000-01-01Z'),mode:0o100644,forceDosTimestamp:true});zip.end();await done;}
  catch(error){output.destroy();zip.outputStream.destroy();await done.catch(()=>{});throw error;}
  await require('../dist/runtime/platform/update-verifier.cjs').verifyArchive(archive,{source});
  F.writeNew(path.join(outputRoot,'update-source.json'),Buffer.from(JSON.stringify(source,null,2)+'\n'));
  const result={format:'pet-platform-update-package-build',schemaVersion:1,sourceBuildId:source.buildId,targetBuildId:target.buildId,targetVersion:pkg.version,files:target.index.length,bytes:target.bytes,archiveSha256:await F.hashFile(archive),activationAllowed:false};F.writeNew(path.join(outputRoot,'report.json'),Buffer.from(JSON.stringify(result,null,2)+'\n'));return result;
}
module.exports={inventory,sourceReceipt,create};
if(require.main===module){
  const args=process.argv.slice(2),options={};for(const arg of args){const m=/^--(source|target|out|key|key-id|entrypoint)=(.+)$/.exec(arg);if(!m||options[m[1]])throw Error('Expected unique source, target, out, key, key-id and entrypoint arguments');options[m[1]]=m[2];}
  create({sourceRoot:options.source,targetRoot:options.target,outputRoot:options.out,privateKey:options.key,keyId:options['key-id'],entrypoint:options.entrypoint}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error(/^update-[a-z-]+$/.test(e.code||'')?e.code:'Offline package creation failed');process.exitCode=1;});
}

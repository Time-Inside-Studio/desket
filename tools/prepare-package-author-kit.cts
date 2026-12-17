// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Public author sources and independently verified sample archives. Keys exist
// only in memory; receiving applications still require their own trust review.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
async function main(){
 assert.ok(process.argv[2]&&!process.argv[3],'Provide a new author-kit output directory');
 const output=path.resolve(process.argv[2]),workspace=path.resolve(__dirname,'..'),policy=require('./package-privacy.cts'),C=require('../dist/runtime/platform/package-contract.cjs'),A=require('../dist/runtime/platform/package-archive.cjs'),D=require('../dist/runtime/platform/package-delivery.cjs');
 assert.ok(output.startsWith(path.join(workspace,'output')+path.sep)&&!fs.existsSync(output),'Use a new owned output directory');fs.mkdirSync(output,{recursive:true});
 for(const file of policy.AUTHOR_DOCS){const target=path.join(output,'sources',file);fs.mkdirSync(path.dirname(target),{recursive:true});const bytes=policy.sanitize('docs/'+file,fs.readFileSync(path.join(workspace,'docs',file)),workspace);policy.assertClean('docs/'+file,bytes);fs.writeFileSync(target,bytes,{flag:'wx'});}
 const pair=crypto.generateKeyPairSync('ed25519'),keyId='example.release.key',publisherId='example.author',publicKey=pair.publicKey.export({format:'pem',type:'spki'}),trustedKeys=new Map([[keyId,{publisherId,publicKey}]]),samples=[];
 fs.writeFileSync(path.join(output,'publisher.json'),C.bytes({keyId,publisherId,publicKey}),{flag:'wx'});
 const archives=path.join(output,'archives'),delivery=path.join(output,'ready-delivery');fs.mkdirSync(archives);
 for(const kind of ['character','media','animation','theme','counter','summary']){
  const folder=path.join(output,'sources/package-examples',kind),manifest=C.parse(fs.readFileSync(path.join(folder,'manifest.json'))),archive=path.join(archives,kind+'.petpkg');
  const options={source:path.join(folder,'payload'),manifest,output:archive,...(manifest.packageType==='function-plugin'?{signing:{keyId,privateKey:pair.privateKey.export({format:'pem',type:'pkcs8'})}}:{})};
  await require('../dist/runtime/platform/package-author.cjs').pack(options);const checked=await A.verify(archive,{trustedKeys}),sent=await D.deliver({archive,directory:delivery,trustedKeys});
  fs.writeFileSync(archive+'.sha256',checked.archiveHash+'  '+path.basename(archive)+'\n');samples.push({kind,file:'archives/'+path.basename(archive),archiveHash:checked.archiveHash,contentHash:checked.contentHash,deliveryId:sent.id,signature:checked.trust.status});
 }
 const scanned=await D.scan(delivery,{trustedKeys});assert.equal(scanned.items.length,samples.length);assert.equal(scanned.rejected.length,0);
 const inventory=require('./distribution-documents.cts').verifyDocuments(path.join(output,'sources'),true);
 const report={format:'pet-package-public-author-kit',version:1,inventory,samples,privateKeysIncluded:false,verification:'actual copied archives independently verified, ready deliveries independently rescanned; public source files checked with ordinary distribution privacy rules'};
 fs.writeFileSync(path.join(output,'verification.json'),C.bytes(report),{flag:'wx'});console.log(JSON.stringify({ok:true,samples:samples.length}));
}
if(require.main===module)main().catch(e=>{console.error(e.code||e.message);process.exitCode=1;});

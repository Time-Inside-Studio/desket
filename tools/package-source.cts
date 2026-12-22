// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-unsafe-finally */
// bun run build --source --out=<directory>
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const privacy=require('./package-privacy.cts'),policy=require('./source-package-policy.cts');
const root=path.resolve(__dirname,'..');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function run(args){const r=spawnSync('python',args,{stdio:'inherit',windowsHide:true});if(r.error||r.status!==0)throw Error('Source ZIP operation failed');}
// Earlier v1 archives used flat documentation paths. Validate their contents
// against the current policy while keeping the original manifest paths.
const legacyGuides = new Map([
  ['docs/source-sharing.md', 'docs/contributing/README.md'],
  ['docs/mygo-release.md', 'docs/contributing/release.md'],
]);
function verify(file){
  return new Promise((resolve,reject)=>{
    require('yauzl').open(file,{lazyEntries:true,validateEntrySizes:true},(error,zip)=>{
      if(error)return reject(error);
      const actual=new Map();let prefix,manifest,closed=false,reviewedSyntheticFixtures=0;
      function fail(error){if(!closed){closed=true;zip.close();reject(error);}}
      zip.on('error',fail);
      zip.on('entry',entry=>{
        const name=entry.fileName;
        if(/(^|\/)\.\.?(\/|$)|\\|^\/|^[a-z]:/i.test(name)||((entry.externalFileAttributes>>>16)&0xf000)===0xa000)return fail(Error('Unsafe source ZIP path'));
        if(name.endsWith('/'))return zip.readEntry();
        const parts=name.split('/'),folder=parts.shift(),relative=parts.join('/');
        if(!prefix)prefix=folder;
        if(prefix!==folder||!relative||actual.has(relative)||entry.uncompressedSize>512*1024*1024)return fail(Error('Invalid source ZIP entry'));
        zip.openReadStream(entry,(error,stream)=>{
          if(error)return fail(error);
          const chunks=[];stream.on('data',chunk=>chunks.push(chunk));stream.on('error',fail);
          stream.on('end',()=>{try{
            const bytes=Buffer.concat(chunks);
            policy.assertClean(legacyGuides.get(relative) ?? relative, bytes);
            if(policy.reviewedFixture(relative))reviewedSyntheticFixtures++;
            if(relative==='SOURCE-MANIFEST.json')manifest=JSON.parse(bytes.toString('utf8'));
            actual.set(relative,{sha256:hash(bytes),size:bytes.length});zip.readEntry();
          }catch(error){fail(error);}});
        });
      });
      zip.on('end',()=>{if(closed)return;try{
        if(manifest?.format!=='desktop-pet-public-source-v1'||!manifest.files||Object.keys(manifest.files).length!==actual.size-1)throw Error('Incomplete source manifest');
        for(const [file,expected]of Object.entries(manifest.files)){
          const row=actual.get(file);if(!row||row.sha256!==expected.sha256||row.size!==expected.size)throw Error('Source manifest mismatch: '+file);
        }
        for(const file of ['package.json','bun.lock','tsconfig.sidecar.json','tsconfig.shared.json','tsconfig.runtime.json','src/runtime/desktop.cts','tools/runtime-sources.json','tools/build-mygo.ts'])if(!actual.has(file))throw Error('Missing source entry: '+file);
        if (!actual.has('docs/contributing/README.md') && !actual.has('docs/source-sharing.md')) {
          throw Error('Missing source entry: docs/contributing/README.md');
        }
        closed=true;resolve({ok:true,files:actual.size,reviewedSyntheticFixtures});
      }catch(error){fail(error);}});
      zip.readEntry();
    });
  });
}
async function main(){
  const args=process.argv.slice(2);
  if(args.length===1&&args[0].startsWith('--verify=')){console.log(JSON.stringify(await verify(path.resolve(args[0].slice(9)))));return;}
  if(args.some(a=>a!=='--source'&&!a.startsWith('--out=')))throw Error('Supported options: --source --out=<directory> or --verify=<ZIP>');
  const out=path.resolve(root,args.find(a=>a.startsWith('--out='))?.slice(6)||'output/source-sharing');
  const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'pet-source-'));
  const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()).replaceAll('-','');
  const version=require('./build-version.cts').buildVersion(root,require('../package.json').version),name='通用桌宠平台-'+version+'-完整源码-'+day;
  const stage=path.join(temporary,name),pending=path.join(temporary,name+'.zip');
  try{
    fs.mkdirSync(stage);const files={};let sanitized=0;
    for(const file of policy.inventory(root)){
      if(file==='SOURCE-MANIFEST.json')continue;
      const original=fs.readFileSync(path.join(root,file)),bytes=privacy.sanitize(file,original,root);policy.assertClean(file,bytes);
      if(!bytes.equals(original))sanitized++;
      const target=path.join(stage,file);fs.mkdirSync(path.dirname(target),{recursive:true});fs.writeFileSync(target,bytes);
      files[file]={sha256:hash(bytes),size:bytes.length};
    }
    require('./distribution-documents.cts').verifyDocuments(stage);
    const manifest={format:'desktop-pet-public-source-v1',version,createdAt:new Date().toISOString(),files};
    fs.writeFileSync(path.join(stage,'SOURCE-MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');
    run([path.join(__dirname,'package-zip.py'),stage,pending]);
    const report=await verify(pending);console.log('Source privacy: '+JSON.stringify({...report,sanitizedDocuments:sanitized}));
    const zip=path.join(out,name+'.zip');if(fs.existsSync(zip)||fs.existsSync(zip+'.sha256'))throw Error('Source output already exists; use a new output directory');
    run([path.join(__dirname,'package-zip.py'),'--publish',pending,zip]);
    console.log('Verified source ZIP: '+zip);
  }finally{
    const checked=fs.realpathSync(temporary),base=fs.realpathSync(os.tmpdir());
    if(path.dirname(checked).toLowerCase()!==base.toLowerCase()||!path.basename(checked).startsWith('pet-source-'))throw Error('Unsafe temporary cleanup path');
    fs.rmSync(checked,{recursive:true,force:true});
  }
}
module.exports={verify};
if(require.main===module)main().catch(error=>{console.error(error.message);process.exitCode=1;});

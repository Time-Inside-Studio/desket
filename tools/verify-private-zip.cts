// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const yauzl=require('yauzl');
const privacy=require('./package-privacy.cts');

function verifyZip(file,{roleFree=false}={}){
  return new Promise((resolve,reject)=>{
    yauzl.open(file,{lazyEntries:true,validateEntrySizes:true},(error,zip)=>{
      if(error)return reject(error);
      let files=0,closed=false;const applications=new Map(),digests=new Map(),sizes=new Map(),unpacked=new Map(),unpackedActual=new Set(),manifests=new Map();
      const fail=error=>{if(!closed){closed=true;zip.close();reject(error);}};
      zip.on('error',fail);
      zip.on('end',()=>{if(!closed)try{
        for(const [file,expected] of unpacked)if(digests.get(file)!==expected.hash||sizes.get(file)!==expected.size)throw Error('Missing or changed ASAR unpacked module: '+file);
        for(const file of unpackedActual)if(!unpacked.has(file))throw Error('Unindexed ASAR unpacked file: '+file);
        for(const [name,bytes] of manifests){
          const root=name.slice(0,-'安装文件校验.sha256'.length),seen=new Set();
          for(const line of bytes.toString('utf8').trimEnd().split('\n')){
            if(!/^[a-f0-9]{64}  .+$/.test(line))throw Error('Invalid installer manifest');
            const file=root+line.slice(66);
            if(seen.has(file)||digests.get(file)!==line.slice(0,64))throw Error('Installer manifest mismatch');seen.add(file);
          }
          for(const file of digests.keys())if(file.startsWith(root)&&file!==name&&!seen.has(file))throw Error('Unlisted installer payload');
          const legacy=seen.has(root+'Desket-win32-x64/Desket.exe')||seen.has(root+'ExampleCharacterPet-win32-x64/ExampleCharacterPet.exe'),stable=seen.has(root+'engine/PlatformLauncher.exe')&&seen.has(root+'engine/updater/PlatformUpdater.exe')&&seen.has(root+'engine/engine-distribution.json');
          const installer=seen.has(root+'安装 Desket.exe')||seen.has(root+'安装示例角色桌宠.exe');
          if((!legacy&&!stable)||!installer)throw Error('Incomplete portable installer payload');
        }
        for(const inventory of applications.values()){
          require('../dist/runtime/napcat-bundle.cjs').assertLicensePresent(inventory.files);
          if(inventory.files.has('assets/character-pack.json'))require('./verify-character-resources.cts').verifyCharacterResources(file=>inventory.json.get(file),file=>inventory.files.has(file));
        }
        closed=true;resolve({ok:true,files});
      }catch(error){fail(error);}});
      zip.on('entry',entry=>{
        const name=entry.fileName;
        if(/(^|\/)\.\.?(\/|$)|\\|^\/|^[a-z]:/i.test(name))return fail(Error('Unsafe ZIP path'));
        if(((entry.externalFileAttributes>>>16)&0xf000)===0xa000)return fail(Error('ZIP contains a symbolic link'));
        if(name.endsWith('/'))return zip.readEntry();
        if(entry.uncompressedSize>512*1024*1024)return fail(Error(`ZIP entry exceeds privacy scan limit: ${name}`));
        zip.openReadStream(entry,(error,stream)=>{
          if(error)return fail(error);
          const chunks=[];stream.on('data',chunk=>chunks.push(chunk));stream.on('error',fail);
          stream.on('end',async()=>{
            try{
              const bytes=Buffer.concat(chunks);
              if(digests.has(name))throw Error('Duplicate ZIP file');sizes.set(name,bytes.length);
              digests.set(name,require('node:crypto').createHash('sha256').update(bytes).digest('hex'));
              if(name.endsWith('/安装文件校验.sha256'))manifests.set(name,bytes);
              const appFile=name.match(/(?:^|\/)resources\/app\/(.+)$/)?.[1];
              const unpackedFile=name.match(/(?:^|\/)resources\/[^/]+\.asar\.unpacked\/(.+)$/)?.[1];if(unpackedFile){if(!privacy.included(unpackedFile,{roleFree}))throw Error('Non-public ASAR unpacked file: '+name);unpackedActual.add(name);}
              const document=name.match(/(?:^|\/)使用文档\/(.+)$/)?.[1];
              if(appFile&&!privacy.included(appFile,{roleFree}))throw Error('Non-public application file in ZIP: '+name);
              if(document&&!privacy.PUBLIC_DOCS.has(document))throw Error(`Non-public document in ZIP: ${name}`);
              privacy.assertClean(name,bytes);
              const bundle=require('../dist/runtime/napcat-bundle.cjs');
              if(bundle.bundleFile(name))await bundle.auditBundle(bytes);
              if(appFile){
                const root=name.slice(0,-appFile.length);
                if(!applications.has(root))applications.set(root,{files:new Set(),json:new Map()});
                const inventory=applications.get(root);inventory.files.add(appFile);
                if(appFile.startsWith('assets/')&&appFile.endsWith('.json'))inventory.json.set(appFile,bytes);
              }
              if(/\.asar$/i.test(name)){
                const temporary=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-asar-audit-'));
                try{
                  const archive=path.join(temporary,'app.asar');fs.writeFileSync(archive,bytes);
                  const asar=require('@electron/asar');
                  for(const entry of asar.listPackage(archive)){
                    const file=entry.replace(/^[/\\]+/,''),stat=asar.statFile(archive,path.normalize(file));
                    if(!stat.files){
                      if(!privacy.included(file,{roleFree}))throw Error('Non-public application file in ASAR: '+file);
                      if(stat.unpacked){if(stat.integrity?.algorithm!=='SHA256'||!(/^[a-f0-9]{64}$/.test(stat.integrity.hash)))throw Error('Unproved ASAR unpacked module');unpacked.set(name+'.unpacked/'+file.replaceAll('\\','/'),{hash:stat.integrity.hash,size:stat.size});}
                      else{privacy.assertClean(file,asar.extractFile(archive,path.normalize(file)));if(bundle.bundleFile(file))await bundle.auditBundle(asar.extractFile(archive,path.normalize(file)));}
                    }
                  }
                  const inventory=new Set(asar.listPackage(archive).filter(entry=>!asar.statFile(archive,path.normalize(entry.replace(/^[/\\]+/,''))).files).map(entry=>entry.replace(/^[/\\]+/,'').replaceAll('\\','/')));
                  bundle.assertLicensePresent(inventory);
                  const entry=inventory.has('dist/runtime/main.cjs')?'dist/runtime/main.cjs':'src/main.cjs';
                  if(inventory.has(entry)&&asar.extractFile(archive,path.normalize(entry)).includes(Buffer.from('creative-workbench/')))
                    require('./verify_package.cts').verifyCreativeWorkbench(file=>asar.extractFile(archive,path.normalize(file)),file=>inventory.has(file));
                  if(inventory.has('assets/character-pack.json'))require('./verify-character-resources.cts').verifyCharacterResources(file=>asar.extractFile(archive,path.normalize(file)),file=>inventory.has(file));
                }finally{fs.rmSync(temporary,{recursive:true,force:true});}
              }
              files++;zip.readEntry();
            }catch(error){fail(error);}
          });
        });
      });
      zip.readEntry();
    });
  });
}
module.exports={verifyZip};
if(require.main===module)verifyZip(path.resolve(process.argv[2]),{roleFree:true}).then(report=>console.log(JSON.stringify(report))).catch(error=>{console.error(error.message);process.exitCode=1;});

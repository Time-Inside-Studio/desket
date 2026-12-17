const path=require('node:path'),{spawnSync}=require('node:child_process');
const {discover}=require('./source-discovery.cts');
const root=path.resolve(__dirname,'..');
try{
  const args=process.argv.slice(2);if(args.some(arg=>arg!=='--list'))throw Error('Supported syntax option: --list');
  const report=discover(root,{roots:['tools'],match:file=>/\.(?:[cm]?js|[cm]?ts)$/.test(file)&&!file.endsWith('.d.ts')});
  const sources=discover(root,{roots:['src'],match:file=>/\.(?:js|cjs|mjs)$/.test(file)});
  report.files.unshift(...sources.files);
  report.skipped.push(...sources.skipped);
  report.files.push(...Object.keys(require('./runtime-sources.json')).sort());
  if(args.includes('--list'))console.log(JSON.stringify(report,null,2));
  else{
    let failed=0;const executable=process.versions.bun?'node':process.execPath;
    const transpiler=process.versions.bun?new (require('bun').Transpiler)({loader:'ts'}):null;
    for(const file of report.files){
      if(/\.[cm]?ts$/.test(file)){
        try{
          const source=require('node:fs').readFileSync(path.join(root,file),'utf8');
          if(transpiler)transpiler.transformSync(source);
          else require('node:module').stripTypeScriptTypes(source,{mode:'transform'});
        }catch(error){failed++;console.error(file+'\n'+error.message);}
        continue;
      }
      const result=spawnSync(executable,['--check',file],{cwd:root,encoding:'utf8',windowsHide:true});
      if(result.status!==0){failed++;console.error(file+'\n'+(result.stderr||result.error?.message||'Syntax process failed'));}
    }
    console.log(`Syntax: ${report.files.length} modules, ${failed} errors`);process.exitCode=failed?1:0;
  }
}catch(error){console.error(error.message);process.exitCode=1;}

// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Source deliveries include development tests, unlike runnable application packages.
// Reviewed test inputs are pinned byte-for-byte; changes fail closed.
const fs=require('node:fs'),crypto=require('node:crypto');
const privacy=require('./package-privacy.cts');
const fixtures={};
const legacyRuntimeFiles=new Set(Object.keys(require('./runtime-sources.json')).map(file=>'src/'+file.slice('dist/runtime/'.length)));
const roots=new Set(['src','tools','test','cmd','internal','sidecar']);
const files=new Set(['package.json','bun.lock','go.mod','go.sum','rsbuild.config.ts','tsconfig.json','.oxlintrc.json','.prettierrc.json','.prettierignore','README.md','.gitignore','SOURCE-MANIFEST.json','开发启动.cmd']);
function included(file){
  if(legacyRuntimeFiles.has(file))return false;
  if(files.has(file))return true;
  if(file==='docs/dev-migration-to-v4.md')return true;
  if(file==='docs'||file.startsWith('docs/'))return privacy.included(file);
  if(file==='assets'||file.startsWith('assets/'))return privacy.included(file,{roleFree:true});
  if(!roots.has(file.split('/')[0]))return false;
  if(file.split('/').some(p=>['node_modules','art-runtime','__pycache__'].includes(p)))return false;
  if(/^src\/scenario-art(?:\/|$)/.test(file)||/^tools\/(?:review_full_art_batch\.py|collection-art-source\.cts|create-ui-theme-pack\.cts|migrate-daily-profile\.cts|migrate-dev-role-data\.cts)$/.test(file))return false;
  return !privacy.isPrivate(file)||Object.hasOwn(fixtures,file);
}
function assertClean(file,bytes){
  if(!included(file))throw Error('Non-public source path: '+file);
  const problems=privacy.findings(file,bytes),review=fixtures[file];
  if(review){
    const hash=crypto.createHash('sha256').update(bytes).digest('hex');
    if(hash!==review.sha256)throw Error('Reviewed test fixture changed: '+file);
    if(problems.some(rule=>!review.rules.includes(rule)))throw Error('Unexpected privacy finding in fixture: '+file);
  }else if(problems.length)throw Error('Source privacy check failed: '+file+' ['+problems.join(', ')+']');
}
function inventory(root){
  const rows=[];
  function walk(dir=''){
    for(const entry of fs.readdirSync(require('node:path').join(root,dir),{withFileTypes:true})){
      const file=dir?dir+'/'+entry.name:entry.name;
      if(!included(file))continue;
      if(entry.isSymbolicLink())throw Error('Symbolic link in source delivery: '+file);
      if(entry.isDirectory())walk(file);else if(entry.isFile())rows.push(file);else throw Error('Unsupported source entry: '+file);
    }
  }
  walk();return rows.sort();
}
module.exports={included,assertClean,inventory};

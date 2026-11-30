// @ts-nocheck — Existing JavaScript contracts need explicit types.
// One-time, reviewable fixture migration. Assertions and HTTP handlers remain
// byte-for-byte intact; prior versions are kept in the requested evidence root.
const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),backup=path.resolve(process.argv[2]);
const files=execFileSync('rg',['--files','test','-g','*.cjs'],{cwd:root,encoding:'utf8'}).trim().split(/\r?\n/),changed=[];
for(const name of files){
  const file=path.join(root,name),before=fs.readFileSync(file,'utf8');
  const pattern=/await new Promise\((\w+)\s*=>\s*(\w+)\.listen\(0,\s*(['"])127\.0\.0\.1\3,\s*\1\)\)/g;
  let count=0,after=before.replace(pattern,(_all,_resolve,server)=>{count++;return 'await listenLoopback('+server+')';});
  if(!count)continue;
  if(before.includes('listenLoopback'))throw Error('Review existing helper before migration: '+name);
  let relative=path.relative(path.dirname(file),path.join(root,'tools/loopback-port.cts')).replaceAll('\\','/');if(!relative.startsWith('.'))relative='./'+relative;
  after="const {listenLoopback}=require('"+relative+"');"+(before.includes('\r\n')?'\r\n':'\n')+after;
  const retained=path.join(backup,name);if(fs.existsSync(retained))throw Error('Fresh backup directory required');fs.mkdirSync(path.dirname(retained),{recursive:true});fs.copyFileSync(file,retained);fs.writeFileSync(file,after);changed.push({file:name,replacements:count});
}
fs.mkdirSync(backup,{recursive:true});fs.writeFileSync(path.join(backup,'migration.json'),JSON.stringify(changed,null,2));console.log(JSON.stringify({files:changed.length,servers:changed.reduce((n,r)=>n+r.replacements,0)}));

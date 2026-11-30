// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Explicit offline copy into a freshly bound profile. Never changes originals,
// restores transactions, decrypts credentials or merges two writable profiles.
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const F=require('../dist/runtime/platform/update-files.cjs'),writer=require('../dist/runtime/platform/profile-writer.cjs');
const digest=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
function inventory(root){
  const rows=[];function walk(dir){F.safe(dir,{directory:true});for(const entry of fs.readdirSync(dir,{withFileTypes:true})){const file=path.join(dir,entry.name);assert.ok(!entry.isSymbolicLink(),'Profile copy refuses links');if(entry.isDirectory())walk(file);else{assert.ok(entry.isFile(),'Profile copy refuses special files');F.safe(file);const bytes=fs.readFileSync(file);rows.push({path:path.relative(root,file).replaceAll('\\','/'),bytes:bytes.length,sha256:digest(bytes)});}}}walk(root);return rows.sort((a,b)=>a.path.localeCompare(b.path));
}
function copyRows(source,target,rows){for(const row of rows){const from=path.join(source,row.path),to=path.resolve(target,row.path),relative=path.relative(target,to);F.safe(from);assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));fs.mkdirSync(path.dirname(to),{recursive:true});assert.ok(!fs.existsSync(to),'Profile copy never overwrites files');fs.copyFileSync(from,to,fs.constants.COPYFILE_EXCL);assert.equal(digest(fs.readFileSync(to)),row.sha256,'Copied file hash differs');}}
function run({source,destination,backup,report}){
  for(const value of [source,destination,backup,report])assert.ok(path.isAbsolute(value),'Absolute paths required');
  source=F.safe(source,{directory:true});destination=F.safe(destination,{directory:true});backup=F.safe(backup,{missing:true,directory:true});report=path.resolve(report);
  for(const [a,b]of [[source,destination],[source,backup],[destination,backup]])assert.ok(!F.overlap(a,b),'Profile roots must be separate');
  assert.ok(!F.overlap(source,report)&&!F.overlap(destination,report),'Manifest must stay outside both profiles');
  assert.ok(!fs.existsSync(backup)&&!fs.existsSync(report),'Choose fresh backup and manifest paths');assert.equal(fs.readdirSync(destination).length,0,'Destination must be freshly bound and empty');
  const leases=[];try{
    leases.push(writer.acquire(source),writer.acquire(destination));
    const before=inventory(source);fs.mkdirSync(backup,{recursive:true});copyRows(source,backup,before);assert.deepEqual(inventory(source),before,'Source changed during backup');assert.deepEqual(inventory(backup),before,'Backup differs from original');
    const rows=before.filter(row=>row.path.startsWith('appdata/'));assert.ok(rows.length,'No business data in source');copyRows(source,destination,rows);
    const credentialContext=require('../dist/runtime/platform/engine-health.cjs').prepareCredentialContext(source,destination);
    const copied=inventory(destination),business=copied.filter(row=>row.path.startsWith('appdata/'));assert.deepEqual(business,rows,'Destination business files differ');assert.deepEqual(inventory(source),before,'Original changed during copy');
    const value={format:'pet-profile-copy',schemaVersion:1,ok:true,createdAt:new Date().toISOString(),source,destination,backup,sourceFiles:before,businessFiles:rows,credentialContext,excludedFromActiveCopy:['session cache and cookies','temp','crashes','logs outside appdata','localappdata'],sourceUnchanged:true,backupVerified:true,businessVerified:true,requiresApplicationAcceptance:true};
    fs.mkdirSync(path.dirname(report),{recursive:true});fs.writeFileSync(report,JSON.stringify(value,null,2)+'\n',{flag:'wx'});return {ok:true,backupFiles:before.length,businessFiles:rows.length,credentialContext,sourceUnchanged:true,requiresApplicationAcceptance:true};
  }finally{for(const lease of leases.reverse())lease.close();}
}
module.exports={run,inventory};
if(require.main===module){try{const opts={};for(const arg of process.argv.slice(2)){const match=/^--(source|destination|backup|report)=(.+)$/.exec(arg);assert.ok(match&&!opts[match[1]],'Expected unique copy paths');opts[match[1]]=match[2];}console.log(JSON.stringify(run(opts)));}catch(error){console.error('Offline profile copy stopped; originals retained. '+(error.code||error.name));process.exitCode=1;}}

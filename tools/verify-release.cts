// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
function verifyCandidate(root=path.resolve(__dirname,'..')){
  const pkg=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')),embedded=JSON.parse(fs.readFileSync(path.join(root,'assets/release.json'),'utf8'));
  if(embedded.version!==undefined)assert.equal(embedded.version,pkg.version,'Candidate version differs from package.json');
  assert.match(embedded.build,/^[a-zA-Z0-9.-]+$/,'Missing or invalid candidate build');
  return {...embedded,version:pkg.version};
}
function verify(root=path.resolve(__dirname,'..')){
  const read=name=>JSON.parse(fs.readFileSync(path.join(root,name),'utf8')),release=read('current-release.json'),embedded=read('assets/release.json'),pkg=read('package.json');
  assert.equal(release.version,pkg.version,'Release version differs from package.json');if(embedded.version!==undefined)assert.equal(embedded.version,release.version);assert.equal(embedded.build,release.build);
  for(const key of ['executable','rollbackExecutable']){const file=path.resolve(root,release[key]);assert.ok(file.toLowerCase().startsWith((root+path.sep).toLowerCase()),'Release path escapes workspace');assert.ok(fs.statSync(file).isFile(),'Release executable missing');}
  return {version:release.version,build:release.build,executable:release.executable};
}
module.exports={verify,verifyCandidate};
if(require.main===module){try{console.log(JSON.stringify(verify(),null,2));}catch(error){console.error(error.message);process.exitCode=1;}}

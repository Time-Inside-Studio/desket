// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {fixture}=require('../fixtures/offline-update.cts'),{run}=require('../../dist/runtime/platform/update-tool.cjs');
function app(){const paths=[];return {paths,setName(){},setPath:(...args)=>paths.push(args),setAppLogsPath(){},exit(code){this.code=code;}};}
test('early update tool cannot accept a supplied trust root and requires an explicit separate runtime profile',async t=>{
  const f=fixture(t),p=f.write(),a=app(),file=path.join(f.base,'request.json'),request={format:'pet-platform-update-request',schemaVersion:1,operation:'verify',...f.paths(p.archive),report:path.join(f.base,'report.json')};fs.writeFileSync(file,JSON.stringify({...request,trust:f.trust}));
  await assert.rejects(run({app:a,args:['--offline-update-tool='+file]}));
  await assert.rejects(run({app:a,args:['--offline-update-tool='+file,'--profile-root='+path.join(f.base,'runtime')]}));assert.equal(a.paths.length,0);
  fs.writeFileSync(file,JSON.stringify(request));await assert.rejects(run({app:a,args:['--offline-update-tool='+file,'--profile-root='+request.profileRoot]}),/update-root-overlap/);assert.equal(a.paths.length,0);
});
test('early update tool rejects a fixture key through its fixed trust and writes a failure receipt without loading a role',async t=>{
  const f=fixture(t),p=f.write(),a=app(),file=path.join(f.base,'request.json'),runtime=path.join(f.base,'runtime'),request={format:'pet-platform-update-request',schemaVersion:1,operation:'verify',...f.paths(p.archive),report:path.join(f.base,'report.json')};fs.writeFileSync(file,JSON.stringify(request));
  await run({app:a,args:['--offline-update-tool='+file,'--profile-root='+runtime]});const result=JSON.parse(fs.readFileSync(request.report));assert.equal(a.code,1);assert.equal(result.ok,false);assert.equal(result.reasonCode,'update-trust');assert.equal(result.activationAllowed,false);assert.equal(fs.existsSync(request.profileRoot),false);assert.equal(fs.existsSync(request.installRoot),false);
  assert.ok(a.paths.every(([,directory])=>directory===runtime||directory.startsWith(runtime+path.sep)));
  assert.ok(!Object.keys(require.cache).some(n=>/[\\/]dist[\\/]runtime[\\/](?:state|character-library|story-runtime)\.cjs$/.test(n)));
});

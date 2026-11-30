// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {verify,verifyCandidate}=require('../tools/verify-release.cts');
test('development entry launches the isolated source candidate without depending on old release outputs',()=>{
  const root=path.resolve(__dirname,'..');assert.ok(verifyCandidate(root).build);
  const launcher=fs.readFileSync(path.join(root,'启动示例角色.cmd'),'utf8');assert.match(launcher,/npm start/);assert.doesNotMatch(launcher,/dist\\|launch\.ps1|current-release/i);
  assert.equal(require('../package.json').scripts.start,'node tools/dev-run.cts start');
});
test('release verification requires both declared executables and rejects missing files without fallback',t=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'platform-release-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));fs.mkdirSync(path.join(root,'assets'));
  const version='1.0.0',build='fixture',release={version,build,executable:'current.exe',rollbackExecutable:'previous.exe'};
  for(const [file,value]of [['package.json',{version}],['assets/release.json',{version,build}],['current-release.json',release]])fs.writeFileSync(path.join(root,file),JSON.stringify(value));
  fs.writeFileSync(path.join(root,'current.exe'),'fixture');assert.throws(()=>verify(root),/ENOENT/);
  fs.writeFileSync(path.join(root,'previous.exe'),'fixture');assert.equal(verify(root).build,build);
  fs.unlinkSync(path.join(root,'current.exe'));assert.throws(()=>verify(root),/ENOENT/);
  fs.writeFileSync(path.join(root,'current.exe'),'fixture');release.executable='../outside.exe';fs.writeFileSync(path.join(root,'current-release.json'),JSON.stringify(release));assert.throws(()=>verify(root),/escapes/);
});

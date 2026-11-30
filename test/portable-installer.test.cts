// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const {spawnSync}=require('node:child_process');
const {prepareInstaller}=require('../tools/prepare-portable-installer.cts');
test('compiled portable installer verifies copies and refuses overwrites and damaged payloads',{skip:process.platform!=='win32'},t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'bunji-installer-test-'));t.after(async()=>{
    assert.ok(path.resolve(base).startsWith(path.resolve(os.tmpdir())+path.sep));
    // Windows may briefly retain a just-executed EXE; keep cleanup bounded.
    await fs.promises.rm(base,{recursive:true,force:true,maxRetries:8,retryDelay:250});
  });
  const delivery=path.join(base,'解压目录'),target=path.join(base,'安装目录'),exe=path.join(delivery,'ExampleCharacterPet-win32-x64/ExampleCharacterPet.exe');fs.mkdirSync(path.dirname(exe),{recursive:true});fs.writeFileSync(exe,'test payload');
  assert.equal(prepareInstaller(delivery).files,2);
  const installer=path.join(delivery,'安装 Desket.exe');
  const run=destination=>spawnSync(installer,['--install-to',destination]);
  const shortcut=path.join(base,'示例角色桌宠.lnk');assert.equal(spawnSync(installer,['--install-to',target,'--shortcut-to',shortcut]).status,0);
  assert.ok(fs.statSync(shortcut).size>0);
  assert.equal(fs.readFileSync(path.join(target,'ExampleCharacterPet-win32-x64/ExampleCharacterPet.exe'),'utf8'),'test payload');
  assert.equal(fs.existsSync(path.join(target,'资源包/示例角色图包')),false);
  assert.equal(fs.readFileSync(path.join(target,'安装文件校验.sha256'),'utf8'),fs.readFileSync(path.join(delivery,'安装文件校验.sha256'),'utf8'));
  assert.equal(run(target).status,1);assert.equal(run(path.join(delivery,'nested')).status,1);
  fs.writeFileSync(exe,'damaged');const bad=path.join(base,'损坏安装');assert.equal(run(bad).status,1);assert.equal(fs.existsSync(bad),false);
  const hash=crypto.createHash('sha256').update('damaged').digest('hex');fs.writeFileSync(path.join(delivery,'安装文件校验.sha256'),hash+'  ../escape.exe\n');assert.equal(run(bad).status,1);assert.equal(fs.existsSync(bad),false);
});

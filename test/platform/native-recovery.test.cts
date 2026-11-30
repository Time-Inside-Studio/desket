// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync}=require('node:child_process');
test('actual native recovery uses current authenticated result, blocks duplicates and detaches without killing',{skip:process.platform!=='win32',timeout:45000},t=>{
  const base=fs.mkdtempSync(path.join(os.tmpdir(),'native-recovery-'));t.after(()=>{assert.equal(path.dirname(fs.realpathSync(base)),fs.realpathSync(os.tmpdir()));fs.rmSync(base,{recursive:true,force:true});});
  const binary=path.join(base,'test.exe'),compiler=path.join(process.env.WINDIR,'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
  const built=spawnSync(compiler,['/nologo','/target:exe','/main:RecoveryHarness','/platform:x64','/reference:System.Web.Extensions.dll','/reference:System.Windows.Forms.dll','/out:'+binary,path.resolve(__dirname,'../../tools/PlatformLauncher.cs'),path.resolve(__dirname,'../fixtures/native-recovery-harness.cs')],{windowsHide:true,encoding:'utf8'});
  assert.equal(built.status,0,built.stdout+built.stderr);
  const result=spawnSync(binary,[base],{windowsHide:true,encoding:'utf8',timeout:40000});assert.ifError(result.error);assert.equal(result.status,0,result.stdout+result.stderr);
  const report=JSON.parse(result.stdout.trim());assert.equal(report.ok,true);assert.ok(report.checks>=45);t.diagnostic('native process assertions: '+report.checks);
});

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
test('compiled installer rejects linked targets before mutation and retains partial installs and shortcut ownership',{skip:process.platform!=='win32',timeout:60000},t=>{
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'platform-installer-contract-'));
  t.after(()=>{assert.ok(path.resolve(parent).startsWith(path.resolve(os.tmpdir())+path.sep));fs.rmSync(parent,{recursive:true,force:true,maxRetries:4,retryDelay:100});});
  const report=require('../tools/verify-install-contract.cts').evaluate(path.join(parent,'run'));assert.equal(report.ok,true);assert.ok(report.checks.length>=20);
});

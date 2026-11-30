// @ts-nocheck — Existing JavaScript contracts need explicit types.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {fixture}=require('../fixtures/offline-update.cts'),{stageUpdate}=require('../../dist/runtime/platform/update-staging.cjs');
function powershell(script,env){
  const encoded={...env,PET_UPDATE_TEST_ACL:Buffer.from(env.PET_UPDATE_TEST_ACL,'utf16le').toString('base64')};
  return spawnSync('powershell.exe',['-NoProfile','-NonInteractive','-Command','$ErrorActionPreference="Stop";$env:PET_UPDATE_TEST_ACL=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($env:PET_UPDATE_TEST_ACL));'+script],{env:{...process.env,...encoded},windowsHide:true,encoding:'utf8',timeout:15000});
}
test('A18 real Windows ACL denies extraction while profile originals and failure evidence remain intact',async t=>{
  if(process.platform!=='win32')return t.skip('Windows NTFS ACL required');
  const f=fixture(t),p=f.write(),options=f.paths(p.archive);fs.mkdirSync(options.profileRoot);const sentinel=path.join(options.profileRoot,'original.dat');fs.writeFileSync(sentinel,'owned original');let protectedRoot,sddl;
  try{
    await assert.rejects(stageUpdate(options,{trust:f.trust,validated:()=>{
      const staging=path.join(options.installRoot,'update-staging');protectedRoot=path.resolve(staging,fs.readdirSync(staging)[0]);assert.ok(protectedRoot.startsWith(path.resolve(f.base)+path.sep));
      const saved=powershell('[IO.Directory]::GetAccessControl($env:PET_UPDATE_TEST_ACL).GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]::Access)',{PET_UPDATE_TEST_ACL:protectedRoot});assert.equal(saved.status,0,'owned ACL can be read');sddl=saved.stdout.trim();
      const denied=powershell('$acl=[IO.Directory]::GetAccessControl($env:PET_UPDATE_TEST_ACL); $sid=[System.Security.Principal.WindowsIdentity]::GetCurrent().User; $rule=New-Object System.Security.AccessControl.FileSystemAccessRule($sid,"Write","ContainerInherit, ObjectInherit","None","Deny"); $acl.AddAccessRule($rule); [IO.Directory]::SetAccessControl($env:PET_UPDATE_TEST_ACL,$acl)',{PET_UPDATE_TEST_ACL:protectedRoot});assert.equal(denied.status,0,'owned ACL deny can be applied');
    }}),error=>{if(error.cause?.cause?.code==='ERR_ASSERTION')throw error.cause.cause;assert.ok(error.code==='update-io-eacces'||error.code==='update-io-eperm','ACL extraction result: '+[error.code,error.cause?.code,error.cause?.cause?.code].join('/'));return true;});
  }finally{
    if(sddl){const restored=powershell('$acl=[IO.Directory]::GetAccessControl($env:PET_UPDATE_TEST_ACL); $acl.SetSecurityDescriptorSddlForm($env:PET_UPDATE_TEST_SDDL,[Security.AccessControl.AccessControlSections]::Access); [IO.Directory]::SetAccessControl($env:PET_UPDATE_TEST_ACL,$acl)',{PET_UPDATE_TEST_ACL:protectedRoot,PET_UPDATE_TEST_SDDL:sddl});assert.equal(restored.status,0,'restore the owned ACL before fixture cleanup: '+restored.stderr.replaceAll(protectedRoot,'<owned>'));}
  }
  assert.equal(fs.readFileSync(sentinel,'utf8'),'owned original');assert.ok(!fs.readdirSync(options.installRoot,{recursive:true}).some(n=>path.basename(n)==='receipt.json'));assert.ok(fs.readdirSync(path.join(options.installRoot,'update-transactions'),{recursive:true}).some(n=>n.endsWith('FAILED.json')));
});

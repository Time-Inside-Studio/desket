// @ts-nocheck — Existing JavaScript contracts need explicit types.
// This entry must remain separate from normal startup. It only reads already
// committed business files; it never constructs repositories with migrations.
const path=require('node:path');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs,L=require('./update-layout.cjs');
// Chromium stores its DPAPI-wrapped OSCrypt key in sessionData, independently
// of the encrypted business files. A fresh health session must inherit only
// that wrapped key, never cookies, caches, preferences or a live user session.
function prepareCredentialContext(profileRoot,healthRoot){
  C.need(!F.overlap(profileRoot,healthRoot),'update-root-overlap');
  const source=path.join(profileRoot,'session','Local State');if(!fs.existsSync(source))return false;
  const value=L.read(source),crypt=value.os_crypt;C.need(crypt&&typeof crypt.encrypted_key==='string','update-credentials-unreadable');
  const bytes=Buffer.from(crypt.encrypted_key,'base64');C.need(bytes.toString('base64')===crypt.encrypted_key&&bytes.length>5&&bytes.subarray(0,5).toString()==='DPAPI','update-credentials-unreadable');
  C.need(crypt.app_bound_encrypted_key===undefined,'update-credentials-unreadable');
  const target=path.join(healthRoot,'session');F.mkdir(target);
  F.writeNew(path.join(target,'Local State'),Buffer.from(JSON.stringify({os_crypt:{encrypted_key:crypt.encrypted_key,...(typeof crypt.audit_enabled==='boolean'?{audit_enabled:crypt.audit_enabled}:{})}})+'\n'));return true;
}
async function inspect({installRoot,profileRoot,targetBuildId,profileRevision,transactionId,nonce},{app,executable=process.execPath}={}){
  C.need(typeof nonce==='string'&&/^[a-f0-9]{64}$/.test(nonce)&&/^[a-f0-9-]{36}$/.test(transactionId),'update-health-challenge');
  const boot=L.bootstrap(installRoot),b=L.build(installRoot,targetBuildId);C.need(F.absolute(boot.profileRoot).toLowerCase()===F.absolute(profileRoot).toLowerCase()&&path.join(b.root,b.entrypoint).toLowerCase()===F.absolute(executable).toLowerCase(),'update-health-identity');
  await require('./update-verifier.cjs').verifyStaged(b.root,b.index);
  const dataRoot=path.join(profileRoot,'appdata',require('../development-paths.cjs').APP_NAME),before=await L.profileSnapshot(dataRoot);C.need(before.revision===profileRevision,'update-profile-changed');
  let profiles=[];const index=path.join(dataRoot,'platform-profiles.json');if(fs.existsSync(index))profiles=require('./profile-repository.cjs').validateIndex(L.read(index)).profiles;
  const library=new (require('../character-library.cjs').CharacterLibrary)(dataRoot);C.need(!library.readOnly,'update-profile-format');
  for(const p of profiles){
    const version=library.registry.activeId===p.characterId?library.registry.activeVersion:library.registry.packages[p.characterId]?.current||(library.builtin?.manifest.characterId===p.characterId?'bundled':null);
    C.need(version,'update-profile-format');const pack=library.resolve(p.characterId,version),expression=require('../expression.js'),rules=pack.read('appearanceRules');
    const composition=require('../composition.js').createComposition({rules,expression}),noop=()=>({});
    const state=require('../state.cjs').createStateContext({characterId:p.characterId,adapter:pack.manifest.runtime.adapter,appearance:pack.read('appearance'),persona:pack.read('persona'),appearanceRules:rules,services:{canon:require('../canon-factory.cjs').createCanon({pack}),dialogue:{action:noop,context:noop,part:noop},daily:{cooldowns:{},reaction:noop}}});
    try{
    const dir=require('../character-pack.cjs').storageRoot(dataRoot,p.characterId),meta=path.join(dir,'profile-settings.json');
    if(fs.existsSync(meta)){const m=L.read(meta);C.need(m.format==='pet-profile-settings'&&m.characterId===p.characterId&&m.profileId===p.profileId,'update-profile-format');}
    for(const name of ['state.json','companion.json','worldbook.json']){const file=path.join(dir,name);if(!fs.existsSync(file))continue;const value=L.read(file);
      if(name==='state.json'){C.need(value&&typeof value.settings==='object'&&Number.isFinite(value.hunger),'update-profile-format');state.normalize(value);}
      if(name==='companion.json')require('../companion-store.cjs').validate(value);
      if(name==='worldbook.json')require('../worldbook.cjs').validate(value,p.characterId);
    }}finally{state.dispose();composition.dispose();}
  }
  const credentials=before.files.filter(r=>/(?:^|\/)(?:platform-credentials\/[^/]+\.bin|credential\.bin|companion-[^/]+\.bin)$/.test(r.path));
  if(credentials.length){C.need(app&&require('electron').safeStorage.isEncryptionAvailable(),'update-credentials-unreadable');for(const row of credentials){try{const value=require('electron').safeStorage.decryptString(fs.readFileSync(path.join(dataRoot,row.path)));C.need(typeof value==='string','update-credentials-unreadable');}catch{throw C.fault('update-credentials-unreadable');}}}
  const after=await L.profileSnapshot(dataRoot);C.need(after.revision===before.revision,'update-profile-changed');
  return {format:'pet-platform-update-health',schemaVersion:1,ok:true,installId:boot.installId,transactionId,targetBuildId,profileRootHash:C.digest(Buffer.from(F.absolute(profileRoot).toLowerCase())),profileRevision,nonce,profiles:profiles.length,credentials:credentials.length,activationAllowed:false};
}
async function run({app,root}){
  const args=process.argv,opts=args.filter(a=>a.startsWith('--profile-root='));C.need(opts.length===1,'update-health-arguments');require('../development-paths.cjs').configure(app,root,args);app.setPath('userData',F.absolute(opts[0].slice(15)));
  const io=await require('./supervisor-channel.cjs').connect();let timer;
  const request=await new Promise((resolve,reject)=>{timer=setTimeout(()=>reject(C.fault('update-health-challenge')),15000);const off=io.on(value=>{off();clearTimeout(timer);resolve(value);});});C.exact(request,['installRoot','profileRoot','targetBuildId','profileRevision','transactionId','nonce']);
  C.need(!F.overlap(opts[0].slice(15),request.profileRoot)&&!F.overlap(opts[0].slice(15),path.join(request.installRoot,'versions')),'update-root-overlap');
  await app.whenReady();const result=await inspect(request,{app});io.send(result);setTimeout(()=>{io.close();app.exit(0);},50);
}
module.exports={inspect,run,prepareCredentialContext};

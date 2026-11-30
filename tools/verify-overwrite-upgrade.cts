// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const hash=file=>crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
function files(root,relative=''){
  return fs.readdirSync(path.join(root,relative),{withFileTypes:true}).flatMap(e=>e.isDirectory()?files(root,path.join(relative,e.name)):[path.join(relative,e.name)]);
}
function copy(from,to){
  fs.mkdirSync(to,{recursive:true});
  for(const file of files(from)){
    const target=path.join(to,file);fs.mkdirSync(path.dirname(target),{recursive:true});
    // Windows can release an exited Electron child's executable handle slightly later.
    const deadline=Date.now()+5000;
    for(;;)try{fs.copyFileSync(path.join(from,file),target);break;}catch(error){
      if(!['EBUSY','EPERM'].includes(error.code)||Date.now()>deadline)throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,100);
    }
  }
}
const write=(file,value)=>fs.writeFileSync(file,JSON.stringify(value,null,2)+'\n');
module.exports=async ctx=>{
  const step=process.argv.find(a=>a.startsWith('--upgrade-step=')).slice(15),checks=[];
  const check=(name,value)=>{assert.ok(value,name);checks.push(name);};
  const generic=!step.endsWith('bunji'),label=generic?'GENERIC':'BUNJI';
  const dataFile=relative=>path.join(ctx.dataDir,relative);
  try{
    check('isolated profile outside application folder',ctx.globalDir===path.join(ctx.QA,'smoke-data')&&!ctx.globalDir.startsWith(path.resolve(__dirname,'..')+path.sep));
    check('saved role selection is loaded',ctx.characterPack.manifest.characterId===(generic?'test.upgrade-role':'example-work.bunji'));
    if(step.startsWith('seed-')){
      ctx.state.history=[{role:'user',content:label+'_UPGRADE_HISTORY'}];ctx.state.character.notes=label+'_UPGRADE_NOTES';
      ctx.state.settings.voiceVolume=37;ctx.state.settings.lockSize=true;ctx.state.ai.model='overwrite-upgrade-model';
      ctx.companion.change(data=>require('../dist/runtime/companion-store.cjs').putMemory(data,{text:label+'_UPGRADE_MEMORY',pinned:true,sources:['upgrade-test']}));
      await ctx.journal.append({id:label+'-upgrade-journal',kind:'chat',role:'user',text:label+'_UPGRADE_JOURNAL',time:Date.now()});
      fs.mkdirSync(dataFile('workshop'),{recursive:true});fs.writeFileSync(dataFile('workshop/upgrade-preserve.txt'),label+'_WORKSHOP_FILE');
      if(!generic){
        const {safeStorage}=require('electron');check('test credential can be encrypted',safeStorage.isEncryptionAvailable());
        fs.writeFileSync(path.join(ctx.globalDir,'credential.bin'),safeStorage.encryptString('ISOLATED_UPGRADE_TEST_KEY'));
        const fixture=process.argv.find(a=>a.startsWith('--character-import-root=')).slice(24);
        const preview=ctx.characterLibrary.preview(fixture);ctx.characterLibrary.install(preview.token);
        ctx.characterLibrary.select('test.upgrade-role','1.0.0');
        check('external role is installed and selected before upgrade',ctx.characterLibrary.registry.activeId==='test.upgrade-role');
      }
    }else{
      check('history survives program overwrite',ctx.state.history.some(row=>row.content===label+'_UPGRADE_HISTORY'));
      check('character notes survive program overwrite',ctx.state.character.notes===label+'_UPGRADE_NOTES');
      check('pinned memory survives program overwrite',ctx.companion.store.data.memories.some(m=>m.text===label+'_UPGRADE_MEMORY'&&m.pinned));
      check('shared desktop preferences survive',ctx.state.settings.voiceVolume===37&&ctx.state.settings.lockSize===true);
      check('shared model configuration survives',ctx.state.ai.model==='overwrite-upgrade-model');
      check('personal workshop file survives',fs.readFileSync(dataFile('workshop/upgrade-preserve.txt'),'utf8')===label+'_WORKSHOP_FILE');
      const journalFiles=files(ctx.journal.root).filter(file=>file.endsWith('.jsonl'));
      check('journal survives',journalFiles.some(file=>fs.readFileSync(path.join(ctx.journal.root,file),'utf8').includes(label+'_UPGRADE_JOURNAL')));
      check('encrypted credential remains usable',require('electron').safeStorage.decryptString(fs.readFileSync(path.join(ctx.globalDir,'credential.bin')))==='ISOLATED_UPGRADE_TEST_KEY');
      check('core update preserves the builtin role package',ctx.characterLibrary.builtin.manifest.packageVersion==='1.0.0');
      check('character data remains isolated',!ctx.state.history.some(row=>row.content===(generic?'BUNJI':'GENERIC')+'_UPGRADE_HISTORY'));
      check('no new renderer errors',ctx.errors.length===0);
      const fixture=process.argv.find(a=>a.startsWith('--character-import-root=')).slice(24);
      const install=version=>{const preview=ctx.characterLibrary.preview(fixture+'-'+version);ctx.characterLibrary.install(preview.token);ctx.characterLibrary.select('test.upgrade-role',version);};
      if(step==='check-generic'){
        check('core update preserves the installed role version',ctx.characterPack.manifest.packageVersion==='1.0.0');
        check('old unmodified persona is recognized',ctx.state.ai.persona===ctx.characterPack.read('persona').defaultPersona&&ctx.state.personaSource.characterId==='test.upgrade-role');
        install('1.1.0');
      }else if(step==='check-pack-default'){
        check('separate role update loads optimized default persona',ctx.characterPack.manifest.packageVersion==='1.1.0'&&ctx.state.ai.persona==='OPTIMIZED_PACK_PERSONA_1.1.0');
        check('separate role update loads optimized profile and role instruction',ctx.characterPack.read('profile').identity.summary==='OPTIMIZED_PROFILE_1.1.0'&&ctx.characterPack.read('persona').roleInstruction==='OPTIMIZED_ROLE_RULE_1.1.0');
        ctx.state.ai.persona='USER_CUSTOM_PERSONA';install('1.2.0');
      }else if(step==='check-pack-custom'){
        check('later role update preserves custom persona',ctx.characterPack.manifest.packageVersion==='1.2.0'&&ctx.state.ai.persona==='USER_CUSTOM_PERSONA');
        check('later role update still loads new base instructions',ctx.characterPack.read('persona').roleInstruction==='OPTIMIZED_ROLE_RULE_1.2.0');
        check('previous role versions remain available',ctx.characterLibrary.registry.packages['test.upgrade-role'].versions.join(',')==='1.0.0,1.1.0,1.2.0');
        ctx.characterLibrary.select('example-work.bunji','bundled');
      }
    }
    ctx.persist();await ctx.journal.flush();check('profile saves successfully',!ctx.saveError());
    write(path.join(ctx.QA,step+'.json'),{ok:true,step,checks,rendererErrors:ctx.errors});ctx.finish(0);
  }catch(error){write(path.join(ctx.QA,step+'.json'),{ok:false,step,checks,error:error.stack,rendererErrors:ctx.errors});ctx.finish(1);}
};
if(require.main===module){
  const source=path.resolve(__dirname,'..'),out=path.join(source,'qa','overwrite-upgrade','run-'+Date.now());
  const runtime=path.join(out,'program'),qa=path.join(out,'profile-check'),fixture=path.join(out,'external-role');
  const previous=path.join(source,'dist/character-library-phase2/ExampleCharacterPet-win32-x64');
  const current=path.join(source,'dist/engine-update/ExampleCharacterPet-win32-x64'),reports=[];
  fs.mkdirSync(qa,{recursive:true});
  function run(step){
    const result=require('node:child_process').spawnSync(path.join(runtime,'ExampleCharacterPet.exe'),['--smoke-test','--character-library-smoke-test','--qa-dir='+qa,'--upgrade-step='+step,'--character-import-root='+fixture],{cwd:runtime,windowsHide:true,encoding:'utf8',timeout:45000});
    fs.writeFileSync(path.join(out,step+'.log'),(result.stdout||'')+(result.stderr||'')+(result.error?String(result.error):''));
    const file=path.join(qa,step+'.json'),report=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{ok:false,step,error:'Missing report'};reports.push(report);
    assert.ok(result.status===0&&report.ok,'Upgrade step failed: '+step+'; '+(report.error||result.error||result.status));
  }
  try{
    require('./create-character-pack.cts').createStaticPack({root:fixture,image:path.join(source,'assets/icon.png'),characterId:'test.upgrade-role',name:'升级测试角色'});
    for(const version of ['1.1.0','1.2.0']){
      const folder=fixture+'-'+version;copy(fixture,folder);
      const manifest=JSON.parse(fs.readFileSync(path.join(folder,'character-pack.json'),'utf8'));manifest.packageVersion=version;write(path.join(folder,'character-pack.json'),manifest);
      const personaFile=path.join(folder,'persona.json'),persona=JSON.parse(fs.readFileSync(personaFile,'utf8'));
      persona.defaultPersona='OPTIMIZED_PACK_PERSONA_'+version;persona.roleInstruction='OPTIMIZED_ROLE_RULE_'+version;write(personaFile,persona);
      const profileFile=path.join(folder,'profile.json'),profile=JSON.parse(fs.readFileSync(profileFile,'utf8'));profile.identity.summary='OPTIMIZED_PROFILE_'+version;write(profileFile,profile);
    }
    copy(previous,runtime);
    const hook=path.join(runtime,'resources/app/tools/character-library-smoke.cjs');fs.mkdirSync(path.dirname(hook),{recursive:true});fs.copyFileSync(__filename,hook);
    run('seed-bunji');run('seed-generic');
    const profile=path.join(qa,'smoke-data'),before=new Map(files(profile).map(file=>[file,hash(path.join(profile,file))]));
    const assets=path.join(runtime,'resources/app/assets'),bundled=new Map(files(assets).filter(file=>!file.startsWith('ui'+path.sep)&&!['icon.ico','icon.png','release.json'].includes(file)).map(file=>[file,hash(path.join(assets,file))]));
    // Replace the actual old program in place, leaving the external profile untouched.
    copy(current,runtime);
    assert.ok([...before].every(([file,digest])=>hash(path.join(profile,file))===digest),'Overwrite changed profile bytes');
    assert.ok([...bundled].every(([file,digest])=>hash(path.join(assets,file))===digest),'Core update changed bundled role resources');
    const packages=path.join(profile,'character-library/packages'),installed=new Map(files(packages).map(file=>[file,hash(path.join(packages,file))]));
    run('check-generic');run('check-pack-default');run('check-pack-custom');run('check-bunji');
    assert.ok([...installed].every(([file,digest])=>hash(path.join(packages,file))===digest),'Installed packages changed on startup');
    const summary={ok:true,out,previous,current,profileFilesPreservedDuringOverwrite:before.size,bundledFilesPreserved:bundled.size,installedFilesPreserved:installed.size,checks:reports.reduce((sum,r)=>sum+r.checks.length,0)+3,reports};
    write(path.join(out,'summary.json'),summary);write(path.join(source,'qa/overwrite-upgrade/latest.json'),{summary:path.join(out,'summary.json')});console.log(JSON.stringify(summary,null,2));
  }catch(error){write(path.join(out,'summary.json'),{ok:false,out,reports,error:error.stack});console.error(error.stack);process.exitCode=1;}
}

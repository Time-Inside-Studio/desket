// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs=require('node:fs'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {createStaticPack}=require('./create-character-pack.cts');
const source=path.resolve(__dirname,'..'),out=path.join(source,'qa','character-phase2-integration','run-'+Date.now());fs.mkdirSync(out,{recursive:true});
const fixture=path.join(out,'fixture-character');createStaticPack({root:fixture,image:path.join(source,'assets/icon.png'),characterId:'test.companion',name:'测试伙伴'});
const extension=path.join(out,'fixture-extension');fs.mkdirSync(extension);fs.copyFileSync(path.join(source,'assets/icon.png'),path.join(extension,'coat.png'));
const write=(file,value)=>fs.writeFileSync(path.join(extension,file),JSON.stringify(value,null,2));
write('character-pack.json',{formatVersion:2,packageType:'extension',packageId:'test.coat',targetCharacterId:'test.companion',packageVersion:'1.0.0',compatibleMajor:1,name:'测试外套',entrypoints:{appearance:'appearance.json',appearanceRules:'rules.json'}});
write('appearance.json',{composition:{assets:{coat:{file:'coat.png',label:'测试外套',x:0,y:0,width:512,height:512,order:10,restricted:false}},poses:{standing:{bodies:{coat:{default:'coat'}}}}}});write('rules.json',{outfitNames:{coat:'测试外套'}});
const reports=[];
for(const step of ['import','generic','extension','resume','return']){
  const args=[source,'--smoke-test','--character-library-smoke-test','--qa-dir='+out,'--character-step='+step,'--character-import-root='+(step==='import'?fixture:extension)];
  const result=spawnSync(require('electron'),args,{cwd:source,encoding:'utf8',windowsHide:true,timeout:60000});
  fs.writeFileSync(path.join(out,step+'.log'),(result.stdout||'')+(result.stderr||''));
  const file=path.join(out,'character-'+step+'.json');const report=fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):{ok:false,step,error:String(result.error||result.stderr||'No report')};reports.push(report);
  if(result.status!==0||!report.ok){console.error(JSON.stringify({out,reports},null,2));process.exitCode=1;break;}
}
const summary={ok:reports.length===5&&reports.every(r=>r.ok),out,checks:reports.reduce((n,r)=>n+(r.checks?.length||0),0),reports};fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(summary,null,2));console.log(JSON.stringify(summary,null,2));

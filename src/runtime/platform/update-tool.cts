// Deliberately runs before the ordinary host, plugins or role repositories load.
// This tool may verify/stage trusted offline packages; it cannot activate them.
const path=require('node:path');
const C=require('./update-contract.cjs'),F=require('./update-files.cjs'),fs=F.fs;
async function run({app,args=process.argv,root=path.resolve(__dirname,'../../..')}){
  const option=args.filter(a=>a.startsWith('--offline-update-tool=')),profiles=args.filter(a=>a.startsWith('--profile-root='));
  C.need(option.length===1&&profiles.length===1,'update-tool-arguments');
  const isolated=F.absolute(profiles[0].slice(15));F.safe(isolated,{missing:true,directory:true});
  const file=F.safe(F.absolute(option[0].slice('--offline-update-tool='.length)));C.need(fs.statSync(file).size<=C.LIMITS.metadata,'update-metadata-size');
  const input=C.strictJSON(fs.readFileSync(file));C.exact(input,['format','schemaVersion','operation','archive','installRoot','profileRoot','source','report']);
  C.need(input.format==='pet-platform-update-request'&&input.schemaVersion===1&&['verify','stage'].includes(input.operation),'update-tool-operation');
  for(const key of ['archive','installRoot','profileRoot','report']){F.absolute(input[key]);C.need(!F.overlap(isolated,input[key]),'update-root-overlap');}
  // Electron's own temporary/cache/log paths also remain in the explicit root,
  // separate from every installation and profile touched by the request.
  require('../development-paths.cjs').configure(app,root,args);app.setPath('userData',isolated);
  const report=F.absolute(input.report);F.safe(report,{missing:true});F.safe(path.dirname(report),{directory:true});
  C.need(!F.overlap(report,input.archive)&&!F.overlap(report,input.installRoot)&&!F.overlap(report,input.profileRoot),'update-root-overlap');
  let result,code=0;
  try{
    if(input.operation==='verify'){
      const verified=await require('./update-verifier.cjs').verifyArchive(input.archive,{source:input.source});
      result={ok:true,targetBuildId:verified.engine.targetBuildId,targetVersion:verified.engine.targetVersion,files:verified.index.length,bytes:verified.bytes,activationAllowed:false};
    }else result=await require('./update-staging.cjs').stageUpdate(input);
  }catch(error){code=1;result={ok:false,reasonCode:/^update-[a-z-]+$/.test(error.code||'')?error.code:'update-io',activationAllowed:false};}
  F.writeNew(report,Buffer.from(JSON.stringify({format:'pet-platform-update-tool-result',schemaVersion:1,operation:input.operation,...result},null,2)+'\n'));
  app.exit(code);
}
module.exports={run};

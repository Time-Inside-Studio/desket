// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Offline author/import commands; the explicit test command runs package code
// only inside the restricted worker with disposable data and no network.
const path=require('node:path'),Project=require('../dist/runtime/platform/package-project.cjs'),Archive=require('../dist/runtime/platform/package-archive.cjs'),Delivery=require('../dist/runtime/platform/package-delivery.cjs'),C=require('../dist/runtime/platform/package-contract.cjs');
async function run(args){
 const [command,...rest]=args,options={};
 for(const arg of rest){const match=/^--([a-z-]+)=(.+)$/.exec(arg);C.need(match&&!Object.hasOwn(options,match[1]),'pkg-cli-arguments');options[match[1]]=match[2];}
 const allowed={check:['project'],plan:['project'],pack:['project','output','key','key-id'],test:['project','permissions','targets','storage-targets','dependencies','command','task','interaction','participants','args'],verify:['archive','publisher','source'],deliver:['archive','directory','publisher','source'],scan:['directory','publisher','source'],'engine-pack':['source','target','output','key','key-id','entrypoint']}[command];
 C.need(allowed&&Object.keys(options).every(k=>allowed.includes(k)),'pkg-cli-arguments');
 if(command==='check'||command==='plan')return Project.check(Project.project(options.project));
 if(command==='pack')return Project.pack(Project.project(options.project),{output:options.output,keyFile:options.key,keyId:options['key-id']});
 if(command==='test'){C.need(options.project,'pkg-cli-arguments');return require('../dist/runtime/platform/package-sdk-test.cjs').run({projectFile:options.project,permissions:options.permissions?options.permissions.split(','):[],targets:options.targets?options.targets.split(','):[],storageTargets:options['storage-targets']?options['storage-targets'].split(','):[],dependencies:options.dependencies?C.parse(Buffer.from(options.dependencies)):[],command:options.command,task:options.task,interaction:options.interaction,participants:options.participants?C.parse(Buffer.from(options.participants)):undefined,args:options.args?C.parse(Buffer.from(options.args)): {}});}
 if(command==='engine-pack')return require('../dist/runtime/platform/package-engine-author.cjs').create({sourceRoot:options.source,targetRoot:options.target,outputRoot:options.output,privateKey:options.key,keyId:options['key-id'],entrypoint:options.entrypoint});
 const trustedKeys=new Map();if(options.publisher){const key=Project.publicKey(options.publisher);trustedKeys.set(key.keyId,key);}
 const verify={trustedKeys,...(options.source?{source:C.parse(require('../dist/runtime/platform/package-files.cjs').read(options.source))}:{})};
 if(command==='scan')return Delivery.scan(options.directory,verify);
 if(command==='deliver')return Delivery.deliver({archive:options.archive,directory:options.directory,...verify});
 const r=await Archive.verify(path.resolve(options.archive),verify);return {manifest:r.manifest,contentHash:r.contentHash,archiveHash:r.archiveHash,trust:r.trust,files:r.files,bytes:r.bytes};
}
module.exports={run};if(require.main===module)run(process.argv.slice(2)).then(r=>console.log(JSON.stringify(r,null,2))).catch(error=>{console.error(/^pkg-[a-z-]+$/.test(error.code||'')?error.code:'Package command failed; source and key files were preserved.');process.exitCode=1;});

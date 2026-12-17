// @ts-nocheck — Existing JavaScript contracts need explicit types.
// Source deliveries include development tests, unlike runnable application packages.
// Reviewed test inputs are pinned byte-for-byte; changes fail closed.
const fs=require('node:fs'),crypto=require('node:crypto');
const privacy=require('./package-privacy.cts');
const fixtures={
  'internal/diagnostics/export_test.go':{sha256:'49a2740093a9d389779cdaa8842253efb32550cb5e0ff4ed3d05639e7b00e582',rules:['url-credential','credential-literal']},
  'internal/diagnostics/logger_test.go':{sha256:'2bff6573fb97b8f7c70b89b89a1523f1da8a78f095387d8ba0c8ad2ceb800cf5',rules:['credential-literal']},
  'internal/pet/protocol_test.go':{sha256:'0f76da5cd04c121d21bf12f421e00261027802b211c5f1b0456c72180e6a6b93',rules:['credential-literal']},
  'internal/pet/receipt_test.go':{sha256:'e0eff3847e2d4536f9b93f02214f7cc9a54db820c656fa679bdde03463647588',rules:['credential-literal']},
  'internal/pet/transactions_test.go':{sha256:'410c98538f545d79e3896f0bf1b4dae379fd3631c3bb0f97f2a4ec48908ba30b',rules:['credential-literal']},
  'sidecar/native-pet.test.ts':{sha256:'b010c37267f761040419786566d0e5be2e14430e4cbb019d78e0a3cc52bc0bc1',rules:['credential-literal']},
  'sidecar/rpc.test.ts':{sha256:'32e276ca0684d085d3ad1bc72ee94478d470251e154943e5d5673192750c6243',rules:['credential-literal']},
  'test/ai-diagnostics.test.cts':{sha256:'5b228cf73139f60ca504f8758769183ae7585cc6975e5dba092b98511653b63f',rules:['credential-literal']},
  'test/ai.test.cts':{sha256:'a9d06b7b903ea230c4c1956fdb4d5147623f8ad6b8e33a12c71df8a5ed03ccbd',rules:['url-credential']},
  'test/character-backup-contract.test.ts':{sha256:'46e992d024b9d6f11aa0cbde33b7051e85ab2e9a74bfbc188e3b0fe4e424c845',rules:['credential-literal']},
  'test/companion-api.test.cts':{sha256:'e5fc7da457628b148d13f9f6084abef1ab9ef927b4f56d61a7f4a7865fe2a0af',rules:['credential-literal']},
  'test/companion.test.cts':{sha256:'e24bc15886bfaaa7a5109d1edb6d6aff58a2b63973e3699ca54f441c69f4b119',rules:['url-credential','credential-literal']},
  'test/image-api.test.cts':{sha256:'fe7f7ec45b9a02cc2f005cd22b19ef7f0d345c30a2387091b4d558872162dc94',rules:['url-credential','credential-literal']},
  'test/messages.test.cts':{sha256:'3726f604a9a9917fabfa83874fd071f4c7d0bf86a259f4930945bf9fc61e938b',rules:['credential-literal']},
  'test/model-log.test.cts':{sha256:'0311aee96372d96646732324bb9b1cbfbc625077a2775f818ef6fea42adfa2b5',rules:['url-credential','credential-literal']},
  'test/model-transport.test.cts':{sha256:'7f0482970e0410891e61506b8f3a0721bfe827d4f6441fbf024475cfff838cdc',rules:['url-credential']},
  'test/mood-plan.test.cts':{sha256:'2c195d8eb13acf0b51bc646f1c74b23513a56ab72f21d02f70e1fdc0be2ff358',rules:['credential-literal']},
  'test/package-privacy.test.cts':{
    sha256:'bcc085b29c3efe8584be1880c7f70552111d8f28205496005297afbdab03e58f',
    rules:['private-extended-memory','personal-path','private-key','url-credential','credential-literal'],
  },
  'test/platform/a06-context-closure.test.cts':{sha256:'29cf18824968547340fb8d75b30d3c98478d7e68edfff1eabfedd95b337ab082',rules:['credential-literal']},
  'test/platform/character-backup-controller.test.cts':{sha256:'9605fa59fc72ed47e089bbb1c2edbf9afe80ad588b2e4f023aa38688779f9154',rules:['credential-literal']},
  'test/platform/external-connections.test.cts':{sha256:'582db75f59f9157298e166fded6dab0f0fc6da56ac5af63e17378aef0ae20e30',rules:['credential-literal']},
  'test/platform/external-plugin-contract.test.cts':{sha256:'91cab467bb2cb68276418788f4937d1c67abae1e50c7e606bbd2151bcfc516c6',rules:['url-credential']},
  'test/platform/external-plugin-rpc.test.cts':{sha256:'6529648406b2fdff0f160626851ce852eb77894f9a2e598c9e66f29659728e67',rules:['credential-literal']},
  'test/platform/package-preview-contract.test.cts':{sha256:'98544eeba1065c786dfc576c74fafa67c149fce7ff2d887ec7a39744ade32caf',rules:['credential-literal']},
  'test/platform/package-service.test.cts':{sha256:'75f50aae1de4c37c7e5ec532e2ca827c88a4d7348da951c41d13b458a7a78c10',rules:['credential-literal']},
  'test/platform/shell-startup.test.cts':{sha256:'286936a22b8224dbe46f12283c25095606210000bf968fb33f70ae202597e1e6',rules:['credential-literal']},
  'test/platform/system-logger.test.cts':{sha256:'58f66af06aa79c5450e582919dca87c84403b65708fcf6b5bfadcadcbcf0ecc8',rules:['credential-literal']},
  'test/preload-bridge.test.cts':{sha256:'e87d3b5945d44936098b2f8d2456034e8d98b13971bdf755e407d5c5d398ac7b',rules:['personal-path','url-credential']},
  'test/qq-media.test.cts':{sha256:'382b16a31a0cc4a725acbf2964d07127464d7c312ea04b803ed13834a90b40c9',rules:['url-credential']},
  'test/qq.test.cts':{sha256:'d809d64c916a784746316c12d3c499813dcbbf7a52377f34b8aa1668ebefdf59',rules:['credential-literal']},
  'test/state.test.cts':{sha256:'b6aa8569e5c04ebbdf4440e9059da5f5ee177b99822931428a008e95454cfa5b',rules:['credential-literal']},
  'test/worldbook.test.cts':{sha256:'c9b2bcc3fe39c4475a9913a57d346f71b8e685f0db4501a5d47a788adb4156b8',rules:['credential-literal']},
  'tools/verify_log_panel.cts':{sha256:'790d337218e3fb32dc062dfb1ddcafe04be6885cfd53e7cb5e94d31907e12aa9',rules:['credential-literal']},
  'tools/verify-mygo-runtime.ts':{sha256:'95d4a65d67cbb6808cdf4fa693564531124173c34b45d2bf98ac5242a4aef831',rules:['credential-literal']},
};
const legacyRuntimeFiles=new Set(Object.keys(require('./runtime-sources.json')).map(file=>'src/'+file.slice('dist/runtime/'.length)));
const roots=new Set(['src','tools','test','cmd','internal','sidecar']);
const files=new Set(['package.json','bun.lock','go.mod','go.sum','rsbuild.config.ts','tsconfig.json','tsconfig.sidecar.json','tsconfig.shared.json','tsconfig.runtime.json','.oxlintrc.json','.prettierrc.json','.prettierignore','README.md','.gitignore','SOURCE-MANIFEST.json','开发启动.cmd']);
const publicSourcePaths=new Set([
  'src/renderer/shared/locales/backup',
  ...['index','en','zh-CN','zh-HK','zh-TW'].map(name=>'src/renderer/shared/locales/backup/'+name+'.ts'),
  'test/platform/multi-chat.test.cts',
]);
function included(file){
  if(legacyRuntimeFiles.has(file))return false;
  if(files.has(file))return true;
  if(publicSourcePaths.has(file))return true;
  if(file==='docs'||file.startsWith('docs/'))return privacy.included(file);
  if(file==='assets'||file.startsWith('assets/'))return privacy.included(file,{roleFree:true});
  if(!roots.has(file.split('/')[0]))return false;
  if(file.split('/').some(p=>['node_modules','art-runtime','__pycache__'].includes(p)))return false;
  if(/^src\/scenario-art(?:\/|$)/.test(file)||/^tools\/(?:review_full_art_batch\.py|collection-art-source\.cts|create-ui-theme-pack\.cts|migrate-daily-profile\.cts|migrate-dev-role-data\.cts)$/.test(file))return false;
  return !privacy.isPrivate(file)||Object.hasOwn(fixtures,file);
}
function assertClean(file,bytes){
  if(!included(file))throw Error('Non-public source path: '+file);
  const problems=privacy.findings(file,bytes).filter(rule=>rule!=='private-file'||!publicSourcePaths.has(file)),review=fixtures[file];
  if(review){
    const hash=crypto.createHash('sha256').update(bytes).digest('hex');
    if(hash!==review.sha256)throw Error('Reviewed test fixture changed: '+file);
    if(problems.some(rule=>!review.rules.includes(rule)))throw Error('Unexpected privacy finding in fixture: '+file);
  }else if(problems.length)throw Error('Source privacy check failed: '+file+' ['+problems.join(', ')+']');
}
function inventory(root){
  const rows=[];
  function walk(dir=''){
    for(const entry of fs.readdirSync(require('node:path').join(root,dir),{withFileTypes:true})){
      const file=dir?dir+'/'+entry.name:entry.name;
      if(!included(file))continue;
      if(entry.isSymbolicLink())throw Error('Symbolic link in source delivery: '+file);
      if(entry.isDirectory())walk(file);else if(entry.isFile())rows.push(file);else throw Error('Unsupported source entry: '+file);
    }
  }
  walk();return rows.sort();
}
module.exports={included,assertClean,inventory,reviewedFixture:file=>Object.hasOwn(fixtures,file)};

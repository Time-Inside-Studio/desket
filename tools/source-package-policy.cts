// Source deliveries include development tests, unlike runnable application packages.
// Reviewed test inputs are pinned byte-for-byte; changes fail closed.
const fs=require('node:fs'),crypto=require('node:crypto');
const privacy=require('./package-privacy.cts');
const fixtures={
  'internal/diagnostics/export_test.go':{sha256:'49a2740093a9d389779cdaa8842253efb32550cb5e0ff4ed3d05639e7b00e582',rules:['url-credential','credential-literal']},
  'internal/diagnostics/logger_test.go':{sha256:'be570f45a3418bd2e06d8c1b6fb4fcf05f707e8bc33195966b56e440bd56b07e',previousSha256:'2bff6573fb97b8f7c70b89b89a1523f1da8a78f095387d8ba0c8ad2ceb800cf5',rules:['credential-literal']},
  'internal/pet/protocol_test.go':{sha256:'0f76da5cd04c121d21bf12f421e00261027802b211c5f1b0456c72180e6a6b93',rules:['credential-literal']},
  'internal/pet/receipt_test.go':{sha256:'e0eff3847e2d4536f9b93f02214f7cc9a54db820c656fa679bdde03463647588',rules:['credential-literal']},
  'internal/pet/transactions_test.go':{sha256:'2e4ece7e9b17f18991b411f6ab51b0837004e8ac1263ac46067c57dff343707a',previousSha256:'410c98538f545d79e3896f0bf1b4dae379fd3631c3bb0f97f2a4ec48908ba30b',rules:['credential-literal']},
  'sidecar/native-pet.test.ts':{sha256:'591076a1428f1537b821cec18ee061a9b4852eb5165d4ec36f62e7716a6f6c1e',previousSha256:'b010c37267f761040419786566d0e5be2e14430e4cbb019d78e0a3cc52bc0bc1',rules:['credential-literal']},
  'sidecar/rpc.test.ts':{sha256:'32e276ca0684d085d3ad1bc72ee94478d470251e154943e5d5673192750c6243',rules:['credential-literal']},
  'test/ai-diagnostics.test.cts':{sha256:'cad62730b1e2b5e8259ae57b087e1e1f4e42f88ad13a038550457e8b56f3af16',rules:['credential-literal']},
  'test/ai.test.cts':{sha256:'a9d06b7b903ea230c4c1956fdb4d5147623f8ad6b8e33a12c71df8a5ed03ccbd',rules:['url-credential']},
  'test/character-backup-contract.test.ts':{sha256:'afb9ef4f2fe5ee3928064b9693d86267025f0d0b9d2bae4f9fa892802194d104',previousSha256:'46e992d024b9d6f11aa0cbde33b7051e85ab2e9a74bfbc188e3b0fe4e424c845',rules:['credential-literal']},
  'test/companion-api.test.cts':{sha256:'bbcf1fa296fa77bb642eb9d7367a31e0f7d109d29b8a6f8fad286a57502a59da',previousSha256:'e5fc7da457628b148d13f9f6084abef1ab9ef927b4f56d61a7f4a7865fe2a0af',rules:['credential-literal']},
  'test/companion.test.cts':{sha256:'e5f2c6ba7fd9f1d040170e5b9d52fc21edf54343093c13f9616c6df463148e42',rules:['url-credential','credential-literal']},
  'test/image-api.test.cts':{sha256:'d759db5a3930b470f2ee603e37302ec4c46c2c4c03796203dc04abc075c0618b',rules:['url-credential','credential-literal']},
  'test/messages.test.cts':{sha256:'7e52f79c939d7244aeef0ed988d806bfba2ace9c4cf5e218a288d5c81293698c',rules:['credential-literal']},
  'test/model-log.test.cts':{sha256:'7ddc60d8366bc42a513ec5a52f8306affa1a4585085490c4e0b4e859d54e28ec',previousSha256:'af920a9f5b8fab6ec09710375b877c765d1efc41e6593fcc2cbe04ff62395895',rules:['url-credential','credential-literal']},
  'test/model-transport.test.cts':{sha256:'da1bbcdf55cfb8625dddf414057126e50b68dbc7b72542051d7ac6977fdece49',previousSha256:'7f0482970e0410891e61506b8f3a0721bfe827d4f6441fbf024475cfff838cdc',rules:['url-credential','credential-literal']},
  'test/mood-plan.test.cts':{sha256:'2c195d8eb13acf0b51bc646f1c74b23513a56ab72f21d02f70e1fdc0be2ff358',rules:['credential-literal']},
  'test/package-privacy.test.cts':{
    sha256:'ae3816ee134d1165c9c91a8b2fd70e4d42867e44b7a6399060f2b85b69f224f8',
    previousSha256:'2cc7cd2ba3496ce77fc2935d61a04a296600d642dd4cdfd71eeeebb5fa6e1b11',
    rules:['private-extended-memory','personal-path','private-key','url-credential','credential-literal'],
  },
  'test/platform/a06-context-closure.test.cts':{sha256:'322808b638f8da08e1118cf471fb76240fb1d40226f243de078808f3bc4dd658',rules:['credential-literal']},
  'test/platform/character-backup-controller.test.cts':{sha256:'9605fa59fc72ed47e089bbb1c2edbf9afe80ad588b2e4f023aa38688779f9154',rules:['credential-literal']},
  'test/platform/external-connections.test.cts':{sha256:'582db75f59f9157298e166fded6dab0f0fc6da56ac5af63e17378aef0ae20e30',rules:['credential-literal']},
  'test/platform/external-plugin-contract.test.cts':{sha256:'b90063a1a86b6605e5538fc138439a1a7942e3ad93b95db0fc3d4936c8437541',previousSha256:'e9395a2d52e6bd43b822f7a2483ab1fe7215a04c6e3725acf19a2d7f05c9e772',rules:['url-credential']},
  'test/platform/external-plugin-rpc.test.cts':{sha256:'6529648406b2fdff0f160626851ce852eb77894f9a2e598c9e66f29659728e67',rules:['credential-literal']},
  'test/platform/package-preview-contract.test.cts':{sha256:'acf98505a85b6c0592ad306a1c08b1b0094f5bde1901a47c713f1a2da772e0f3',previousSha256:'98544eeba1065c786dfc576c74fafa67c149fce7ff2d887ec7a39744ade32caf',rules:['credential-literal']},
  'test/platform/package-service.test.cts':{sha256:'cfe512023c2b9ab3dca16a1a7fb1c135f440d364717539ca6b114bf07fe96a7f',rules:['credential-literal']},
  'test/platform/shell-startup.test.cts':{sha256:'a785861d4b96920a33013f0144d40b23c593b60f6327821bf0efcb6b8e4cf724',previousSha256:'fedd6fa9832eea690f741d3ae959f67e555aede41aa41a6e1f8c21fad7bc8346',rules:['credential-literal']},
  'test/platform/system-logger.test.cts':{sha256:'bd97538280936792db57675c98b29ce1b979f5b80f5414d4b67d12f8b9018179',rules:['credential-literal']},
  'test/preload-bridge.test.cts':{sha256:'97cbdd297449cdc95bb1ce1e3b462f5a747e11cbd834ff3f1876c2de35e309f7',previousSha256:'e87d3b5945d44936098b2f8d2456034e8d98b13971bdf755e407d5c5d398ac7b',rules:['personal-path','url-credential']},
  'test/qq-media.test.cts':{sha256:'55af27ef992ead4aaf0a794056ad3a12050f19ea3d40f601aaa5d12c752598ec',rules:['url-credential']},
  'test/qq.test.cts':{sha256:'bc011488aa7425b831362707cb717c402bb84b6a9589cb00812f4e96f0b45cea',previousSha256:'d809d64c916a784746316c12d3c499813dcbbf7a52377f34b8aa1668ebefdf59',rules:['credential-literal']},
  'test/state.test.cts':{sha256:'e39a43d4b74f1a1fc997e9ba8630c0cf741e5590a67b89d6bbd86ddf2f4d05bb',rules:['credential-literal']},
  'test/worldbook.test.cts':{sha256:'121c15f3b4085bdf2d4a55d6511fed9f9e649f6c9c0a4d33df4ce81f027c9ee3',previousSha256:'c645b7b9e748514f770203552e1c2ba304f05e7011d8b28e748ba8d056ba6903',rules:['credential-literal']},
  'tools/verify_log_panel.cts':{sha256:'9cf2d471c0d5d248303ce18ad1a4df82b7c53b65243a340d4d783ed0d4827f20',previousSha256:'2408957260ac3ecf28685a526fc8d604115932b2e0100de580d833274e3d6f2f',rules:['credential-literal']},
  'tools/verify-mygo-runtime.ts':{sha256:'8ac55c587194b3c7ee180adc606982a4f9f830c24f2f624058bf3d2e3c16a472',previousSha256:'6f92d4888ad6e4084ed56b8df2f36ae9922a57be6032b17bf828b13de189e184',rules:['credential-literal']},
  'test/bot-gateway.test.cts':{sha256:'37db46c463f95210d4a9f7c08442241621e8e02ed6987da6e922513c1ccb7af3',rules:['personal-path','credential-literal']},
  'test/model-http.test.cts':{sha256:'667326e4aff0bbfca71235e6780131fa5a7c7f232570c28502e5f01858c8c070',rules:['credential-literal']},
  'test/platform/pocket-data.test.cts':{sha256:'a36fc5579b84871ff261cf6b6b77f28539cfefa3c0c51fc5ffea1d840f345fb1',rules:['url-credential']},
  'test/platform/pocket-sync.test.cts':{sha256:'83b697f5251586f361ae95cef4159979637bd2f85647f21d53ee6fd579e02912',rules:['credential-literal']},
  'test/system-proxy.test.cts':{sha256:'64f8eeacc407432cbf16bb7a2f90ff1510094ec8034f4233e10d6e34b34b0ccb',rules:['url-credential']},
  'test/windows-sign.test.ts':{sha256:'8aa53788849009532ede5bf6279cd6d3b313b859fc2eb09f529632df8fb4079f',rules:['credential-literal']},
  // Installer fallback uses the Windows public profile path.
  'tools/setup/src/system.rs':{sha256:'681de46b75704b586c57982514e35b305004ab1f2135a56ad7538e60532c6f6b',rules:['personal-path']},
  'tools/setup/src/tests.rs':{sha256:'8733a7dab87ecf329378b5d8f0e82b0cf9502368a768c9c492e9894259e80279',rules:['personal-path']},
};
const legacyRuntimeFiles=new Set(Object.keys(require('./runtime-sources.json')).map(file=>'src/'+file.slice('dist/runtime/'.length)));
const roots=new Set(['src','tools','test','cmd','internal','sidecar']);
const files=new Set(['package.json','bun.lock','go.mod','go.sum','rsbuild.config.ts','tsconfig.json','tsconfig.sidecar.json','tsconfig.shared.json','tsconfig.runtime.json','.oxlintrc.json','.prettierrc.json','.prettierignore','README.md','README.en.md','LICENSE','AGENTS.md','.gitignore','SOURCE-MANIFEST.json','开发启动.cmd']);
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
    if(hash!==review.sha256 && hash!==review.previousSha256)throw Error('Reviewed test fixture changed: '+file);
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

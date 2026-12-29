const fs=require('node:fs'),path=require('node:path');
const Product=require('./product.cjs'),ROOT=Product.ROOT,pkg=require('../../package.json');
const DEPENDENCIES=[
  ['ai','Vercel AI SDK','模型调用与流式回复','https://github.com/vercel/ai'],
  ['@ai-sdk/openai-compatible','OpenAI Compatible Provider','兼容 OpenAI 协议的模型接口适配','https://github.com/vercel/ai'],
  ['bonjour-service','Bonjour Service','局域网设备发现','https://github.com/onlxltd/bonjour-service'],
  ['qrcode.react','QRCode React','显示设备配对二维码','https://github.com/zpao/qrcode.react'],
  ['selfsigned','Selfsigned','生成设备同步证书','https://github.com/jfromaniello/selfsigned'],
  ['ajv','Ajv','JSON 数据与资源格式校验','https://github.com/ajv-validator/ajv'],
  ['zod','Zod','模型输出与结构化数据校验','https://github.com/colinhacks/zod'],
  ['i18next','i18next','界面多语言翻译','https://github.com/i18next/i18next'],
  ['@tencent-connect/qqbot-nodejs','QQ Bot SDK','QQ 开放平台协议接入','https://github.com/tencent-connect/qqbot-nodejs'],
  ['@tencent-connect/qqbot-connector','QQ Bot Connector','手机 QQ 扫码授权','https://www.npmjs.com/package/@tencent-connect/qqbot-connector'],
  ['ws','ws','机器人 WebSocket 连接','https://github.com/websockets/ws'],
  ['koffi','Koffi','系统原生接口与安全存储调用','https://github.com/Koromix/koffi'],
  ['minisearch','MiniSearch','本地记忆与文本检索','https://github.com/lucaong/minisearch'],
  ['yauzl','yauzl','ZIP 资源包读取与校验','https://github.com/thejoshwolfe/yauzl'],
  ['yazl','yazl','可重复的标准资源包与更新包写入','https://github.com/thejoshwolfe/yazl'],
  ['semver','semver','包版本范围与精确依赖求解','https://github.com/npm/node-semver'],
  ['quickjs-emscripten-core','QuickJS Emscripten Core','外部插件受限 JavaScript 运行桥','https://github.com/justjake/quickjs-emscripten'],
  ['@jitl/quickjs-wasmfile-release-sync','QuickJS WASM Release Sync','外部插件独立进程中的 WebAssembly JavaScript 引擎','https://github.com/justjake/quickjs-emscripten'],
  ['gifuct-js','gifuct-js','GIF 表情包解码、时序抽帧与拼图识别','https://github.com/matt-way/gifuct-js'],
  ['js-binary-schema-parser','js-binary-schema-parser','gifuct-js 使用的 GIF 二进制结构解析组件','https://github.com/matt-way/jsBinarySchemaParser'],
];
function license(folder){
  for(const name of ['LICENSE','LICENSE.txt','LICENSE.md','license','license.txt','license.md']){
    const file=path.join(folder,name);if(fs.existsSync(file))return fs.readFileSync(file,'utf8').trim();
  }
  return '';
}
function frontendBundles(){
  const manifestPath=path.join(ROOT,'dist/renderer/platform/platform-ui-manifest.json');
  const noticesPath=path.join(ROOT,'dist/renderer/platform/platform-ui-NOTICES.txt');
  if(!fs.existsSync(manifestPath))return null;
  const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
  const noticeMap=new Map<string,string>();
  if(fs.existsSync(noticesPath)){
    for(const block of fs.readFileSync(noticesPath,'utf8').split(/\r?\n\r?\n----------------\r?\n\r?\n/)){
      const lineEnd=block.indexOf('\n');
      if(lineEnd<=0)continue;
      const header=block.slice(0,lineEnd).trim();
      const space=header.lastIndexOf(' ');
      if(space<=0)continue;
      noticeMap.set(header.slice(0,space),block.slice(lineEnd+1).trim());
    }
  }
  return Object.fromEntries((manifest.packages||[]).map((item:{name:string;version:string;license?:string})=>[
    item.name,
    {version:item.version,license:item.license||'见许可原文',notice:noticeMap.get(item.name)||''},
  ]));
}
function info({version=pkg.version,versions=process.versions,executable: _executable=process.execPath,platform=process.platform,arch=process.arch}={}){
  const noticesPath=path.join(ROOT,'dist/vendor/notices.json');
  const bundled=fs.existsSync(noticesPath)?JSON.parse(fs.readFileSync(noticesPath,'utf8')):null;
  const frontend=frontendBundles();
  const bunNotice=path.join(ROOT,'dist/vendor/bun-license.md');
  const components=[
    {id:'bun',name:'Bun',version:versions.bun||'未知',purpose:'桌面应用业务进程',license:'MIT 及所含组件各自许可',source:'https://github.com/oven-sh/bun',notice:fs.existsSync(bunNotice)?fs.readFileSync(bunNotice,'utf8').trim():'https://github.com/oven-sh/bun/blob/bun-v'+(versions.bun||'1.4.4')+'/LICENSE.md'},
    {id:'mygo',name:'mygo',version:'0.9.2',purpose:'原生窗口、系统 WebView 与桌面交互',license:'MIT',source:'https://github.com/egoist/mygo',notice:license(path.join(ROOT,'assets/ui/licenses/mygo-0.9.2'))},
    ...DEPENDENCIES.map(([id,name,purpose,source])=>{
      if(bundled?.[id])return {id,name,purpose,source,...bundled[id]};
      if(frontend?.[id])return {id,name,purpose,source,...frontend[id]};
      const folder=path.join(ROOT,'node_modules',id),metadata=JSON.parse(fs.readFileSync(path.join(folder,'package.json'),'utf8'));
      const notice=license(folder)||[id,metadata.license].filter(Boolean).join(' ');
      return {id,name,purpose,source,version:metadata.version,license:metadata.license||'见许可原文',notice};
    }),
  ];
  return {name:Product.DISPLAY_NAME,version,build:Product.BUILD,date:Product.RELEASE_DATE,platform:platform==='win32'?'Windows':platform,arch,edition:'免费同人预览版',maker:'项目作者（b站同名）',
    notes:['QQ GIF 表情包支持本地时序抽帧，最多3帧拼为一张静态图片交给视觉模型；图片不落盘。','图片理解诊断输出上限调整为2048 token，兼容需要思考额度的模型。','特殊鼠标支持 50%～200% 大小调节，悬停与按住手势同步缩放，桌面与情景互动共用。','日志页新增“关于”，集中展示版本信息、作品公告与第三方组件声明。'],components};
}
module.exports={info,DEPENDENCIES};

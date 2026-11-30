const fs=require('node:fs'),path=require('node:path');
const Product=require('./product.cjs'),ROOT=Product.ROOT,pkg=require('../../package.json');
const NapCat=require('./napcat-bundle.cjs');
const DEPENDENCIES=[
  ['ai','Vercel AI SDK','模型调用与流式回复','https://github.com/vercel/ai'],
  ['@ai-sdk/openai-compatible','OpenAI Compatible Provider','兼容 OpenAI 协议的模型接口适配','https://github.com/vercel/ai'],
  ['ajv','Ajv','JSON 数据与资源格式校验','https://github.com/ajv-validator/ajv'],
  ['zod','Zod','模型输出与结构化数据校验','https://github.com/colinhacks/zod'],
  ['koffi','Koffi','Windows 原生窗口与系统接口调用','https://github.com/Koromix/koffi'],
  ['minisearch','MiniSearch','本地记忆与文本检索','https://github.com/lucaong/minisearch'],
  ['yauzl','yauzl','ZIP 资源包读取与校验','https://github.com/thejoshwolfe/yauzl'],
  ['yazl','yazl','可重复的标准资源包与更新包写入','https://github.com/thejoshwolfe/yazl'],
  ['semver','semver','包版本范围与精确依赖求解','https://github.com/npm/node-semver'],
  ['@electron/asar','asar','标准本体构建的 ASAR 内容检查','https://github.com/electron/asar'],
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
function info({version=pkg.version,versions=process.versions,executable=process.execPath,platform=process.platform,arch=process.arch}={}){
  const components=[
    {id:'electron',name:'Electron',version:versions.electron||'未知',purpose:'桌面应用运行环境与窗口管理',license:'MIT',source:'https://github.com/electron/electron',notice:license(path.join(ROOT,'node_modules/electron'))||license(path.dirname(executable))},
    {id:'chromium',name:'Chromium',version:versions.chrome||'未知',purpose:'页面渲染引擎（随 Electron 提供）',license:'BSD 等多种许可',source:'https://www.chromium.org/',notice:'Chromium 及其所含第三方组件保留各自版权与许可。完整声明随运行环境提供，见程序目录中的 LICENSES.chromium.html。'},
    {id:'node',name:'Node.js',version:versions.node||'未知',purpose:'本地文件、网络与后台任务（随 Electron 提供）',license:'MIT 及所含组件各自许可',source:'https://github.com/nodejs/node',notice:'Node.js 及其所含第三方组件保留各自版权与许可。完整许可说明见 Node.js 项目 LICENSE 及随 Electron 提供的第三方声明。'},
    ...DEPENDENCIES.map(([id,name,purpose,source])=>{
      const folder=path.join(ROOT,'node_modules',id),metadata=JSON.parse(fs.readFileSync(path.join(folder,'package.json'),'utf8'));
      return {id,name,version:metadata.version,purpose,source,license:metadata.license||'见许可原文',notice:license(folder)};
    }),
    ...(fs.existsSync(path.join(ROOT,NapCat.LICENSE))?[{id:'napcat',name:'NapCatQQ',version:NapCat.VERSION,purpose:'可选 QQ 陪伴桥接，安装配置后启用',license:'Limited Redistribution License（非商业使用）',source:'https://github.com/NapNeko/NapCatQQ',notice:fs.readFileSync(path.join(ROOT,NapCat.LICENSE),'utf8').trim()}]:[]),
  ];
  return {name:Product.DISPLAY_NAME,version,build:Product.BUILD,date:Product.RELEASE_DATE,platform:platform==='win32'?'Windows':platform,arch,edition:'免费同人预览版',maker:'项目作者（b站同名）',
    notes:['QQ GIF 表情包支持本地时序抽帧，最多3帧拼为一张静态图片交给视觉模型；图片不落盘。','图片理解诊断输出上限调整为2048 token，兼容需要思考额度的模型。','特殊鼠标支持 50%～200% 大小调节，悬停与按住手势同步缩放，桌面与情景互动共用。','日志页新增“关于”，集中展示版本信息、作品公告与第三方组件声明。'],components};
}
module.exports={info,DEPENDENCIES};

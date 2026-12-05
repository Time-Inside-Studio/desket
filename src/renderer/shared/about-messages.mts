import type { PanelSelector, PanelTranslate } from './panel-text';

// The about service emits these fixed application descriptions alongside license text.
const messages: Record<string, PanelSelector> = {
  模型调用与流式回复: ($) => $['panel-model-calls-and-streaming-replies'],
  '兼容 OpenAI 协议的模型接口适配': ($) => $['panel-openai-compatible-model-service-adapter'],
  'JSON 数据与资源格式校验': ($) => $['panel-json-data-and-resource-format-validation'],
  模型输出与结构化数据校验: ($) => $['panel-model-output-and-structured-data-validation'],
  'Windows 原生窗口与系统接口调用': ($) => $['panel-windows-native-windows-and-system-calls'],
  本地记忆与文本检索: ($) => $['panel-local-memory-and-text-search'],
  'ZIP 资源包读取与校验': ($) => $['panel-zip-resource-package-reading-and-validation'],
  可重复的标准资源包与更新包写入: ($) => $['panel-reproducible-standard-resource-and-update-package-writing'],
  包版本范围与精确依赖求解: ($) => $['panel-package-version-ranges-and-precise-dependency-resolution'],
  '标准本体构建的 ASAR 内容检查': ($) => $['panel-asar-content-checks-for-standard-application-builds'],
  '外部插件受限 JavaScript 运行桥': ($) => $['panel-restricted-javascript-bridge-for-external-plugins'],
  '外部插件独立进程中的 WebAssembly JavaScript 引擎': ($) =>
    $['panel-webassembly-javascript-engine-for-isolated-external-plugins'],
  'GIF 表情包解码、时序抽帧与拼图识别': ($) =>
    $['panel-gif-sticker-decoding-timed-frame-sampling-and-image-composition'],
  'gifuct-js 使用的 GIF 二进制结构解析组件': ($) => $['panel-gif-binary-structure-parser-used-by-gifuct-js'],
  未知: ($) => $['panel-unknown'],
  桌面应用运行环境与窗口管理: ($) => $['panel-desktop-application-runtime-and-window-management'],
  '页面渲染引擎（随 桌面宿主 提供）': ($) => $['panel-page-rendering-engine-provided-with-desktop host'],
  'BSD 等多种许可': ($) => $['panel-bsd-and-other-licenses'],
  'Chromium 及其所含第三方组件保留各自版权与许可。完整声明随运行环境提供，见程序目录中的 LICENSES.chromium.html。': (
    $,
  ) =>
    $[
      'panel-chromium-and-its-third-party-components-retain-their-respective-copyrights-and-licenses-full-notices-are-provided-with-the-runtime-in-licenses-chromium-html-in-the-application-directory'
    ],
  '本地文件、网络与后台任务（随 桌面宿主 提供）': ($) =>
    $['panel-local-files-networking-and-background-tasks-provided-with-desktop host'],
  'MIT 及所含组件各自许可': ($) => $['panel-mit-and-licenses-of-included-components'],
  'Node.js 及其所含第三方组件保留各自版权与许可。完整许可说明见 Node.js 项目 LICENSE 及随 桌面宿主 提供的第三方声明。':
    ($) =>
      $[
        'panel-node-js-and-its-third-party-components-retain-their-respective-copyrights-and-licenses-see-the-node-js-project-license-and-the-third-party-notices-provided-with-desktop host-for-full-terms'
      ],
  见许可原文: ($) => $['panel-see-license-text'],
  '可选 QQ 陪伴桥接，安装配置后启用': ($) =>
    $['panel-optional-qq-companion-bridge-enabled-after-installation-and-configuration'],
  'Limited Redistribution License（非商业使用）': ($) => $['panel-limited-redistribution-license-non-commercial-use'],
  免费同人预览版: ($) => $['panel-free-fan-made-preview'],
  'QQ GIF 表情包支持本地时序抽帧，最多3帧拼为一张静态图片交给视觉模型；图片不落盘。': ($) =>
    $[
      'panel-qq-gif-stickers-can-be-sampled-locally-in-time-with-up-to-three-frames-combined-into-a-still-image-for-the-vision-model-images-are-not-saved-to-disk'
    ],
  '图片理解诊断输出上限调整为2048 token，兼容需要思考额度的模型。': ($) =>
    $[
      'panel-the-image-understanding-diagnostic-output-limit-is-2-048-tokens-to-support-models-requiring-reasoning-tokens'
    ],
  '特殊鼠标支持 50%～200% 大小调节，悬停与按住手势同步缩放，桌面与情景互动共用。': ($) =>
    $['panel-custom-cursors-support-50-200-scaling-for-hover-and-press-gestures-in-desktop-and-scene-interactions'],
  '日志页新增“关于”，集中展示版本信息、作品公告与第三方组件声明。': ($) =>
    $[
      'panel-the-logs-page-includes-an-about-section-with-version-information-release-notes-and-third-party-component-notices'
    ],
};
export function localizedAboutText(source: string, translate: PanelTranslate) {
  return Object.hasOwn(messages, source) ? translate(messages[source]) : source;
}

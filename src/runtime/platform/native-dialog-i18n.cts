'use strict';
const i18next = require('i18next').createInstance();
const catalogs = {
  "zh-CN": require('./locales/native-zh-CN.cjs'),
  "zh-HK": require('./locales/native-zh-HK.cjs'),
  "zh-TW": require('./locales/native-zh-TW.cjs'),
  "en": require('./locales/native-en.cjs'),
};
i18next.init({resources:Object.fromEntries(Object.entries(catalogs).map(([language,translation])=>[language,{translation}])),lng:'zh-CN',fallbackLng:'zh-CN',keySeparator:false,initAsync:false,interpolation:{escapeValue:false}});
function text(language, selector, values = {}) {
  return i18next.getFixedT(Object.hasOwn(catalogs,language)?language:'zh-CN')(selector,values);
}
const knownMessages = new Map([
  ["请先显示桌宠", ($) => $['native-show-companion']],
  ["请先回到桌面", ($) => $['native-return-desktop']],
  ["专注模式中", ($) => $['native-focus-mode-active']],
  ["点击穿透已开启", ($) => $['native-click-through-enabled']],
  ["正在拖动", ($) => $['native-dragging-progress']],
  ["正在切换外观", ($) => $['native-changing-appearance']],
  ["本地互动插件已停用", ($) => $['native-reason-interaction-plugin-disabled']],
  ["正在互动", ($) => $['native-interaction-progress']],
  ["当前角色没有此效果", ($) => $['native-character-does-not-have-effect']],
  ["本地互动已停用", ($) => $['native-reason-interaction-disabled']],
  ["请先切回原作立绘", ($) => $['native-switch-back-original-artwork']],
  ["位置已锁定", ($) => $['native-position-locked']],
  ["已经在边缘", ($) => $['native-already-at-edge']],
  ["正在共同互动", ($) => $['native-group-interaction-progress']],
  ["请先切到正面站姿或坐姿", ($) => $['native-reason-front-pose-required']],
  ["共同聊天服务尚未就绪", ($) => $['native-group-chat-not-ready-yet']],
  ["平台正在停止", ($) => $['native-platform-stopping']],
  ["请先启用角色与素材库", ($) => $['native-error-enable-character-library']],
  ["请先启用角色与素材库。", ($) => $['native-error-enable-character-library-sentence']],
  ["请从平台管理窗口操作。", ($) => $['native-use-platform-management-window-action']],
  ["平台操作未完成，请重试。", ($) => $['native-error-platform-operation-failed']],
  ["共同聊天操作不可用", ($) => $['native-group-chat-action-unavailable']],
  ["请先在插件启用人物关系网。", ($) => $['native-enable-relationship-graph-plugin']],
  ["人物关系网插件已停用。", ($) => $['native-relationship-graph-plugin-disabled']],
  ["剧情入口无效", ($) => $['native-invalid-story-entry']],
  ["请先保存并返回平台，再导入资源。", ($) => $['native-save-return-platform-importing-resources']],
  ["资源路径无效。", ($) => $['native-invalid-resource-path']],
  ["请拖入或选择资源文件夹。", ($) => $['native-drop-choose-resource-folder']],
  ["识别结果已过期，请重新选择文件夹。", ($) => $['native-inspection-result-expired-choose-folder-again']],
  ["正在保存设置，请稍后再启动角色", ($) => $['native-error-settings-saving']],
  ["请先在插件启用“桌面陪伴”及其依赖", ($) => $['native-enable-desktop-companion-its-plugin-dependencies']],
  ["插件互动暂不可用", ($) => $['native-plugin-interaction-temporarily-unavailable']],
  ["请先停止绑定涉及的角色再更新系列身份", ($) => $['native-error-stop-bound-characters']],
  ["设置已改变，请重新载入", ($) => $['native-settings-changed-reload-try-again']],
  ["请先停止多余角色再降低容量", ($) => $['native-stop-excess-characters-reducing-capacity']],
  ["运行角色不存在", ($) => $['native-running-character-no-longer-exists']],
  ["未知的平台操作。", ($) => $['native-unknown-platform-action']],
  ["设置操作正在进行，请稍后重试。", ($) => $['native-error-settings-operation-busy']],
  ["已取消插件变更", ($) => $['native-plugin-changes-canceled']],
  ["插件设置已改变，请重新载入", ($) => $['native-plugin-settings-changed-reload-try-again']],
  ["已保留人物关系网草稿。", ($) => $['native-relationship-graph-draft-was-retained']],
  ["角色尚未正常保存停止，插件保持启用", ($) => $['native-error-character-stop-plugin-enabled']],
  ["请先停止全部角色，再恢复平台共享记忆", ($) => $['native-stop-all-characters-restoring-shared-platform-memory']],
  ["共享记忆备份过大", ($) => $['native-shared-memory-backup-too-large']],
  ["角色已移出示例作品集合", ($) => $['native-character-no-longer-example-work-collection']],
  ["请选择平台资料目录之外的位置导出", ($) => $['native-choose-export-location-outside-platform-data-folder']],
  ["集合共享世界书资料尚未安装", ($) => $['native-shared-collection-worldbook-not-installed']],
  ["集合备份超过1 MB", ($) => $['native-error-collection-backup-too-large']],
  ["请重新选择并检查集合备份", ($) => $['native-choose-inspect-collection-backup-again']],
  ["世界书文件超过 1 MB", ($) => $['native-error-worldbook-too-large']],
  ["请选择应用资料目录之外的位置导出", ($) => $['native-choose-export-location-outside-application-data-folder']],
  ["请先启动这个角色及所选版本，再打开互动资料。", ($) => $['native-error-start-character-data-sentence']],
  ["资料页面无效", ($) => $['native-invalid-data-page']],
  ["请先启动这个角色，再测试或绑定 QQ。", ($) => $['native-start-character-testing-binding-qq']],
  ["请先在“设置 → AI 聊天”保存用途连接与模型", ($) => $['native-error-model-connection-required']],
  ["角色表现模式无效", ($) => $['native-error-presentation-mode']],
  ["记忆总结模式无效", ($) => $['native-error-memory-mode']],
  ["启用前请选择连接并填写模型", ($) => $['native-error-enabled-model-required']],
  ["时间轴条件无效", ($) => $['native-error-worldbook-timeline']],
  ["时间轴区间必须为整数", ($) => $['native-error-worldbook-timeline-range']],
  ["请先确认接口测试可能产生费用", ($) => $['native-error-model-test-cost-confirmation']],
  ["该用途不支持文字模型测试", ($) => $['native-text-model-testing-unavailable-purpose']],
  ["仅聊天模型可以验证图片理解", ($) => $['native-only-chat-models-can-test-image-understanding']],
  ["未知的设置操作", ($) => $['native-unknown-settings-action']],
  ["设置操作未完成，资料已保留", ($) => $['native-error-settings-operation-failed']],
  ["更新预检已改变，请重新检查。", ($) => $['native-update-preflight-changed-check-again']],
  ["未知的更新操作。", ($) => $['native-unknown-update-action']],
  ["消息卡未能打开，请从手记查看台词。", ($) => $['native-notice-message-card-failed']],
  ["空间不足，请先移开其他角色。", ($) => $['native-notice-character-space']],
  ["操作栏打开失败，可使用桌宠右键菜单。", ($) => $['native-notice-toolbar-failed']],
  ["输入框打开失败，请重新点击“快速聊天”。", ($) => $['native-notice-quick-chat-failed']],
  ["剧情播放插件已停用，请在插件启用。", ($) => $['native-notice-story-plugin-disabled']],
  ["QQ 队列处理失败，请检查磁盘空间。", ($) => $['native-notice-qq-queue-failed']],
  ["陪伴任务处理失败，原资料已保留，请检查磁盘空间。", ($) => $['native-notice-companion-task-failed']],
  ["当前屏幕空间不足，请先移开其他角色再调整大小。", ($) => $['native-notice-resize-space']],
  ["出现效果未能就绪，已恢复桌宠。", ($) => $['native-notice-entrance-effect-failed']],
  ["出现位置被其他角色挡住，已回到屏幕内。", ($) => $['native-notice-entrance-position-blocked']],
  ["边缘空间被其他角色挡住了，可以拖头移动或拉回。", ($) => $['native-notice-edge-blocked']],
  ["角色身体没有足够显示空间，请移开其他角色或缩小尺寸。", ($) => $['native-notice-body-space']],
  ["当前屏幕空间不足，已保持原来的角色大小。", ($) => $['native-notice-resize-unchanged']],
  ["插件变更未完成，资料已保留", ($) => $['native-error-plugin-change-failed']],
  ["所选角色正在启动或停止，请完成该角色操作后重试。", ($) => $['native-error-character-transition-busy']],
  ["扩展素材不属于此角色。", ($) => $['native-error-extension-character-mismatch']],
  ["角色停止未完成，请重试。", ($) => $['native-error-character-stop-failed']],
  ["角色操作入口已撤销，请重新打开角色设置", ($) => $['native-error-character-action-revoked']],
  ["设置已保存，以下角色需要重新同步：{{names}}", ($) => $['native-notice-settings-resync']],
  ["请先保存并返回平台，再调整扩展素材。", ($) => $['native-error-return-to-platform-for-extensions']],
  ["请先停止受影响角色再调整扩展素材", ($) => $['native-error-stop-affected-characters']],
  ["请先停止此角色，再改变其作品归属。", ($) => $['native-error-stop-character-for-collection']],
  ["请先启动这个角色及所选版本，再打开互动资料", ($) => $['native-error-start-character-data']],
  ["请选择应用资料目录之外的位置", ($) => $['native-choose-location-outside-application-data-folder']],
]);
const phases = new Map([
  ["starting", ($) => $['native-phase-starting']],
  ["running", ($) => $['native-phase-running']],
  ["confirming", ($) => $['native-phase-confirming']],
  ["stopping", ($) => $['native-phase-stopping']],
  ["saving", ($) => $['native-phase-saving']],
  ["disposing", ($) => $['native-phase-disposing']],
  ["stop-blocked", ($) => $['native-phase-stop-blocked']],
  ["save-failed", ($) => $['native-phase-save-failed']],
  ["dispose-failed", ($) => $['native-phase-dispose-failed']],
]);
for (const [key, message] of Object.entries(catalogs['zh-CN'])) {
  if (typeof message === 'string' && key.startsWith('native-gemini-')) knownMessages.set(message, $ => $[key]);
}
function translateKnownMessage(message, translate) {
  const selector = knownMessages.get(message);
  return selector ? translate(selector) : message;
}
function translatePhase(phase, translate) {
  const selector = phases.get(phase);
  return selector ? translate(selector) : phase;
}
function translateErrorResult(result, translate) {
  if (!result || typeof result !== 'object' || Array.isArray(result) || typeof result.error !== 'string') return result;
  const error = translateKnownMessage(result.error, translate);
  return error === result.error ? result : {...result, error};
}
module.exports = {catalogs, text, translateKnownMessage, translatePhase, translateErrorResult};

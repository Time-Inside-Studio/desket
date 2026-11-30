import type { PanelSelector, PanelTranslate } from './panel-text';

const visionStatuses: Record<string, PanelSelector> = {
  '图片理解已启用（已通过独立测试）；接收的静态图片及 GIF 抽帧拼图会发送给当前模型，可能计费。': ($) =>
    $[
      'panel-image-understanding-is-enabled-and-independently-tested-received-still-images-and-gif-frame-composites-are-sent-to-the-current-model-and-may-incur-charges'
    ],
  '图片理解已启用（手动声明，尚未验证）；接收的静态图片及 GIF 抽帧拼图会发送给当前模型，可能计费。': ($) =>
    $[
      'panel-image-understanding-is-enabled-by-manual-declaration-and-has-not-been-verified-received-still-images-and-gif-frame-composites-are-sent-to-the-current-model-and-may-incur-charges'
    ],
  '当前模型已设为不支持图片理解；仅处理文字、QQ 表情名称和平台提供的有效摘要。': ($) =>
    $[
      'panel-the-current-model-is-set-to-not-support-image-understanding-only-text-qq-sticker-names-and-valid-platform-provided-summaries-are-processed'
    ],
  '尚未验证图片理解能力；默认不上传图片。文字连接测试成功不代表支持图片理解。': ($) =>
    $[
      'panel-image-understanding-has-not-been-verified-images-are-not-uploaded-by-default-a-successful-text-connection-test-does-not-establish-image-support'
    ],
  '尚未验证图片理解能力；默认不上传图片。': ($) =>
    $['panel-image-understanding-has-not-been-verified-images-are-not-uploaded-by-default'],
};

export function createVisionStatusTranslator(translate: PanelTranslate) {
  return (source: string) => (Object.hasOwn(visionStatuses, source) ? translate(visionStatuses[source]) : source);
}

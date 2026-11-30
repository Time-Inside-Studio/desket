import type { ArchiveSelector, ArchiveTranslate } from './archive-text';

// Legacy runtime responses may contain known fixed messages or arbitrary author text.
const knownMessages: Record<string, ArchiveSelector> = {
  '文档读取失败，请重新选择。': ($) => $['archive-error-document-read'],
  '事实资料版本冲突：显示 facts，未合并 profile.canonFacts。': ($) => $['archive-warning-conflicting-facts'],
  '已忽略无效或重复的档案索引。': ($) => $['archive-warning-invalid-index'],
  '人际网资料暂不可用，当前仅展示角色包原文；可重新读取。': ($) => $['archive-warning-relationship-unavailable'],
  '无法读取 {{name}}，已保留其余资料。': ($) => $['archive-warning-read-failed'],
  '无效资料 ID。': ($) => $['archive-error-invalid-record-id'],
  '此文件请通过源文件入口阅读。': ($) => $['archive-error-open-source-instead'],
  '文件过大，请打开源文件阅读。': ($) => $['archive-error-file-too-large'],
  '资料或个人修改已变化，请重新读取档案。': ($) => $['archive-error-archive-changed'],
  '搜索词过长。': ($) => $['archive-error-search-too-long'],
  '无效来源 ID。': ($) => $['archive-error-invalid-source-id'],
  '人际网来源已失效，请重新读取。': ($) => $['archive-error-source-expired'],
  '此来源未收录可直接阅读的原文，请查看专题证据文件。': ($) => $['archive-error-source-no-text'],
  '不支持的资料操作。': ($) => $['archive-error-unsupported-operation'],
  '资料文件不存在。': ($) => $['archive-error-file-missing'],
  '资料读取失败。': ($) => $['archive-error-record-read'],
  '无效文件操作。': ($) => $['archive-error-invalid-file-action'],
  '资料位于应用归档中，不能直接打开。请在档案页阅读。': ($) => $['archive-error-file-in-archive'],
  '无法打开源文件，请先关联文本编辑器，或在文件夹中定位。': ($) => $['archive-error-no-text-editor'],
  '打开资料失败。': ($) => $['archive-error-open-record'],
};
export function createArchiveErrorTranslator(archiveTranslate: ArchiveTranslate) {
  return (message: string) => {
    const prefix = '无法读取 ',
      suffix = '，已保留其余资料。';
    if (message.startsWith(prefix) && message.endsWith(suffix))
      return archiveTranslate(($) => $['archive-warning-read-failed'], {
        name: message.slice(prefix.length, -suffix.length),
      });
    return Object.hasOwn(knownMessages, message) ? archiveTranslate(knownMessages[message]) : message;
  };
}

export type ChangelogKind = '新增' | '优化' | '移除' | '修复';

export type ChangelogEntry = {
  kind: Record<'zh-CN' | 'zh-HK' | 'zh-TW' | 'en', string>;
  text: Record<'zh-CN' | 'zh-HK' | 'zh-TW' | 'en', string>;
};

export type ChangelogRelease = {
  version: string;
  range: string;
  date: string;
  entries: ChangelogEntry[];
};

const copy = (zhCN: string, en: string, zhHK = zhCN, zhTW = zhCN) => ({
  'zh-CN': zhCN,
  'zh-HK': zhHK,
  'zh-TW': zhTW,
  en,
});

/**
 * User-facing changes grouped by release. Keep each item to one short sentence.
 */
export const CHANGELOG: ChangelogRelease[] = [
  {
    version: '0.1.3-dev',
    range: 'v0.1.2-dev → v0.1.3-dev',
    date: '2026-12-28',
    entries: [
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '更新日志，可在设置中查看各版本的变化',
          'A changelog in Settings to see what changed in each version',
          '更新日誌，可在設定中查看各版本的變化',
          '更新日誌，可在設定中查看各版本的變化',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '高级聊天模型参数，支持更细致地调整聊天生成效果',
          'Advanced chat model parameters for finer control over generated replies',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '主动消息与情景动作，让角色可以在合适时机发起互动',
          'Proactive messages and scene actions let characters start interactions at suitable moments',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '资源包作者调试与 MCP 预览，方便制作和检查资源包',
          'Author debugging and MCP previews make package creation and review easier',
        ),
      },
      {
        kind: copy('优化', 'Improved'),
        text: copy(
          '对白播放与情景互动衔接，减少切换时的停顿和状态错位',
          'Dialogue playback and scene transitions now keep state aligned with fewer pauses',
        ),
      },
      {
        kind: copy('优化', 'Improved'),
        text: copy(
          '品牌图标与资源管理器资源包预览，统一各处视觉表现',
          'Brand marks and Explorer package previews now use a consistent visual treatment',
        ),
      },
      {
        kind: copy('修复', 'Fixed'),
        text: copy(
          '全屏、混合 DPI 与 WebP 图层显示问题，避免角色裁切或颜色异常',
          'Full-screen, mixed-DPI, and WebP layer issues that could crop characters or alter colors',
        ),
      },
    ],
  },
];

export function localizedChangelog(value: Record<'zh-CN' | 'zh-HK' | 'zh-TW' | 'en', string>, language: string) {
  return value[language as keyof typeof value] || value['zh-CN'];
}

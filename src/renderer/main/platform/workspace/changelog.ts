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
    version: '0.1.4-dev',
    range: 'v0.1.3-dev → v0.1.4-dev',
    date: '2026-12-28',
    entries: [
      {
        kind: copy('新增', 'Added'),
        text: copy('本机和局域网 HTTP 模型服务', 'Local and LAN HTTP model services'),
      },
      {
        kind: copy('优化', 'Improved'),
        text: copy('角色设置保存与重启提示', 'Role settings persistence and restart prompts'),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '会话导入与导出，支持聊天长图、剪贴板和角色备份',
          'Session import and export with chat images, clipboard copy, and role backups',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy('统一聊天收件箱与单聊、群聊操作', 'Unified chat inbox actions for direct and group chats'),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '当前环境设置，方便角色获取陪伴场景信息',
          'Current environment settings for richer companion context',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy('消息 token 用量展示', 'Token usage display for messages'),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '现实环境上下文，支持更贴近当前状态的日常陪伴',
          'Reality context for more relevant daily companionship',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy('自定义桌面快捷键并适配 macOS 按键显示', 'Custom desktop shortcuts with macOS key display support'),
      },
      {
        kind: copy('优化', 'Improved'),
        text: copy('对话上下文、群聊节奏和插话草稿处理', 'Dialogue context, group pacing, and interruption drafts'),
      },
      {
        kind: copy('优化', 'Improved'),
        text: copy('情景互动中的衣柜试穿与换装操作', 'Wardrobe try-on and outfit changes in scene interactions'),
      },
      {
        kind: copy('修复', 'Fixed'),
        text: copy(
          '主动消息重复带入已送达台词的问题',
          'Proactive messages repeating lines that were already delivered',
        ),
      },
      {
        kind: copy('修复', 'Fixed'),
        text: copy('缺失本地台词默认值导致的互动问题', 'Interactions affected by missing default local lines'),
      },
      {
        kind: copy('修复', 'Fixed'),
        text: copy('Web 焦点框和角色手记调用问题', 'Web focus outlines and role journal actions'),
      },
    ],
  },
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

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
    version: '0.2.0-beta.1',
    range: 'v0.2.0-beta → v0.2.0-beta.1',
    date: '2026-12-31',
    entries: [
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '启动时检查发布者目录变化并更新本地缓存',
          'Check for publisher directory changes and update the local cache at startup',
        ),
      },
    ],
  },
  {
    version: '0.2.0-beta',
    range: 'v0.1.4-dev → v0.2.0-beta',
    date: '2026-12-30',
    entries: [
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '应用内更新检查、公告提示与 GitHub 访问线路设置',
          'In-app update checks, announcements, and GitHub routing settings',
          '應用內更新檢查、公告提示與 GitHub 存取線路設定',
          '應用內更新檢查、公告提示與 GitHub 連線路由設定',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '关于页数据使用说明，并补充深度测试用户与测试用户名单',
          'Data usage notice on the About page along with updated deep tester and tester credits',
          '關於頁資料使用說明，並補充深度測試用戶與測試用戶名單',
          '關於頁資料使用說明，並補充深度測試使用者與測試使用者名單',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '字体与排版设置，支持系统字体选择、实时预览与多窗口同步',
          'Typography settings with system font picker, live preview, and multi-window sync',
          '字體與排版設定，支援系統字體選擇、即時預覽與多視窗同步',
          '字體與排版設定，支援系統字體選擇、即時預覽與多視窗同步',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '自定义桌宠快捷菜单功能块，支持自由增删与排序',
          'Customizable pet quick menu blocks with add, remove, and reorder support',
          '自訂桌寵快捷選單功能塊，支援自由增刪與排序',
          '自訂桌寵快捷選單功能塊，支援自由增刪與排序',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '长对话快捷增强与系统代理自动适配',
          'Long-chat quick enhancements and automatic system proxy support',
          '長對話快捷增強與系統代理自動適配',
          '長對話快捷增強與系統代理自動適配',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '长期记忆提取队列、状态展示与异常重试处理',
          'Long-term memory extraction queue, status view, and retry or discard controls',
          '長期記憶提取佇列、狀態展示與異常重試處理',
          '長期記憶提取佇列、狀態展示與異常重試處理',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '跨网设备配对与加密中继，完善多路径连接恢复',
          'Cross-network device pairing, encrypted relay, and multi-path connection recovery',
          '跨網裝置配對與加密中繼，完善多路徑連線恢復',
          '跨網裝置配對與加密中繼，完善多路徑連線恢復',
        ),
      },
      {
        kind: copy('新增', 'Added'),
        text: copy(
          '标准运行日志查看与导出，完善模型连接诊断信息',
          'Standard runtime log viewer and export with improved model diagnostics',
          '標準執行日誌檢視與匯出，完善模型連線診斷資訊',
          '標準執行日誌檢視與匯出，完善模型連線診斷資訊',
        ),
      },
      {
        kind: copy('优化', 'Improved'),
        text: copy(
          'Bot 扫码与手动绑定流程，支持后台连接与指定会话',
          'Bot QR scan and manual binding with background connections and target sessions',
          'Bot 掃碼與手動綁定流程，支援背景連線與指定會話',
          'Bot 掃碼與手動綁定流程，支援背景連線與指定會話',
        ),
      },
      {
        kind: copy('优化', 'Improved'),
        text: copy(
          '角色设置保存与生效提示、面包屑导航及标题栏拖动体验',
          'Role settings save and apply prompts, breadcrumbs, and titlebar dragging',
          '角色設定儲存與生效提示、麵包屑導覽及標題列拖曳體驗',
          '角色設定儲存與生效提示、麵包屑導覽及標題列拖曳體驗',
        ),
      },
      {
        kind: copy('修复', 'Fixed'),
        text: copy(
          '切换衣柜卡片时的缩略图闪烁与列表重排抖动问题',
          'Thumbnail flicker and list relayout jitter when switching wardrobe items',
          '切換衣櫃卡片時的縮圖閃爍與清單重排抖動問題',
          '切換衣櫃卡片時的縮圖閃爍與清單重排抖動問題',
        ),
      },
      {
        kind: copy('修复', 'Fixed'),
        text: copy(
          '情景窗口中本地记忆指令失效与重复执行的问题',
          'Local memory commands failing or repeating in the scene window',
          '情景視窗中本機記憶指令失效與重複執行的問題',
          '情景視窗中本機記憶指令失效與重複執行的問題',
        ),
      },
    ],
  },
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

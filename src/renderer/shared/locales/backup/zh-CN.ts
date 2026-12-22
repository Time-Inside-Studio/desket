const catalog = {
  'backup-impact': '恢复将覆盖 {{overwrite}} 个文件，新增 {{added}} 个，跳过 {{skipped}} 个。',
  'backup-title': '本地资料与备份',
  'backup-subtitle': '分组导出、恢复预览',
  'backup-expand': '展开',
  'backup-help':
    '备份只保存在你选择的位置，可能含私人对话。接口密钥、机器人凭据不导出。恢复的未完成 QQ 消息需核对后才可重发。恢复按勾选分组覆盖同名文件，其他文件保留。下次完全退出并重新启动时应用，原件自动留存。',
  'backup-select': '选择资料分组',
  'backup-group-state': '偏好与主存档（含最近对话）',
  'backup-group-companion': '长期记忆、重要事件与陪伴配置',
  'backup-group-library': '触摸和边缘台词库',
  'backup-group-story': '当前角色的 DLC 剧本与进度',
  'backup-group-worldbook': '当前角色的世界书',
  'backup-group-art': '素材工坊、自定义外观与表情名称',
  'backup-group-journal': '聊天、互动与事件手记',
  'backup-inventory': '本机 {{count}} 个可备份文件 · {{size}} MB。',
  'backup-export': '导出所选资料',
  'backup-preview': '选择备份并预览',
  'backup-restore': '确认所选分组恢复',
  'backup-cancelled': '已取消导出。',
  'backup-exported': '备份已保存，未包含接口密钥。',
  'backup-preview-summary': '备份时间 {{created}} · {{count}} 个文件 · {{size}} MB。勾选分组后再确认恢复。',
  'backup-confirm':
    '将备份中的所选分组安排在下次启动时恢复？同名文件会被覆盖，原件留存。备份未包含的资料保留。请先保存正在编辑的内容。',
  'backup-restored': '已安排 {{count}} 个文件恢复。请从托盘完全退出，再重新启动应用。',
  'backup-overwrite': '（覆盖同名文件）',
  'backup-new': '（新增）',
  'backup-remaining': '其余文件省略显示，共 {{count}} 个。',
} as const;

export default catalog;

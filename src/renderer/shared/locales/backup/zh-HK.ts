const catalog = {
  'backup-impact': '還原將覆蓋 {{overwrite}} 個檔案，新增 {{added}} 個，略過 {{skipped}} 個。',
  'backup-title': '本地資料與備份',
  'backup-subtitle': '分組匯出、還原預覽',
  'backup-expand': '展開',
  'backup-help':
    '備份只保存在你選擇的位置，可能包含私人對話。介面金鑰與 機器人憑據不會匯出。還原的未完成 QQ 訊息需核對後才可重發。還原會按所選分組覆蓋同名檔案，其他檔案保留。完全退出並重新啟動時套用，原件自動留存。',
  'backup-select': '選擇資料分組',
  'backup-group-state': '偏好與主存檔（含最近對話）',
  'backup-group-companion': '長期記憶、重要事件與陪伴設定',
  'backup-group-library': '觸摸和邊緣台詞庫',
  'backup-group-story': '目前角色的 DLC 劇本與進度',
  'backup-group-worldbook': '目前角色的世界書',
  'backup-group-art': '素材工坊、自訂外觀與表情名稱',
  'backup-group-journal': '聊天、互動與事件手記',
  'backup-inventory': '本機 {{count}} 個可備份檔案 · {{size}} MB。',
  'backup-export': '匯出所選資料',
  'backup-preview': '選擇備份並預覽',
  'backup-restore': '確認還原所選分組',
  'backup-cancelled': '已取消匯出。',
  'backup-exported': '備份已儲存，未包含介面金鑰。',
  'backup-preview-summary': '備份時間 {{created}} · {{count}} 個檔案 · {{size}} MB。勾選分組後再確認還原。',
  'backup-confirm':
    '將備份中的所選分組安排在下次啟動時還原？同名檔案會被覆蓋，原件留存。備份未包含的資料保留。請先儲存正在編輯的內容。',
  'backup-restored': '已安排 {{count}} 個檔案還原。請從系統匣完全退出，再重新啟動應用程式。',
  'backup-overwrite': '（覆蓋同名檔案）',
  'backup-new': '（新增）',
  'backup-remaining': '其餘檔案省略顯示，共 {{count}} 個。',
} as const;

export default catalog;

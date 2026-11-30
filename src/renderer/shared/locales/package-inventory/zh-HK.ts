const catalog = {
  'package-inventory-title': '舊版安裝盤點',
  'package-inventory-help': '舊目錄繼續保留。遷移會先備份索引、核對全部檔案，再由統一登記表接管該版本。',
  'package-inventory-empty': '沒有需要遷移的舊角色或擴充版本。',
  'package-inventory-legacy': '舊版安裝，待核驗',
  'package-inventory-migrated': '遷移完成，原目錄與索引備份保留。',
  'package-inventory-migrate': '核驗並遷移',
  'package-inventory-snapshot-title': '設定清單與空間回收',
  'package-inventory-snapshot-help':
    '清單只儲存包身份、摘要和啟用意圖。私鑰、憑據與授權不會轉移；缺少的包需要另外匯入。',
  'package-inventory-snapshot-exported': '包設定清單已匯出。',
  'package-inventory-export': '匯出包設定清單',
  'package-inventory-preview-restore': '預覽設定還原',
  'package-inventory-preview-gc': '預覽未引用內容回收',
  'package-inventory-summary': '缺少 {{missing}} 個包；可核對還原 {{actions}} 個啟用項。',
  'package-inventory-import': '請匯入：{{id}} · {{version}}',
  'package-inventory-needs-authorization-status': '仍需本機授權',
  'package-inventory-needs-updater': '需透過程式更新器',
  'package-inventory-enabled': '所選包已啟用。',
  'package-inventory-restore': '還原此項啟用',
} as const;

export default catalog;

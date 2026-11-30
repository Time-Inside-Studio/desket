const catalog = {
  'package-inventory-title': '旧版安装盘点',
  'package-inventory-help': '旧目录继续保留。迁移会先备份索引、核对全部文件，再由统一注册表接管该版本。',
  'package-inventory-empty': '没有需要迁移的旧角色或扩展版本。',
  'package-inventory-legacy': '旧版安装，待核验',
  'package-inventory-migrated': '迁移完成，原目录与索引备份保留。',
  'package-inventory-migrate': '核验并迁移',
  'package-inventory-snapshot-title': '配置清单与空间回收',
  'package-inventory-snapshot-help':
    '清单只保存包身份、摘要和启用意图。私钥、凭据与授权不会转移；缺失的包需要另外导入。',
  'package-inventory-snapshot-exported': '包配置清单已导出。',
  'package-inventory-export': '导出包配置清单',
  'package-inventory-preview-restore': '预览配置恢复',
  'package-inventory-preview-gc': '预览未引用内容回收',
  'package-inventory-summary': '缺少 {{missing}} 个包；可核对恢复 {{actions}} 个启用项。',
  'package-inventory-import': '请导入：{{id}} · {{version}}',
  'package-inventory-needs-authorization-status': '仍需本机授权',
  'package-inventory-needs-updater': '需通过本体更新器',
  'package-inventory-enabled': '所选包已启用。',
  'package-inventory-restore': '恢复此项启用',
} as const;

export default catalog;

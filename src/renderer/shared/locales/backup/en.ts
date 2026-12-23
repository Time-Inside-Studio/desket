const catalog = {
  'backup-impact': 'Restoring this selection will replace {{overwrite}} files, add {{added}} and skip {{skipped}}.',
  'backup-title': 'Local data and backups',
  'backup-subtitle': 'Export groups and preview restores',
  'backup-expand': 'Expand',
  'backup-help':
    'Backups are saved only where you choose and may contain private conversations. API keys and bot credentials are excluded. Review unfinished QQ messages before resending. Restoring selected groups replaces files with matching names and retains the others. Changes apply after fully quitting and restarting; originals are retained automatically.',
  'backup-select': 'Choose data groups',
  'backup-group-state': 'Preferences and main save, including recent conversations',
  'backup-group-companion': 'Long-term memories, events, and companion settings',
  'backup-group-library': 'Touch and edge dialogue library',
  'backup-group-story': 'Current character’s DLC stories and progress',
  'backup-group-worldbook': 'Current character’s worldbook',
  'backup-group-art': 'Workshop, custom appearance, and expression names',
  'backup-group-journal': 'Chat, interaction, and event journal',
  'backup-inventory': '{{count}} local files available for backup / {{size}} MB.',
  'backup-export': 'Export selected data',
  'backup-preview': 'Choose and preview backup',
  'backup-restore': 'Restore selected groups',
  'backup-cancelled': 'Export cancelled.',
  'backup-exported': 'Backup saved without API keys.',
  'backup-preview-summary':
    'Backup created {{created}} / {{count}} files / {{size}} MB. Select groups before confirming restore.',
  'backup-confirm':
    'Schedule the selected backup groups for the next launch? Matching files will be replaced and the originals retained. Data absent from the backup remains. Save any work in progress first.',
  'backup-restored': '{{count}} files scheduled for restore. Fully quit from the tray and restart the application.',
  'backup-overwrite': ' (replaces existing file)',
  'backup-new': ' (new)',
  'backup-remaining': 'Remaining files omitted; {{count}} total.',
} as const;

export default catalog;

import type { TranslationCatalog } from './i18next';

// Runtime identifiers map to explicit selectors; unknown identifiers retain their original fallback.
export type AppSelector = (catalog: TranslationCatalog) => string;
export type AppTranslate = (...args: any[]) => any;

export const backupGroups: Record<string, AppSelector> = {
  state: ($) => $['backup-group-state'],
  companion: ($) => $['backup-group-companion'],
  library: ($) => $['backup-group-library'],
  story: ($) => $['backup-group-story'],
  worldbook: ($) => $['backup-group-worldbook'],
  art: ($) => $['backup-group-art'],
  journal: ($) => $['backup-group-journal'],
};

export const backupMessages: Record<string, AppSelector> = {
  title: ($) => $['backup-title'],
  subtitle: ($) => $['backup-subtitle'],
  expand: ($) => $['backup-expand'],
  help: ($) => $['backup-help'],
  select: ($) => $['backup-select'],
  'group.state': ($) => $['backup-group-state'],
  'group.companion': ($) => $['backup-group-companion'],
  'group.library': ($) => $['backup-group-library'],
  'group.story': ($) => $['backup-group-story'],
  'group.worldbook': ($) => $['backup-group-worldbook'],
  'group.art': ($) => $['backup-group-art'],
  'group.journal': ($) => $['backup-group-journal'],
  inventory: ($) => $['backup-inventory'],
  export: ($) => $['backup-export'],
  preview: ($) => $['backup-preview'],
  restore: ($) => $['backup-restore'],
  cancelled: ($) => $['backup-cancelled'],
  exported: ($) => $['backup-exported'],
  previewSummary: ($) => $['backup-preview-summary'],
  confirm: ($) => $['backup-confirm'],
  restored: ($) => $['backup-restored'],
  overwrite: ($) => $['backup-overwrite'],
  new: ($) => $['backup-new'],
  remaining: ($) => $['backup-remaining'],
};

export const packageLibraryMessages: Record<string, AppSelector> = {
  readError: ($) => $['core-package-library-read-error'],
  failure: ($) => $['core-package-library-failure'],
  import: ($) => $['core-package-library-import'],
  checked: ($) => $['core-package-library-checked'],
  switching: ($) => $['core-package-library-switching'],
  switchCancelled: ($) => $['core-package-library-switch-cancelled'],
  switch: ($) => $['core-package-library-switch'],
  current: ($) => $['core-package-library-current'],
  none: ($) => $['core-package-library-none'],
  loading: ($) => $['core-package-library-loading'],
  installed: ($) => $['core-package-library-installed'],
  choose: ($) => $['core-package-library-choose'],
  builtin: ($) => $['core-package-library-builtin'],
  reloading: ($) => $['core-package-library-reloading'],
  reloadCancelled: ($) => $['core-package-library-reload-cancelled'],
  reload: ($) => $['core-package-library-reload'],
  extension: ($) => $['core-package-library-extension'],
  character: ($) => $['core-package-library-character'],
  files: ($) => $['core-package-library-files'],
  older: ($) => $['core-package-library-older'],
  update: ($) => $['core-package-library-update'],
  install: ($) => $['core-package-library-install'],
  characterInstalled: ($) => $['core-package-library-character-installed'],
  extensionInstalled: ($) => $['core-package-library-extension-installed'],
  extensionDeferred: ($) => $['core-package-library-extension-deferred'],
  cancelled: ($) => $['core-package-library-cancelled'],
  extensionConfirm: ($) => $['core-package-library-extension-confirm'],
  extensionSaved: ($) => $['core-package-library-extension-saved'],
};

export const fileSearchMessages: Record<string, AppSelector> = {
  title: ($) => $['core-file-search-title'],
  description: ($) => $['core-file-search-description'],
  intro: ($) => $['core-file-search-intro'],
  readError: ($) => $['core-file-search-read-error'],
  pickError: ($) => $['core-file-search-pick-error'],
  keywordRequired: ($) => $['core-file-search-keyword-required'],
  searching: ($) => $['core-file-search-searching'],
  limited: ($) => $['core-file-search-limited'],
  found: ($) => $['core-file-search-found'],
  noMatch: ($) => $['core-file-search-no-match'],
  searchError: ($) => $['core-file-search-search-error'],
  revealError: ($) => $['core-file-search-reveal-error'],
  chooseProgram: ($) => $['core-file-search-choose-program'],
  notSelected: ($) => $['core-file-search-not-selected'],
  scope: ($) => $['core-file-search-scope'],
  folderScope: ($) => $['core-file-search-folder-scope'],
  indexed: ($) => $['core-file-search-indexed'],
  chooseFolder: ($) => $['core-file-search-choose-folder'],
  keyword: ($) => $['core-file-search-keyword'],
  keywordPlaceholder: ($) => $['core-file-search-keyword-placeholder'],
  search: ($) => $['core-file-search-search'],
  results: ($) => $['core-file-search-results'],
  reveal: ($) => $['core-file-search-reveal'],
  scopeChanged: ($) => $['core-file-search-scope-changed'],
};

export const languages: Record<string, AppSelector> = {
  label: ($) => $['core-language-label'],
  'zh-CN': ($) => $['core-language-zh-cn'],
  'zh-HK': ($) => $['core-language-zh-hk'],
  'zh-TW': ($) => $['core-language-zh-tw'],
  en: ($) => $['core-language-en'],
};

export const roleAssetsMessages: Record<string, AppSelector> = {
  loading: ($) => $['role-assets-loading'],
  disabled: ($) => $['role-assets-disabled'],
  title: ($) => $['role-assets-title'],
  intro: ($) => $['role-assets-intro'],
  version: ($) => $['role-assets-version'],
  bundled: ($) => $['role-assets-bundled'],
  current: ($) => $['role-assets-current'],
  categories: ($) => $['role-assets-categories'],
  all: ($) => $['role-assets-all'],
  role: ($) => $['role-assets-role'],
  extension: ($) => $['role-assets-extension'],
  media: ($) => $['role-assets-media'],
  shared: ($) => $['role-assets-shared'],
  roleOnly: ($) => $['role-assets-role-only'],
  extensionVersion: ($) => $['role-assets-extension-version'],
  music: ($) => $['role-assets-music'],
  image: ($) => $['role-assets-image'],
  mixed: ($) => $['role-assets-mixed'],
  characterMedia: ($) => $['role-assets-character-media'],
  count: ($) => $['role-assets-count'],
  included: ($) => $['role-assets-included'],
  imported: ($) => $['role-assets-imported'],
  extensionSaved: ($) => $['role-assets-extension-saved'],
  disableExtension: ($) => $['role-assets-disable-extension'],
  enableExtension: ($) => $['role-assets-enable-extension'],
  files: ($) => $['role-assets-files'],
  empty: ($) => $['role-assets-empty'],
  add: ($) => $['role-assets-add'],
  addHelp: ($) => $['role-assets-add-help'],
  name: ($) => $['role-assets-name'],
  scope: ($) => $['role-assets-scope'],
  onlyThisRole: ($) => $['role-assets-only-this-role'],
  groupShared: ($) => $['role-assets-group-shared'],
  choosePreview: ($) => $['role-assets-choose-preview'],
  install: ($) => $['role-assets-install'],
  installed: ($) => $['role-assets-installed'],
  identify: ($) => $['role-assets-identify'],
  specificTo: ($) => $['role-assets-specific-to'],
  preview: ($) => $['role-assets-preview'],
};

export const groupChatStages: Record<string, AppSelector> = {
  preparing: ($) => $['group-chat-stage-preparing'],
  generating: ($) => $['group-chat-stage-generating'],
  expression: ($) => $['group-chat-stage-expression'],
  presenting: ($) => $['group-chat-stage-presenting'],
  waiting: ($) => $['group-chat-stage-waiting'],
};

export const groupChatAutonomy: Record<string, AppSelector> = {
  off: ($) => $['group-chat-autonomy-off'],
  suspended: ($) => $['group-chat-autonomy-suspended'],
  occupied: ($) => $['group-chat-autonomy-occupied'],
  storage: ($) => $['group-chat-autonomy-storage'],
  interval: ($) => $['group-chat-autonomy-interval'],
  idle: ($) => $['group-chat-autonomy-idle'],
  roles: ($) => $['group-chat-autonomy-roles'],
  ready: ($) => $['group-chat-autonomy-ready'],
};

export const groupChatStates: Record<string, AppSelector> = {
  active: ($) => $['group-chat-state-active'],
  completed: ($) => $['group-chat-state-completed'],
  cancelled: ($) => $['group-chat-state-cancelled'],
  failed: ($) => $['group-chat-state-failed'],
  interrupted: ($) => $['group-chat-state-interrupted'],
};

export const groupChatReasons: Record<string, AppSelector> = {
  sync: ($) => $['group-chat-reason-sync'],
  privateBusy: ($) => $['group-chat-reason-private-busy'],
  desktopBusy: ($) => $['group-chat-reason-desktop-busy'],
  notRegistered: ($) => $['group-chat-reason-not-registered'],
  hidden: ($) => $['group-chat-reason-hidden'],
  interactionDisabled: ($) => $['group-chat-reason-interaction-disabled'],
  sleeping: ($) => $['group-chat-reason-sleeping'],
  dragging: ($) => $['group-chat-reason-dragging'],
  positionLocked: ($) => $['group-chat-reason-position-locked'],
  busy: ($) => $['group-chat-reason-busy'],
  otherInteraction: ($) => $['group-chat-reason-other-interaction'],
  userStopped: ($) => $['group-chat-reason-user-stopped'],
  userActive: ($) => $['group-chat-reason-user-active'],
  systemSuspended: ($) => $['group-chat-reason-system-suspended'],
  platformExit: ($) => $['group-chat-reason-platform-exit'],
  leftChat: ($) => $['group-chat-reason-left-chat'],
  autoDisabled: ($) => $['group-chat-reason-auto-disabled'],
  localExpression: ($) => $['group-chat-reason-local-expression'],
  phase: ($) => $['group-chat-reason-phase'],
};

export const status: Record<string, AppSelector> = {
  idle: ($) => $['core-status-idle'],
  starting: ($) => $['core-status-starting'],
  running: ($) => $['core-status-running'],
  stopping: ($) => $['core-status-stopping'],
  restarting: ($) => $['core-status-restarting'],
  failed: ($) => $['core-status-failed'],
  'save-failed': ($) => $['core-status-save-failed'],
  'stop-blocked': ($) => $['core-status-stop-blocked'],
  'dispose-failed': ($) => $['core-status-dispose-failed'],
  'restart-failed': ($) => $['core-status-restart-failed'],
  queued: ($) => $['core-status-queued'],
};

export const roster: Record<string, AppSelector> = {
  title: ($) => $['core-roster-title'],
  capacityUsed: ($) => $['core-roster-capacity-used'],
  restore: ($) => $['core-roster-restore'],
  capacity: ($) => $['core-roster-capacity'],
  capacityLabel: ($) => $['core-roster-capacity-label'],
  experimental: ($) => $['core-roster-experimental'],
  empty: ($) => $['core-roster-empty'],
  current: ($) => $['core-roster-current'],
  select: ($) => $['core-roster-select'],
  locate: ($) => $['core-roster-locate'],
  chat: ($) => $['core-roster-chat'],
  hide: ($) => $['core-roster-hide'],
  retrySync: ($) => $['core-roster-retry-sync'],
  cancelStart: ($) => $['core-roster-cancel-start'],
  saveStop: ($) => $['core-roster-save-stop'],
  retryStop: ($) => $['core-roster-retry-stop'],
};

export const platformExtra: Record<string, AppSelector> = {
  themeFailed: ($) => $['platform-extra-theme-failed'],
  chooseAssetRole: ($) => $['platform-extra-choose-asset-role'],
  invalidEntry: ($) => $['platform-extra-invalid-entry'],
  chooseRole: ($) => $['platform-extra-choose-role'],
  enableDesktop: ($) => $['platform-extra-enable-desktop'],
  missingRole: ($) => $['platform-extra-missing-role'],
  missingVersion: ($) => $['platform-extra-missing-version'],
  fixedVersion: ($) => $['platform-extra-fixed-version'],
  capacityFull: ($) => $['platform-extra-capacity-full'],
  starting: ($) => $['platform-extra-starting'],
  cancelled: ($) => $['platform-extra-cancelled'],
  started: ($) => $['platform-extra-started'],
  checking: ($) => $['platform-extra-checking'],
  identified: ($) => $['platform-extra-identified'],
  extension: ($) => $['platform-extra-extension'],
  character: ($) => $['platform-extra-character'],
  updateAccepted: ($) => $['platform-extra-update-accepted'],
  themeFallback: ($) => $['platform-extra-theme-fallback'],
  themeLoadFallback: ($) => $['platform-extra-theme-load-fallback'],
  themeFontFallback: ($) => $['platform-extra-theme-font-fallback'],
  fallbackCompanion: ($) => $['platform-extra-fallback-companion'],
  companionActive: ($) => $['platform-extra-companion-active'],
  waitingForRole: ($) => $['platform-extra-waiting-for-role'],
  collectionScene: ($) => $['platform-extra-collection-scene'],
  sceneStart: ($) => $['platform-extra-scene-start'],
  sceneHint: ($) => $['platform-extra-scene-hint'],
  sceneCards: ($) => $['platform-extra-scene-cards'],
  retryQuit: ($) => $['platform-extra-retry-quit'],
  openingGraph: ($) => $['platform-extra-opening-graph'],
  openingPackages: ($) => $['platform-extra-opening-packages'],
  identifying: ($) => $['platform-extra-identifying'],
  identifiedMedia: ($) => $['platform-extra-identified-media'],
  mediaSummary: ($) => $['platform-extra-media-summary'],
  mediaName: ($) => $['platform-extra-media-name'],
  mediaScope: ($) => $['platform-extra-media-scope'],
  roleOnly: ($) => $['platform-extra-role-only'],
  shared: ($) => $['platform-extra-shared'],
  bindRole: ($) => $['platform-extra-bind-role'],
  collection: ($) => $['platform-extra-collection'],
  previewBinding: ($) => $['platform-extra-preview-binding'],
  mediaInstalled: ($) => $['platform-extra-media-installed'],
  mediaSaved: ($) => $['platform-extra-media-saved'],
  installMedia: ($) => $['platform-extra-install-media'],
  pendingMedia: ($) => $['platform-extra-pending-media'],
  historyUnavailable: ($) => $['platform-extra-history-unavailable'],
  chooseVersion: ($) => $['platform-extra-choose-version'],
  manageGroups: ($) => $['platform-extra-manage-groups'],
  groupPlaceholder: ($) => $['platform-extra-group-placeholder'],
  groupAdded: ($) => $['platform-extra-group-added'],
  addGroup: ($) => $['platform-extra-add-group'],
};

export const settingsFields: Record<string, AppSelector> = {
  height: ($) => $['core-settings-field-height'],
  cursorScale: ($) => $['core-settings-field-cursor-scale'],
  performanceMode: ($) => $['core-settings-field-performance-mode'],
  edgePeekMode: ($) => $['core-settings-field-edge-peek-mode'],
  alwaysOnTop: ($) => $['core-settings-field-always-on-top'],
  lockPosition: ($) => $['core-settings-field-lock-position'],
  lockSize: ($) => $['core-settings-field-lock-size'],
  toolbarAutoHide: ($) => $['core-settings-field-toolbar-auto-hide'],
  displayId: ($) => $['core-settings-field-display-id'],
  activityArea: ($) => $['core-settings-field-activity-area'],
  clickThrough: ($) => $['core-settings-field-click-through'],
  focusMode: ($) => $['core-settings-field-focus-mode'],
  startPanel: ($) => $['core-settings-field-start-panel'],
  voiceSound: ($) => $['core-settings-field-voice-sound'],
  voiceVolume: ($) => $['core-settings-field-voice-volume'],
  sceneSound: ($) => $['core-settings-field-scene-sound'],
  behaviorMode: ($) => $['core-settings-field-behavior-mode'],
  careMode: ($) => $['core-settings-field-care-mode'],
  proactive: ($) => $['core-settings-field-proactive'],
  autoSleep: ($) => $['core-settings-field-auto-sleep'],
  sleepStart: ($) => $['core-settings-field-sleep-start'],
  sleepEnd: ($) => $['core-settings-field-sleep-end'],
  adultMode: ($) => $['core-settings-field-adult-mode'],
  sceneAutoBody: ($) => $['core-settings-field-scene-auto-body'],
  outfit: ($) => $['core-settings-field-outfit'],
  pose: ($) => $['core-settings-field-pose'],
  headwear: ($) => $['core-settings-field-headwear'],
  waist: ($) => $['core-settings-field-waist'],
  shoes: ($) => $['core-settings-field-shoes'],
  expression: ($) => $['core-settings-field-expression'],
};

export const settingsOptions: Record<string, AppSelector> = {
  'performanceMode.economy': ($) => $['core-settings-option-performance-mode-economy'],
  'performanceMode.balanced': ($) => $['core-settings-option-performance-mode-balanced'],
  'performanceMode.smooth': ($) => $['core-settings-option-performance-mode-smooth'],
  'edgePeekMode.horizontal': ($) => $['core-settings-option-edge-peek-mode-horizontal'],
  'edgePeekMode.upward': ($) => $['core-settings-option-edge-peek-mode-upward'],
  'activityArea.screen': ($) => $['core-settings-option-activity-area-screen'],
  'activityArea.bottom': ($) => $['core-settings-option-activity-area-bottom'],
  'activityArea.nearby': ($) => $['core-settings-option-activity-area-nearby'],
  'behaviorMode.fixed': ($) => $['core-settings-option-behavior-mode-fixed'],
  'behaviorMode.free': ($) => $['core-settings-option-behavior-mode-free'],
  'careMode.light': ($) => $['core-settings-option-care-mode-light'],
  'careMode.standard': ($) => $['core-settings-option-care-mode-standard'],
  'displayId.auto': ($) => $['core-settings-option-display-id-auto'],
  'expression.auto': ($) => $['core-settings-option-expression-auto'],
};

export const platformSettingsTabs: Record<string, AppSelector> = {
  desktop: ($) => $['core-settings-tabs-platform-desktop'],
  sound: ($) => $['core-settings-tabs-platform-sound'],
  links: ($) => $['core-settings-tabs-platform-links'],
  connections: ($) => $['core-settings-tabs-platform-connections'],
};

export const roleSettingsTabs: Record<string, AppSelector> = {
  desktop: ($) => $['core-settings-tabs-role-desktop'],
  persona: ($) => $['core-settings-tabs-role-persona'],
  worldbook: ($) => $['core-settings-tabs-role-worldbook'],
  behavior: ($) => $['core-settings-tabs-role-behavior'],
  character: ($) => $['core-settings-tabs-role-character'],
  series: ($) => $['core-settings-tabs-role-series'],
  assets: ($) => $['core-settings-tabs-role-assets'],
  models: ($) => $['core-settings-tabs-role-models'],
  proactive: ($) => $['core-settings-tabs-role-proactive'],
  content: ($) => $['core-settings-tabs-role-content'],
};

export const packageTypes: Record<string, AppSelector> = {
  character: ($) => $['package-ui-type-character'],
  'asset-extension': ($) => $['package-ui-type-asset-extension'],
  'function-plugin': ($) => $['package-ui-type-function-plugin'],
  'engine-update': ($) => $['package-ui-type-engine-update'],
};

export const packageStates: Record<string, AppSelector> = {
  active: ($) => $['package-ui-state-active'],
  inactive: ($) => $['package-ui-state-inactive'],
  running: ($) => $['package-ui-state-running'],
  stopped: ($) => $['package-ui-state-stopped'],
  'restart-required': ($) => $['package-ui-state-restart-required'],
  ready: ($) => $['package-ui-state-ready'],
  'permission-required': ($) => $['package-ui-state-permission-required'],
  'publisher-revoked': ($) => $['package-ui-state-publisher-revoked'],
  applied: ($) => $['package-ui-state-applied'],
  'stable-entry-required': ($) => $['package-ui-state-stable-entry-required'],
  'source-incompatible': ($) => $['package-ui-state-source-incompatible'],
  'update-failed': ($) => $['package-ui-state-update-failed'],
  'verification-failed': ($) => $['package-ui-state-verification-failed'],
};

export const packageErrors: Record<string, AppSelector> = {
  'pkg-in-use': ($) => $['package-errors-pkg-in-use'],
  'pkg-dependency-missing': ($) => $['package-errors-pkg-dependency-missing'],
  'pkg-version-conflict': ($) => $['package-errors-pkg-version-conflict'],
  'pkg-required-by-installed': ($) => $['package-errors-pkg-required-by-installed'],
  'pkg-required-by-active': ($) => $['package-errors-pkg-required-by-active'],
  'pkg-host-incompatible': ($) => $['package-errors-pkg-host-incompatible'],
  'pkg-untrusted-publisher': ($) => $['package-errors-pkg-untrusted-publisher'],
  'pkg-permission-required': ($) => $['package-errors-pkg-permission-required'],
  'pkg-revision-conflict': ($) => $['package-errors-pkg-revision-conflict'],
  'pkg-preview-expired': ($) => $['package-errors-pkg-preview-expired'],
  'pkg-object-changed': ($) => $['package-errors-pkg-object-changed'],
  'pkg-stable-entry-required': ($) => $['package-errors-pkg-stable-entry-required'],
  'pkg-output-exists': ($) => $['package-errors-pkg-output-exists'],
  'pkg-private-content': ($) => $['package-errors-pkg-private-content'],
  'pkg-private-file': ($) => $['package-errors-pkg-private-file'],
  'pkg-plugin-settings-conflict': ($) => $['package-errors-pkg-plugin-settings-conflict'],
  'pkg-plugin-settings': ($) => $['package-errors-pkg-plugin-settings'],
  'pkg-resource-referenced': ($) => $['package-errors-pkg-resource-referenced'],
  'pkg-plugin-data-owner-unknown': ($) => $['package-errors-pkg-plugin-data-owner-unknown'],
  'pkg-publisher-conflict': ($) => $['package-errors-pkg-publisher-conflict'],
  'pkg-plugin-data-owner-not-orphan': ($) => $['package-errors-pkg-plugin-data-owner-not-orphan'],
  'pkg-plugin-data-owner-changed': ($) => $['package-errors-pkg-plugin-data-owner-changed'],
  'pkg-update-staged': ($) => $['package-errors-pkg-update-staged'],
  'pkg-legacy-media-changed': ($) => $['package-errors-pkg-legacy-media-changed'],
  'pkg-story-version-conflict': ($) => $['package-errors-pkg-story-version-conflict'],
  'pkg-update-transfer-root': ($) => $['package-errors-pkg-update-transfer-root'],
  'pkg-disk-space': ($) => $['package-errors-pkg-disk-space'],
  'pkg-registry-capacity': ($) => $['package-errors-pkg-registry-capacity'],
};

export const packageMaintenanceReasons: Record<string, AppSelector> = {
  ready: ($) => $['package-maintenance-reason-ready'],
  'missing-package': ($) => $['package-maintenance-reason-missing-package'],
  'package-mismatch': ($) => $['package-maintenance-reason-package-mismatch'],
  'data-incompatible': ($) => $['package-maintenance-reason-data-incompatible'],
  active: ($) => $['package-maintenance-reason-active'],
  'existing-data': ($) => $['package-maintenance-reason-existing-data'],
  'missing-profile': ($) => $['package-maintenance-reason-missing-profile'],
  'missing-character': ($) => $['package-maintenance-reason-missing-character'],
};

export const packageIntegrity: Record<string, AppSelector> = {
  complete: ($) => $['package-maintenance-integrity-complete'],
  different: ($) => $['package-maintenance-integrity-different'],
  missing: ($) => $['package-maintenance-integrity-missing'],
  invalid: ($) => $['package-maintenance-integrity-invalid'],
};

export const packageAuthorFields: Record<string, AppSelector> = {
  packageId: ($) => $['package-author-field-package-id'],
  publisherId: ($) => $['package-author-field-publisher-id'],
  name: ($) => $['package-author-field-name'],
  version: ($) => $['package-author-field-version'],
  license: ($) => $['package-author-field-license'],
  host: ($) => $['package-author-field-host'],
};

export const packageAuthorKinds: Record<string, AppSelector> = {
  media: ($) => $['package-author-kinds-media'],
  appearance: ($) => $['package-author-kinds-appearance'],
  theme: ($) => $['package-author-kinds-theme'],
  story: ($) => $['package-author-kinds-story'],
};

export const packagePluginErrors: Record<string, AppSelector> = {
  'pkg-task-schedule-damaged': ($) => $['package-diagnostics-plugin-error-pkg-task-schedule-damaged'],
  'pkg-task-schedule-clock': ($) => $['package-diagnostics-plugin-error-pkg-task-schedule-clock'],
  'pkg-task-schedule-failed': ($) => $['package-diagnostics-plugin-error-pkg-task-schedule-failed'],
  'pkg-task-failed': ($) => $['package-diagnostics-plugin-error-pkg-task-failed'],
  'pkg-plugin-exited': ($) => $['package-diagnostics-plugin-error-pkg-plugin-exited'],
};

export const packageCommands: Record<string, AppSelector> = {
  'select-import-files': ($) => $['package-diagnostics-command-select-import-files'],
  preview: ($) => $['package-diagnostics-command-preview'],
  folder: ($) => $['package-diagnostics-command-folder'],
  install: ($) => $['package-diagnostics-command-install'],
  verify: ($) => $['package-diagnostics-command-verify'],
};

export const packageStatuses: Record<string, AppSelector> = {
  succeeded: ($) => $['package-diagnostics-status-succeeded'],
  failed: ($) => $['package-diagnostics-status-failed'],
  cancelled: ($) => $['package-diagnostics-status-cancelled'],
};

export const packageChecks: Record<string, AppSelector> = {
  'installed-metadata': ($) => $['package-diagnostics-check-installed-metadata'],
  'installed-payload': ($) => $['package-diagnostics-check-installed-payload'],
  'installed-archive': ($) => $['package-diagnostics-check-installed-archive'],
};

export const views: Record<string, AppSelector> = {
  mode: ($) => $['core-view-mode'],
  cards: ($) => $['core-view-cards'],
  list: ($) => $['core-view-list'],
  breadcrumb: ($) => $['core-view-breadcrumb'],
};

export function translateKnown(
  t: AppTranslate,
  selectors: Record<string, AppSelector>,
  id: string,
  fallback: string,
  options?: Record<string, unknown>,
) {
  return Object.hasOwn(selectors, id) ? t(selectors[id], options) : fallback;
}

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {freeze}=require('./contracts.cjs');
// Policy inventory only: no directory migration, cleanup or AppData discovery.
const categories=freeze({
  memory:{owner:'instance',cleanup:'release-references',backup:'none',publish:false},
  runTemporary:{owner:'run',cleanup:'verify-inactive-owner-first',backup:'none',publish:false},
  derivedCache:{owner:'cache-service',cleanup:'version-and-quota',backup:'none',publish:false},
  persistent:{owner:'profile-or-core-repository',cleanup:'explicit-user-action',backup:'selected-groups',publish:false},
  authorAssets:{owner:'author-project',cleanup:'explicit-user-action',backup:'selected-art-only',publish:false},
  recovery:{owner:'transaction-coordinator',cleanup:'verified-transaction-complete',backup:'separate-recovery-policy',publish:false},
  diagnostics:{owner:'run-log-writer',cleanup:'owned-run-rotation-or-explicit-clear',backup:'separate-opt-in-export',publish:false},
  external:{owner:'external-service',cleanup:'disconnect-only',backup:'external-service-policy',publish:false}
});
const inventory=freeze([
  {paths:['Canvas/player/timers/controllers'],category:'memory'},
  {paths:['QA smoke fixtures','preview temporary files','packaging staging'],category:'runTemporary'},
  {paths:['Electron Cache/GPUCache','derived art/thumbnail cache'],category:'derivedCache'},
  {paths:['state.json','companion.json','journal/','worldbook.json','touch-library.json','shared-settings.json','credentials/','character-library/registry.json'],category:'persistent'},
  {paths:['platform-profiles.json'],category:'persistent',backup:'core-metadata-only'},
  {paths:['desket.db','desket.db-wal','desket.db-shm','desket.db-journal'],category:'persistent',backup:'profile-database'},
  {paths:['toolbar-layout.json'],category:'persistent',backup:'per-character-state-including-regional-badge-offsets'},
  {paths:['platform-settings.json','platform-credentials/','profile-settings.json','companion-qq-official-secret.bin'],category:'persistent',backup:'role-preferences-only-no-connection-transfer'},
  {paths:['platform-settings.json#graphRelations'],category:'persistent',backup:'local-platform-only-excluded-from-individual-role-backups'},
  {paths:['platform-settings.json#graphProfiles'],category:'persistent',backup:'local-platform-only-excluded-from-individual-role-backups'},
  {paths:['platform-settings.json#graphViews'],category:'persistent',backup:'local-platform-only-excluded-from-individual-role-backups'},
  {paths:['collection-worldbook.json','collection-worldbook.json.*'],category:'persistent',owner:'platform-repository',backup:'explicit-collection-export-no-role-transfer'},
  {paths:['multi-chat-workspace.json','multi-chat-workspace.json.*','multi-chat-before-restore-*.json','multi-chat-backup.json'],category:'persistent',owner:'isolated-multi-chat-mvp',contents:['shared-chat','confirmed-memory-receipts','autonomy-interval','sidebar-font-and-collapse','encrypted-chat-connections'],backup:'explicit-shared-chat-backup-no-connections-no-individual-role-transfer'},
  {paths:['multi-chat/','multi-chat/workspace.json.*','multi-chat/before-restore-*.json','*.pet-multi-chat-backup'],category:'persistent',owner:'platform-shared-chat',contents:['shared-chat','profile-bound-confirmation-receipts','autonomy-exclusions-and-frequency','sidebar-preferences'],backup:'explicit-shared-chat-backup-no-personal-memory-no-connections; restore-disables-autonomy'},
  {paths:['graph-views.json'],category:'persistent',backup:'local-platform-only-excluded-from-individual-role-backups'},
  {paths:['model-routing-v1.json','memory-catalog-v1.json'],category:'persistent',backup:'separate-shared-memory-backup-no-role-transfer'},
  {paths:['memory-index-v1/'],category:'derivedCache',backup:'rebuildable-versioned-float32-cache-256MB-quota'},
  {paths:['platform-assets/'],category:'authorAssets',backup:'separate-content-library-export'},
  // The package-manager boundary includes temporary plugin restore candidates.
  {paths:['package-manager/','*.petpkg','*.petpkg.sha256','*.petpkg.ready.json','*.pet-package-snapshot','*.pet-plugin-data-backup'],category:'persistent',backup:'package-snapshot-is-metadata-only; plugin-data-backup-is-explicit-and-private; no-trust-transfer'},
  {paths:['package-manager-transfer-*/'],category:'runTemporary',backup:'never'},
  {paths:['story-studio/library/','story-studio/progress/','*.pet-project','*.pet-story','*.pet-story-backup'],category:'authorAssets',backup:'explicit-story-library-backup-and-project-export'},
  {paths:['creative-studio/assets/','creative-studio/snapshots/','creative-studio/workspace.json','*.pet-art-project','*.pet-creative-backup'],category:'authorAssets',owner:'platform-creative-workbench',backup:'explicit-self-contained-author-project-backup-only; excluded-from-character-backups'},
  {paths:['creative-studio/desktop-preview/','creative-studio/build-*/','creative-studio/validate-*/'],category:'runTemporary',owner:'platform-creative-preview',backup:'never; isolated-no-user-credentials'},
  {paths:['workshop/projects/','workshop/images/','workshop/appearance-edits.json','pack.json','packs/','expression-labels.json'],category:'authorAssets'},
  {paths:['restore-pending.json','restore-backups/','*.damaged','save *.tmp / *.bak'],category:'recovery'},
  {paths:['character-library/.failed-import-*/'],category:'recovery',backup:'separate-resource-import-recovery'},
  {paths:['update-install.json','update-staging.lock','update-staging/','update-transactions/'],category:'recovery',backup:'separate-engine-update-recovery'},
  {paths:['update-state/selection.json','update-state/selection.prev.json','update-state/builds/','update-state/bootstrap.json','update-transactions/*/NNN-PHASE.json'],category:'recovery',backup:'separate-engine-update-recovery'},
  {paths:['update-state/runtime/*/health-*/session/Local State'],category:'recovery',backup:'private-dpapi-wrapped-key-context-never-role-backup'},
  {paths:['model-logs.json','platform-diagnostics/'],category:'diagnostics'},
  {paths:['user-managed OneBot services and other external service sessions'],category:'external'}
]);
const DIAGNOSTIC_DIRECTORY='platform-diagnostics';
function diagnosticPath(file){return /(?:^|\/)(?:platform-diagnostics)(?:[.-][^/]*)?(?:\/|$)/i.test(String(file).replace(/\\/g,'/'));}
function profileMetadataPath(file){return /(?:^|\/)platform-profiles(?:[.-][^/]*)?(?:\/|$)/i.test(String(file).replace(/\\/g,'/'));}
function extendedMemoryPath(file){return /(?:^|\/)(?:model-routing-v1\.json|memory-catalog-v1\.json|memory-index-v1)(?:[.\/-]|$)|\.pet-memory-backup(?:[.-].*)?$/i.test(String(file).replace(/\\/g,'/'));}
function updateRecoveryPath(file){return /(?:^|\/)update-(?:install|staging|transactions|selection|health|source|state)(?:[.-][^/]*)?(?:\/|$)/i.test(String(file).replace(/\\/g,'/'));}
function storyDataPath(file){const value=String(file).replace(/\\/g,'/');if(/(?:^|\/)src\/story-studio\//i.test(value))return false;return /(?:^|\/)(?:story-studio|desketstorystudio|bunjistorystudio)(?:[.-][^/]*)?\//i.test(value)||/\.pet-(?:project|story(?:-backup)?)(?:[.-].*)?$/i.test(value);}
function cleanupDecision(category,proof={}){
  if(!Object.hasOwn(categories,category))return 'retain-unknown';
  if(category==='memory')return 'release-references';
  if(category==='external')return 'disconnect-only';
  if(proof.active===true)return 'retain-active';
  if(category==='runTemporary'&&proof.inactiveOwnerVerified===true)return 'eligible-owned-temporary';
  if(category==='derivedCache'&&proof.inactiveOwnerVerified===true&&proof.versionOrQuotaExpired===true)return 'eligible-owned-cache';
  if(category==='recovery'&&proof.inactiveOwnerVerified===true&&proof.transactionComplete===true)return 'eligible-completed-recovery';
  if(['persistent','authorAssets','diagnostics'].includes(category)&&proof.userConfirmed===true)return 'explicit-action-required';
  return 'retain-insufficient-evidence';
}
function collectionWorldbookPath(file){return /(?:^|\/)collection-worldbook(?:[.-][^/]*)?(?:\/|$)/i.test(String(file).replace(/\\/g,'/'));}
function multiChatPath(file){return /(?:^|\/)multi-chat(?:[.-][^/]*)?(?:\/|$)|\.pet-multi-chat-backup(?:[.-].*)?$/i.test(String(file).replace(/\\/g,'/'));}
function graphViewPath(file){return /(?:^|\/)graph-views\.json(?:[.\/-]|$)/i.test(String(file).replace(/\\/g,'/'));}
function packageDataPath(file){return /(?:^|\/)package-manager(?:[.-][^/]*)?(?:\/|$)|\.(?:petpkg|pet-package-snapshot|pet-plugin-data-backup)(?:[.-].*)?$/i.test(String(file).replace(/\\/g,'/'));}
module.exports={categories,inventory,collectionWorldbookPath,multiChatPath,DIAGNOSTIC_DIRECTORY,diagnosticPath,profileMetadataPath,graphViewPath,updateRecoveryPath,storyDataPath,extendedMemoryPath,packageDataPath,cleanupDecision};

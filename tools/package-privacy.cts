// @ts-nocheck — Existing JavaScript contracts need explicit types.
/* oxlint-disable eslint/no-useless-escape, unicorn/prefer-string-starts-ends-with */
// Shared policy for staging, package verification and final ZIP verification.
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const runtimeSources = require('./runtime-sources.json');
const dataPaths = require('../src/shared/contracts/data-paths.ts');
const rendererFiles = require('../src/desktop/renderer-pages.json');
const rendererWindows = new Set(['dist/renderer/windows']);
const rendererTemplates = new Set();
const rendererPaths = new Map();
for (const [group, files] of Object.entries(rendererFiles)) {
  const base = 'dist/renderer/windows/' + group;
  rendererWindows.add(base);
  for (const file of [...files, 'manifest.json']) {
    const parts = file.split('/');
    for (let i = 1; i <= parts.length; i++) rendererWindows.add(base + '/' + parts.slice(0, i).join('/'));
    if (file === 'manifest.json') continue;
    rendererPaths.set(base + '/' + file, 'src/' + file);
    if (file.endsWith('.html')) {
      rendererPaths.set('src/renderer/' + group + '/' + file, 'src/' + file);
      rendererTemplates.add('src/' + file);
    }
  }
}
for (const file of ['delete-card.mjs','delete-card.mts','engine-entry.ts','main.tsx']) {
  rendererPaths.set('src/renderer/workshop/story-studio/' + file, 'src/story-studio/' + file);
}
const runtimePaths = new Map();
const legacyRuntimeFiles = new Set();
const runtimeDirectories = new Set();
for (const [output, source] of Object.entries(runtimeSources)) {
  const legacy = 'src/' + output.slice('dist/runtime/'.length);
  runtimePaths.set(source, legacy);
  runtimePaths.set(output, legacy);
  legacyRuntimeFiles.add(legacy);
  for (let dir = path.posix.dirname(output); dir.startsWith('dist/runtime'); dir = path.posix.dirname(dir)) {
    runtimeDirectories.add(dir);
  }
}
const SCENARIO_ART = new Map();
const TOOLBAR_BADGES=new Map(Object.entries(require('./public-toolbar-badges.json')));
const TITLE_ART = new Map();

// These dependencies ship sizeable authoring docs, TypeScript sources and even
// credential-bearing test fixtures. Admit their runtime distributions and legal
// notices only; every admitted byte still passes the normal privacy scanner.
const RUNTIME_ONLY_DEPENDENCIES=new Set(['gifuct-js','js-binary-schema-parser','ai','ajv','minisearch','zod','@ai-sdk/gateway','@ai-sdk/provider','@ai-sdk/provider-utils','@ai-sdk/openai-compatible','@vercel/oidc','@standard-schema/spec','@workflow/serde','eventsource-parser','undici','json-schema','fast-deep-equal','fast-uri','json-schema-traverse','require-from-string','semver','yazl','buffer-crc32','quickjs-emscripten-core','@jitl/quickjs-wasmfile-release-sync','@jitl/quickjs-ffi-types','@tencent-connect/qqbot-nodejs','@tencent-connect/qqbot-connector','qrcode-terminal','ws']);
function dependencyRuntimeFile(file){
  const match=normalize(file).match(/^node_modules\/((?:@[^/]+\/)?[^/]+)(?:\/(.*))?$/);
  if(!match||!RUNTIME_ONLY_DEPENDENCIES.has(match[1]))return true;
  const relative=match[2]||'';if(!relative)return true;
  if(relative==='node_modules')return true;
  if(relative.startsWith('node_modules/'))return dependencyRuntimeFile(relative);
  if(/^(?:package\.json|licen[cs]e(?:[.-][\w-]+)?|notice(?:[.-][\w-]+)?)$/i.test(relative))return true;
  const zod=match[1]==='zod';
  if(/^(?:index(?:-fetch)?|compile|react|browser|wrapper)\.[cm]?js$/.test(relative))return true;
  const folders=match[1]==='semver'?/^(?:classes|functions|internal|ranges)(?:\/|$)/:zod?/^(?:v3|v4|v4-mini|mini|locales)(?:\/|$)/:/^(?:dist|lib|es6)(?:\/|$)/;
  if(!folders.test(relative)||/(?:^|\/)(?:__tests__|tests?|spec|__fixtures__|fixtures|docs?|examples?|benchmarks?)(?:\/|$)|\.(?:test|spec)\.[cm]?js$/i.test(relative))return false;
  return !path.posix.extname(relative)||/\.(?:[cm]?js|json|wasm)$/.test(relative);
}
// A computed token is not a literal secret. Accept only variable/property
// references with fixed protocol separators, never string literals, calls,
// fallbacks or arbitrary static prefixes/suffixes inside the interpolation.
const CREDENTIAL_REFERENCE='\\$\\{[A-Za-z_$][\\w$]*(?:\\.[A-Za-z_$][\\w$]*)*\\}';
const DYNAMIC_CREDENTIAL=new RegExp('^(?:(?:Bearer|QQBot) )?'+CREDENTIAL_REFERENCE+'(?:[.:-]'+CREDENTIAL_REFERENCE+')*[.:-]?$');

// Exact SHA-256 fingerprints of the four loopback-only smoke credentials in main.cjs.
const SMOKE_CREDENTIALS = new Set([
  'b317af879514ab4d36ae508eba97afd3b3a585bb38b2fb7ac9765d0ffb8120fd',
  '8716eb751c4c1626f06a83a7542b42ea79343f8ec81d2c40b5e4b615f5af2a30',
  '4f6ed000e47dbc79ec94bc687bb9fdae4aae726ba87a491da48d80076ba63faa',
  'aa6ab55f20ee85d75a649a52d016ee07fff8184e6b97540717e4c1c7bb1a1573',
]);

const PUBLIC_DOCS = new Set([
  'contributing/README.md',
  'contributing/sync-services.md',
  'logging.md',
  'contributing/release.md',
  'user-guide.md',
  'package-management.md',
  'package-skills/desket-guide/SKILL.md',
  'package-skills/desket-pack/SKILL.md',
  'package-skills/desket-pack/references/authoring.md',
  'package-skills/desket-story-extract/SKILL.md',
  'package-skills/desket-story-extract/references/source-evidence.md',
  'package-skills/desket-timeline/SKILL.md',
  'package-skills/desket-timeline/references/story-timeline.md',
  'package-skills/desket-timeline/references/story-conditions.md',
  'package-skills/desket-timeline/references/timeline-example.json',
  'package-skills/desket-worldbook/SKILL.md',
  'package-skills/desket-worldbook/references/collection-worldbook.md',
  'package-skills/desket-character-card/SKILL.md',
  'package-skills/desket-character-card/references/character-state.md',
  'package-skills/desket-character-card/references/story-states-example.json',
  'package-skills/desket-story-review/SKILL.md',
  'story/source-evidence.md',
  'story/story-timeline.md',
  'story/story-conditions.md',
  'story/character-state.md',
  'story-examples/romance-branches/story-states.json',
  'story-examples/romance-branches/timeline.json',
  'package-plugin-sdk.md',
  'package-schemas-v4.json',
  'package-sdk/pet-sdk.d.ts',
  'package-examples/README.md',
  'package-examples/character/manifest.json',
  'package-examples/character/payload/character-pack.json',
  'package-examples/character/payload/body.png',
  'package-examples/character/payload/appearance.json',
  'package-examples/character/payload/profile.json',
  'package-examples/character/payload/persona.json',
  'package-examples/character/payload/appearance-rules.json',
  'package-examples/character/payload/interaction-rules.json',
  'package-examples/character/payload/behavior.json',
  'package-examples/collection/manifest.json',
  'package-examples/collection/payload/collection.json',
  'package-examples/collection/payload/relations.json',
  'package-examples/collection/payload/lore.json',
  'package-examples/collection/payload/timeline.json',
  'package-examples/collection/payload/theme.json',
  'package-examples/collection/payload/ui.json',
  'package-examples/media/manifest.json',
  'package-examples/media/payload/scene.png',
  'package-examples/media/payload/silence.wav',
  'package-examples/animation/manifest.json',
  'package-examples/animation/payload/character-pack.json',
  'package-examples/animation/payload/appearance.json',
  'package-examples/animation/payload/rules.json',
  'package-examples/animation/payload/blink.gif',
  'package-examples/theme/manifest.json',
  'package-examples/theme/payload/theme.json',
  'package-examples/counter/manifest.json',
  'package-examples/counter/payload/main.js',
  'package-examples/summary/manifest.json',
  'package-examples/summary/payload/main.js',
  'package-examples/task/manifest.json',
  'package-examples/task/payload/main.js',
  'package-examples/settings/manifest.json',
  'package-examples/settings/payload/main.js',
  'package-examples/scoped-storage/manifest.json',
  'package-examples/scoped-storage/payload/main.js',
  'package-examples/provider/manifest.json',
  'package-examples/provider/payload/main.js',
  'package-examples/provider-client/manifest.json',
  'package-examples/provider-client/payload/main.js',
  'package-examples/interaction/manifest.json',
  'package-examples/interaction/payload/main.js',
  'package-examples/LICENSE',
  'character-pack-format.md',
  'guide/appearance.mdx',
  'guide/backup-update.mdx',
  'guide/character.mdx',
  'guide/chat.mdx',
  'guide/desktop.mdx',
  'guide/dialogue-library.mdx',
  'guide/images.json',
  'guide/images/appearance.png',
  'guide/images/memory.png',
  'guide/images/quick-chat-api.png',
  'guide/images/quick-chat-input.png',
  'guide/images/quick-chat-save.png',
  'guide/images/quick-daily.png',
  'guide/images/quick-home.png',
  'guide/index.html',
  'guide/index.mdx',
  'guide/logs.mdx',
  'guide/memory-events.mdx',
  'guide/models.mdx',
  'guide/navigation.json',
  'guide/quick-start.mdx',
  'guide/troubleshooting.mdx',
  'guide/voice.mdx',
  'guide/workshop.mdx',
]);
const AUTHOR_DOCS = new Set([...PUBLIC_DOCS].filter(file => file.startsWith('package-') || file.startsWith('story/') || file.startsWith('story-examples/') || [
  'user-guide.md',
  'logging.md',
  'character-pack-format.md',
  'contributing/README.md',
  'contributing/sync-services.md',
  'contributing/release.md',
].includes(file)));
// Minimal offline authoring kit shipped with desktop binaries: AI skills, v4 schema,
// and the minimal character + collection example pair.
const PC_DELIVERY_DOCS = new Set([...PUBLIC_DOCS].filter(file =>
  file.startsWith('package-skills/') ||
  file === 'package-schemas-v4.json' ||
  file === 'package-examples/LICENSE' ||
  file.startsWith('package-examples/character/') ||
  file.startsWith('package-examples/collection/')
));
// Reviewed documentation screenshots; changed bytes require a fresh review.
const PUBLIC_DOC_ASSETS = new Map([
  ['guide/images/appearance.png', '01ff1f18b3f3dbd3f0b4a5d8d8fd3f34188b5b623d152487d9ee40d27e8bae47'],
  ['guide/images/memory.png', 'd3c646ff091cc4c9431a3d919288477e6fee26be4625e41e68ef634d03ff1c62'],
  ['guide/images/quick-chat-api.png', '228fb5470abbf9c221576280d8bb60e08dd8c0f1d5aaa18b06c4973846f36696'],
  ['guide/images/quick-chat-input.png', '0b8e40bc8c0379c6e11d01a99fee3b3d81bfaebbb027ac26a141e5f739bd21b9'],
  ['guide/images/quick-chat-save.png', '4e40bc7add3f30e667de77a67ee1646ec7b7fe710abfb29bf3b4b7aecb875e5d'],
  ['guide/images/quick-daily.png', '12d7146a7d7b7dfa83b5683b24cc757b1edda0ac995acb2f0c1dc6b29a3f97d7'],
  ['guide/images/quick-home.png', '5bd4fa67ace0be074e6b830a73a3d8b0c13558db49f444b0583f7f3bf88140e1'],
]);
// Browser/shared .js modules under dist/runtime/ that are directly required by Bun/Node runtime.
const RUNTIME_SHARED_SCRIPTS = new Set([
  'dist/runtime/anchors.js',
  'dist/runtime/appearance-playback.js',
  'dist/runtime/chat-input-core.js',
  'dist/runtime/composition.js',
  'dist/runtime/desktop-interaction.js',
  'dist/runtime/edge-emerge-motion.js',
  'dist/runtime/edge-motion.js',
  'dist/runtime/edge-peek.js',
  'dist/runtime/expression-labels.js',
  'dist/runtime/expression.js',
  'dist/runtime/interaction.js',
  'dist/runtime/model-prompts.js',
  'dist/runtime/platform-settings.js',
  'dist/runtime/playback.js',
  'dist/runtime/presentation.js',
  'dist/runtime/sentence-output.js',
  'dist/runtime/voice.js',
  'dist/runtime/workshop-model.js',
]);
const PC_DELIVERY_SRC_FILES = new Set([
  'src',
  'src/desktop',
  'src/desktop/platform-window.json',
  'src/desktop/renderer-pages.json',
  'src/renderer',
  'src/renderer/main',
  'src/renderer/main/platform',
  'src/renderer/main/platform/components',
  'src/renderer/main/platform/components/shadcn-LICENSE.txt',
]);
const normalize = file => file.replaceAll('\\', '/').replace(/^\/+/, '');
// Reviewed bundled artwork, not a wildcard exemption for workshop/user images.
const BUILTIN_ROLE_ASSETS = new Map([
  ['assets/workshop/user-1b6d14c8b279f0e3e0c69967ad398dc9.png', '1b6d14c8b279f0e3e0c69967ad398dc9af3ae751bd21af8fed75359d6b8a29c2'],
  ['assets/workshop/user-d01a076fadf31b5b967669e497cf82c8.png', 'd01a076fadf31b5b967669e497cf82c8a9dc576ecdeffe136742440d63784ae7'],
]);
function builtinAsset(file) {
  const relative = normalize(file).replace(/^(?:[^/]+\/)?(?:Desket|ExampleCharacterPet)-win32-x64\/resources\/app\//, '');
  return BUILTIN_ROLE_ASSETS.has(relative) ? relative : null;
}

// Add new persisted user data names/directories here, with a regression fixture.
function isPrivate(file) {
  const normalized=normalize(file);
  if (/(?:^|\/)local storage(?:[._-].*)?(?:\/|$)/i.test(normalized)) return true;
  if (normalized.split('/').includes('示例角色图包') || /(?:^|\/)tools\/public-original-art\.json$/.test(normalized)) return true;
  if(dataPaths.multiChatPath(file))return true;
  // Includes plugin scoped stores, registry ownership metadata, grants, restore candidates and package-manager-transfer-* handoffs.
  if(dataPaths.packageDataPath(file))return true;
  if(dataPaths.profileMetadataPath(file))return true;
  if(dataPaths.graphViewPath(file))return true;
  // This reviewed module shares its basename with the private staging folder.
  // Recognize both ASAR-relative and editable delivery paths, while checking
  // their ancestors too: private update directories remain private throughout.
  const appLocation=normalized.match(/^((?:.*\/)?resources\/app\/)(.+)$/);
  const relative=appLocation?.[2] ?? normalized;
  const runtimePath=runtimePaths.get(relative) ?? relative;
  const stagingCode=/^src\/platform\/update-(?:staging|selection)\.cjs$/.test(runtimePath);
  const recoveryPath=stagingCode?normalized.slice(0,normalized.lastIndexOf('/')+1)+'implementation.cjs':normalized;
  if(dataPaths.updateRecoveryPath(recoveryPath))return true;
  const storyPath=runtimePaths.has(relative) ? (appLocation?.[1] ?? '') + runtimePath : rendererPaths.get(normalized) ?? normalized;
  if(dataPaths.storyDataPath(storyPath)||dataPaths.extendedMemoryPath(normalized))return true;
  const parts = normalize(file).toLowerCase().split('/');
  const name = parts.at(-1);
  if (/^(?:\.ds_store|thumbs\.db|desktop\.ini)$/i.test(name)) return true;
  if(parts.some(part=>/^collection-worldbooks(?:[.-].*)?$/.test(part)))return true;
  // Settings backup staging can contain incomplete private JSON after interruption.
  if(/^(?:platform|profile)-settings\.json\.bak\.tmp-[^/]+$/i.test(name))return true;
  if(/^toolbar-layout(?:\.json(?:[.-].*)?|\.(?:lock|bak|tmp)(?:[.-].*)?)$/i.test(name))return true;
  // Appearance transition progress/results are session memory only. Reject any accidental diagnostic snapshot, including renamed temporary/backup copies.
  if(parts.some(p=>/^appearance-(?:runtime|results)(?:[.-].*)?$/.test(p)))return true;
  // Shortcuts may now carry an explicit private profile root in Arguments.
  if(/\.lnk(?:[.-].*)?$/i.test(name))return true;
  // OSCrypt context includes a user-bound encrypted key; no renamed backup or
  // temporary copy belongs in either an application or an outer delivery ZIP.
  if(/^local state(?:[.-].*)?$/i.test(name))return true;
  if(parts.some(p=>/^(?:platform-dev-data|local-profile|desket-资料|examplecharacterpetplatformv1dev)(?:[.-].*)?$/.test(p)))return true;
  // The macOS host is a single file at the app root, never a profile directory.
  if(parts.includes('desket') && normalized !== 'desket')return true;
  if(parts.some(part=>part.startsWith('role-migration-')))return true;
  // M0 scoped logs: cover run folders and renamed temporary/backup directories.
  if(parts.some(p=>/^platform-diagnostics(?:[.-].*)?$/.test(p)))return true;
  if(parts.some(p=>/^platform-launch-history(?:[.-].*)?$/.test(p)))return true;
  // Journal retry uses only memory and the existing JSONL/tail-repair files.
  // Include cleanup and renamed repair variants even outside a journal folder.
  if(/\.jsonl(?:[.-].*)?$/i.test(name))return true;
  // Existing restore originals, pending/completed tasks and atomic rollback
  if(/(?:^|\/)assets\/installers(?:\/|$)/i.test(normalize(file)))return true;
  // variants stay private even when a recovery folder or task is renamed.
  // Restore staging and target replacement use uniquely named, possibly incomplete private files.
  if(parts.some(p=>/^restore-backups(?:[.-].*)?$/.test(p))||/^(?:restore-pending|completed-restore)\.json(?:[.-].*)?$/i.test(name)||/\.restore-tmp(?:[.-].*)?$/i.test(name))return true;
  return parts.some(p => /^(?:qa|output|history|user-?data|userdata|journal(?:-test-.*)?|logs?|secrets?|credentials?|platform-(?:credentials|assets)(?:[.-].*)?|restore-backups|backups?|napcat|napcat-runtime(?:[.-].*)?|character-library|characters|\.failed-import(?:[-.].*)?|\.git|__pycache__)$/.test(p)) ||
    // Includes in-progress extension builds and their authored action frames.
    parts.some(p=>/^creative-studio(?:[._-].*)?$/.test(p)) ||
    // Author project archives and their in-progress temporary copies are private.
    /\.(?:pet-art-project|pet-creative-backup|pet-profile-copy|pet-plugin-data-backup)(?:[.-].*)?$/i.test(name) ||
    /^story-dlc(?:[-.].*)?\.json(?:[-.].*)?$/i.test(name) ||
    /^worldbook(?:[-.].*)?\.json(?:[-.].*)?$/i.test(name) ||
    // Collection MVP workspaces/exports are private, including renamed temp copies.
    /^collection-worldbook(?:\.json(?:[.-].*)?|-export(?:[.-].*)?)$/i.test(name) ||
    /^series-worldbook-(?:workspace|export)(?:[.-].*)?$/i.test(name) ||
    /^model-usage\.jsonl?(?:[.-].*)?$/i.test(name) ||
    /\.bunji-backup(?:[-.].*)?$/i.test(name) ||
    /(?:^|\/)workshop\/projects(?:\/|$)|(?:^|\/)packs\/[a-f0-9]+(?:\/|$)/i.test(normalize(file)) ||
    /^(?:\.env(?:\..*)?|credential.*|companion(?:-.*)?\.bin|state\.json|companion\.json(?:[.-].*)?|shared-settings\.json|(?:platform|profile)-settings(?:[.-].*)?\.json(?:[.-].*)?|napcat-admin\.json(?:[.-].*)?|registry\.json|model-logs?\.json|touch-library.*\.json|pack(?:-before-workshop)?\.json|expression-labels\.json|appearance-edits\.json|restore-pending\.json|cookies|login data|history)$/i.test(name) ||
    /\.(?:log|jsonl|db|sqlite3?|pem|key|pk8|pfx|p12|bak|tmp|zip|7z|gz|tgz)$/i.test(name) ||
    /\.(?:db|sqlite3?)-(?:wal|shm|journal)$/i.test(name) ||
    /\.(?:damaged|bak|tmp)(?:[-.]|$)/i.test(name) ||
    /^user-[a-f0-9]+\.png$/i.test(name) && !builtinAsset(file);
}

const SCENARIO_TRAVEL_FILES = new Set(Object.entries({
  'scenario-layout-capacity-20261123':['main.cjs','rooms.cjs','session.cjs'],
  'scenario-stage-chat-20261122':['packs.cjs'],
  'scenario-library-20261124':['library.cjs','catalog.cjs','geometry.cjs','extract-worker.cjs','original-scenes.cjs','index.html','launcher.css','launcher.js','environment.js'],
  'scenario-adaptation-20261125':['semantics.cjs'],
  'scenario-location-picker-20261125':['exteriors.cjs','facings.cjs'],
  'scenario-preset-background-20261125':['background.cjs'],
  'scenario-controls-20261124':['index.html','controls.css','fullscreen.js','player-line.cjs'],
  'scenario-actor-states-20261124':['actor-states.js','assets.cjs','plan.cjs'],
  'scenario-substates-20261125':['layers.js'],
  'scenario-expression-round-20261123':['plan.cjs'],
  'scenario-manual-actors-20261125':['controls.js','stances.cjs'],
  'scenario-flexible-poses-20261126':['placements.cjs'],
  'scenario-travel-20261126':['destinations.cjs','panel.js','verify.cjs'],
}).flatMap(([folder,files])=>files.map(file=>`mvp/${folder}/${file}`)));

function included(file, {engineOnly = false, currentRuntime = false, roleFree = false, platform = process.platform} = {}) {
  file = normalize(file);
  if (['tools/migrate-profile-to-sqlite.cts', 'tools/generate-profile-migration.cts'].includes(file)) return false;
  if (isPrivate(file)) return false;
  if (file === 'dist/runtime/workshop.cjs' || file === 'src/workshop.cjs') return false;
  if (/^(?:src\/(?:creative-workbench|story-studio)(?:\/|$)|src\/vendor\/story-engine|src\/(?:story-(?:dlc|runtime|panel|controller)|workshop-panel)\.|dist\/renderer\/(?:creative|story)(?:\/|$))/.test(file)) return false;
  if(roleFree && (
    /^assets\/ui\/(?:badges|collections)(?:\/|$)/.test(file) ||
    /^assets\/ui\/(?:jurodo-logo|Japan)\./i.test(file) ||
    /^src\/scenario-art(?:\/|$)/.test(file) ||
    file==='dist/runtime/collection-scene-data.js'
  ))return false;
  if(!dependencyRuntimeFile(file))return false;
  if(['dist','dist/host','dist/host/appearance','dist/host/roles','dist/renderer','dist/renderer/platform','dist/renderer/scene-ui','dist/renderer/relationship-graph','dist/renderer/relationship-graph/async'].includes(file))return true;
  if(rendererWindows.has(file)||runtimeDirectories.has(file)||file==='dist/runtime/platform/package-privacy.cjs')return true;
  if(Object.hasOwn(runtimeSources,file)){
    if(engineOnly&&currentRuntime&&file.endsWith('.js'))return RUNTIME_SHARED_SCRIPTS.has(file);
    return true;
  }
  if(engineOnly&&currentRuntime&&(file==='src'||file.startsWith('src/')))return PC_DELIVERY_SRC_FILES.has(file);
  if(file==='src/renderer'||file==='src/renderer/main'||file==='src/renderer/main/platform'||file==='src/renderer/main/platform/components'||file==='src/renderer/main/platform/components/shadcn-LICENSE.txt')return true;
  if(file.startsWith('src/renderer/'))return false;
  if(currentRuntime&&rendererTemplates.has(file))return false;
  if(currentRuntime&&['src/platform.js','src/material-library.js','src/creative-workbench/anchors.js'].includes(file))return false;
  if(file.startsWith('dist/'))return /^dist\/host\/(?:product|development-paths|stop-stages|probe-capture|profile-writer|activity-gate|shutdown-coordinator|save-boundary|startup-ready|platform-preload|pet-preload|file-search-preload|scenario-stage-preload)\.cjs$/.test(file)
    || /^dist\/host\/(?:appearance\/(?:actor|capabilities|meaning|outcome|recovery|requests|state-input|transition)|roles\/context)\.cjs$/.test(file)
    || /^dist\/renderer\/platform\/(?:file-search|long-chat|panel)\.js(?:\.LICENSE\.txt)?$/.test(file)
    || file==='dist/renderer/platform/window-ui.css'
    || /^dist\/renderer\/platform\/platform-ui(?:\.js(?:\.LICENSE\.txt)?|\.css|-NOTICES\.txt|-manifest\.json)$/.test(file)
    || /^dist\/renderer\/scene-ui\/(?:(?:bath|scene|scenario-stage)\.js(?:\.LICENSE\.txt)?|workshop-ui\.css|manifest\.json|NOTICES\.txt)$/.test(file)
    || /^dist\/renderer\/relationship-graph\/(?:relationship-graph(?:\.js(?:\.LICENSE\.txt)?|-NOTICES\.txt|-manifest\.json)|async\/[\w.-]+\.js(?:\.LICENSE\.txt)?)$/.test(file);
  if(file==='src/runtime'||file.startsWith('src/runtime/')||file==='src/shared'||file.startsWith('src/shared/'))return false;
  if(legacyRuntimeFiles.has(file))return !currentRuntime;
  if(currentRuntime&&/^src\/.*\.cjs$/.test(file)&&!file.startsWith('src/vendor/'))return false;
  if(file==='mvp'||file.startsWith('mvp/'))return !engineOnly && (SCENARIO_TRAVEL_FILES.has(file)
    || [...SCENARIO_TRAVEL_FILES].some(allowed=>allowed.startsWith(file+'/')));
  // Desktop binary deliveries use the compiled dist/runtime/platform/package-privacy.cjs
  // and exclude tools/ completely.
  if(file==='tools'||file.startsWith('tools/')){
    if(engineOnly)return false;
    return file==='tools'||new Set(['tools/package-privacy.cjs','tools/package-privacy.cts','tools/runtime-sources.json','tools/public-toolbar-badges.json']).has(file);
  }
  if (file === 'docs') return true;
  if (file.startsWith('docs/')) {
    const document=file.slice(5);
    const allowedDocs = engineOnly ? PC_DELIVERY_DOCS : PUBLIC_DOCS;
    return allowedDocs.has(document) || [...allowedDocs].some(allowed=>allowed.startsWith(document+'/'));
  }
  const top = file.split('/')[0];
  if (file === 'LICENSE') return true;
  if (engineOnly && (top === 'README.md' || top === 'README.en.md')) return false;
  if (!['src', 'assets', 'node_modules', 'package.json', 'README.md', 'README.en.md'].includes(top)) return false;
  if ((engineOnly||roleFree) && file.startsWith('assets/')) {
    if (engineOnly && platform === 'darwin' && file === 'assets/icon.ico') return false;
    return /^(?:assets\/ui(?:\/|$)|assets\/icon\.(?:ico|png)$|assets\/release\.json$)/.test(file);
  }
  return true;
}

const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function sanitize(file, bytes, source = path.resolve(__dirname, '..')) {
  // Only rewrite documentation. A secret in executable code must fail the build.
  if (!/\.(?:md|mdx)$/i.test(file) && !(normalize(file).startsWith('docs/') && /\.html$/i.test(file))) return bytes;
  let text = bytes.toString('utf8');
  for (const [from, to] of [[source, '<PROJECT_DIR>'], [os.homedir(), '%USERPROFILE%']]) {
    const pattern = from.split(/[\\/]/).map(escape).join('[\\\\/]+');
    text = text.replace(new RegExp(pattern, 'gi'), to);
  }
  text = text.replace(/[A-Z]:[\\/]+Users[\\/]+[^\\/\s`"'<>]+/gi, '%USERPROFILE%')
    .replace(/\/Users\/[^/\s`"'<>]+/g, '%USERPROFILE%');
  return Buffer.from(text);
}

function findings(file, bytes) {
  const problems = [];
  // Small DER keys otherwise look like harmless binary assets, bypassing text
  // scanning. Public SPKI keys are permitted; private PKCS#8 keys are not.
  if(bytes.length<=4096&&bytes[0]===0x30)try{crypto.createPrivateKey({key:bytes,format:'der',type:'pkcs8'});problems.push('private-key');}catch{}
  const badge=normalize(file).match(/(?:^|\/)(assets\/ui\/badges\/[^/]+)$/)?.[1];
  if(badge&&(!TOOLBAR_BADGES.has(badge)||crypto.createHash('sha256').update(bytes).digest('hex')!==TOOLBAR_BADGES.get(badge)))problems.push('toolbar-badge-integrity');
  const scenario=normalize(file).match(/(?:^|\/)src\/scenario-art\/(.+)$/i)?.[1];
  if(scenario&&(!SCENARIO_ART.has(scenario)||crypto.createHash('sha256').update(bytes).digest('hex')!==SCENARIO_ART.get(scenario)))problems.push('scenario-art-integrity');
  const titleArt=normalize(file).match(/(?:^|\/)(assets\/ui\/collections\/example-work\/.+\.png)$/i)?.[1];
  if(titleArt&&(!TITLE_ART.has(titleArt)||crypto.createHash('sha256').update(bytes).digest('hex')!==TITLE_ART.get(titleArt)))problems.push('original-art-integrity');
  if(bytes.length<8*1024*1024&&/"launchHistory"\s*:\s*\[/.test(bytes.toString('utf8')))problems.push('private-launch-history');
  if(bytes.length<8*1024*1024&&/"(?:format|version)"\s*:/.test(bytes.toString('utf8'))&&/(?:pet-memory-catalog|pet-shared-memory-backup|"fallbackConnectionId"|"lineageId"\s*:)/.test(bytes.toString('utf8')))problems.push('private-extended-memory');
  const document=normalize(file).match(/(?:^|\/)(?:docs|使用文档)\/(.+)$/)?.[1];
  if (PUBLIC_DOC_ASSETS.has(document) && crypto.createHash('sha256').update(bytes).digest('hex') !== PUBLIC_DOC_ASSETS.get(document)) problems.push('public-doc-asset-integrity');
  if (isPrivate(file)) problems.push('private-file');
  // Self-contained author projects remain private after changing their suffix.
  // The archive's central/local entry names are visible even when JSON is compressed.
  if(bytes.length>=4&&bytes.readUInt32LE(0)===0x04034b50&&bytes.includes(Buffer.from('project.json')))problems.push('private-creative-archive');
  const builtin = builtinAsset(file);
  if (builtin && crypto.createHash('sha256').update(bytes).digest('hex') !== BUILTIN_ROLE_ASSETS.get(builtin)) problems.push('builtin-asset-integrity');
  if (/\.bin$/i.test(file)) problems.push('unknown-bin');
  if (bytes.includes(0) && !/\.(?:md|mdx|json|js|cjs|ts|cts|mts|tsx|html|css|txt|svg|xml|ya?ml|ini|conf|env)$/i.test(file)) return problems;
  const text = bytes.toString(bytes[0] === 255 && bytes[1] === 254 ? 'utf16le' : 'utf8');
  // JSON and multi-line JSONL exports remain private after changing the filename.
  if(/"format"\s*:\s*"pet-platform-diagnostics"/.test(text))problems.push('private-platform-diagnostics');
  if(/"format"\s*:\s*"pet-platform-update-/.test(text))problems.push('private-update-state');
  const rules = [
    ['personal-path', /[A-Z]:[\\/]+(?:Users|UserData)[\\/]+[^\\/\s`"'<>]+|\/Users\/[^\\/\s`"'<>]+/i],
    ['private-key', /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/],
    ['credential-format', /\b(?:sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{30,}|AKIA[A-Z0-9]{16}|AIza[\w-]{30,}|xox[baprs]-[\w-]{15,})/],
    ['url-credential', /https?:\/\/[^\s/"'<>]+:[^\s/"'<>]+@|[?&](?:app[_-]?secret|api[_-]?key|access[_-]?token|token|secret|password)=[^\s&#"'<>]+/i],
  ];
  for (const [rule, pattern] of rules) {
    // The readable PixiJS path utility contains two public documentation
    // examples. Admit only their exact digests in the engine/module map; every
    // other path (including additional paths in the same file) still fails.
    if(rule==='private-key'&&normalize(file)==='dist/vendor/selfsigned.cjs'&&
      crypto.createHash('sha256').update(bytes).digest('hex')==='c79a254f13e004a4a4e90e65ecf29bf71f82feb2b51bd66819a1ec0050da04e6')continue;
    if(rule==='personal-path'&&(normalize(file).startsWith('node_modules/@tencent-connect/qqbot-nodejs/dist/')||normalize(file)==='dist/vendor/tencent-connect-qqbot-nodejs.mjs')){
      const routes=/\/v2\/users\/(?:\{(?:openid|id)\}|\$\{(?:targetId|openid)\})\/(?:messages|stream_messages|files|upload_prepare|upload_part_finish)\b|\/users\/@me\/guilds\b/g;
      const example = 'C:'+String.fromCharCode(92)+['Users','1','file.txt'].join(String.fromCharCode(92));
      const filtered=normalize(file).endsWith('/protocol/utils/decode-media-path.js')?text.replace('Windows local paths (e.g. '+example+')',''):text;
      if(pattern.test(filtered.replace(routes,'')))problems.push(rule);
    }else if(rule==='personal-path'&&/(?:^|\/)(?:src\/vendor|dist\/renderer\/story)\/story-engine\.mjs(?:\.map)?$/.test(normalize(file))){
      const examples=new Set(['094d2f0047842e0764189f5fb03803013c168cb5934ba679cc71a5a0da9d01f9','89500addb9dfbf4c6cb83a58af4530262c2ca785c8d38e7ce7a235784565463b','e59dc884d8e889b42bf595a06301b15ac3d4067f70b8af9a1f9fab455da524ae']);
      const digest=value=>crypto.createHash('sha256').update(value).digest('hex');
      if([...text.matchAll(new RegExp(pattern.source,'gi'))].some(m=>!examples.has(digest(m[0]))&&!(normalize(file).endsWith('.map')&&examples.has(digest(m[0].replace(/\\\\/g,'\\'))))))problems.push(rule);
    }else if(pattern.test(text))problems.push(rule);
  }
  const assignments = /\b(?:app[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|authorization|secret|token)["']?\s*[:=]\s*(["'`])([^"'`\r\n]{1,1000})\1(?=\s*[,;}\)\]\r\n])/gi;
  for (const match of text.matchAll(assignments)) {
    const smoke = /^src\/runtime\/desktop\.cts$|(?:^|\/)(?:dist\/runtime|src)\/main\.cjs$/.test(normalize(file)) && SMOKE_CREDENTIALS.has(crypto.createHash('sha256').update(match[2]).digest('hex'));
    const dynamicBearer = match[1] === '`' && DYNAMIC_CREDENTIAL.test(match[2]);
    // No prefix-based exceptions: a real credential could also begin with test-/mock-.
    if (!smoke && !dynamicBearer && match[2].trim()) problems.push('credential-literal');
  }
  // Also inspect JSON exports renamed to other extensions. Native worldbooks
  // carry a format marker so private entries cannot hide behind an asset name.
  const jsonFile=/\.json$/i.test(file);
  if (jsonFile || /^\s*[\[{]/.test(text)) {
    let value;
    try { const raw=text.replace(/^\uFEFF/,'');value=JSON.parse(raw); } catch { if(jsonFile)problems.push('invalid-json'); }
    function check(obj) {
      if (!obj || typeof obj !== 'object') return;
      if(['pet-series-worldbook-workspace','pet-series-worldbook-export','pet-collection-worldbook','pet-collection-worldbook-backup'].includes(obj.format))problems.push('private-series-worldbook');
      if(Object.hasOwn(obj,'unanswered')&&Object.hasOwn(obj,'lastDelivery')&&Object.hasOwn(obj,'task'))problems.push('private-proactive-state');
      if(Object.hasOwn(obj,'maxUnanswered')&&Object.hasOwn(obj,'minHours')&&Object.hasOwn(obj,'maxOutputTokens'))problems.push('private-proactive-config');
      if(Object.hasOwn(obj,'careResumedAt'))problems.push('private-care-state');
      if(Object.hasOwn(obj,'graphProfiles')||obj.format==='pet-graph-profile-overrides')problems.push('private-graph-profiles');
      if(Object.hasOwn(obj,'graphRelations')||obj.format==='pet-graph-relation-overrides')problems.push('private-graph-relations');
      if(obj.format==='desket-platform-navigation'||Object.hasOwn(obj,'desket.platform.navigation'))problems.push('private-platform-navigation');
      if(Object.hasOwn(obj,'desket.platform.appearance'))problems.push('private-platform-appearance');
      if(Object.hasOwn(obj,'graphViews')||obj.format==='pet-graph-views')problems.push('private-graph-views');
      if(obj.format==='pet-toolbar-layouts'||obj.layouts&&typeof obj.layouts==='object'&&Object.values(obj.layouts).some(p=>p&&['left','right'].includes(p.side)&&Object.hasOwn(p,'offsetX')&&Object.hasOwn(p,'offsetY')))problems.push('private-toolbar-layout');
      if(Object.hasOwn(obj,'multiRole')||Object.hasOwn(obj,'seriesBindings')||obj.version===1&&(Array.isArray(obj.roster)&&Object.hasOwn(obj,'maxInstances')||Array.isArray(obj.bindings)&&(obj.bindings.length===0||obj.bindings.some(r=>r&&Object.hasOwn(r,'relationId')&&Object.hasOwn(r,'targetCharacterId')))))problems.push('private-multi-role-state');
      if(obj.format==='pet-platform-diagnostics')problems.push('private-platform-diagnostics');
      if(/^pet-platform-update-/.test(obj.format||''))problems.push('private-update-state');
      if(/^pet-package-manager-/.test(obj.format||'')||obj.format==='pet-plugin-data-backup')problems.push('private-package-manager');
      if(obj.format==='pet-platform-profiles')problems.push('private-platform-profiles');
      // Story progress, including complete temporary restore publications, is private even if renamed.
      // Story projects, packages, progress and mixed-version backups remain private across schema versions.
      // Project format detection also covers isolated timeline v2 drafts.
      if(['pet-story-project','pet-story-dlc','pet-story-progress','pet-story-library-backup'].includes(obj.format)||Object.hasOwn(obj,'storyHash')&&Object.hasOwn(obj,'nodeId')&&Object.hasOwn(obj,'before'))problems.push('private-story-studio');
      if(['pet-art-project','pet-creative-workspace','pet-creative-backup','pet-creative-preview'].includes(obj.format)||obj.backupFormat==='pet-creative-backup')problems.push('private-creative-studio');
      if(obj.format==='pet-profile-copy'||obj.sourceFiles&&obj.businessFiles&&Object.hasOwn(obj,'backupVerified')&&Object.hasOwn(obj,'sourceUnchanged'))problems.push('private-profile-copy');
      if(['pet-multi-chat-workspace','pet-multi-chat-backup','pet-multi-chat-recovery','pet-multi-chat-live','pet-multi-chat-live-backup'].includes(obj.format))problems.push('private-multi-chat');
      if(['window','desktop'].includes(obj.surface)&&typeof obj.topic==='string'&&Array.isArray(obj.lines)&&Array.isArray(obj.participants)&&obj.participants.some(role=>role?.profileId&&role.characterId))problems.push('private-multi-chat');
      if(obj.scenarioTravel===true&&obj.surface==='window'&&Array.isArray(obj.participants)&&Array.isArray(obj.lines))problems.push('private-multi-chat');
      // Isolated MVP r3 preferences remain private if extracted or renamed without the format marker.
      if([obj,obj.settings].some(p=>p&&Object.hasOwn(p,'sidebarFontSize')&&Object.hasOwn(p,'sidebarCollapsed')&&Object.hasOwn(p,'intervalMinutes')))problems.push('private-multi-chat');
      if(['pet-platform-settings','pet-profile-settings','pet-platform-language'].includes(obj.format))problems.push('private-platform-settings');
      // Detect extracted v2 API routes / migration records even after renaming or stripping format.
      if(obj.models&&['chat','presentation','memory','image'].every(p=>obj.models[p]&&Object.hasOwn(obj.models[p],'connectionId')&&Object.hasOwn(obj.models[p],'model')))problems.push('private-global-api-config');
      if(typeof obj.selected==='string'&&Array.isArray(obj.sources)&&typeof obj.confirmedAt==='string')problems.push('private-api-migration');
      if(obj.settings&&typeof obj.settings==='object'&&['cursorScale','edgePeekMode'].some(key=>Object.hasOwn(obj.settings,key)))problems.push('private-desktop-settings');
      if(Object.hasOwn(obj,'edgePeekMode')&&(obj.edgePeekMode==='horizontal'||obj.edgePeekMode==='upward'))problems.push('private-edge-peek-preference');
      for (const [key, val] of Object.entries(obj)) {
        if(key==='format'&&['character-worldbook'].includes(val))problems.push('private-worldbook');
        if(key==='format'&&['bunji-story-dlc','bunji-story-library'].includes(val))problems.push('private-story-dlc');
        if (/^(?:app[_-]?secret|api[_-]?key|access[_-]?token|refresh[_-]?token|client[_-]?secret|password|passwd|authorization|secret|token)$/i.test(key) && val) problems.push('credential-field');
        if (key === 'qq' && val && ['player', 'self', 'binding', 'appId', 'targetId'].some(k => val[k])) problems.push('qq-binding');
        if ((obj.adapter==='qq-official'&&obj.appId&&(obj.targetId||obj.keyRef)) || (key === 'replyContext' && val?.kind && val?.targetId)) problems.push('private-bot-context');
        check(val);
      }
    }
    check(value);
    // JSONL can contain multiple valid records, including escaped format markers.
    if(value===undefined&&/^\s*\{/.test(text))for(const line of text.split(/\r?\n/)){
      try{check(JSON.parse(line));}catch{/* Non-JSON text is handled by other rules. */}
    }
  }
  return [...new Set(problems)];
}

function assertClean(file, bytes) {
  const problems = findings(file, bytes);
  // Never log matching values or snippets, including in CI logs.
  if (problems.length) throw Error(`Privacy check failed: ${file} [${problems.join(', ')}]`);
}

function walk(root, visit, relative = '') {
  for (const entry of fs.readdirSync(path.join(root, relative), {withFileTypes: true})) {
    const file = relative ? `${relative}/${entry.name}` : entry.name;
    if (entry.isSymbolicLink()) throw Error(`Symbolic links are not permitted in deliveries: ${file}`);
    if (entry.isDirectory()) walk(root, visit, file);
    else if (entry.isFile()) visit(file);
    else throw Error(`Unsupported delivery entry: ${file}`);
  }
}

function sanitizeStage(root, source = path.resolve(__dirname, '..'), options = {}) {
  if (fs.realpathSync(root).toLowerCase() === fs.realpathSync(source).toLowerCase()) throw Error('Refusing to sanitize the source workspace');
  let files = 0, changed = 0;
  walk(root, file => {
    const target = path.join(root, file);
    if (!included(file, options)) { fs.unlinkSync(target); return; }
    const before = fs.readFileSync(target), after = sanitize(file, before, source);
    assertClean(file, after);
    if (!before.equals(after)) { fs.writeFileSync(target, after); changed++; }
    files++;
  });
  return {files, changed};
}

function scanDirectory(root, appRoot = root) {
  let files = 0;
  // Scan the entire delivery, but match application rules relative to Contents/MacOS on macOS.
  walk(root, file => {
    const target = path.join(root, file);
    assertClean(normalize(path.relative(appRoot, target)), fs.readFileSync(target));
    files++;
  });
  return {ok: true, files};
}

module.exports = {PUBLIC_DOCS, AUTHOR_DOCS, PC_DELIVERY_DOCS, PUBLIC_DOC_ASSETS, RUNTIME_SHARED_SCRIPTS, BUILTIN_ROLE_ASSETS, TITLE_ART, SCENARIO_TRAVEL_FILES, included, isPrivate, sanitize, findings, assertClean, walk, sanitizeStage, scanDirectory};

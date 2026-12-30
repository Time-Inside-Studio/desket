import { contextBridge, ipcRenderer } from 'desket-host';
import { exposeLanguage } from './language-preload';
import { exposeWindowAppearance } from './appearance-preload';
import { observeRendererErrors } from './renderer-diagnostics';
import type { SessionCreateInput, SessionUpdateInput } from '../shared/contracts/chat-session';
import type { ModelLogRequest } from '../shared/contracts/model-log';
import type { CharacterBackupRequest } from '../shared/contracts/character-backup';

exposeLanguage();
exposeWindowAppearance();
observeRendererErrors('diagnostics:renderer-error');
let appearanceCache: unknown;
let characterInfo: { characterId: string } | undefined;
function hydrate(value: any) {
  if (value?.appearanceEdits) appearanceCache = value.appearanceEdits;
  return value && appearanceCache ? { ...value, appearanceEdits: appearanceCache } : value;
}
// Capture full recipes even while the page is still loading scripts and images.
ipcRenderer.on('state:update', (_, value) => {
  if (value?.appearanceEdits) appearanceCache = value.appearanceEdits;
});
const inbox = typeof process !== 'undefined' && process.argv.includes('--desket-inbox');
if (inbox) {
  const subscribe = (channel: string, listener: (data: unknown) => void) => {
    const receive = (_event: unknown, data: unknown) => listener(data);
    ipcRenderer.on(channel, receive);
    return () => ipcRenderer.removeListener(channel, receive);
  };
  contextBridge.exposeInMainWorld('inbox', {
    command: (name: string, input?: unknown) => ipcRenderer.invoke('inbox:command', name, input),
    onChange: (listener) => subscribe('inbox:changed', listener),
    onDetached: (listener) => subscribe('inbox:detached', listener),
    onState: (listener) => subscribe('inbox:state', listener),
  });
}
contextBridge.exposeInMainWorld('desket', {
  platformManaged: typeof process !== 'undefined' && process.argv.includes('--platform-managed-settings'),
  openManagement: (target) => ipcRenderer.invoke('platform:open-management', target),
  operationGuide: (input: { action: 'read' } | { action: 'dismiss'; task: string }) =>
    inbox ? ipcRenderer.invoke('inbox:command', 'guide', input) : ipcRenderer.invoke('guide:operate', input),
  about: () => ipcRenderer.invoke('app:about'),
  characterPack: async () => (characterInfo ||= await ipcRenderer.invoke('character:pack')),
  currentRoleTheme: () => ipcRenderer.invoke('character:panel-theme'),
  panelAppearance: (): Promise<'light' | 'dark' | null> =>
    inbox ? ipcRenderer.invoke('inbox:command', 'appearance') : ipcRenderer.invoke('panel:appearance'),
  onPanelAppearance: (listener: (appearance: 'light' | 'dark') => void) => {
    const receive = (_event: unknown, appearance: 'light' | 'dark') => listener(appearance);
    ipcRenderer.on('panel:appearance', receive);
    return () => ipcRenderer.removeListener('panel:appearance', receive);
  },
  characterLibrary: (command, input) => ipcRenderer.invoke('character:library', command, input),
  renderReady: (frame) => ipcRenderer.send('pet:rendered', frame),
  silentReactionReceipt: (token) => ipcRenderer.send('pet:silent-reaction-receipt', token),
  characterResource: async (name) => {
    const result = await ipcRenderer.invoke('character:resource', name);
    characterInfo = result.pack;
    return result.data;
  },
  characterAsset: (file) => {
    if (typeof file !== 'string') throw Error('Invalid character asset');
    if (/^desket-asset:\/\/(?:workshop|pack|content)\//.test(file)) return file;
    if (
      !characterInfo ||
      /[\\:#?%]/.test(file) ||
      Array.from(file).some((char) => char.charCodeAt(0) < 32) ||
      file.split('/').some((part) => !part || part === '.' || part === '..')
    )
      throw Error('Invalid character asset');
    return (
      'desket-asset://character/' +
      encodeURIComponent(characterInfo.characterId) +
      '/' +
      file.split('/').map(encodeURIComponent).join('/')
    );
  },
  get: async () => {
    const before = appearanceCache,
      value = await ipcRenderer.invoke('state:get');
    return value && appearanceCache && appearanceCache !== before
      ? { ...value, appearanceEdits: appearanceCache }
      : hydrate(value);
  },
  confirm: (message) => ipcRenderer.invoke('ui:confirm', message),
  action: (action) => ipcRenderer.invoke('pet:action', action),
  part: (part) => ipcRenderer.invoke('pet:part', part),
  touch: (part) => ipcRenderer.invoke('pet:touch', part),
  openMini: () => ipcRenderer.send('mini:open'),
  openLongChat: () => ipcRenderer.send('long-chat:open'),
  closeLongChat: () => ipcRenderer.send('long-chat:close'),
  chatSession: () => ipcRenderer.invoke('long-chat:session'),
  chatFiles: (input: unknown) => ipcRenderer.invoke('session:files', input),
  sessionList: () => ipcRenderer.invoke('session:list'),
  sessionStory: (id: string, key: string | null) => ipcRenderer.invoke('session:story', { id, key }),
  sessionCreate: (input: SessionCreateInput) => ipcRenderer.invoke('session:create', input),
  sessionSwitch: (id: string) => ipcRenderer.invoke('session:switch', id),
  sessionUpdate: (input: SessionUpdateInput) => ipcRenderer.invoke('session:update', input),
  sessionDelete: (id: string | { id: string; forget: boolean }) => ipcRenderer.invoke('session:delete', id),
  sessionActive: (input: { id?: string | null; mode?: 'last-used' | 'manual' }) =>
    ipcRenderer.invoke('session:active', input),
  sessionBot: (input: { id?: string | null; mode?: 'last-used' | 'manual' }) =>
    ipcRenderer.invoke('session:bot', input),
  refreshHome: () => ipcRenderer.invoke('home:refresh'),
  bathNext: (id) => ipcRenderer.invoke('bath:next', id),
  closeBath: () => ipcRenderer.send('bath:close'),
  replyPlaybackEnd: (id) => ipcRenderer.send('reply:playback-end', id),
  reminderShown: (id) => ipcRenderer.send('reminder:shown', id),
  reminderDeferred: (id) => ipcRenderer.send('reminder:deferred', id),
  anchors: (anchors) => ipcRenderer.send('pet:anchors', anchors),
  notice: (text) => ipcRenderer.send('pet:notice', text),
  journal: (query) => ipcRenderer.invoke('journal:list', query),
  libraryList: (query) => ipcRenderer.invoke('library:list', query),
  librarySettings: (settings) => ipcRenderer.invoke('library:settings', settings),
  libraryReview: (input) => ipcRenderer.invoke('library:review', input),
  libraryLocalGet: (input) => ipcRenderer.invoke('library:local-get', input),
  libraryLocalSave: (input) => ipcRenderer.invoke('library:local-save', input),
  libraryEdit: (input) => ipcRenderer.invoke('library:edit', input),
  libraryGenerate: () => ipcRenderer.invoke('library:generate'),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  logs: (...request: ModelLogRequest) => ipcRenderer.invoke('model-log:run', ...request),
  data: (...request: CharacterBackupRequest) => ipcRenderer.invoke('data:run', ...request),
  worldbook: (command, input) => ipcRenderer.invoke('worldbook:run', command, input),
  onLogs: (callback) => {
    const fn = (_, revision) => callback(revision);
    ipcRenderer.on('model-log:update', fn);
    return () => ipcRenderer.removeListener('model-log:update', fn);
  },
  hide: () => ipcRenderer.send('pet:hide'),
  normalAppearance: () => ipcRenderer.invoke('appearance:normal'),
  closeScene: () => ipcRenderer.send('scene:close'),
  openSceneWardrobe: () => ipcRenderer.invoke('scene:wardrobe'),
  onSceneWardrobePreview: (callback) => {
    const receive = (_, preview) => callback(preview);
    ipcRenderer.on('scene:wardrobe-preview', receive);
    return () => ipcRenderer.removeListener('scene:wardrobe-preview', receive);
  },
  sceneLayout: (key: string, layout?: unknown) => ipcRenderer.invoke('scene:layout', key, layout),
  sceneContext: (context: unknown) => ipcRenderer.invoke('scene:context', context),
  sceneBackdrop: (selection) =>
    selection === undefined ? ipcRenderer.invoke('scene:backdrop') : ipcRenderer.invoke('scene:backdrop', selection),
  settings: (patch) => ipcRenderer.invoke('settings:save', patch),
  appearanceManual: (patch) => ipcRenderer.invoke('appearance:manual', patch),
  appearanceStatus: (event) => ipcRenderer.invoke('appearance:status', event),
  onAppearanceCancel: (callback) => {
    const fn = () => callback();
    ipcRenderer.on('appearance:cancel', fn);
    return () => ipcRenderer.removeListener('appearance:cancel', fn);
  },
  appearanceCommit: (event) => ipcRenderer.invoke('appearance:commit', event),
  appearanceDiscard: (event) => ipcRenderer.invoke('appearance:discard', event),
  onAppearanceTask: (callback) => {
    const fn = (_, task) => callback(task);
    ipcRenderer.on('appearance:task', fn);
    return () => ipcRenderer.removeListener('appearance:task', fn);
  },
  appearanceTaskResult: (result) => ipcRenderer.send('appearance:task-result', result),
  character: (patch) => ipcRenderer.invoke('character:save', patch),
  archive: (command, id, options) => ipcRenderer.invoke('character:archive-read', command, id, options),
  archiveOpen: (id, action, options) => ipcRenderer.invoke('character:archive-open', id, action, options),
  openPanel: (tab) => ipcRenderer.send('panel:open', tab),
  dragStart: (options) => ipcRenderer.send('drag:start', options),
  dragEnd: (options) => ipcRenderer.invoke('drag:end', options),
  hit: (data) => ipcRenderer.send('pet:hit', data),
  menu: () => ipcRenderer.send('pet:menu'),
  chat: async (input) => {
    const ready = await ipcRenderer.invoke('appearance:read-through');
    return ready?.error ? ready : ipcRenderer.invoke('chat:send', input);
  },
  onAppearanceFlush: (callback) => {
    const fn = (_, token) => callback(token);
    ipcRenderer.on('appearance:flush', fn);
    return () => ipcRenderer.removeListener('appearance:flush', fn);
  },
  appearanceFlushed: (token) => ipcRenderer.send('appearance:flushed', token),
  cancelChat: () => ipcRenderer.send('chat:cancel'),
  promptRules: (role) => ipcRenderer.invoke('prompt:rules', role),
  saveAI: (config) => ipcRenderer.invoke('ai:save', config),
  listModels: (config) => ipcRenderer.invoke('ai:models', config),
  testAI: (config) => ipcRenderer.invoke('ai:test', config),
  testVision: (config) => ipcRenderer.invoke('ai:vision-test', config),
  cancelAIProbe: () => ipcRenderer.send('ai:cancel'),
  clearHistory: () => ipcRenderer.invoke('chat:clear'),
  deleteChatHistory: () => ipcRenderer.invoke('chat:delete-history'),
  toolbar: (show) => ipcRenderer.send('toolbar:show', show),
  companion: (command, input) =>
    input === undefined
      ? ipcRenderer.invoke('companion:run', command)
      : ipcRenderer.invoke('companion:run', command, input),
  onPresentation: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('pet:presentation', fn);
    return () => ipcRenderer.removeListener('pet:presentation', fn);
  },
  onUpdate: (callback) => {
    const fn = (_, data) => callback(hydrate(data));
    ipcRenderer.on('state:update', fn);
    return () => ipcRenderer.removeListener('state:update', fn);
  },
  onSpeech: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('pet:speech', fn);
    return () => ipcRenderer.removeListener('pet:speech', fn);
  },
  onMotion: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('pet:motion', fn);
    return () => ipcRenderer.removeListener('pet:motion', fn);
  },
  desktopFrame: (frame) => ipcRenderer.send('desktop:frame', frame),
  desktopCancel: (frame) => ipcRenderer.send('desktop:cancel', frame),
  onDesktopInteraction: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('desktop:interaction', fn);
    return () => ipcRenderer.removeListener('desktop:interaction', fn);
  },
  onHover: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('pet:hover', fn);
    return () => ipcRenderer.removeListener('pet:hover', fn);
  },
  onActivity: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('pet:activity', fn);
    return () => ipcRenderer.removeListener('pet:activity', fn);
  },
  onRepaint: (callback) => {
    const fn = () => callback();
    ipcRenderer.on('pet:repaint', fn);
    return () => ipcRenderer.removeListener('pet:repaint', fn);
  },
  onTab: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('panel:tab', fn);
    return () => ipcRenderer.removeListener('panel:tab', fn);
  },
  onComposerFocus: (callback) => {
    const fn = () => callback();
    ipcRenderer.on('composer:focus', fn);
    return () => ipcRenderer.removeListener('composer:focus', fn);
  },
  onSpeechPage: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('speech:page', fn);
    return () => ipcRenderer.removeListener('speech:page', fn);
  },
  onNotice: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('pet:notice', fn);
    return () => ipcRenderer.removeListener('pet:notice', fn);
  },
  onJournal: (callback) => {
    const fn = (_, data) => callback(data);
    ipcRenderer.on('journal:update', fn);
    return () => ipcRenderer.removeListener('journal:update', fn);
  },
});

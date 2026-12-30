// @ts-nocheck — Legacy browser script or shared CommonJS module.
import { modelProtocols, modelProviders, reasoningLevels } from '../../../shared/core/model-providers';
import { createFieldFactory, setField } from './settings-bridge/field';
import { extensionCards } from './settings-bridge/extensions';

(() => {
  'use strict';

  const api = window.platform;
  const element = id => document.getElementById(id);
  const tr = (value, values = {}, language) => typeof value === 'function' ? window.settingsTranslate?.(value, values, language) ?? '' : String(value ?? '');
  const note = (text, options = {}) => ({type:'note', text, style:'settings-intro', ...options});
  const dynamicNote = (format, options = {}) => note('', {...options, format});
  const uiNote = (text, options = {}) => {
    const item=note(text, {...options, localized:true});
    let current=text;
    Object.defineProperty(item,'text',{enumerable:true,configurable:true,get:()=>current,set:value=>{current=value;item.localized=false;}});
    return item;
  };
  const setUiNote = (item, text) => {item.text=text;item.localized=true;item.format=undefined;};
  const setDynamicNote = (item, format) => {item.format=format;item.localized=false;};
  const heading = (title, help, icon, tip) => ({type:'heading', title, help, icon, tip});
  const group = (kind, blocks, options = {}) => ({type:'group', kind, blocks, ...options});
  const button = (label, run, options = {}) => ({type:'action', label, run, ...options});
  const values = fields => Object.fromEntries(Object.entries(fields).map(([key, field]) => [key, field.value]));
  const options = rows => Object.fromEntries(rows.map(row => [row.id, row.name]));
  const empty = () => ({epoch:0, formEpoch:0, header:[], layout:'default', content:[], tabs:[], busy:false});
  const pages = {platform:empty(), role:empty()};
  let navigate, status, runtime, launch, restartRole, library;
  let platform, role, roleGroups = [], mode = '', section = 'desktop', linksPane = 'services';
  let memoryFirst = false, notebookReturn = '';
  let chatReturn = '', chatService = '', serviceSaved = false, botSaved = false, guidedChat = false;
  let chatModelsPulled = false, pulledChatModelIds = [], assistInquiryState = null;
  const chatCompatible = service => ['chat','responses','messages','interactions'].includes(service.type);
  let connectionEdit, candidateId = '', sharedPage = 0;
  let ui = {revision:0, items:[]}, formRevision = 0, epoch = 0, formEpoch = 0;
  let current = null, baseline = '', busy = false;

  async function call(command, input) {
    const result = await api.settings(command, input);
    if (result?.error) throw Error(result.incidentId ? [result.error, tr($ => $['core-incident-label']), result.incidentId].join(' · ') : result.error);
    return result;
  }
  const ask = async message => (await call('confirm', {message})).approved;
  const has = (block, scope = 'role') => ui.items.some(item => item.kind === 'settings' && item.scope === scope && item.block === block);
  const dirty = () => !!current && JSON.stringify(current.read()) !== baseline;
  function publish() {
    if (mode) window.renderPlatformSettings(mode, {...pages[mode], busy});
  }
  let cancelPairing;
  function stopPairing() {
    cancelPairing?.();
    cancelPairing = null;
  }
  async function pair(command, input, update) {
    stopPairing();
    let id, timer, stopped = false;
    const cancel = () => {
      stopped = true;
      clearTimeout(timer);
      if (id) void call(command+'-cancel', {...input,id}).catch(()=>{});
    };
    cancelPairing = cancel;
    const poll = async () => {
      let state;
      try { state = id ? await call(command+'-status',{...input,id}) : await call(command,input); }
      catch (error) {
        if (!stopped) { cancel(); update({failure:'request'}); publish(); status(error.message,true); }
        return;
      }
      id ||= state.id;
      if (stopped) { cancel(); return; }
      update(state);
      publish();
      if (!state.failure && !state.expired && !state.targetId && (!state.appId || state.gateway==='connecting')) timer = setTimeout(poll, 1000);
    };
    await poll();
  }
  function reset() {
    stopPairing();
    current = null;
    baseline = '';
  }
  async function run(operation) {
    if (busy) return;
    busy = true;
    publish();
    try {
      return await operation();
    } catch (error) {
      status(error.message, true);
    } finally {
      busy = false;
      publish();
    }
  }
  async function save(explicit = false) {
    if (!current) return true;
    try {
      const result = await current.save(current.read(), explicit);
      if (result?.message) status(result.message, false, result.action);
      else status(result || tr($ => $['settings-settings-saved-locally']), !!result);
      return true;
    } catch (error) {
      status(error.message, true);
      return false;
    }
  }
  async function leave() {
    if (current?.pending) await current.pending;
    if (!dirty()) return true;
    const {choice} = await call('unsaved');
    return choice === 1 || choice === 0 && await save();
  }

  const field = createFieldFactory(() => ({
    displays:(mode==='role'?role:platform)?.displays||[],
    localized:role?.presentation?.localized,
    isRole:mode==='role',
  }));
  function mapped(specs, source, prefix = '', onChange = undefined) {
    return Object.fromEntries(Object.entries(specs).map(([key, spec]) => [key, field(prefix+key, spec, source[key], onChange ? {onChange} : {})]));
  }
  function editor(content, controls, read, persist, extra = {}) {
    formRevision = ui.revision;
    current = {read, save:persist};
    baseline = JSON.stringify(read());
    Object.assign(pages[mode], {header:[], layout:'default', ...extra, content, controls, formEpoch:++formEpoch, save:() => run(async () => {
      const owner = current;
      if (owner.pending) await owner.pending;
      if (owner !== current) return false;
      if (pages[mode].automatic && !dirty()) return true;
      return save(true);
    })});
  }
  // Take a snapshot at the interaction boundary. While a write is in flight,
  // retain the latest selection and use the revision returned by the previous write.
  function autoCommit(inputs, project = value => value, mixed = false) {
    const owner = current;
    const page = pages[mode];
    page.automatic = !mixed;
    function commit() {
      if (owner !== current) return;
      owner.next = owner.read();
      if (owner.pending) return owner.pending;
      owner.pending = Promise.resolve().then(async () => {
        while (owner === current && owner.next) {
          const value = project(owner.next, JSON.parse(baseline));
          owner.next = null;
          if (JSON.stringify(value) === baseline) continue;
          try {
            const result = await owner.save(value, false, true);
            if (owner !== current) return;
            baseline = JSON.stringify(value);
            page.retry = false;
            if (result?.message) status(result.message, false, result.action);
            else if (result) status(result, true);
          } catch (error) {
            if (owner !== current) return;
            page.retry = true;
            status(error.message, true);
          }
        }
        owner.pending = null;
        if (owner === current) publish();
      });
      return owner.pending;
    }
    for (const input of inputs) {
      if (input.input === 'number') {
        input.commit = commit;
      } else {
        const change = input.change;
        input.change = value => { change(value); return commit(); };
      }
    }
    return commit;
  }
  function common(scope) {
    const schema=scope==='role'?role.schema.common:platform.schema;
    return Object.keys(schema).filter(key => has(schema[key].group === 'sound' ? (key === 'sceneSound' ? 'sound' : 'voice') : 'desktop', scope));
  }
  function platformTabs() {
    return [
      ['general', ($) => $['settings-general']],
      ...(common('platform').length ? [['desktop', ($) => $['settings-global-character-settings']]] : []),
      ['links', ($) => $['settings-connections']],
      ['connections', ($) => $['settings-bot-connections']],
    ];
  }
  const roleDesktop=contributions=>contributions.items.some(item=>item.kind==='settings'&&item.scope==='role'&&['desktop','voice','sound'].includes(item.block));
  function roleTabs(contributions=ui) {
    return [
      ['persona', ($) => $['settings-companionship-and-routine']],
      ['desktop', ($) => $['settings-desktop-and-sound']],
      ['assets', ($) => $['settings-personal-assets']],
      ['worldbook', ($) => $['settings-worldbook']],
      ['models', ($) => $['settings-qq-companion']],
    ]
      .filter(([id]) => id !== 'desktop' || roleDesktop(contributions));
  }
  function tabs(entries) {
    return entries.map(([id, title]) => ({id, title, selected:id === section, activate:() => run(async () => {
      if (!await leave()) return;
      const contributions=await call('ui');
      let selected=id;
      if(mode==='platform'&&selected==='general')platform=await call('platform');
      if(mode==='role'){
        const choices=roleTabs(contributions);
        if(!choices.some(([key])=>key===selected))selected=choices[0][0];
        role=await call('role',{...roleIdentity(),section:selected});
      }
      ui=contributions;
      if (mode === 'platform') resetConnectionEditor();
      section=selected;
      render();
    })}));
  }
  const legacyRoleSections = { 'pet-size': 'desktop', character: 'persona', behavior: 'persona', series: 'persona', proactive: 'persona', content: 'worldbook' };
  function resetConnectionEditor(showMemory = false) {
    connectionEdit = null;
    notebookReturn = chatService = chatReturn = candidateId = '';
    serviceSaved = false;
    botSaved = false;
    guidedChat = false;
    chatModelsPulled = false;
    pulledChatModelIds = [];
    assistInquiryState = null;
    memoryFirst = showMemory;
    linksPane = showMemory ? 'purposes' : 'services';
  }
  function start(modeName, requested, openSize = false) {
    mode = modeName;
    if (mode === 'platform') {
      const fromNotebook = requested?.startsWith('memory-model:');
      resetConnectionEditor(requested === 'memory-model' || fromNotebook);
      if (fromNotebook) notebookReturn = requested.slice('memory-model:'.length);
      if (memoryFirst) requested = 'links';
      if (requested === 'chat-setup' || requested?.startsWith('chat-setup:')) {
        guidedChat = requested === 'chat-setup';
        chatReturn = guidedChat ? '' : requested.slice('chat-setup:'.length);
        requested = 'links';
        if (platform.connections.some(chatCompatible)) linksPane = 'chat';
      }
      if (requested === 'sound') requested = 'desktop';
    }
    if (modeName === 'role' && requested && legacyRoleSections[requested]) requested = legacyRoleSections[requested];
    const choices = mode === 'platform' ? platformTabs() : roleTabs();
    section = requested || choices[0][0];
    if (!choices.some(([id]) => id === section)) {
      status(tr((($) => $['settings-this-settings-entry-has-been-removed-re-enable-its-plugin-to-use-it'])), true);
      section = choices[0][0];
    }
    render(openSize);
  }
  function render(openSize = false) {
    reset();
    const choices = mode === 'platform' ? platformTabs() : roleTabs();
    if (!choices.some(([id]) => id === section)) section = choices[0][0];
    pages[mode] = {...empty(), epoch:++epoch, tabs:tabs(choices)};
    if (mode === 'platform') {
      renderPlatform();
      if (assistInquiryState) {
        pages.platform.assistInquiry = assistInquiryState;
      }
      if (section === 'links' && ['services','chat'].includes(linksPane) && !assistInquiryState) {
        const services = platform.connections.filter(chatCompatible);
        const model = platform.api?.models?.chat;
        const saved = !!(model?.enabled && model.model?.trim() && services.some(item => item.id === model.connectionId));
        if (!saved || guidedChat || chatReturn || serviceSaved) pages.platform.chatGuide = {
          current: !services.length ? 0 : saved && !serviceSaved ? 3 : !chatModelsPulled && linksPane === 'chat' ? 1 : 2,
          services: linksPane === 'services', fromChat: !!chatReturn,
          backHome: guidedChat ? () => navigate('home') : undefined,
        };
      }
    } else {
      renderRole();
      if(pages.role.petSize)pages.role.petSize.open=openSize===true;
    }
    publish();
  }

  function renderPlatform() {
    if (section === 'general') return generalSettings();
    if (section === 'connections' || section === 'links' && linksPane === 'services') {
      connections();
      return;
    }
    if (section === 'links') {
      if (linksPane === 'extensions') extensions();
      else purposes();
      return;
    }
    const keys = common('platform');
    const fields = mapped(Object.fromEntries(keys.map(key => [key, platform.schema[key]])), platform.defaults, '', publish);
    const affected = platform.runningDefaults || [];
    const items = library?.()?.items || [];
    const name = t => role => items.find(item=>item.characterId===role.characterId && item.version===role.version)?.name
      || t($=>$['settings-role-number'], {index:affected.indexOf(role)+1});
    for (const key of keys) {
      const input = fields[key];
      const following = affected.filter(role => role.overrides && !role.overrides.includes(key));
      const own = affected.filter(role => role.overrides?.includes(key));
      fields[key].impact = t => [
        input.input==='number' && platform.defaults[key]!==undefined && platform.defaults[key]!==input.value && Number.isFinite(input.value)
          && t($=>$['settings-unsaved-number'],{before:platform.defaults[key],after:input.value}),
        following.length && t($=>$['settings-uses-default'],{names:following.map(name(t)).join(' / ')}),
        own.length && t($=>$['settings-keeps-own'],{names:own.map(name(t)).join(' / ')}),
        affected.length>following.length+own.length && t($=>$['settings-default-unknown']),
      ].filter(Boolean).join(' ');
    }
    const desktop = keys.filter(key => platform.schema[key].group !== 'sound').map(key => fields[key]);
    const sound = keys.filter(key => platform.schema[key].group === 'sound').map(key => fields[key]);
    const appearanceMode = desktop.length ? field('appearance-mode',{
      label:(($) => $['settings-appearance-mode']),type:'select',
      options:{classic:(($) => $['settings-appearance-mode-classic']),wardrobe:(($) => $['settings-appearance-mode-wardrobe'])},
    },platform.appearanceMode,{tip:(($) => $['settings-appearance-mode-help'])}) : null;
    let quickMenuValue = [...(Array.isArray(platform.quickMenu) ? platform.quickMenu : ['wardrobe', 'chat', 'feed', 'rest', 'hide'])];
    const quickMenuBlock = desktop.length ? {
      type: 'quick-menu',
      id: 'platform-quick-menu',
      value: quickMenuValue,
      onChange(next) {
        quickMenuValue = [...next];
        quickMenuBlock.value = quickMenuValue;
        publish();
      },
    } : null;
    const description = ($) => $['settings-desktop-defaults-short'];
    const descriptionTip = ($) => $['settings-characters-can-override-these-defaults-in-their-own-settings-window-and-sound-settings-apply-immediately-after-saving-launch-preferences-apply-on-the-next-launch'];
    editor([], [
      ...(affected.length ? [uiNote($=>$['settings-open-roles'])] : []),
      ...(desktop.length ? [heading(($) => $['settings-desktop-defaults'], description, 'desktop', descriptionTip), group('grid', [...desktop, appearanceMode]), ...(quickMenuBlock ? [quickMenuBlock] : [])] : []),
      ...(sound.length ? [heading(($) => $['settings-sound-defaults'], desktop.length ? undefined : description, 'sound', desktop.length ? undefined : descriptionTip), group('grid', sound)] : []),
    ], () => ({defaults:values(fields),...(appearanceMode?{appearanceMode:appearanceMode.value}:{}),...(quickMenuBlock?{quickMenu:quickMenuValue}:{})}), async (value, explicit, automatic) => {
      const owner = current;
      const changedDefaults=Object.entries(value.defaults).some(([key,entry])=>JSON.stringify(entry)!==JSON.stringify(platform.defaults[key]));
      const changedMode=appearanceMode&&value.appearanceMode!==platform.appearanceMode;
      const changedQuickMenu=quickMenuBlock&&JSON.stringify(value.quickMenu)!==JSON.stringify(platform.quickMenu);
      const base = {revision:platform.revision,uiRevision:formRevision};
      let result;
      if (changedDefaults || changedQuickMenu) result = await call('defaults', {...base,patch:value.defaults,...(changedMode?{appearanceMode:value.appearanceMode}:{}),...(changedQuickMenu?{quickMenu:value.quickMenu}:{})});
      else if (changedMode) result = await call('appearance-mode', {...base,mode:value.appearanceMode});
      if (current !== owner) return;
      platform = {...platform,...result};
      if (!automatic) render();
      return result?.syncError;
    }, {defaultsGuide: true});
    autoCommit([...desktop, ...sound, appearanceMode].filter(Boolean));
  }
  function generalSettings() {
    const defaultBackdrop = platform.platform === 'win32' ? 'mica' : platform.platform === 'darwin' ? 'frosted' : 'off';
    const saved = {silentMode:'off', characterId:'', backgroundMode:'recent', backgroundScope:'home', collectionId:'', imageId:'', windowBackdrop:defaultBackdrop, ...platform.general};
    const view = library() || {items:[]};
    const characters = new Map(), collections = new Map(platform.collections.map(item => [item.id, item.name]));
    for (const item of view.items) {
      if (item.current || !characters.has(item.characterId)) characters.set(item.characterId, item.name);
      const id = item.presentation?.collectionId;
      if (id) collections.set(id, view.groups?.find(group => group.id === id)?.name || item.presentation.collectionName || id);
    }
    const commonModes = {off: $ => $['settings-off'], recent: $ => $['settings-recent-launch']};
    const fullscreen = platform.platform === 'win32' && field('hide-on-fullscreen', {
      type:'boolean', label: $ => $['settings-hide-on-fullscreen'],
    }, saved.hideOnFullscreen === true, {tip: $ => $['settings-hide-on-fullscreen-help']});
    const showChatDebugInfo = field('show-chat-debug-info', {
      type:'boolean', label: $ => $['settings-show-chat-debug-info'],
    }, saved.showChatDebugInfo === true, {tip: $ => $['settings-show-chat-debug-info-help']});
    const select = (id, label, options, initial, extra) => field(id, {type:'select', label, options}, initial, extra);
    const character = select('startup-character', $ => $['settings-startup-character'],
      {'': $ => $['settings-select-an-option'], ...Object.fromEntries(characters)}, saved.characterId);
    const collection = select('background-collection', $ => $['settings-background-collection'],
      {'': $ => $['settings-select-an-option'], ...Object.fromEntries(collections)}, saved.collectionId);
    let imageId = saved.imageId;
    const imageStatus = uiNote(imageId ? $ => $['settings-image-ready'] : $ => $['settings-image-formats'], {live:true});
    const importImage = button($ => $['settings-choose-image'], () => run(async () => {
      let result;
      try { result = await call('background-import', {uiRevision:formRevision}); }
      catch { throw Error(tr($ => $['settings-image-import-error'])); }
      if (result.cancelled) return;
      imageId = result.imageId;
      imageStatus.text = result.name;
      await commit();
    }));
    const silent = select('silent-mode', $ => $['settings-silent-mode'],
      {...commonModes, character: $ => $['settings-select-character']}, saved.silentMode,
      {tip: $ => $['settings-silent-help'], onChange:next => update(next, background.value)});
    const closeAction = select('close-action', $ => $['settings-close-action'], {
      ask: $ => $['settings-close-ask'],
      tray: platform.platform === 'darwin' ? $ => $['settings-close-menu'] : $ => $['settings-close-tray'],
      quit: $ => $['settings-close-quit'],
    }, saved.closeAction ?? 'ask');
    const backdropSupported = platform.vibrancySupported !== false;
    const backdropOptions = platform.platform === 'darwin'
      ? {off: $ => $['settings-off'], frosted: $ => $['settings-window-backdrop-frosted']}
      : {off: $ => $['settings-off'], frosted: $ => $['settings-window-backdrop-acrylic'], mica: $ => $['settings-window-backdrop-mica']};
    const backdrop = select('window-backdrop', $ => $['settings-window-backdrop'],
      backdropOptions, backdropSupported ? saved.windowBackdrop : 'off',
      {disabled: !backdropSupported, tip: backdropSupported ? $ => $['settings-window-backdrop-help'] : $ => $['settings-window-backdrop-unsupported']});
    const background = select('immersive-background', $ => $['settings-immersive-background'],
      {...commonModes, collection: $ => $['settings-select-collection'], image: $ => $['settings-manual-image']}, saved.backgroundMode,
      {tip: $ => $['settings-background-help'], onChange:next => update(silent.value, next)});
    const scope = select('background-scope', $ => $['settings-background-scope'],
      {home: $ => $['settings-background-scope-home'], all: $ => $['settings-background-scope-all']}, saved.backgroundScope);
    function controls(silentMode, backgroundMode) {
      return [heading($ => $['settings-general'], undefined, 'general'), silent,
        ...(silentMode === 'character' ? [character] : []), closeAction, ...(fullscreen ? [fullscreen] : []), showChatDebugInfo, backdrop, background,
        ...(backgroundMode !== 'off' ? [scope] : []),
        ...(backgroundMode === 'collection' ? [collection] : []),
        ...(backgroundMode === 'image' ? [group('actions', [importImage, imageStatus])] : [])];
    }
    function update(silentMode, backgroundMode) {
      pages.platform.controls = controls(silentMode, backgroundMode);
      publish();
    }
    editor([], controls(saved.silentMode, saved.backgroundMode), () => ({
      silentMode:silent.value, closeAction:closeAction.value, backgroundMode:background.value, backgroundScope:scope.value, windowBackdrop:backdrop.value, showChatDebugInfo:showChatDebugInfo.value,
      ...(fullscreen ? {hideOnFullscreen:fullscreen.value} : {}),
      ...(silent.value === 'character' ? {characterId:character.value} : {}),
      ...(background.value === 'collection' ? {collectionId:collection.value} : {}),
      ...(background.value === 'image' ? {imageId} : {}),
    }), async (general, explicit, automatic) => {
      const owner = current;
      if (general.silentMode === 'character' && !characters.has(general.characterId)) throw Error(tr($ => $['settings-select-character']));
      if (general.backgroundMode === 'collection' && !collections.has(general.collectionId)) throw Error(tr($ => $['settings-select-collection']));
      if (general.backgroundMode === 'image' && !general.imageId) throw Error(tr($ => $['settings-choose-image']));
      const result = await call('general-save', {revision:platform.revision, uiRevision:formRevision, general});
      if (result.missingBackground) throw Error(tr($ => $['settings-background-unavailable']));
      if (owner !== current) return;
      platform = {...platform, ...result};
      if (!automatic) render();
    });
    const commit = autoCommit([silent, character, closeAction, fullscreen, showChatDebugInfo, backdrop,
      background, scope, collection].filter(Boolean), (value, saved) => {
      // An incomplete source picker must not block an unrelated preference.
      if (value.silentMode === 'character' && !characters.has(value.characterId)) {
        value.silentMode = saved.silentMode;
        delete value.characterId;
        if (saved.characterId) value.characterId = saved.characterId;
      }
      if ((value.backgroundMode === 'collection' && !collections.has(value.collectionId)) ||
          (value.backgroundMode === 'image' && !value.imageId)) {
        value.backgroundMode = saved.backgroundMode;
        value.backgroundScope = saved.backgroundScope;
        delete value.collectionId;
        delete value.imageId;
        if (saved.collectionId) value.collectionId = saved.collectionId;
        if (saved.imageId) value.imageId = saved.imageId;
      }
      return value;
    });
  }
  function protocolLabel(connection) {
    if (connection.type === 'qq') return connection.adapter === 'qq-official' ? (($) => $['settings-qq-official-bot']) : (($) => $['settings-onebot-v11']);
    return ({...modelProtocols, jev:($) => $['settings-jev-specific-protocol'], image:($) => $['settings-image-api']})[connection.type] || connection.type.toUpperCase();
  }
  function switchLinksPane(nextPane) {
    return run(async () => {
      if (!await leave()) return;
      memoryFirst = !!notebookReturn;
      linksPane = nextPane;
      connectionEdit = null;
      render();
    });
  }
  function linksHeader() {
    if (section !== 'links') return [];
    const apiCount = platform.connections.filter(c => c.type !== 'qq').length;
    const steps = [
      {id:'chat', title:($) => $['settings-text-chat'], badge:''},
      {id:'services', title:(($) => $['settings-api-service']), badge: apiCount ? String(apiCount) : ''},
      {id:'purposes', title:(($) => $['settings-model-purposes']), badge:''},
      {id:'extensions', title:(($) => $['settings-model-and-memory-enhancements']), badge:''},
    ];
    return [
      heading((($) => $['settings-connections']), (($) => $['settings-configure-model-apis-here-for-all-characters-to-share']), 'links'),
      ...(notebookReturn ? [uiNote($ => $['settings-guide-notebook-origin'], {style:'help'})] : []),
      group('stepper', [
        ...steps.map(step => button(step.title, () => switchLinksPane(step.id), {
          id: 'ai-tab-' + step.id,
          primary: linksPane === step.id,
          badge: step.badge,
        })),
        button(($) => $['settings-ai-usage'], () => navigate('usage')),
        ...(chatReturn || notebookReturn ? [button(notebookReturn ? $ => $['settings-guide-return-notebook'] : $ => $['settings-return-chat'], () => run(async () => {
          const notebook = !!notebookReturn, token = notebookReturn || chatReturn;
          if (!await leave()) return;
          notebookReturn = chatReturn = '';
          render();
          const result = await api.command(notebook ? 'return-to-notebook' : 'return-to-chat', {token});
          if (!result?.returned) status(tr(notebook ? $ => $['settings-guide-notebook-away'] : $ => $['settings-return-unavailable']), true);
        }))] : []),
      ]),
    ];
  }
  function connections() {
    const isApi = section === 'links';
    const items = platform.connections.filter(connection => isApi ? connection.type !== 'qq' : connection.type === 'qq');
    const cards = items.map(connection => {
      const references = connection.references ?? [];
      const urlText = connection.type === 'qq' && connection.adapter === 'qq-official'
        ? 'AppID / ' + connection.appId
        : connection.baseUrl;
      const meta = [
        {format:t=>t(connection.hasKey ? (($) => $['settings-credentials-configured']) : (($) => $['settings-no-access-credentials-configured']))},
        ...(connection.sessionOnly ? [{format:t=>t(($) => $['settings-this-session-only'])}] : []),
        {format:t=>references.length
          ? t((($) => $['settings-used-by']), {names:references.map(ref => ref.name).join('、')})
          : t((($) => $['settings-not-used-yet']))},
      ];
      return group('card', [
        group('actions', [
          button((($) => $['settings-edit']), () => run(async () => {if (await leave()) {connectionEdit = connection; render();}})),
          button((($) => $['settings-delete']), () => run(async () => {
            if (!await leave()) return;
            if (references.length) throw Error(tr((($) => $['settings-this-connection-is-still-used-by']),{names:references.map(ref=>ref.name).join('、')}));
            if (!await ask(tr((($) => $['settings-delete-the-connection']),{name:connection.name}))) return;
            platform = await call('connection-delete', {id:connection.id, revision:platform.revision});
            connectionEdit = null;
            render();
          }), {destructive:true,disabled:!!references.length}),
        ]),
      ], {
        id: 'connection-' + connection.id,
        title: connection.name,
        badge: protocolLabel(connection),
        badgeTone: 'accent',
        url: urlText,
        meta,
        active: connectionEdit?.id === connection.id,
      });
    });
    const source = connectionEdit || {name:'', type:isApi?'chat':'qq', adapter:'qq-official', baseUrl:'', self:'', eventPort:3001};
    const official=!isApi&&source.adapter==='qq-official';
    const specs = {
      name:{label:(($) => $['settings-connection-name'])},
      type:{label:(($) => $['settings-service-protocol']),type:'select',options:isApi?{...modelProtocols,jev:(($) => $['settings-jev-specific-protocol']),image:(($) => $['settings-image-api'])}:{qq:'QQ / OneBot'}},
      baseUrl:{label:(($) => $['settings-api-base-url'])},
      key:{label:isApi?(($) => $['settings-api-key-label']):official?'AppSecret':(($) => $['settings-bridge-access-token-label']),type:'password'},
      ...(source.id && source.hasKey ? {clearKey:{label:(($) => $['settings-clear-access-credentials']),type:'boolean'}} : {}),
    };
    if(official){delete specs.baseUrl;specs.appId={label:'AppID'};}
    if (!isApi&&!official) Object.assign(specs, {
      eventSecret:{label:(($) => $['settings-qq-event-signing-key']),type:'password'},
      ...(source.id && source.hasEventSecret ? {clearEventSecret:{label:(($) => $['settings-clear-event-signing-key']),type:'boolean'}} : {}),
      self:{label:(($) => $['settings-qq-companion-account-confirm-after-testing'])},
      eventPort:{label:(($) => $['settings-qq-local-event-port']),type:'number',min:1024,max:65535},
    });
    const fields = mapped(specs, source);
    const preset = isApi ? field('providerPreset', {
      label: $ => $['settings-model-provider'], type:'select',
      options:Object.fromEntries(modelProviders.map(row=>[row.name,row.name==='custom' ? $ => $['settings-model-custom'] : row.name])),
    },modelProviders.find(row=>row.baseUrl===source.baseUrl && row.protocol===source.type)?.name || 'custom', {
      onChange:value=>{
        const row=modelProviders.find(item=>item.name===value);
        if(!row)return;
        setField(fields.key,'');
        setField(fields.name,row.baseUrl ? row.name : '');
        setField(fields.baseUrl,row.baseUrl);
        setField(fields.type,row.protocol);
        publish();
      },
    }) : null;
    if(preset){
      for(const input of [fields.baseUrl,fields.type]){
        const change=input.change;
        input.change=value=>{change(value);setField(preset,modelProviders.find(row=>row.baseUrl===fields.baseUrl.value && row.protocol===fields.type.value)?.name || 'custom');publish();};
      }
    }
    if (isApi && fields.key) {
      const changeKey = fields.key.change;
      fields.key.change = value => { changeKey(value); publish(); };
    }
    const readyToPull = isApi && dynamicNote(t => {
      const hasUrl = !!String(fields.baseUrl?.value || '').trim();
      const hasKey = !!String(fields.key?.value || '').trim() || (!!source.id && !!source.hasKey && !fields.clearKey?.value);
      return hasUrl && hasKey && chatCompatible({ type: fields.type?.value || source.type })
        ? t($ => $['settings-service-ready-pull-hint'])
        : '';
    }, { style: 'impact', live: true });
    if(!isApi){
      delete fields.type;
      fields.adapter=field('adapter',{label:(($) => $['settings-service-protocol']),type:'select',options:{
        'qq-official':(($) => $['settings-qq-official-bot']),'onebot-v11':(($) => $['settings-onebot-v11']),
      }},source.adapter||'onebot-v11',{tip:(($) => $['settings-bot-protocol-tip']),onChange:adapter=>{
        const savedBaseline=baseline;
        connectionEdit={...source,name:fields.name.value,adapter};render();
        baseline=savedBaseline;publish();
      }});
    }
    const leftContent = cards.length
      ? [group('connections', cards)]
      : [note(isApi ? (($) => $['settings-services-empty']) : (($) => $['settings-bots-empty']), {style:'help'})];
    if (!isApi && botSaved) {
      leftContent.unshift(group('callout', [
        note(($) => $['settings-bot-saved-guide'], {style:'help'}),
        button(($) => $['settings-go-to-character-settings'], () => navigate('library'), {primary:true}),
      ]));
    }
    const chat = platform.api?.models?.chat;
    if (isApi && items.some(item => ['chat', 'responses', 'messages', 'interactions'].includes(item.type)) && !chat?.connectionId) {
      leftContent.unshift(group('callout', [
        note(($) => $['settings-chat-needs-model'], {style:'help'}),
        button(($) => $['settings-choose-chat-model'], () => switchLinksPane('chat'), {primary:true}),
      ]));
    }
    let scanId;
    const scan = group('actions',[]);
    const startScan = button($=>$['settings-bot-scan'],()=>run(async()=>{
      scanId = undefined;
      await pair('qq-scan',{},state=>{
        if (state.failure) {
          const reason=state.failure==='connector'?($=>$['settings-bot-scan-unavailable']):($=>$['settings-bot-scan-failed']);
          scan.blocks=[startScan,note(reason,{live:true})];
        } else if (state.expired) {
          scan.blocks=[startScan,note($=>$['settings-bot-expired'],{live:true})];
        } else if (state.appId) {
          if(scanId!==state.id){
            scanId=state.id;
            setField(fields.appId,state.appId);
            setField(fields.key,'');
            if(fields.clearKey)setField(fields.clearKey,false);
            if(!fields.name.value)setField(fields.name,'QQ '+state.appId);
          }
          const message=state.gateway==='connecting'?($=>$['settings-bot-scan-connecting']):
            state.gateway==='failed'?($=>$['settings-bot-scan-offline']):
            state.gateway==='occupied'?($=>$['settings-bot-scan-occupied']):($=>$['settings-bot-scanned']);
          scan.blocks=[note(message,{live:true}),state.gateway==='connecting'?cancelScan:startScan];
        } else {
          scan.blocks=[...(state.url?[{type:'bot-qr',url:state.url,label:$=>$['settings-bot-scan']}]:[]),
            note(state.url?($=>$['settings-bot-scan-hint']):($=>$['settings-bot-wait']),{live:true}),cancelScan];
        }
      });
    }),{primary:true});
    function clearScan(){stopPairing();scanId=undefined;scan.blocks=[startScan];publish();}
    const cancelScan=button($=>$['settings-bot-cancel'],clearScan);
    if(official){
      scan.blocks=[startScan];
      for(const input of [fields.key,fields.appId,fields.clearKey].filter(Boolean)){
        const change=input.change;
        input.change=value=>{change(value);clearScan();};
      }
    }
    const formControls = [
      heading(
        source.id?(($) => $['settings-edit-connection']):isApi?(($) => $['settings-add-api-service']):(($) => $['settings-add-bot-connection']),
        isApi ? undefined : (($) => $['settings-bot-add-short']),
        isApi ? 'links' : 'bot',
        isApi ? (($) => $['settings-model-key-tip'])
          : (($) => $['settings-the-main-process-stores-credentials-encrypted-after-changing-the-connection-url-enter-new-credentials-or-explicitly-clear-the-old-ones']),
      ),
      ...(isApi && source.references?.length ? [note(($) => $['settings-shared-address'],{style:'help'})] : []),
      ...(source.id ? [group('actions', [button((($) => $['settings-create-another-connection']), () => run(async () => {if (await leave()) {connectionEdit=null; render();}}), {compact:true})])] : []),
      ...(!isApi?[group('grid',[fields.adapter]),official?scan:note($=>$['settings-bot-onebot-hint'],{style:'help'})]:[]),
      group('grid', [...(preset?[preset]:[]),...Object.values(fields).filter(f=>f!==fields.adapter)]),
      ...(readyToPull ? [readyToPull] : []),
    ];
    editor(leftContent, formControls, () => ({id:source.id, type:source.type, clearKey:false, clearEventSecret:false, ...values(fields),scanId}), async connection => {
      const before = new Set(platform.connections.map(item => item.id));
      platform = await call('connection-save', {revision:platform.revision, connection});
      botSaved = !isApi && !source.id;
      connectionEdit = null;
      if (isApi && chatCompatible(connection) && (!source.id || guidedChat || chatReturn || !chat?.connectionId)) {
        chatService = connection.id || platform.connections.find(item => !before.has(item.id))?.id || '';
        linksPane = 'chat';
        serviceSaved = true;
        chatModelsPulled = false;
        pulledChatModelIds = [];
      }
      render();
    }, {header: linksHeader(), layout: 'split',
      saveLabel: isApi && chatCompatible(source) && (!source.id || guidedChat || chatReturn || !chat?.connectionId) ? ($) => $['settings-save-service'] : undefined});
  }

  function extensions() {
    const saved = platform.extensions.data;
    const {fields, chatCard, embeddingCard, backendCard} = extensionCards({
      saved, connections:platform.connections, localNlp:platform.localNlp, mapped, group, dynamicNote,
    });
    const sharedBlocks = [
      group('actions', [['shared-export',(($) => $['settings-export-shared-memory-and-deletion-ledger'])], ['shared-import',(($) => $['settings-restore-shared-memory-backup'])]].map(([command,title]) =>
        button(title, () => run(async () => {
          if (!await leave()) return;
          const result = await call(command);
          if (!result.cancelled && command === 'shared-import') {platform=result; render();}
          status(result.cancelled?tr((($) => $['settings-canceled'])):tr((($) => $['settings-shared-memory-operation-completed'])));
        })))),
    ];
    const shared = platform.sharedMemory;
    if (shared) {
      const pagesCount = Math.max(1,Math.ceil(shared.records.length/100));
      sharedPage = Math.min(sharedPage, pagesCount-1);
      sharedBlocks.push(dynamicNote(t=>t((($) => $['settings-shared-records-external-items-await-synchronization-or-deletion']),{count:shared.records.length,pending:shared.pending})));
      if (pagesCount>1) sharedBlocks.push(group('actions',[
        dynamicNote(t=>t((($) => $['settings-page']),{page:sharedPage+1,pages:pagesCount})),
        ...[[(($) => $['settings-previous-page']),-1],[(($) => $['settings-next-page']),1]].map(([label,delta])=>button(label,()=>{sharedPage+=delta;render();},{disabled:sharedPage+delta<0||sharedPage+delta>=pagesCount})),
      ]));
      for (const row of shared.records.slice(sharedPage*100,(sharedPage+1)*100)) {
        const scope=field('scope-'+row.key,{label:(($) => $['settings-sharing-scope']),type:'select',options:{profile:(($) => $['settings-all-characters-in-the-current-data-directory']),roles:(($) => $['settings-specified-characters-leave-blank-to-revoke-all-access'])}},row.scope.kind);
        const roles=field('roles-'+row.key,{label:(($) => $['settings-stable-character-ids-separated-by-commas'])},row.scope.roleIds?.join(',')||'');
        sharedBlocks.push(group('fieldset',[note(row.text),scope,roles,button((($) => $['settings-apply-this-permission']),()=>run(async()=>{
          if (!await leave() || !await ask(tr((($) => $['settings-update-read-permission-for-this-shared-memory-data-already-sent-to-a-model-cannot-be-withdrawn'])))) return;
          platform=await call('shared-scope',{key:row.key,scope:{kind:scope.value,...(scope.value==='roles'?{roleIds:roles.value.split(',').map(s=>s.trim()).filter(Boolean)}:{})},seq:shared.seq});
          render();
        }))],{id:'shared-'+row.key,title:row.ownerRoleId}));
      }
    }
    const sharedCard = group('purpose-card', sharedBlocks, {
      id: 'ext-card-shared',
      icon: 'share',
      title: (($) => $['settings-shared-memory-backup-and-authorization-title']),
      subtitle: (($) => $['settings-shared-memory-short']),
      tip: (($) => $['settings-single-character-backups-and-the-platform-shared-library-are-stored-separately-restoring-merges-the-deletion-ledger-and-turns-off-external-sync-permissions-for-restored-records-can-be-managed-here']),
    });
    const controls = [group('purpose-grid', [chatCard, embeddingCard, backendCard, sharedCard])];
    const read = () => ({version:1,...Object.fromEntries(Object.entries(fields).map(([key,group])=>[key,Object.fromEntries(Object.entries(group).map(([name,input])=>[name,name.endsWith('ConnectionId')||name==='connectionId'?input.value||null:input.value]))]))});
    editor([],controls,read,async data => {platform=await call('extensions-save',{revision:platform.extensions.revision,uiRevision:formRevision,data});render();},{header:linksHeader()});
  }

  function purposes() {
    const apiSettings = platform.api;
    const simple = linksPane === 'chat';
    const candidate = apiSettings.candidates.find(item => item.id === candidateId);
    const content = [];
    if (!apiSettings.configured && apiSettings.candidates.length) {
      content.push(group('callout', [
        heading((($) => $['settings-select-previous-configuration']),(($) => $['settings-choose-one-previous-character-configuration-as-the-initial-global-configuration-then-review-its-purposes-and-save'])),
        field('api-migration',{label:(($) => $['settings-initial-global-configuration']),type:'select',options:{'':(($) => $['settings-select-an-option']),new:(($) => $['settings-use-a-new-configuration']), ...Object.fromEntries(apiSettings.candidates.map(item=>[item.id,item.sources.map(source=>source.name).join('、')]))}},candidateId,{
          onChange(value) {void run(async ()=> {
            if (!await leave()) {render(); return;}
            candidateId=value;render();
          });},
        }),
      ]));
    }
    const services=[...platform.connections,...(candidate?.services||[])], base=candidate?.models||apiSettings.models;
    const apiServices = services.filter(service => simple ? chatCompatible(service) : service.type !== 'qq');
    if (!apiServices.length) {
      content.push(group('callout', [
        note(($) => $['settings-purpose-needs-service'], {style:'help'}),
        button(($) => $['settings-add-api-service'], () => switchLinksPane('services'), {primary:true}),
      ]));
    }
    if (!apiServices.length && (simple || !apiSettings.configured && !candidate)) {
      Object.assign(pages.platform, {header: linksHeader(), content});
      return;
    }
    const purposeMeta = {
      chat: ($) => $['settings-purpose-chat-help'],
      presentation: ($) => $['settings-purpose-presentation-help'],
      memory: ($) => $['settings-purpose-memory-help'],
      image: ($) => $['settings-purpose-image-help'],
    };
    const models={}, purposeCards=[];
    for (const [purpose,title] of Object.entries({chat: (($) => $['settings-text-chat']),presentation: (($) => $['settings-character-presentation']),memory: (($) => $['settings-memory-summary']),image: (($) => $['settings-image-generation'])})) {
      if (simple && purpose !== 'chat') continue;
      const saved=base[purpose];
      const types=purpose==='presentation'?['chat','responses','messages','interactions','jev']:purpose==='image'?['image']:['chat','responses','messages','interactions'];
      const initialConnectionId = (simple && !candidate && chatService) || saved.connectionId || (simple && apiServices.length===1 ? apiServices[0].id : '');
      const feedback=uiNote(initialConnectionId ? (($) => $['settings-pull-models-first-hint']) : (($) => $['settings-select-a-saved-api-service-to-find-models-you-do-not-need-to-enter-a-model-or-save-the-purpose-first']),{live:true,style:'help'});
      const resultFields=group('plain',[]);
      let serviceVersion=0;
      const defaultMode = purpose==='presentation' ? (saved.mode ?? (saved.enabled ? 'custom' : 'inline')) : purpose==='memory' ? (saved.mode ?? (saved.enabled ? 'custom' : 'inherit')) : undefined;
      const modeOptions = {
        presentation: {
          inline: ($) => $['settings-presentation-mode-inline'],
          custom: ($) => $['settings-presentation-mode-custom'],
          disabled: ($) => $['settings-presentation-mode-disabled'],
        },
        memory: {
          inherit: ($) => $['settings-memory-mode-inherit'],
          custom: ($) => $['settings-memory-mode-custom'],
          disabled: ($) => $['settings-memory-mode-disabled'],
        },
      };
      const modeField = modeOptions[purpose]
        ? field(purpose+'-mode',{label:($) => $['settings-purpose-mode'],type:'select',options:modeOptions[purpose]},defaultMode,{onChange(){publish();}})
        : null;
      const connection=field(purpose+'-connection',{label:(($) => $['settings-api-service']),type:'select',options:{'':(($) => $['settings-no-service-selected']),...options(services.filter(service=>types.includes(service.type)))}},initialConnectionId,{
        onChange(){serviceVersion++;if(purpose==='chat'){chatModelsPulled=false;pulledChatModelIds=[];updateEffort(true);}resultFields.blocks=[];setUiNote(feedback,(($) => $['settings-pull-models-first-hint']));publish();},
      });
      const enabled=field(purpose+'-enabled',{label:(($) => $['settings-enable-this-purpose']),type:'boolean'},saved.enabled,{onChange:publish});
      const model=field(purpose+'-model',{label:(($) => $['settings-model-name'])},saved.model,{onChange:publish});
      const maxOutputTokens=field(purpose+'-tokens',{label:(($) => $['settings-maximum-output-tokens']),type:'number',min:1},saved.maxOutputTokens);
      const timeoutMs=field(purpose+'-timeout',{label:(($) => $['settings-timeout-milliseconds']),type:'number',min:1000,max:600000},saved.timeoutMs);
      const prompt=field(purpose+'-prompt',{label:(($) => $['settings-additional-prompt-for-this-purpose']),type:'textarea'},saved.prompt);
      const effortLabels = {
        '': $ => $['settings-effort-default'], none: $ => $['settings-effort-none'],
        minimal: $ => $['settings-effort-minimal'], low: $ => $['settings-effort-low'],
        medium: $ => $['settings-effort-medium'], high: $ => $['settings-effort-high'],
        xhigh: $ => $['settings-effort-xhigh'], max: $ => $['settings-effort-max'],
      };
      const effort = purpose === 'chat' ? field('chat-reasoning-effort', {
        label: $ => $['settings-effort'], type:'select', options:effortLabels,
      }, saved.reasoningEffort || '', {tip: $ => $['settings-effort-tip']}) : null;
      function updateEffort(reset) {
        if (!effort) return;
        const levels = reasoningLevels(services.find(item => item.id === connection.value)?.type);
        effort.disabled = !levels.length;
        effort.options = Object.fromEntries(['', ...levels].map(key => [key, effortLabels[key]]));
        if (reset || !levels.includes(effort.value)) setField(effort, '');
      }
      updateEffort(initialConnectionId !== saved.connectionId);
      const samplingFields = purpose === 'chat' ? [
        ['temperature', '0–2', ($) => $['settings-sampling-temperature']],
        ['top_p', '0–1', ($) => $['settings-sampling-top-p']],
        ['top_k', '1+', ($) => $['settings-sampling-top-k']],
        ['frequency_penalty', '−2–2', ($) => $['settings-sampling-frequency']],
        ['presence_penalty', '−2–2', ($) => $['settings-sampling-presence']],
      ].map(([key, range, tip]) => field('chat-sampling-'+key, {label:key+' ('+range+')'}, String(saved.sampling?.[key] ?? ''), {tip})) : [];
      const sampling = () => Object.fromEntries(samplingFields.filter(f=>String(f.value).trim()!=='').map(f=>[f.id.slice('chat-sampling-'.length),Number(f.value)]));
      const vision=purpose==='chat'?field('vision',{label:(($) => $['settings-image-understanding']),type:'select',options:{supported:saved.visionVerified?(($) => $['settings-verified-allow-image-understanding']):(($) => $['settings-vision-allow-multimodal']),unknown:(($) => $['settings-unverified-do-not-upload-images']),unsupported:(($) => $['settings-disable-image-understanding'])}},saved.vision):null;
      const block=purpose==='chat'?'chat':purpose==='presentation'?'presentationModel':purpose==='memory'?'memory':null;
      const customFields=[connection];
      models[purpose] = () => {
        const currentMode = modeField ? modeField.value : undefined;
        return {
          ...saved,
          ...values({enabled,model,maxOutputTokens,timeoutMs,prompt,...(vision?{vision}:{})}),
          ...(currentMode ? {mode:currentMode, enabled:currentMode==='custom'} : {}),
          connectionId:connection.value||null,
          ...(purpose==='chat'?{sampling:sampling(),reasoningEffort:effort.value || undefined}:{}),
        };
      };
      if (purpose!=='image') {
        const commands=[['models-list',(($) => $['settings-find-available-models-primary'])],['model-test',(($) => $['settings-test-api'])],...(purpose==='chat'?[['vision-test',(($) => $['settings-verify-image-understanding'])]]:[])];
        customFields.push(group('actions',(simple ? commands.slice(0,1) : commands).map(([command,label]) => button(label,()=>run(async()=>{
          const connectionId=connection.value,request=current,version=serviceVersion;
          if (command==='models-list'&&!connectionId) {setUiNote(feedback,(($) => $['settings-please-select-an-api-service-first']));throw Error(tr(feedback.text));}
          if (command!=='models-list'&&(dirty()||!platform.api.configured)) {setUiNote(feedback,(($) => $['settings-save-the-global-purpose-configuration-before-testing-the-api']));throw Error(tr(feedback.text));}
          if (command!=='models-list'&&!await ask(tr((($) => $['settings-the-test-sends-sample-data-and-uses-the-configured-output-limit-charges-may-apply-continue'])))) return;
          setUiNote(feedback,command==='models-list'?(($) => $['settings-retrieving-models']):(($) => $['settings-testing-api']));
          publish();
          let result;
          try {result=await call(command,{purpose,confirmed:true,uiRevision:formRevision,...(command==='models-list'?{connectionId}:{})});}
          catch(error) {feedback.text=error.message;throw error;}
          if(request!==current||version!==serviceVersion||connectionId!==connection.value)return;
          if(command==='models-list'){
            const items=Array.isArray(result.models)?result.models:result.models?.models||[];
            const ids=items.map(item=>typeof item==='string'?item:item.id).filter(Boolean);
            const modelsMap=Object.fromEntries(ids.map(id=>[id,id]));
            if(purpose==='chat'){
              chatModelsPulled=ids.length>0;
              pulledChatModelIds=ids;
              if(ids.length===1&&!String(model.value||'').trim())setField(model,ids[0]);
            }
            resultFields.blocks=ids.length?[field(purpose+'-model-picker',{label:(($) => $['settings-available-models']),type:'select',options:{'':(($) => $['settings-select-a-model-then-save']),...modelsMap}},ids.includes(String(model.value||''))?String(model.value):'',{
              className:'model-picker',formatLabel:t=>t((($) => $['settings-available-models-for']),{purpose:t(title)}),onChange(value){if(value){setField(model,value);publish();}},
            })]:[];
            setUiNote(feedback,ids.length?(($) => $['settings-model-list-loaded-select-a-model-and-save-to-apply']):(($) => $['settings-the-service-returned-no-models-check-service-permissions-or-enter-the-model-name-manually']));
            publish();
            status(tr(feedback.text));
          } else if(command==='vision-test'){
            platform=result.platform;render();status(tr((($) => $['settings-image-understanding-verified-all-characters-share-this-model-s-verification-result'])));
          } else {
            setUiNote(feedback,(($) => $['settings-api-test-passed-nothing-was-written-to-character-chat-or-memory']));status(tr(feedback.text));
          }
        }), { id: command === 'models-list' ? (purpose === 'chat' ? 'pull-chat-models' : 'pull-' + purpose + '-models') : undefined, primary: command === 'models-list' && (simple || !String(model.value || '').trim()) }))),feedback,resultFields,model);
      } else {
        customFields.push(model);
      }
      if (vision && !simple) customFields.push(vision);
      const samplingBlocks = purpose === 'chat' ? [effort, note(($) => $['settings-sampling-help'], {style:'help'}), ...samplingFields,
        group('actions', [button(($) => $['settings-sampling-reset'], () => {
          setField(effort,'');
          samplingFields.forEach(field=>setField(field,''));
          publish();
        })])] : [];
      const advancedDrawer = group('collapsible', [maxOutputTokens, timeoutMs, ...(simple ? [] : [prompt]), ...samplingBlocks], {
        title: ($) => $['settings-advanced-parameters'],
        formatSummary: t => [
          t(($) => $['settings-purpose-advanced-summary'], {
            tokens: maxOutputTokens.value,
            seconds: Math.round(timeoutMs.value / 1000),
          }),
          !simple && saved.prompt?.trim() ? t(($) => $['settings-purpose-extra-prompt']) : '',
        ].filter(Boolean).join(' / '),
      });
      const blocks=block&&!has(block)?[uiNote((($) => $['settings-the-corresponding-plugin-is-disabled-settings-can-be-saved-and-used-after-the-plugin-is-enabled']),{style:'help'})]:[];
      if (simple) {
        if (serviceSaved) blocks.push(note(($) => $['settings-chat-service-saved'], {style:'help'}));
        blocks.push(...customFields, note(($) => $['settings-chat-effect'], {style:'help'}), advancedDrawer);
        models.chat = () => ({...saved, ...values({maxOutputTokens,timeoutMs}), enabled:true, connectionId:connection.value || null, model:model.value.trim(),sampling:sampling(),reasoningEffort:effort.value || undefined});
      } else if (modeField) {
        const routing = dynamicNote(t=>{
          if(modeField.value==='disabled')return t($=>$['settings-routing-off']);
          const own=modeField.value==='custom';
          const target=own?models[purpose]():models.chat();
          if(!target?.enabled||!target.connectionId||!target.model?.trim())return t(own?$=>$['settings-routing-incomplete']:$=>$['settings-routing-chat-incomplete']);
          return t(own?$=>$['settings-routing-own']:$=>$['settings-routing-chat'],{model:target.model});
        },{live:true,style:'impact'});
        blocks.push(modeField, routing, group('collapsible', [...customFields, advancedDrawer], {
          title: ($) => $['settings-purpose-custom-model'],
          summary: defaultMode === 'custom' && saved.model ? saved.model : (($) => $['settings-purpose-custom-only']),
          defaultOpen: defaultMode === 'custom',
        }));
      } else if (purpose === 'image') {
        blocks.push(group('collapsible', [...customFields, advancedDrawer], {
          title: ($) => $['settings-purpose-image-model'],
          summary: saved.enabled && saved.model ? saved.model : (($) => $['settings-disabled']),
          defaultOpen: saved.enabled,
        }));
      } else {
        blocks.push(...customFields, advancedDrawer);
      }
      purposeCards.push(group('purpose-card', blocks, {
        id: 'purpose-' + purpose,
        icon: purpose,
        title,
        subtitle: purposeMeta[purpose],
        ...(modeField || simple ? {} : {headerToggle: enabled}),
        localizeTitle: true,
      }));
    }
    if (memoryFirst) purposeCards.sort((a, b) => Number(b.icon === 'memory') - Number(a.icon === 'memory'));
    if (simple) content.push(group('actions', [button(($) => $['settings-add-api-service'], () => switchLinksPane('services'))]));
    editor(content,simple ? purposeCards : [group('purpose-grid', purposeCards)],
      ()=>({...base,...Object.fromEntries(Object.entries(models).map(([purpose,read])=>[purpose,read()]))}),
      async (savedModels, explicit) => {
        if (simple && (!savedModels.chat.model || !savedModels.chat.connectionId)) throw Error(tr(($) => $['settings-chat-missing']));
        const notebook = !simple && !!notebookReturn;
        const token = explicit && (notebook ? notebookReturn : simple && chatReturn);
        const shouldAskAssist = explicit && simple && !platform.chatAssistPrompted && !!savedModels.chat?.model;
        platform=await call('api-save',{revision:platform.revision,uiRevision:formRevision,candidateId,models:savedModels});
        if (token) notebookReturn = chatReturn = '';
        else if (simple && notebookReturn && explicit) linksPane = 'purposes';
        candidateId=chatService='';serviceSaved=false;
        const finishReturn = async () => {
          if (token) {
            const result = await api.command(notebook ? 'return-to-notebook' : 'return-to-chat',{token}).catch(()=>null);
            if (!result?.returned) status(tr(notebook ? $ => $['settings-guide-notebook-saved'] : $ => $['settings-chat-origin-changed']));
            return;
          }
          if (guidedChat) {
            guidedChat = false;
            await navigate('home');
          }
        };
        if (shouldAskAssist) {
          const primaryModel = savedModels.chat.model;
          const primaryConnectionId = savedModels.chat.connectionId;
          const choices = [...pulledChatModelIds];
          assistInquiryState = {
            primaryModel,
            availableModels: choices,
            onSkip: () => run(async () => {
              assistInquiryState = null;
              platform = await call('chat-assist-defaults', { revision: platform.revision });
              render();
              await finishReturn();
            }),
            onConfirm: (choice) => run(async () => {
              assistInquiryState = null;
              const assistModel = choice.mode === 'light' ? (choice.lightModel || '') : '';
              platform = await call('chat-assist-defaults', {
                revision: platform.revision,
                settings: {
                  title: { enabled: true, model: assistModel },
                  suggest: { enabled: true, model: assistModel },
                  complete: platform.chatAssistDefaults?.complete || { enabled: false, model: '' },
                },
              });
              if (choice.mode === 'light' && choice.alsoMemory && choice.lightModel) {
                platform = await call('api-save', {
                  revision: platform.revision,
                  uiRevision: formRevision,
                  models: {
                    ...platform.api.models,
                    memory: {
                      ...platform.api.models.memory,
                      mode: 'custom',
                      enabled: true,
                      connectionId: primaryConnectionId,
                      model: choice.lightModel,
                    },
                  },
                });
              }
              render();
              await finishReturn();
            }),
          };
          render();
          return;
        }
        render();
        if (token) {
          const result = await api.command(notebook ? 'return-to-notebook' : 'return-to-chat',{token}).catch(()=>null);
          if (!result?.returned) return tr(notebook ? $ => $['settings-guide-notebook-saved'] : $ => $['settings-chat-origin-changed']);
        }
      },{header:linksHeader(),saveLabel:simple ? (chatReturn ? ($) => $['settings-save-return-chat'] : ($) => $['settings-save-chat']) : notebookReturn ? $ => $['settings-guide-save-return-notebook'] : undefined});
  }

  function runningRole() {
    const running = runtime(role.characterId);
    if (running?.characterId === role.characterId && running.version === role.version && running.phase === 'running') return running;
  }
  async function restartFromSettings(characterId, instanceId) {
    if (runtime(characterId)?.instanceId !== instanceId) return;
    await restartRole(instanceId);
    // Launch history changes the platform revision used by the next save.
    if (mode !== 'role' || role.characterId !== characterId || dirty()) return;
    const editor = current;
    const updated = await call('role', { ...roleIdentity(), section });
    if (mode !== 'role' || current !== editor || dirty()) return;
    role = updated;
    render();
  }
  function updateRoleIdentity(language) {
    const active = !!runningRole();
    const state = active ? ($) => $['settings-running'] : ($) => $['settings-not-running'];
    element('role-identity').textContent = tr(($) => $['settings-resource-version'], {version: role.version, state: tr(state, undefined, language)}, language);
    const translate = window.desketI18n?.getFixedT(language || window.desketI18n.language);
    element('role-launch').textContent = translate?.(active ? ($) => $['core-platform-show-role'] : ($) => $['core-common-launch']) || (active ? '显示角色' : '启动角色');
    const panelButton = element('role-open-panel');
    if (panelButton) {
      panelButton.hidden = !active;
      panelButton.textContent = translate?.(($) => $['core-platform-open-role-panel']) || '打开角色手记 ↗';
    }
  }
  function roleDisplayName(language=window.desketI18n?.language) {
    return role.presentation?.localized?.[language]?.name || role.name;
  }
  function updateRoleName(language) {
    const name=roleDisplayName(language);
    const translate=window.desketI18n?.getFixedT(language||window.desketI18n.language);
    element('role-name').textContent=name;
    const shared = section === 'worldbook' && role.collectionWorldbook?.available;
    element('role-setting-note').textContent = translate?.(shared ? ($) => $['core-platform-shared-note'] : ($) => $['core-platform-role-note'], {name}) || '';
  }
  function renderRole() {
    updateRoleIdentity();
    updateRoleName();
    const launchButton=element('role-launch');
    launchButton.hidden=!ui.items.some(item=>item.kind==='action'&&item.command==='launch');
    launchButton.onclick=()=>run(async()=>{if(await leave())await launch(role.characterId,role.version,ui);});
    const panelButton=element('role-open-panel');
    if(panelButton){
      panelButton.onclick=()=>run(async()=>{if(await leave())await call('open-content',{...roleIdentity(),tab:'companion'});});
    }
    renderRoleGrouping();
    if(section==='assets'){
      pages.role.assets={characterId:role.characterId,version:role.version,name:role.name};
    }
    const missing={
      desktop:[['desktop',(($) => $['settings-desktop-companion'])],['voice',(($) => $['settings-local-interaction'])],['sound',(($) => $['settings-scenes-and-music'])]],
      persona:[['relationship',(($) => $['settings-relationship-preference-editor'])],['routine',(($) => $['settings-activity-and-routine'])],['care',(($) => $['settings-care-and-relationships'])],['proactive',($) => $['settings-ai-proactive-care']]],
      worldbook:[['worldbook',(($) => $['settings-worldbook'])]],
      assets:[['appearance',(($) => $['settings-character-presentation'])],['scene',(($) => $['settings-scenes-and-music'])]],
    }[section]||[];
    const notes=missing.filter(([block])=>!has(block)).map(([,label])=>dynamicNote(t=>t((($) => $['settings-is-disabled-and-its-settings-are-hidden-existing-preferences-are-retained-enable-the-plugin-to-use-them']),{label:t(label)})));
    const builders={desktop:desktopSettings,persona:personaSettings,worldbook:worldbookSettings,assets:appearanceAndAssetsSettings,models:qqSettings};
    formRevision=ui.revision;
    const model=builders[section]();
    if(!model.controls.length){
      pages.role.content=notes;
      return;
    }
    editor(notes,model.controls,model.read,async (patch, explicit, automatic)=>{
      if(section==='worldbook'){
        if(patch.collectionPatch){
          const collection=await call('collection-book-save',{...roleIdentity(),uiRevision:formRevision,...patch.collectionPatch});
          role.collectionWorldbook=collection;
          model.committed?.(collection);
        }
        if(patch.book&&JSON.stringify(patch.book)!==JSON.stringify(role.worldbook.book)){
          try {
            role.worldbook=await call('worldbook-save',{...roleIdentity(),profileId:role.profileId,revision:role.worldbook.revision,uiRevision:formRevision,book:patch.book});
          } catch (error) {
            if (!patch.collectionPatch) throw error;
            baseline=JSON.stringify({...model.read(),book:role.worldbook.book});
            throw Error(tr($=>$['settings-book-partial'])+' '+error.message);
          }
        }
        render();
        return;
      }
      const before=JSON.parse(baseline),changes={};
      const add=(key,previous,value)=>{if(JSON.stringify(previous)!==JSON.stringify(value))changes[key]=value;};
      if(section==='persona'){
        const character=changedFields(before.characterPatch,patch.characterPatch);
        const behavior=changedFields(before.behaviorPatch,patch.behaviorPatch);
        if(Object.keys(character).length)changes.character=character;
        if(Object.keys(behavior).length)changes.behavior=behavior;
        add('proactive',before.proactivePatch,patch.proactivePatch);
      }else if(section==='assets'){
        const appearance=changedFields(before.appearancePatch?.appearance,patch.appearancePatch?.appearance);
        if(Object.keys(appearance).length)changes.character={appearance};
        add('content',before.contentPatch,patch.contentPatch);
      }else add(section,before,patch);
      if(!Object.keys(changes).length)return;
      const adultChanged = changes.character?.appearance?.adultMode !== undefined;
      const running = adultChanged ? runningRole() : undefined;
      const owner = role;
      const {meta,revision,effective,syncError}=await call('role-save',{...roleIdentity(),profileId:role.profileId,revision:role.revision,platformRevision:role.platformRevision,uiRevision:formRevision,changes});
      if (mode !== 'role' || role !== owner) return syncError;
      role={...role,meta,revision,effective:{...role.effective,...effective},sources:Object.fromEntries(Object.keys(role.sources).map(key=>[key,Object.hasOwn(meta.overrides,key)?'role':'platform']))};
      if (!automatic) render();
      else if (pages.role.petSize) {
        pages.role.petSize.height = role.effective.height;
        pages.role.petSize.locked = !!role.effective.lockSize;
      }
      if (syncError && changes.models) throw Error(syncError);
      if (changes.models?.useScanner && meta.qq.enabled) return {message:tr($=>$['settings-qq-linked'])};
      if (syncError || !adultChanged) return syncError;
      const message = tr($ => $['settings-adult-mode-saved'], { name: roleDisplayName() });
      const { characterId, instanceId } = running || {};
      if (!instanceId || runningRole()?.instanceId !== instanceId) return { message };
      return {
        message,
        action: {
          id: 'restart-role-' + instanceId,
          label: tr($ => $['settings-restart-role']),
          onClick: () => run(() => restartFromSettings(characterId, instanceId)),
        },
      };
    });
    if (section === 'desktop' || section === 'assets') {
      const inputs = model.controls.flatMap(block => block.blocks ?? [block])
        .flatMap(block => block.type === 'inherited' ? [block.field, block.override] : [block])
        .filter(block => block.type === 'field' && block.id !== 'adultMode');
      const sensitive = !!role.schema.appearance?.adultMode && section === 'assets' && has('appearance') && role.capabilities.adult;
      const commit = autoCommit(inputs, (value, saved) => {
        if (sensitive) value.appearancePatch.appearance.adultMode = saved.appearancePatch.appearance.adultMode;
        return value;
      }, sensitive);
      if (section === 'desktop') model.onReset(commit);
    } else if (section === 'persona') {
      autoCommit(model.independent, (value, saved) => {
        for (const field of model.independent) saved.behaviorPatch[field.id] = value.behaviorPatch[field.id];
        return saved;
      }, true);
    }
  }
  const roleIdentity=()=>({characterId:role.characterId,version:role.version});
  const changedFields=(before,after)=>Object.fromEntries(Object.entries(after||{}).filter(([key,value])=>JSON.stringify(before?.[key])!==JSON.stringify(value)));
  async function reloadRole(){role=await call('role',{...roleIdentity(),section});}
  function renderRoleGrouping(){
    if(!roleGroups.length)return;
    const grouping=field('role-group',{label:(($) => $['settings-character-s-work-group']),type:'select',options:options(roleGroups)},role.groupId);
    pages.role.grouping=[grouping,button((($) => $['settings-save-group']),()=>run(async()=>{
      if(!await leave())return;
      const result=await call('role-group',{...roleIdentity(),groupId:grouping.value,revision:role.platformRevision});
      roleGroups=result.groups;
      await reloadRole();render();status(tr((($) => $['settings-character-assigned-to-the-selected-work-group'])));
    }),{compact:true})];
  }
  function desktopSettings(){
    if(common('role').includes('height')){
      const owner=role, page=pages.role, revision=ui.revision;
      const {min,max,value:standard}=owner.schema.common.height;
      pages.role.petSize={
        ...roleIdentity(),name:owner.name,min,max,standard,height:owner.effective.height,
        grouped:!!owner.groupId && owner.groupId!=='ungrouped',locked:!!owner.effective.lockSize,
        open:false, edit:()=>navigate('role',{...roleIdentity(),section:'pet-size'}),
        async save(height,scope){
          if (current?.pending) await current.pending;
          const owner = role;
          if(pages.role!==page||mode!=='role'||section!=='desktop'||busy)return;
          busy=true;publish();
          try{
            const result=await call('pet-size',{...roleIdentity(),profileId:owner.profileId,revision:owner.revision,
              platformRevision:owner.platformRevision,uiRevision:revision,groupId:owner.groupId,height,scope});
            if(role!==owner||mode!=='role'||section!=='desktop')return;
            const updated=await call('role',{...roleIdentity(),section});
            if(role!==owner||mode!=='role'||section!=='desktop')return;
            role=updated;
            render();
            status(result.syncError||tr($=>$['settings-settings-saved-locally']),!!result.syncError);
          }finally{busy=false;publish();}
        },
      };
    }
    pages.role.soundGuide = !!role.capabilities.voice && common('role').includes('voiceVolume');
    let commitReset;
    const fields=[], desktop=[], sound=[];
    for(const [key,spec] of Object.entries(role.schema.common)){
      if(!common('role').includes(key))continue;
      const unsupported=!role.capabilities.voice&&['voiceSound','voiceVolume'].includes(key);
      const input=field(key,spec,role.effective[key],{help:unsupported?(($) => $['settings-this-character-has-no-short-voice-assets']):undefined});
      let personal = input.value;
      const override = field('override-'+key, {label: ($) => $['settings-override'], type:'boolean'}, role.sources[key] === 'role', {
        onChange(enabled) { applyOverride(enabled); publish(); },
      });
      function applyOverride(enabled) {
        if (!enabled && !input.disabled) personal = input.value;
        setField(input, enabled ? personal : role.defaults[key]);
        input.disabled = !enabled || unsupported;
        override.disabled = unsupported && role.sources[key] !== 'role';
      }
      applyOverride(override.value);
      const controls = spec.group === 'sound' ? sound : desktop;
      const value=role.defaults[key],label=typeof value==='boolean'?(value?'开启':'关闭'):spec.options?.[value]||value;
      controls.push({type:'inherited',id:'inherited-'+key,field:input,override,source:'平台默认：'+label,sourceValue:{fieldId:key,collection:key==='height'&&role.collectionSize,value:String(value),label:String(label),selector:typeof value==='boolean'?(value?(($) => $['settings-on']):(($) => $['settings-off'])):undefined}});
      fields.push({key,override,input,applyOverride});
    }
    const defaultQuickMenu = [...(Array.isArray(role.defaultQuickMenu) ? role.defaultQuickMenu : ['wardrobe', 'chat', 'feed', 'rest', 'hide'])];
    let quickMenuOverridden = Array.isArray(role.quickMenu);
    let personalQuickMenu = [...(quickMenuOverridden ? role.quickMenu : defaultQuickMenu)];
    const roleQuickMenuBlock = common('role').includes('toolbarAutoHide') ? {
      type: 'quick-menu',
      id: 'role-quick-menu',
      value: personalQuickMenu,
      defaultValue: defaultQuickMenu,
      overridden: quickMenuOverridden,
      onOverride(enabled) {
        quickMenuOverridden = enabled;
        roleQuickMenuBlock.overridden = enabled;
        roleQuickMenuBlock.value = enabled ? personalQuickMenu : defaultQuickMenu;
        publish();
      },
      onChange(next) {
        personalQuickMenu = [...next];
        roleQuickMenuBlock.value = personalQuickMenu;
        publish();
      },
    } : null;
    return {controls:[
      heading(desktop.length ? ($) => $['settings-desktop-defaults'] : ($) => $['settings-sound-defaults'], ($) => $['settings-override-short'], desktop.length ? 'desktop' : 'sound', ($) => $['settings-turn-off-override-to-follow-the-platform-again-settings-without-overrides-show-the-current-platform-defaults']),
      ...(desktop.length ? [group('grid',desktop), ...(roleQuickMenuBlock ? [roleQuickMenuBlock] : [])] : []),
      ...(desktop.length && sound.length ? [heading(($) => $['settings-sound-defaults'], undefined, 'sound')] : []),
      ...(sound.length ? [group('grid',sound)] : []),
      button(($) => $['settings-follow-platform-defaults-for-all'], () => {
        for (const {override,applyOverride} of fields) {
          setField(override, false);
          applyOverride(false);
        }
        if (roleQuickMenuBlock) {
          quickMenuOverridden = false;
          roleQuickMenuBlock.overridden = false;
          roleQuickMenuBlock.value = defaultQuickMenu;
        }
        publish();
        return commitReset();
      }, {compact:true}),
    ],onReset(commitReset) { commitReset = commit; },read:()=>({...Object.fromEntries(fields.filter(({override})=>override.value).map(({key,input})=>[key,input.value])),...(roleQuickMenuBlock ? (quickMenuOverridden ? {quickMenu:personalQuickMenu} : Array.isArray(role.quickMenu) ? {quickMenu:null} : {}) : {})})};
  }

  function behaviorSettings(){
    const specs=Object.fromEntries(Object.entries(role.schema.behavior).filter(([key])=>key==='careMode'?has('care'):has('routine')));
    const fields=mapped(specs,role.meta.behavior);
    const output=uiNote(has('care')?(($) => $['settings-launch-the-character-to-view-values-and-action-cooldowns']):(($) => $['settings-care-is-disabled-its-values-and-effects-are-paused-existing-preferences-are-preserved']),{id:'care-status'});
    const independent = Object.values(fields).filter(field => ['behaviorMode', 'careMode', 'proactive'].includes(field.id));
    return {independent, controls:[
      heading((($) => $['settings-companionship-and-routine']),(($) => $['settings-each-character-saves-these-settings-separately-the-activity-and-routine-plugin-controls-free-movement-automatic-sleep-and-local-proactive-speech-the-care-and-relationships-plugin-controls-care-intensity']),'clock'),
      group('grid',Object.values(fields)),output,
      button((($) => $['settings-view-care-status-no-model-call']),()=>run(async()=>{
        const value=await call('care-preview',roleIdentity());
        setDynamicNote(output,t=>{const cooldowns=Object.entries(value.cooldowns||{}).filter(([,ms])=>ms>0).map(([key,ms])=>t((($) => $['settings-sec']),{name:key,seconds:Math.ceil(ms/1000)})).join('、')||t((($) => $['settings-all-available']));return value.reason||t((($) => $['settings-satiety-energy-cleanliness-action-cooldowns']),{state:t(value.enabled?(($) => $['settings-care-active']):(($) => $['settings-care-paused'])),hunger:Math.round(value.hunger),energy:Math.round(value.energy),cleanliness:Math.round(value.cleanliness),cooldowns});});
      })),
    ],read:()=>values(fields)};
  }

  function characterSettings(){
    const controls=[heading((($) => $['settings-relationship-settings']),(($) => $['settings-personal-preferences-are-stored-with-this-character-the-character-s-core-settings-remain-in-effect']),'heart'),dynamicNote(t=>t((($) => $['settings-default-relationship-from-the-character-package']),{text:role.relationshipDefault||t((($) => $['settings-use-the-confirmed-character-pack-information']))}))];
    const canEditRelationship=has('relationship');
    const character=canEditRelationship?mapped(Object.fromEntries([['address',(($) => $['settings-name-to-use'])],['relationship',(($) => $['settings-relationship'])],['catchphrase',(($) => $['settings-speech-and-address-habits'])],['notes',(($) => $['settings-additional-preferences'])]].map(([key,label])=>[key,{label,maxLength:600}])),role.meta.character):{};
    if(canEditRelationship) controls.push(group('grid',Object.values(character)));
    else controls.push(dynamicNote(t=>t((($) => $['settings-saved-relationship-form-of-address']),{relationship:role.meta.character.relationship||t((($) => $['settings-not-provided'])),address:role.meta.character.address||t((($) => $['settings-not-provided']))})));
    const persona=mapped({persona:{label:(($) => $['settings-speech-style']),type:'textarea',max:3000},notes:{label:(($) => $['settings-relationship-notes']),type:'textarea',max:1200}},role.meta.persona,'persona-');
    controls.push(group('collapsible', Object.values(persona), {
      title: ($) => $['settings-style-notes'],
      defaultOpen: Object.values(persona).some(field => !!field.value),
    }));
    let story=()=>role.meta.story;
    return {controls,read:()=>({...(canEditRelationship?{character:values(character)}:{}),persona:values(persona),story:story()})};
  }

  function personaSettings(){
    const relationship=characterSettings();
    const behavior=behaviorSettings();
    const proactive=has('proactive')?proactiveSettings():null;
    const controls=[
      ...relationship.controls,
      ...behavior.controls,
      ...(proactive?proactive.controls:[]),
    ];
    return {
      controls,
      independent:behavior.independent,
      read:()=>({
        characterPatch:relationship.read(),
        behaviorPatch:behavior.read(),
        ...(proactive?{proactivePatch:proactive.read()}:{}),
      }),
    };
  }

  function appearanceAndAssetsSettings(){
    const controls=[];
    const canEditAppearance=has('appearance');
    const appearance={};
    if(canEditAppearance){
      for(const [key,spec] of Object.entries(role.schema.appearance)){
        const input = field(key, spec, role.meta.appearance[key] ?? role.effective[key]);
        if (key === 'adultMode') {
          input.disabled = !role.capabilities.adult;
          input.help = input.disabled ? $ => $['settings-the-current-pack-has-no-private-adult-assets'] : $ => $['settings-adult-mode-hint'];
        }
        appearance[key] = input;
      }
      controls.push(heading((($) => $['settings-appearance-and-presentation']),(($) => $['settings-set-launch-preferences-here-use-the-character-s-shortcut-menu-for-everyday-outfit-and-pose-changes']),'appearance'),group('grid',Object.values(appearance)));
    }
    const scenes={};
    let music;
    if(has('scene')){
      const images={'':(($) => $['settings-default-character-scene'])},tracks={'':(($) => $['settings-no-background-music'])};
      for(const asset of role.assets){
        if(asset.builtin&&asset.sourceFile)images[asset.id+'|']=asset.name;
        for(const file of asset.files||[])(file.kind==='music'?tracks:images)[asset.id+'|'+file.path]=asset.name+' / '+file.path;
      }
      for(const [key,label] of Object.entries({work: (($) => $['settings-construction-site-scene']),break: (($) => $['settings-rest-area-scene']),home: (($) => $['settings-home-scene']),festival: (($) => $['settings-festival-scene']),bath: (($) => $['settings-bath-scene'])})){
        scenes[key]=field('scene-binding-'+key,{label,type:'select',options:images},role.meta.content?.scenes?.[key]||'');
      }
      music=field('music-binding',{label:(($) => $['settings-scene-background-music']),type:'select',options:tracks},role.meta.content?.music||'');
      controls.push(heading((($) => $['settings-available-scenes-and-music']),(($) => $['settings-scenes-and-music-short']),'music',(($) => $['settings-available-assets-come-from-this-character-and-its-work-group-reopen-the-scene-window-after-saving-to-apply-changes'])),...Object.values(scenes),music);
    }
    return {
      controls,
      read:()=>({
        ...(canEditAppearance?{appearancePatch:{appearance:values(appearance)}}:{}),
        ...(music?{contentPatch:{...(has('memory')?{automaticMemory:role.meta.automaticMemory===true}:{}),content:{scenes:values(scenes),music:music.value}}}:{}),
      }),
    };
  }

  function proactiveSettings(){
    const fields=mapped(role.proactiveSchema,role.meta.proactive,'proactive-',()=>{
      syncAvailability();
      publish();
    });
    const { messagingEnabled, followupEnabled, checkInEnabled, careEnabled, minHours, maxHours, ...common } = fields;
    messagingEnabled.label = $ => $['settings-ai-proactive-care'];
    followupEnabled.label = $ => $['settings-followup-toggle'];
    checkInEnabled.label = $ => $['settings-check-in-toggle'];
    careEnabled.label = $ => $['settings-routine-care'];
    const saved = role.meta.proactive.reality || {};
    const changed = () => { syncAvailability(); publish(); };
    const reality = {
      enabled: field('reality-enabled', {type:'boolean', label:$=>$['settings-reality-enabled']}, saved.enabled, {onChange:changed}),
      location: field('reality-location', {type:'boolean', label:$=>$['settings-reality-location']}, saved.location, {onChange:changed}),
      city: field('reality-city', {type:'text', maxLength:64, label:$=>$['settings-reality-city']}, saved.city),
      weather: field('reality-weather', {type:'boolean', label:$=>$['settings-reality-weather']}, saved.weather),
      important: field('reality-important', {type:'boolean', label:$=>$['settings-reality-important']}, saved.important),
      care: field('reality-care', {type:'boolean', label:$=>$['settings-reality-care']}, saved.care),
    };
    function syncAvailability(){
      reality.location.disabled = reality.important.disabled = reality.care.disabled = !reality.enabled.value;
      reality.city.disabled = reality.weather.disabled = !reality.enabled.value || !reality.location.value;
      careEnabled.disabled = !messagingEnabled.value;
      followupEnabled.disabled = checkInEnabled.disabled = !messagingEnabled.value || common.channel.value !== 'desktop';
      for(const field of Object.values(common)) field.disabled = !messagingEnabled.value;
      minHours.disabled = maxHours.disabled = !messagingEnabled.value || !careEnabled.value;
    }
    syncAvailability();
    const schedule=dynamicNote(t=>{
      const data=values(fields);
      if(!data.messagingEnabled)return t($=>$['settings-proactive-off']);
      if(data.quietStart===data.quietEnd)return t($=>$['settings-proactive-quiet']);
      if(!data.careEnabled){
        if(data.channel!=='desktop')return t($=>$['settings-qq-care-paused']);
        if(data.checkInEnabled)return t($=>data.followupEnabled?$['settings-both-followups']:$['settings-check-in-only']);
        return t($=>data.followupEnabled?$['settings-followup-only']:$['settings-select-message-type']);
      }
      if(data.minHours>data.maxHours)return t($=>$['settings-proactive-invalid']);
      return t($=>$['settings-proactive-plan'],{...data,channel:data.channel==='qq'?'QQ':t($=>$['settings-desktop-companion'])});
    },{style:'impact',live:true,id:'proactive-plan'});
    const output=uiNote((($) => $['settings-launch-the-character-to-view-the-schedule-pause-reason-and-delivery-status']),{id:'proactive-status'});
    async function inspect(generate){
      if(dirty())throw Error(tr((($) => $['settings-save-proactive-care-settings-first'])));
      if(generate&&!await ask(tr((($) => $['settings-call-the-chat-model-once-using-the-saved-proactive-care-output-limit-charges-may-apply-this-is-only-a-preview-and-will-not-send-a-message-continue']))))return;
      const value=await call('proactive-preview',{...roleIdentity(),uiRevision:formRevision,...(generate?{generate:true,confirmed:true}:{})});
      setDynamicNote(output,t=>generate?t((($) => $['settings-preview']),{text:value.text}):t((($) => $['settings-scheduled-attempts-today-3-consecutive-unanswered']),{condition:value.reason||t((($) => $['settings-conditions-met-waiting-for-the-scheduled-time'])),time:value.next?new Date(value.next).toLocaleString(window.desketI18n?.language||'zh-CN'):t((($) => $['settings-not-scheduled'])),attempts:value.attempts||0,unanswered:value.unanswered||0,result:value.lastResult||t((($) => $['settings-not-yet-run']))}));
    }
    return {controls:[
      heading($=>$['settings-reality-heading'], $=>$['settings-reality-summary'], 'bell', $=>$['settings-reality-tip']),
      uiNote($=>$['settings-reality-intro'],{style:'help'}),
      group('grid',[reality.enabled,reality.important,reality.care]),
      group('grid',[reality.location,reality.city,reality.weather]),
      heading((($) => $['settings-ai-proactive-care']),(($) => $['settings-proactive-care-short']),'bell',(($) => $['settings-when-enabled-the-current-chat-model-is-called-on-a-schedule-using-one-delivery-channel-up-to-three-automatic-generation-attempts-run-daily-delivery-pauses-after-repeated-proactive-messages-receive-no-new-user-response'])),
      group('grid',[messagingEnabled,common.channel]),
      group('grid',[followupEnabled,checkInEnabled]),
      group('grid',[careEnabled,minHours,maxHours]),
      group('grid',[common.quietStart,common.quietEnd,common.maxUnanswered,common.maxOutputTokens]),
      schedule,uiNote((($) => $['settings-the-output-token-limit-is-stored-separately-and-accepts-any-positive-integer-the-initial-default-is-300'])),output,
      button((($) => $['settings-check-conditions-and-task-status-no-model-call']),()=>run(()=>inspect(false))),
      button((($) => $['settings-generate-a-preview-calls-the-model-sends-nothing']),()=>run(()=>inspect(true))),
    ],read:()=>({proactive:{...values(fields), reality:values(reality)}})};
  }

  function qqSettings(){
    const saved=role.meta.models.qq;
    const owner = role;
    const drafts = new Map();
    let lookup = 0;
    const selected = () => owner.connections.find(item => item.type === 'qq' && item.id === connection.value);
    const official = () => selected()?.adapter === 'qq-official';
    const key = () => connection.value + '/' + scope.value;
    const enabled = field('qq-enabled', {label:$=>$['settings-allow-this-character-to-use-qq-testing-and-binding-confirmation-still-required'],type:'boolean'}, saved.enabled, {onChange:()=>refreshTarget()});
    const connection = field('qq-connection', {label:$=>$['settings-platform-connection'],type:'select',options:{'':$=>$['settings-no-connection-selected'],...options(owner.connections.filter(item=>item.type==='qq'))}}, saved.connectionId || '', {
      onChange() {
        setField(enabled, !!selected());
        setField(scope, connection.value === saved.connectionId ? oldKind : 'private');
        loadTarget();
      },
    });
    const oldKind = owner.meta.qq.targetKind === 'group' ? 'group' : 'private';
    const scope = field('qq-target-kind', {label:$=>$['settings-bot-target-kind'],type:'select',options:{
      private:$=>$['settings-bot-private'], group:$=>$['settings-bot-group'],
    }}, oldKind, {onChange:()=>loadTarget()});
    const onChange = value => {
      lookup++;
      drafts.set(key(), value);
      refreshTarget();
    };
    const target = field('qq-target-id',{label:$=>$['settings-bot-target-id']},'',{onChange});
    const groupNumber = field('qq-group-number',{label:$=>$['settings-bot-group-number']},'',{onChange});
    const player = field('qq-player',{label:$=>$['settings-linked-player-qq']},'',{onChange});
    const recipient = () => official() ? target : scope.value === 'group' ? groupNumber : player;
    const useScanner = () => official() && scope.value === 'private' && selected().hasScanTarget && !drafts.has(key());
    const initial = official() || oldKind === 'group' ? owner.meta.qq.targetId : owner.meta.qq.player;
    if (owner.meta.qq.manualTarget || (initial && !['guild','dm'].includes(owner.meta.qq.targetKind))) drafts.set(key(),initial || '');
    function loadTarget(update=true) {
      const request = ++lookup;
      setField(recipient(), drafts.get(key()) || '');
      refreshTarget(update);
      if (!useScanner()) return;
      const currentForm = () => mode === 'role' && role === owner && section === 'models' && request === lookup && useScanner();
      void call('qq-scan-target',{connectionId:connection.value}).then(({targetId})=>{
        if (!currentForm()) return;
        if (!targetId) throw Error(tr($=>$['settings-bot-expired']));
        setField(target,targetId);
        refreshTarget();
      }).catch(error=>{
        if (!currentForm()) return;
        onChange('');
        status(error.message,true);
      });
    }
    const bind = button($=>$['settings-bind-bot'],()=>run(async()=>{
      const identity = roleIdentity();
      if (dirty() && !await save(true)) return;
      if (mode !== 'role' || role?.characterId !== identity.characterId || role.version !== identity.version || section !== 'models') return;
      const { self } = await call('qq-test',identity);
      await call('qq-bind',{...identity,self,confirmed:true});
      await reloadRole();
      render();
      status(tr($=>$['settings-qq-linked']));
    }),{primary:true});
    const media=button((($) => $['settings-bot-media-reply']),()=>run(async()=>{
      if(dirty())throw Error(tr((($) => $['settings-save-qq-settings-first'])));
      const result=await call('bot-media',roleIdentity());if(result.ok)status(tr((($) => $['settings-bot-media-sent'])));
    }));
    const discovery=group('actions',[]);
    const findTarget=button($=>$['settings-bot-discover'],()=>run(async()=>{
      if(dirty())throw Error(tr($=>$['settings-save-qq-settings-first']));
      await pair('qq-discover',roleIdentity(),state=>{
        if(state.targetId){
          setField(target,state.targetId);
          onChange(state.targetId);
          step.text=$=>$['settings-bot-found'];
        }else if(state.failure||state.expired){
          discovery.blocks=[findTarget,note($=>$['settings-bot-expired'],{live:true})];
        }else{
          const code=state.code;
          discovery.blocks=[code?dynamicNote(t=>t(scope.value==='group'?($=>$['settings-bot-group-code']):($=>$['settings-bot-private-code']),{code}),{live:true,style:'help'}):note($=>$['settings-bot-wait'],{live:true}),
            button($=>$['settings-bot-cancel'],()=>refreshTarget())];
        }
      });
    }),{primary:true});
    const targets=group('grid',[]),buttons=group('actions',[]);
    const step=note('',{style:'help',id:'qq-step',live:true});
    function refreshTarget(update=true) {
      if (update) stopPairing();
      const ready = !!selected() && !!String(recipient().value).trim();
      const savedScope = connection.value === saved.connectionId && scope.value === oldKind && !initial && saved.enabled;
      const bound = ready && connection.value === saved.connectionId && oldKind === scope.value &&
        recipient().value === initial && !!owner.meta.qq.binding && saved.enabled && enabled.value;
      step.text = !selected() ? ($=>$['settings-qq-add']) : !enabled.value ? ($=>$['settings-bot-enable-hint']) :
        bound ? ($=>$['settings-qq-linked']) : useScanner() ? ($=>$['settings-bot-scanner-ready']) :
        ready ? ($=>$['settings-qq-test-step']) : !official() ? ($=>$['settings-qq-target-step']) :
        !savedScope ? ($=>$['settings-bot-save-scope']) : scope.value === 'group' ? ($=>$['settings-bot-group-hint']) : ($=>$['settings-bot-discover-hint']);
      discovery.blocks = official() && enabled.value && !ready && !useScanner() && savedScope ? [findTarget] : [];
      targets.blocks = selected() ? [recipient(),scope] : [];
      buttons.blocks = bound ? (official() ? [media] : []) : ready && enabled.value && !useScanner() ? [bind] : [];
      if (update) publish();
    }
    loadTarget(false);
    return {controls:[
      heading((($) => $['settings-qq-companion']),(($) => $['settings-bot-settings-remain-separate-all-characters-share-the-global-model-apis']),'bot',(($) => $['settings-bot-protocol-tip'])),
      button((($) => $['settings-manage-qq-bots']),()=>navigate('settings',{section:'connections'}),{compact:true}), group('grid',[connection,enabled]),
      heading((($) => $['settings-qq-behavior']),(($) => $['settings-bot-behavior-short']),'chat',(($) => $['settings-only-running-characters-process-messages-after-changing-the-bridge-or-player-test-and-confirm-the-binding-again'])),
      note(($) => $['settings-bot-binding-guide'],{style:'help'}),targets,step,discovery,buttons,
    ],read:()=>({useScanner:!!useScanner(),models:{qq:{...saved,connectionId:connection.value||null,enabled:enabled.value}},qq:{...owner.meta.qq,player:!official()&&scope.value==='private'?player.value:'',targetKind:scope.value,targetId:recipient().value}})};
  }

  function worldbookSettings(){
    const identity=()=>({...roleIdentity(),uiRevision:formRevision});
    const controls=[];
    let bookReader,collection;
    if(has('worldbook')){
      let book=structuredClone(role.worldbook.book);
      const enabled=field('worldbook-enabled',{label:(($) => $['settings-enable-worldbook']),type:'boolean'},book.enabled,{onChange:invalidatePreview});
      const budget=field('worldbook-budget',{label:(($) => $['settings-worldbook-limit-per-turn-characters']),type:'number',min:200,max:6000},book.budget,{onChange:invalidatePreview});
      const entries=group('plain',[],{id:'personal-worldbook-entries'});
      const rows=[];
      function append(row){
        const inputs=mapped({
          title:{label:(($) => $['settings-entry-title'])},content:{label:(($) => $['settings-text']),type:'textarea',max:6000},keywords:{label:(($) => $['settings-keywords-one-per-line']),type:'textarea',max:2700},
          enabled:{label:(($) => $['settings-enable-entry']),type:'boolean'},always:{label:(($) => $['settings-always-active']),type:'boolean'},priority:{label:(($) => $['settings-priority']),type:'number',min:-100,max:100},
        },{...row,keywords:row.keywords.join('\n')},'wb-'+row.id+'-',invalidatePreview);
        const block=group('fieldset',[...Object.values(inputs),button((($) => $['settings-delete-entry']),()=>{
          entries.blocks=entries.blocks.filter(item=>item!==block);
          const index=rows.findIndex(item=>item.row.id===row.id);
          if(index>=0)rows.splice(index,1);
          resetPreview();
          publish();
        },{destructive:true})],{id:'wb-'+row.id});
        rows.push({row,inputs});entries.blocks.push(block);
      }
      book.entries.forEach(append);
      bookReader=()=>({...book,enabled:enabled.value,budget:budget.value,entries:rows.map(({row,inputs})=>({...row,...values(inputs),keywords:inputs.keywords.value.split(/\n/).map(item=>item.trim()).filter(Boolean)}))});
      const shared=role.collectionWorldbook?.available===true;
      const summary=note('',{id:'collection-book-summary',style:'help'});
      const selection=group('plain',[],{id:'collection-book-selection'});
      const output=note('',{id:'collection-book-context',pre:true});
      function invalidatePreview(){
        if(summary.format||selection.blocks.length||output.format||output.text){resetPreview();publish();}
      }
      function resetPreview(){summary.text='';summary.format=undefined;selection.blocks=[];output.text='';output.format=undefined;}
      if(shared){
        collection=window.CollectionWorldbookPanel.create({initial:role.collectionWorldbook,field,note,dynamicNote,group,button,call,run,ask,status,identity,refresh:async()=>{await reloadRole();render();},dirty,publish,resetPreview});
        controls.push(collection.view);
      }
      controls.push(heading((($) => $['settings-personal-character-worldbook']),(($) => $['settings-personal-worldbook-short']),'book',(($) => $['settings-personal-entries-belong-only-to-this-character-personal-and-collection-entries-share-the-per-turn-limit-changes-apply-on-the-next-chat-turn-after-saving'])),enabled,budget,entries,
        button((($) => $['settings-add-entry']),()=>{append({id:crypto.randomUUID(),title:tr($=>$['settings-new-entry']),content:'',keywords:[],enabled:true,always:false,priority:0});resetPreview();publish();}),
        group('actions', [['worldbook-import',(($) => $['settings-import-worldbook'])],['worldbook-export',(($) => $['settings-export-saved-worldbook'])]].map(([command,label])=>button(label,()=>run(async()=>{
          if(command==='worldbook-export'&&dirty())throw Error(tr((($) => $['settings-save-current-changes-before-exporting'])));
          const result=await call(command,roleIdentity());
          if(result.cancelled)return;
          if(command==='worldbook-export'){status(tr((($) => $['settings-worldbook-exported'])));return;}
          if(!await ask(tr((($) => $['settings-import-worldbook-entries-saving-will-replace-the-current-worldbook-continue-editing-the-imported-draft']),{count:result.book.entries.length})))return;
          book=structuredClone(result.book);
          setField(enabled,result.book.enabled);setField(budget,result.book.budget);
          rows.length=0;entries.blocks=[];result.book.entries.forEach(append);resetPreview();publish();status(tr((($) => $['settings-imported-as-a-draft-review-and-save-this-section'])));
        })))));
      const query=field('worldbook-preview-text',{label:shared?(($) => $['settings-preview-input-uses-saved-collection-entries-and-the-personal-draft']):(($) => $['settings-preview-input-uses-the-personal-worldbook-draft']),type:'textarea',max:12000},'',{onChange:invalidatePreview});
      const example=button($=>$['settings-try-keyword'],()=>{
        const keyword=bookReader().entries.find(row=>row.enabled&&!row.always&&row.keywords.length)?.keywords[0];
        if(!keyword)return status(tr($=>$['settings-need-keyword']),true);
        resetPreview();setField(query,keyword);publish();
      },{id:'try-personal-keyword',compact:true});
      controls.unshift(heading($=>$['settings-try-book'],$=>$['settings-try-book-help'],'book'),query,example,button(shared?(($) => $['settings-preview-collection-and-personal-worldbooks']):(($) => $['settings-preview-personal-worldbook']),()=>run(async()=>{
        const draft=bookReader(),text=query.value,request=current;
        resetPreview();publish();
        const result=await call(shared?'collection-book-preview':'worldbook-preview',{...roleIdentity(),book:draft,text,spoilers:role.collectionWorldbook?.workspace?.spoilers===true});
        if(request!==current||query.value!==text||JSON.stringify(draft)!==JSON.stringify(bookReader()))return;
        summary.format=t=>(result.snapshotId?t((($) => $['settings-pinned-snapshot']),{id:result.snapshotId}):'')+t((($) => $['settings-characters']),{used:result.used,budget:result.budget,warnings:(result.warnings||[]).join(' ')});
        selection.blocks=result.entries.map(row=>dynamicNote(t=>t((($) => $['settings-message']),{title:[t(!shared||row.tier==='personal'?$=>$['settings-row-personal']:$=>$['settings-row-shared']),row.title,row.matched?.join('、')].filter(Boolean).join(' / '),state:t(row.included?(($) => $['settings-included']):(($) => $['settings-skipped'])),reason:window.CollectionWorldbookPanel?.reasons[row.reason]?t(window.CollectionWorldbookPanel.reasons[row.reason]):row.reason}),{style:'help'}));
        output.text=result.text||'';output.format=result.text?undefined:t=>t((($) => $['settings-no-worldbook-entries-were-used-this-turn']));status(tr((($) => $['settings-local-request-fragment-generated-preview-again-after-saving-a-new-version'])));
      }),{id:'collection-book-preview',compact:true}),summary,selection,output);
    }
    return {
      controls,
      read:()=>bookReader?{collectionPatch:collection?.read()||null,book:bookReader()}:{},
      committed:result=>collection?.commit(result),
    };
  }

  async function openPlatform(requested, isCurrent){
    if(!isCurrent&&!await leave())return false;
    const [contributions, nextPlatform]=await Promise.all([call('ui'),call('platform')]);
    if(isCurrent&&!isCurrent())return false;
    ui=contributions;
    platform=nextPlatform;
    start('platform',requested);
    return true;
  }
  async function openRole(characterId,version,requested,isCurrent){
    if(!isCurrent&&!await leave())return false;
    const contributions=await call('ui');
    if(isCurrent&&!isCurrent())return false;
    const sections=roleTabs(contributions).map(([id])=>id);
    const target=legacyRoleSections[requested]||requested;
    const selected=sections.includes(target)?target:sections[0];
    const nextRole=await call('role',{characterId,version,section:selected});
    if(isCurrent&&!isCurrent())return false;
    role=nextRole;
    ui=contributions;
    roleGroups=[];
    start('role',selected,requested==='pet-size');
    void call('role-groups',{characterId,version}).then(({groups})=>{
      if(mode==='role'&&role.characterId===characterId&&role.version===version){roleGroups=groups;renderRoleGrouping();publish();}
    }).catch(error=>status(error.message,true));
    return true;
  }
  async function reconcile(next,phase='idle'){
    if(!next||next.revision===ui.revision)return;
    if(dirty()){
      status(tr((($) => $['settings-the-plugin-entry-changed-your-current-draft-is-preserved-discard-it-and-reopen-the-settings-the-old-entry-cannot-be-saved'])),true);
      return;
    }
    ui=next;
    if(!['idle','running'].includes(phase)){
      reset();
      for(const [modeName,page] of [['platform','settings'],['role','role']]){
        if(element('page-'+page).hidden)continue;
        pages[modeName]={...empty(),epoch:++epoch,content:[uiNote((($) => $['settings-the-character-is-saving-or-the-platform-is-reopening-edit-settings-after-it-finishes']))]};
        window.renderPlatformSettings(modeName,pages[modeName]);
      }
      const launchButton=element('role-launch');
      if(launchButton)launchButton.hidden=true;
      return;
    }
    if(mode==='platform'&&!element('page-settings').hidden){
      platform=await call('platform');render();
    }
    if(mode==='role'&&!element('page-role').hidden){
      const choices=roleTabs();
      if(!choices.some(([id])=>id===section))section=choices[0][0];
      role=await call('role',{...roleIdentity(),section}).catch(()=>null);
      if(role)render();
      else {reset();return navigate('library');}
    }
  }

  window.PlatformSettings={
    connect(options){
      ({navigate,status,runtime,launch,restartRole,library}=options);
    },
    currentSection(){return mode?section:undefined;},
    openPlatform,openRole,leave,reconcile,hasUnsavedChanges:dirty,
    async refreshPlatform() {
      if (mode !== 'platform') return;
      platform = await call('platform');
      render();
    },
    clear(){
      reset();
      if(mode){
        pages[mode]=empty();publish();
      }
      mode='';
    },
    refreshRuntime(){if(mode==='role'&&role)updateRoleIdentity();},
  };
  window.interfaceLanguage?.onChange?.(language=>{if(mode==='role'&&role){updateRoleName(language);updateRoleIdentity(language);}});
})();

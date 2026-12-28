const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { safePath } = require('./settings-files.cjs');

const silentModes = ['off', 'recent', 'character'];
const closeActions = ['ask', 'tray', 'quit'];
const backgroundModes = ['off', 'recent', 'collection', 'image'];
const backgroundScopes = ['home', 'all'];
const backdropModes = ['off', 'frosted', 'mica'];
const imageIdPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const portraitTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };

function defaultWindowBackdrop(platform = process.platform) {
  if (platform === 'win32') return 'mica';
  if (platform === 'darwin') return 'frosted';
  return 'off';
}

function read(settings, data = settings?.core?.().data, platform = process.platform) {
  const saved = data?.ui?.general;
  return {
    closeAction: closeActions.includes(saved?.closeAction) ? saved.closeAction : 'ask',
    silentMode: silentModes.includes(saved?.silentMode) ? saved.silentMode : 'off',
    hideOnFullscreen: saved?.hideOnFullscreen === true,
    characterId: typeof saved?.characterId === 'string' ? saved.characterId : '',
    backgroundMode: backgroundModes.includes(saved?.backgroundMode) ? saved.backgroundMode : 'recent',
    backgroundScope: backgroundScopes.includes(saved?.backgroundScope) ? saved.backgroundScope : 'home',
    collectionId: typeof saved?.collectionId === 'string' ? saved.collectionId : '',
    imageId: typeof saved?.imageId === 'string' && imageIdPattern.test(saved.imageId) ? saved.imageId : '',
    windowBackdrop: backdropModes.includes(saved?.windowBackdrop) ? saved.windowBackdrop : defaultWindowBackdrop(platform),
    showChatDebugInfo: saved?.showChatDebugInfo === true,
  };
}

function nativeVibrancy(mode, platform = process.platform) {
  if (mode === 'frosted') {
    if (platform === 'win32') return 'acrylic';
    if (platform === 'darwin') return 'sidebar';
  }
  if (mode === 'mica') {
    if (platform === 'win32') return 'mica';
    if (platform === 'darwin') return 'under-window';
  }
  return '';
}

function roleFor(mode, characterId, settings, library) {
  if (mode === 'off') return null;
  const recent = mode === 'recent' ? settings.launchHistory()[0] : null;
  const id = mode === 'recent' ? recent?.characterId : characterId;
  if (!id) return null;
  const versions = library.view().items.filter((item) => item.characterId === id);
  return (
    versions.find((item) => item.version === recent?.version) ||
    versions.find((item) => item.current) ||
    versions[0] ||
    null
  );
}

function collectionBackground(library, collectionId) {
  if (typeof collectionId !== 'string' || !/^[a-z][a-z0-9.-]{0,99}$/.test(collectionId)) return null;
  try {
    const shared = library.collectionTheme?.(collectionId);
    if (shared?.scene) return shared.resources[shared.scene.background];
  } catch {}
  const themes = require('./ui-theme.cjs');
  for (const item of library.view().items) {
    if (item.presentation?.collectionId !== collectionId || !item.presentation.ui) continue;
    const { theme } = themes.resolve(library, item);
    if (theme?.scope.collectionId === collectionId && theme.scene) return theme.resources[theme.scene.background];
  }
  return null;
}

function imagePath(root, id) {
  if (!imageIdPattern.test(id)) throw Error('背景图片标识无效');
  const file = path.join(root, 'platform-assets', `background-${id}.jpg`);
  safePath(root, file);
  return file;
}

function characterPortraitBackground(library, item) {
  if (!item || typeof library?.portrait !== 'function') return null;
  try {
    const portrait = library.portrait(item.characterId, item.version, 2 * 1024 * 1024);
    if (!portrait?.file) return null;
    const type = portraitTypes[path.extname(portrait.file).toLowerCase()];
    return type ? require('../window-media.cjs').url(portrait.file, type, portrait.data) : null;
  } catch {
    return null;
  }
}

function background(settings, library) {
  const general = read(settings);
  switch (general.backgroundMode) {
    case 'recent': {
      const item = roleFor('recent', '', settings, library);
      return collectionBackground(library, item?.presentation?.collectionId) || characterPortraitBackground(library, item);
    }
    case 'collection':
      return collectionBackground(library, general.collectionId);
    case 'image': {
      if (!general.imageId) return null;
      const file = imagePath(settings.root, general.imageId);
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      if (!stat?.isFile() || stat.size > 4 * 1024 * 1024) return null;
      return require('../window-media.cjs').url(file, 'image/jpeg');
    }
    default:
      return null;
  }
}

async function prepareImage(file, nativeImage) {
  const stat = await fs.promises.stat(file);
  if (!stat.isFile() || stat.size > 16 * 1024 * 1024) throw Error('请选择 16 MB 以内的图片');
  const bytes = await nativeImage.normalizeForModel(await fs.promises.readFile(file));
  return { id: randomUUID(), bytes };
}

function rememberCloseAction(settings, closeAction) {
  if (!closeActions.includes(closeAction)) throw Error('通用设置无效');
  const { data, revision } = settings.core();
  data.ui = { ...data.ui, general: { ...data.ui?.general, closeAction } };
  settings.writeCore(data, revision);
}

function save(settings, library, { revision, general }, pendingImage) {
  const { data, revision: current } = settings.core();
  if (revision !== current) throw Error('平台设置已改变，请重新载入');
  if (!silentModes.includes(general?.silentMode) || !backgroundModes.includes(general.backgroundMode)) {
    throw Error('通用设置无效');
  }
  if (general.backgroundScope !== undefined && !backgroundScopes.includes(general.backgroundScope)) {
    throw Error('通用设置无效');
  }
  if (general.windowBackdrop !== undefined && !backdropModes.includes(general.windowBackdrop)) {
    throw Error('通用设置无效');
  }
  if (general.closeAction !== undefined && !closeActions.includes(general.closeAction)) {
    throw Error('通用设置无效');
  }
  if (general.hideOnFullscreen !== undefined && typeof general.hideOnFullscreen !== 'boolean') {
    throw Error('通用设置无效');
  }
  if (general.showChatDebugInfo !== undefined && typeof general.showChatDebugInfo !== 'boolean') {
    throw Error('通用设置无效');
  }
  const previous = read(settings, data);
  const next = {
    ...previous,
    closeAction: general.closeAction ?? previous.closeAction,
    silentMode: general.silentMode,
    hideOnFullscreen: general.hideOnFullscreen ?? previous.hideOnFullscreen,
    backgroundMode: general.backgroundMode,
    backgroundScope: general.backgroundScope ?? previous.backgroundScope,
    windowBackdrop: general.windowBackdrop ?? previous.windowBackdrop,
    showChatDebugInfo: general.showChatDebugInfo ?? previous.showChatDebugInfo,
  };
  if (next.silentMode === 'character') {
    const item = roleFor('character', general.characterId, settings, library);
    if (!item) throw Error('请选择可用的角色');
    next.characterId = item.characterId;
  }
  if (next.backgroundMode === 'collection') {
    if (!collectionBackground(library, general.collectionId)) return { missingBackground: true };
    next.collectionId = general.collectionId;
  }
  let imported;
  if (next.backgroundMode === 'image') {
    if (pendingImage && pendingImage.id === general.imageId) {
      next.imageId = pendingImage.id;
      imported = imagePath(settings.root, next.imageId);
      fs.mkdirSync(path.dirname(imported), { recursive: true });
      fs.writeFileSync(imported, pendingImage.bytes, { flag: 'wx' });
    } else if (
      !previous.imageId ||
      general.imageId !== previous.imageId ||
      !fs.existsSync(imagePath(settings.root, previous.imageId))
    ) {
      return { missingBackground: true };
    }
  }
  data.ui = { ...data.ui, general: next };
  try {
    const savedRevision = settings.writeCore(data, revision);
    if (imported && previous.imageId) {
      try { fs.unlinkSync(imagePath(settings.root, previous.imageId)); } catch {}
    }
    return { general: next, revision: savedRevision };
  } catch (error) {
    if (imported) fs.unlinkSync(imported);
    throw error;
  }
}

module.exports = { read, roleFor, background, prepareImage, save, rememberCloseAction, nativeVibrancy, defaultWindowBackdrop, backdropModes, backgroundScopes };

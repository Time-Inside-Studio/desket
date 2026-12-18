function registerLayoutCommands({
  roleLog,
  listen,
  live,
  revealMini,
  positionFloats,
  readySpeech,
  snapshot,
  sendState,
  setRenderActivity,
  fromPet,
  showToolbar,
}) {
  listen('composer:draft', (e, value) => {
    if (e.sender !== live.mini?.webContents) return;
    if (typeof value === 'string') live.composerDraft = value.slice(0, 2000);
    else if (value && typeof value.dialogue === 'string' && typeof value.action === 'string') {
      live.composerDraft = value.dialogue.slice(0, 2000);
      live.composerActionDraft = value.action.slice(0, 2000);
    }
  });
  listen('composer:ready', (e) => {
    if (e.sender === live.mini?.webContents) {
      roleLog?.event('quick-chat.ready', { module: 'render', details: { windowId: live.mini.id } });
      live.mini.__ready = true;
      revealMini();
    }
  });
  listen('composer:size', (e, size) => {
    if (e.sender === live.mini?.webContents && Number.isFinite(size?.height)) {
      live.composerHeight = Math.max(48, Math.min(300, Math.ceil(size.height)));
      positionFloats();
    }
  });
  listen('speech:size', (e, size) => {
    if (e.sender === live.speechWindow?.webContents && Number.isFinite(size?.height)) {
      const h = Math.max(57, Math.min(240, Math.ceil(size.height)));
      if (h !== live.speechHeight) {
        live.speechHeight = h;
        positionFloats();
      }
    }
  });
  listen('speech:ready', (e) => {
    if (e.sender === live.speechWindow?.webContents)
      readySpeech(live.speechWindow, {
        state: snapshot(),
        line: live.lastSpeech,
        wanted: live.speechWanted,
        sendState,
        setRenderActivity,
      });
  });
  listen('speech:hover', (e, value) => {
    if (e.sender === live.speechWindow?.webContents) live.speechHovered = live.speechWanted && value === true;
  });
  listen('toolbar:show', (e, value) => {
    if (fromPet(e) && (value || !live.toolbarHovered)) showToolbar(value === true, value !== true);
  });
}
module.exports = { registerLayoutCommands };

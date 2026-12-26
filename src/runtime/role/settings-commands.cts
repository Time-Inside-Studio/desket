function registerSettingsCommands({
  saveHeight,
  handle,
  setSettings,
  listen,
  fromPet,
  live,
  S,
  remember,
  persist,
  broadcast,
  platformSettings,
  roleDialogue,
  snapshot,
  cancelTouchLibrary,
  Canon,
  resetChatContext,
  scheduleTouchLibrary,
}) {
  handle('settings:save', (_e, patch) => setSettings(patch));
  if (globalThis[Symbol.for('desket.host')])
    listen('pet:native-resized', (e, height) => {
      if (!fromPet(e) || !Number.isInteger(height) || height < 220 || height > 600) return;
      if (live.state.settings.lockSize || live.quitting) return;
      saveHeight(height);
      live.state.settings = S.validateSettings({ height }, live.state.settings);
      for (const config of [live.managedConfig, live.lastAppliedConfig]) {
        if (config) config.settings.height = height;
      }
      live.mover.reset(live.pet.getBounds().x);
      remember();
      persist();
      broadcast();
    });
  handle('character:save', (_e, patch) => {
    if (platformSettings && Object.keys(patch || {}).some((k) => k !== 'story'))
      return { error: '请从平台角色设置修改关系与相处偏好。' };
    roleDialogue.invalidate();
    if (!patch || typeof patch !== 'object') return snapshot();
    cancelTouchLibrary();
    for (const k of Object.keys(live.state.character))
      if (typeof patch[k] === 'string') live.state.character[k] = patch[k].trim().slice(0, 600);
    if (patch.story && typeof patch.story === 'object') {
      const story = Canon.companionStory(patch.story);
      if (JSON.stringify(story) !== JSON.stringify(live.state.story)) {
        live.state.story = story;
        live.chatPlayback?.controller?.abort();
        live.chatEpoch++;
        live.chatController?.abort();
        resetChatContext();
        live.sceneSession?.invalidate();
        live.desktopSession?.invalidate();
        live.sceneContext = live.sceneSession ? { part: 'crown', text: '', scene: live.sceneSession.location } : null;
      }
    }
    scheduleTouchLibrary();
    persist();
    broadcast();
    return snapshot();
  });
}
module.exports = { registerSettingsCommands };

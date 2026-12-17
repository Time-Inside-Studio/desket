function createLanguage({
  platformSettings,
  app,
  characterPack,
  live,
  roleInteraction,
  wardrobeLabels,
  broadcast,
  applyLiveSettings,
  notify,
  clothingMenu,
  sceneStats,
  appearanceSnapshot,
  S,
  doAction,
  currentPose,
}) {
  function interfaceLocale() {
    try {
      return require('./platform/language.cjs')
        .createLanguageStore(platformSettings?.root || app.getPath('userData'))
        .get();
    } catch {
      return 'zh-CN';
    }
  }
  function nativeTextFor(locale = interfaceLocale()) {
    return (source, values = undefined) => require('./platform/native-dialog-i18n.cjs').text(locale, source, values);
  }
  function nativeUi(source, values = undefined) {
    return nativeTextFor()(source, values);
  }
  function roleName(locale = interfaceLocale()) {
    return characterPack.display?.(locale)?.name || characterPack.manifest.name;
  }
  function roleTitle(source) {
    return nativeUi(source, { name: roleName() });
  }
  function localizedReason(reason, text = nativeTextFor()) {
    if (!reason) return '';
    const original = characterPack.manifest.name,
      name = roleName();
    if (reason === original + '正在休息') return text(($) => $['native-name-resting'], { name });
    if (reason === '等' + original + '说完再抱') return text(($) => $['native-wait-name-finish-speaking'], { name });
    return require('./platform/native-dialog-i18n.cjs').translateKnownMessage(reason, text);
  }
  function refreshRoleLanguage() {
    const titles = [
      [live.pet, ($) => $['native-window-character-companion']],
      [live.toolbarWindow, ($) => $['native-window-character-controls']],
      [live.speechWindow, ($) => $['native-window-character-speech']],
      [live.mini, ($) => $['native-window-character-quick-chat']],
      [live.longChat, ($) => $['native-window-character-chat']],
      [live.panel, ($) => $['native-window-character-journal']],
      [live.sceneWindow, ($) => $['native-window-character-scene']],
      [roleInteraction.bathWindow, ($) => $['native-window-character-bath']],
    ];
    for (const [window, source] of titles)
      try {
        if (window && !window.isDestroyed()) window.setTitle(roleTitle(source));
      } catch {
        /* Closing windows will use the current language when reopened. */
      }
    try {
      live.wardrobeController?.window()?.setTitle(wardrobeLabels().title);
      if (live.state && !live.quitting) broadcast();
    } catch {
      /* Other roles must still receive the language update. */
    }
  }
  function clothesMenu(text = nativeTextFor(), validateChoices = true) {
    const locale = interfaceLocale();
    const apply = validateChoices
      ? applyLiveSettings
      : async (patch) => {
          try {
            const result = await applyLiveSettings(patch);
            if (result?.error) notify(result.error);
          } catch (error) {
            notify(error.message);
          }
        };
    return clothingMenu(
      sceneStats().settings,
      appearanceSnapshot().appearanceEdits,
      apply,
      () => {
        if (S.sleeping(live.state)) doAction('rest');
      },
      currentPose(),
      characterPack.manifest.presentation.localized?.[locale]?.labels || {},
      text,
      { validateChoices },
    );
  }
  return {
    nativeUi,
    nativeTextFor,
    roleTitle,
    localizedReason,
    roleName,
    interfaceLocale,
    clothesMenu,
    refreshRoleLanguage,
  };
}
module.exports = { createLanguage };

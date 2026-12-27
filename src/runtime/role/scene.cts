function createScene({
  recoverEdgePeek,
  roleInteraction,
  replyInteraction,
  CharacterSession,
  Dialogue,
  S,
  appearanceSnapshot,
  beginTouch,
  broadcast,
  cancelDesktopInteraction,
  characterPack,
  roleTitle,
  currentPose,
  endDrag,
  persist,
  prefs,
  revealPanel,
  sceneCatalog,
  sceneStats,
  secureWindow,
  setRenderActivity,
  showPet,
  syncFloats,
  visualEffects,
  platformPlugins,
  platformHost,
  live,
}) {
  function openScene(part) {
    recoverEdgePeek();
    live.worldRole?.interrupt('进入独立场景');
    if (!roleInteraction.enabled) return { error: '本地互动插件已停用，请在插件启用。' };
    if (live.quitting) return;
    if (replyInteraction.blocked(live.chatController) || roleInteraction.touchWaiter.pending)
      return { bodyInteractionBlocked: true };
    const feature = platformPlugins.get('scene.runtime', 'scene');
    if (!feature) return { error: '场景与音乐插件已停用，请在插件启用。' };
    return feature.open(
      {
        get CharacterSession() {
          return CharacterSession;
        },
        get Dialogue() {
          return Dialogue;
        },
        get S() {
          return S;
        },
        get appearanceSnapshot() {
          return appearanceSnapshot;
        },
        get beginTouch() {
          return beginTouch;
        },
        get broadcast() {
          return broadcast;
        },
        get cancelDesktopInteraction() {
          return cancelDesktopInteraction;
        },
        get characterPack() {
          return characterPack;
        },
        get roleTitle() {
          return roleTitle;
        },
        cancelSceneChat() {
          live.chatPlayback.controller?.abort();
          if (live.activeChatChannel === 'desktop') live.chatController?.abort();
        },
        get chatController() {
          return live.chatController;
        },
        get composerWanted() {
          return live.composerWanted;
        },
        set composerWanted(value) {
          live.composerWanted = value;
        },
        get currentPose() {
          return currentPose;
        },
        get desktopSession() {
          return live.desktopSession;
        },
        get drag() {
          return live.drag;
        },
        get endDrag() {
          return endDrag;
        },
        get lastSpeech() {
          return live.lastSpeech;
        },
        set lastSpeech(value) {
          live.lastSpeech = value;
        },
        get persist() {
          return persist;
        },
        get pet() {
          return live.pet;
        },
        get prefs() {
          return prefs;
        },
        get quitting() {
          return live.quitting;
        },
        get replyInteraction() {
          return replyInteraction;
        },
        get revealPanel() {
          return revealPanel;
        },
        get sceneContext() {
          return live.sceneContext;
        },
        set sceneContext(value) {
          live.sceneContext = value;
        },
        get sceneRestore() {
          return live.sceneRestore;
        },
        set sceneRestore(value) {
          live.sceneRestore = value;
        },
        get panelAppearance() {
          return () => platformHost?.appearance?.() || 'light';
        },
        get sceneCanvas() {
          return (location) => sceneCatalog().forLocation(location || 'home')?.presentation?.canvas;
        },

        get sceneSession() {
          return live.sceneSession;
        },
        set sceneSession(value) {
          live.sceneSession = value;
        },

        get sceneStats() {
          return sceneStats;
        },
        get sceneWindow() {
          return live.sceneWindow;
        },
        set sceneWindow(value) {
          live.sceneWindow = value;
          live.wardrobeController?.setScene(value);
        },
        confirmSceneClose() {
          return live.wardrobeController?.prepareClose({ leavingScene: true }) ?? true;
        },
        get secureWindow() {
          return secureWindow;
        },
        get setRenderActivity() {
          return setRenderActivity;
        },
        get showPet() {
          return showPet;
        },
        get speechHovered() {
          return live.speechHovered;
        },
        set speechHovered(value) {
          live.speechHovered = value;
        },
        get speechWanted() {
          return live.speechWanted;
        },
        set speechWanted(value) {
          live.speechWanted = value;
        },
        get state() {
          return live.state;
        },
        get syncFloats() {
          return syncFloats;
        },
        get toolbarHovered() {
          return live.toolbarHovered;
        },
        set toolbarHovered(value) {
          live.toolbarHovered = value;
        },
        get toolbarTimer() {
          return live.toolbarTimer;
        },
        get toolbarWanted() {
          return live.toolbarWanted;
        },
        set toolbarWanted(value) {
          live.toolbarWanted = value;
        },
        get touchWaiter() {
          return roleInteraction.touchWaiter;
        },
        get visualEffects() {
          return visualEffects;
        },
      },
      part,
    );
  }
  return { openScene };
}
module.exports = { createScene };

function createTouch({ sceneStats, appearanceSnapshot, Dialogue, TouchCache, currentPose, roleInteraction, live }) {
  function touchSetup() {
    const stats = { ...sceneStats(), ...appearanceSnapshot() };
    const config = {
      ...live.state.ai,
      ...live.state.character,
      notes: [live.state.ai.notes, live.state.character.notes].filter(Boolean).join('\n'),
      characterProfile: live.characterProfile,
      scene: Dialogue.sceneFor(stats),
      styleSamples: live.characterProfile?.sampleLines?.slice(0, 18) || [],
    };
    return {
      context: TouchCache.contextFor(stats, currentPose(), config, config.scene),
      config,
      key: live.key,
      stats: { ...stats, settings: { ...stats.settings } },
    };
  }
  function touchLibraryStatus() {
    if (!live.touchLibrary) return null;
    const { context } = touchSetup();
    const summary = live.touchLibrary.summary(context);
    return {
      ...summary,
      pending: !!live.touchGenerator?.current,
      error: live.touchLibrary.error || summary.error || live.touchGenerator?.error || '',
    };
  }
  function cancelTouchLibrary() {
    roleInteraction.cancelWait();
    live.touchGenerator?.cancel();
  }
  function armTouchMidnight() {
    return roleInteraction.armTouchMidnight();
  }
  function scheduleTouchLibrary() {
    return roleInteraction.scheduleTouchLibrary();
  }
  function beginTouch(...args) {
    return roleInteraction.beginTouch(...args);
  }
  function touchPart(part) {
    return beginTouch(part);
  }
  return {
    cancelTouchLibrary,
    touchSetup,
    touchLibraryStatus,
    scheduleTouchLibrary,
    beginTouch,
    touchPart,
    armTouchMidnight,
  };
}
module.exports = { createTouch };

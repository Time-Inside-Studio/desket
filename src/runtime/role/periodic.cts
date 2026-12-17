function createPeriodic({ live, owned, notify, nativeUi, S, proactiveTick, remember, persist, broadcast }) {
  function qqCheck() {
    if (!live.quitting)
      void Promise.resolve(owned.run(() => live.companion?.qq?.tick())).catch(() => {
        if (!live.quitting) notify(nativeUi(($) => $['native-notice-qq-queue-failed']));
      });
  }
  function periodicCheck() {
    if (live.quitting) return;
    void Promise.resolve(owned.run(() => live.companion?.tick())).catch(() => {
      if (!live.quitting) notify(nativeUi(($) => $['native-notice-companion-task-failed']));
    });
    if (live.drag) return;
    S.advance(live.state);
    proactiveTick();
    remember();
    persist();
    broadcast();
  }
  return { periodicCheck, qqCheck };
}
module.exports = { createPeriodic };

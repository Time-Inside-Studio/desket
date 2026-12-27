const crypto = require('node:crypto');

type AppearancePatch = Record<string, unknown>;
type AppearanceView = { settings: AppearancePatch };
type AppearanceEvent = { id: string; epoch: number; revision: number };
type ChangeResult =
  | { ok: true; syncPending?: boolean; superseded?: boolean; saveError?: string; persisted?: boolean }
  | { ok?: false; error: string };

interface AppearanceSession {
  id?: string;
  surface: string;
  epoch: number;
  revision: number;
  pending: Map<string, unknown>;
  view(): AppearanceView;
  sync?(settings: AppearancePatch, edits: { revision: number }): void;
  prepareManual(id: string, patch: AppearancePatch, edits: { revision: number }): AppearanceEvent | null;
  result(id: string, revision: number): { ok: boolean };
}

interface TransactionPorts {
  appearanceSnapshot(): { appearanceEdits: { revision: number } };
  broadcast(): void;
  nativeUi(selector: (messages: Record<string, string>) => string): string;
  appearanceTask(window: unknown, mode: 'preload', payload: { events: AppearanceEvent[] }): Promise<boolean>;
  appearanceTask(
    window: unknown,
    mode: 'advance',
    payload: { line: { appearanceEvents: AppearanceEvent[] }; offset: number },
    signal: undefined,
    detail: true,
  ): Promise<{ ok: boolean; failure?: string }>;
  activeAppearance(): AppearanceSession | null;
  manualAppearanceReply(before: AppearanceView, after: AppearanceView, patch: AppearancePatch): void;
  live: {
    state: AppearanceView;
    pet: unknown;
    sceneWindow: unknown;
    saveError: string;
    lastPersistedAppearance?: { sessionId?: string; epoch: number; revision: number } | null;
  };
}

function createTransaction({
  appearanceSnapshot,
  broadcast,
  nativeUi,
  appearanceTask,
  activeAppearance,
  manualAppearanceReply,
  live,
}: TransactionPorts) {
  async function playManualAppearance(
    session: AppearanceSession,
    patch: AppearancePatch,
    { wardrobe = false, compensating = false } = {},
  ): Promise<ChangeResult> {
    const before = session.view(),
      prior = structuredClone(live.state.settings),
      edits = appearanceSnapshot().appearanceEdits,
      assetRevision = edits.revision;
    session.sync?.(live.state.settings, edits);
    const event = session.prepareManual(crypto.randomUUID(), patch, edits);
    // Core queues a private copy. Only tag that copy, never accept a renderer flag.
    if (event && wardrobe && session.surface === 'scene') {
      const pending = session.pending.get(event.id);
      if (pending && typeof pending === 'object') Object.assign(pending, { wardrobe: true });
    }
    broadcast();
    if (!event)
      return {
        error: wardrobe
          ? nativeUi(($) => $['native-wardrobe-prepare-failed'])
          : '目标或过渡没有兼容素材，已保持当前外观。',
      };
    const window = session.surface === 'scene' ? live.sceneWindow : live.pet;
    const line = { appearanceEvents: [event] };
    const preloaded = await appearanceTask(window, 'preload', { events: [event] });
    const result = preloaded
      ? await appearanceTask(window, 'advance', { line, offset: 0 }, undefined, true)
      : { ok: false, failure: 'preload' };
    const latest = () =>
      activeAppearance() === session &&
      session.epoch === event.epoch &&
      session.revision === event.revision + 1 &&
      live.state.settings.adultMode === prior.adultMode &&
      appearanceSnapshot().appearanceEdits?.revision === assetRevision;
    const alreadyPersisted = () =>
      !!live.lastPersistedAppearance &&
      !!session.id &&
      !live.saveError &&
      live.lastPersistedAppearance.sessionId === session.id &&
      live.lastPersistedAppearance.epoch === event.epoch &&
      live.lastPersistedAppearance.revision === event.revision + 1;
    if (!result.ok) {
      session.pending.delete(event.id);
      broadcast();
      if (session.result(event.id, event.revision).ok) {
        if (wardrobe && !latest()) return { ok: true, superseded: true };
        if (wardrobe && !compensating && result.failure === 'render-failed') {
          const previous: AppearancePatch = { ...before.settings, behaviorMode: prior.behaviorMode },
            keys = [
              'outfit',
              'pose',
              'headwear',
              'helmet',
              'waist',
              'shoes',
              'outfitSubstates',
              'expression',
              'expressionEyes',
              'expressionMouth',
              'expressionBlush',
              'behaviorMode',
            ],
            rollback = Object.fromEntries(
              keys.filter((key) => Object.hasOwn(previous, key)).map((key) => [key, previous[key]]),
            );
          const restored = await playManualAppearance(session, rollback, { wardrobe: true, compensating: true });
          return {
            error: nativeUi(
              restored.ok && !restored.syncPending && !restored.superseded
                ? ($) => $['native-wardrobe-render-restored']
                : ($) => $['native-wardrobe-render-unverified'],
            ),
          };
        }
        if (wardrobe && latest() && !compensating) manualAppearanceReply(before, session.view(), patch);
        return {
          ok: true,
          syncPending: true,
          ...(alreadyPersisted() ? { persisted: true } : {}),
          ...(live.saveError ? { saveError: live.saveError } : {}),
        };
      }
      return {
        error: wardrobe
          ? nativeUi(($) => $['native-wardrobe-prepare-failed'])
          : '换装已取消或未完成，当前已保存的外观保持不变。',
      };
    }
    if (wardrobe && !latest()) return { ok: true, superseded: true };
    if (!compensating) manualAppearanceReply(before, session.view(), patch);
    return {
      ok: true,
      ...(alreadyPersisted() ? { persisted: true } : {}),
      ...(live.saveError ? { saveError: live.saveError } : {}),
    };
  }
  return { playManualAppearance };
}
module.exports = { createTransaction };

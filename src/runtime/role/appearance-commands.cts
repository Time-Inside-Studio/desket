const crypto = require('node:crypto');
function registerAppearanceCommands({
  handle,
  activeAppearance,
  appearanceFlushes,
  listen,
  appearanceTasks,
  appearanceTask,
  ensureDesktopAppearance,
  S,
  persist,
  characterPack,
  playManualAppearance,
  appearanceSnapshot,
  broadcast,
  manualAppearanceReply,
  logger,
  roleInteraction,
  cancelDesktopInteraction,
  live,
}) {
  handle('appearance:read-through', async (e) => {
    const window = live.sceneWindow || live.pet,
      session = activeAppearance();
    if (
      !live.sceneWindow &&
      live.lastSpeech?.source === 'chat' &&
      live.speechWindow &&
      !live.speechWindow.isDestroyed()
    )
      live.speechWindow.webContents.send('speech:read-through');
    if (
      !session ||
      (!session.pending.size && e.sender !== live.sceneWindow?.webContents) ||
      !window?.isVisible() ||
      window.isMinimized() ||
      live.suspended
    )
      return { ok: true };
    if (
      ![
        live.sceneWindow?.webContents,
        live.pet?.webContents,
        live.mini?.webContents,
        live.longChat?.webContents,
        live.panel?.webContents,
      ].includes(e.sender)
    )
      return { error: '当前界面不可发送聊天。' };
    const token = crypto.randomUUID();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        appearanceFlushes.delete(token);
        resolve({ error: '上一条外观尚未准备完成，请稍后重试。' });
      }, 4000);
      appearanceFlushes.set(token, {
        sender: window.webContents,
        finish: () => {
          clearTimeout(timer);
          appearanceFlushes.delete(token);
          resolve({ ok: true });
        },
      });
      window.webContents.send('appearance:flush', token);
    });
  });
  listen('appearance:flushed', (e, token) => {
    const pending = appearanceFlushes.get(token);
    if (pending?.sender === e.sender) pending.finish();
  });
  listen('appearance:task-result', (e, result) => {
    const pending = appearanceTasks.get(result?.token);
    if (pending?.sender === e.sender)
      pending.finish(result.ok, ['render-failed', 'timeout'].includes(result.failure) ? result.failure : '');
  });
  handle('speech:gate', async (e, input) => {
    if (
      e.sender !== live.speechWindow?.webContents ||
      !live.speechWanted ||
      !live.lastSpeech ||
      input?.id !== live.lastSpeech.id
    )
      return false;
    const line = live.lastSpeech,
      events =
        line.appearanceEvents || line.appearanceEvent?.events || (line.appearanceEvent ? [line.appearanceEvent] : []);
    if (!Number.isInteger(input.offset) || input.offset < 0 || input.offset > (line.spokenText || line.text).length)
      return false;
    const due = events.filter(
      (event) => event.offset <= input.offset && !(line.appearanceDone || []).includes(event.id),
    );
    if (!due.length) return true;
    if (due.some((event) => !live.desktopSession?.pending.has(event.id))) return false;
    const ok = await appearanceTask(live.pet, 'advance', { line, offset: input.offset });
    return (
      ok &&
      live.lastSpeech === line &&
      live.speechWanted &&
      due.every((event) => line.appearanceDone?.includes(event.id))
    );
  });
  handle('appearance:manual', async (e, input) => {
    if (!input || typeof input !== 'object') return { error: '参数无效。' };
    const session =
      e.sender === live.sceneWindow?.webContents || (e.sender === live.panel?.webContents && live.sceneWindow)
        ? live.sceneSession
        : !live.sceneWindow && (e.sender === live.pet?.webContents || e.sender === live.panel?.webContents)
          ? ensureDesktopAppearance()
          : null;
    if (!session) return { error: '当前界面不可修改角色表现。' };
    const before = session.view();
    const patch: Record<string, unknown> = {};
    for (const key of ['outfit', 'pose', 'outfitSubstates', 'location', 'headwear', 'helmet', 'waist', 'shoes'])
      if (Object.hasOwn(input, key)) patch[key] = input[key];
    if (['full', 'shirtless'].includes(input.wear)) patch.wear = input.wear;
    if (['all', 'body', 'outfit', 'pose', 'location'].includes(input.unlock)) patch.unlock = input.unlock;
    if (['body', 'outfit', 'pose', 'location'].includes(input.lock)) patch.lock = input.lock;
    if (typeof input.pause === 'boolean') patch.pause = input.pause;
    if (input.resetBody === true) patch.resetBody = true;
    if (typeof input.sceneAutoBody === 'boolean') {
      session.invalidate();
      live.state.settings = S.validateSettings({ sceneAutoBody: input.sceneAutoBody }, live.state.settings);
      persist();
    }
    if (patch.outfit && patch.outfit !== session.settings.outfit && characterPack.read('appearanceRules')?.transitions)
      return playManualAppearance(session, patch);
    if (session.manual(patch, appearanceSnapshot().appearanceEdits) === false) {
      broadcast();
      return {
        error:
          require('./appearance-outcome.cjs').notice(session.lastPreparation) ||
          '当前身体状态没有兼容的穿着搭配，已保持原貌。',
      };
    }
    if (
      session.surface === 'desktop' &&
      ['outfit', 'wear', 'pose', 'outfitSubstates', 'headwear', 'helmet', 'waist', 'shoes', 'resetBody', 'pause'].some(
        (k) => Object.hasOwn(patch, k),
      )
    ) {
      live.state.settings = S.validateSettings(
        {
          ...patch,
          ...session.settings,
          outfitSubstates: { [session.settings.outfit]: { [session.settings.pose]: session.baseline() } },
        },
        live.state.settings,
      );
      persist();
    }
    broadcast();
    manualAppearanceReply(before, session.view(), patch);
    return { ok: true };
  });
  handle('appearance:discard', (e, input) => {
    const session =
      e.sender === live.sceneWindow?.webContents
        ? live.sceneSession
        : e.sender === live.pet?.webContents
          ? live.desktopSession
          : null;
    if (session && input?.sessionId === session.id) {
      session.pending.delete(input.id);
      logger.note('appearance-validation', { status: 'asset-unavailable', id: input.id, surface: session.surface });
    }
    return { ok: true };
  });
  handle('appearance:status', (e, input) => {
    const session =
      e.sender === live.sceneWindow?.webContents
        ? live.sceneSession
        : e.sender === live.pet?.webContents
          ? live.desktopSession
          : null;
    return session && input?.sessionId === session.id ? session.result(input.id, input.revision) : { ok: false };
  });
  handle('appearance:commit', (e, input) => {
    const session =
      live.sceneSession && e.sender === live.sceneWindow?.webContents
        ? live.sceneSession
        : !live.sceneWindow && e.sender === live.pet?.webContents
          ? live.desktopSession
          : null;
    const window = session?.surface === 'scene' ? live.sceneWindow : live.pet;
    if (
      !session ||
      input?.sessionId !== session.id ||
      !window?.isVisible() ||
      window.isMinimized() ||
      live.suspended ||
      live.drag?.active
    )
      return { ok: false };
    const event = session.pending.get(input.id),
      edits = appearanceSnapshot().appearanceEdits;
    if (!live.companion.store.data.routes.presentation.enabled && !event?.local) {
      session.pending.clear();
      return { ok: false };
    }
    if (
      !event ||
      (!event.manual && (S.sleeping(live.state) || roleInteraction.bathSession)) ||
      event.revision !== input.revision ||
      !session.validateEvent(event, edits) ||
      (session.surface === 'desktop' && !event.manual && (!live.speechWanted || live.lastSpeech?.id !== event.replyId))
    )
      return { ok: false };
    cancelDesktopInteraction();
    const ok = session.commit(input.id, input.revision);
    if (ok) {
      if (session.surface === 'desktop' && event.replyId && live.lastSpeech?.id === event.replyId)
        (live.lastSpeech.appearanceDone ||= []).push(event.id);
      logger.note('appearance-validation', {
        status: 'applied',
        id: event.id,
        surface: session.surface,
        body: session.body,
        outfit: session.settings.outfit,
        pose: session.settings.pose,
        changed: event.changed,
        local: !!event.local,
        substate: event.substate?.name || null,
        opening: event.substate?.traits?.opening || null,
      });
      if (session.surface === 'scene' && event.wardrobe) {
        // Sync reads expression and walking preferences from the role. Commit them
        // before broadcasting, while keeping any temporary scene pose out of the profile.
        live.state.settings = S.validateSettings(session.stableSettings(), live.state.settings);
      } else if (session.surface === 'desktop') {
        session.settings = S.validateSettings(session.settings, session.settings);
        live.state.settings = S.validateSettings(
          {
            ...event.manualPatch,
            outfit: session.settings.outfit,
            mode: session.settings.mode,
            ...(event.manual
              ? {
                  pose: session.settings.pose,
                  headwear: session.settings.headwear,
                  helmet: session.settings.helmet,
                  waist: session.settings.waist,
                  shoes: session.settings.shoes,
                }
              : {}),
            outfitSubstates: { [session.settings.outfit]: { [session.settings.pose]: session.baseline() } },
          },
          live.state.settings,
        );
      }
      const hadSaveError = live.saveError;
      broadcast();
      if (session.surface === 'desktop' || event.wardrobe) {
        persist();
        live.lastPersistedAppearance = live.saveError
          ? null
          : { sessionId: session.id, epoch: session.epoch, revision: session.revision };
        if (live.saveError !== hadSaveError) broadcast();
      }
    }
    return { ok };
  });
}
module.exports = { registerAppearanceCommands };

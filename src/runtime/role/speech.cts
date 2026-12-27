const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
function createSpeech({
  dialog,
  runtimeServices,
  replyInteraction,
  roleInteraction,
  reminderReceipts,
  chatDelivery,
  recordChatRow,
  Presentation,
  notify,
  sceneStats,
  Canon,
  Dialogue,
  discardLineAppearance,
  activeAppearance,
  characterPack,
  journalContext,
  writeJournal,
  resolveDelivery,
  cancelDesktopInteraction,
  desktopInteraction,
  desktopUnavailable,
  showToolbar,
  visualEffects,
  S,
  orientation,
  snapshot,
  windows,
  sendState,
  ensureSpeechWindow,
  broadcast,
  nativeUi,
  live,
}) {
  async function sendBotMedia() {
    const inbound = live.companion.qq.mediaContext();
    if (!inbound) throw Error('请先通过当前 QQ 官方单聊或群聊发送一条消息。');
    const picked = await dialog.showOpenDialog(live.panel || live.pet, {
      title: '选择要回复到 QQ 的媒体文件',
      properties: ['openFile'],
    });
    if (picked.canceled) return { canceled: true };
    const file = picked.filePaths[0],
      filename = path.basename(file),
      extension = path.extname(file).toLowerCase();
    const type = { '.jpg': 1, '.jpeg': 1, '.png': 1, '.webp': 1, '.gif': 1, '.mp4': 2, '.silk': 3 }[extension] || 4;
    const fd = fs.openSync(file, 'r');
    let bytes;
    try {
      const stat = fs.fstatSync(fd);
      if (!stat.isFile() || stat.size === 0 || stat.size > 4 * 1024 * 1024)
        throw Error('请选择 4 MiB 以内的媒体文件。');
      const buffer = Buffer.alloc(stat.size);
      if (fs.readSync(fd, buffer, 0, buffer.length, 0) !== buffer.length || fs.fstatSync(fd).size !== buffer.length)
        throw Error('文件读取期间发生变化。');
      bytes = buffer;
    } finally {
      fs.closeSync(fd);
    }
    return live.companion.qq.sendMedia(inbound.id, { type, filename, bytes });
  }
  async function deliverReminder(item) {
    if (item.signal?.aborted) return { status: 'uncertain' };
    if (item.channel === 'qq') {
      if (!live.companion.qq?.adapter.capabilities.proactive) return { status: 'deferred' };
      live.companion.qq.enqueue({ id: item.id + ':qq', text: item.text, kind: 'event', sourceId: item.id });
      return { status: 'queued' };
    }
    if (
      runtimeServices.quiet() ||
      replyInteraction.blocked(live.chatController) ||
      live.suspended ||
      roleInteraction.bathSession ||
      (!live.sceneWindow && !live.pet?.isVisible()) ||
      (live.sceneWindow && !live.sceneWindow.isVisible())
    )
      return { status: 'deferred' };
    return new Promise<{ status: string }>((resolve) => {
      const cancel = () => finish('uncertain');
      const finish = (status) => {
        clearTimeout(timer);
        item.signal?.removeEventListener('abort', cancel);
        reminderReceipts.delete(item.id);
        resolve({ status });
      };
      const timer = setTimeout(() => finish('uncertain'), 8000);
      item.signal?.addEventListener('abort', cancel, { once: true });
      reminderReceipts.set(item.id, { finish, owner: live.sceneWindow || 'desktop' });
      const receipt = speak(
        { id: item.id, text: item.text, source: item.source || 'important-event', channel: 'desktop' },
        chatDelivery('desktop', live.sceneWindow),
      );
      if (receipt?.status === 'deferred') finish('deferred');
    });
  }
  async function deliverProactive(item) {
    const chatOnly = item.replyPlan && (live.textOnly || live.longChat?.isVisible());
    const receipt = chatOnly ? { status: 'presented' } : await deliverReminder({ ...item, source: 'proactive' });
    if (receipt?.status === 'presented' && !item.signal.aborted && !live.quitting) {
      recordChatRow({
        id: item.id,
        time: Date.now(),
        role: 'assistant',
        text: item.text,
        channel: 'desktop',
        ...(item.replyPlan ? { turnId: item.id, sequence: 1, origin: 'follow-up' } : { kind: 'event' }),
        context: { channel: 'desktop', source: 'proactive' },
        presentation: Presentation.segments(item.text),
      }, item.sessionId);
    }
    return receipt;
  }
  function speak(result, delivery: { surface: string; window?: { webContents: { send(channel: string, line: unknown): void } } } = { surface: 'desktop' }) {
    if (live.worldRole?.busy() && !String(result.source || '').startsWith('world-') && !result.system)
      return { status: 'deferred' };
    if (replyInteraction.exclusive() && !result.system && result.kind !== 'system') return { status: 'deferred' };
    if (result.system || result.kind === 'system') {
      notify(result.text);
      return;
    }
    const originalText = result.text;
    const localStats = sceneStats();
    result = Canon.annotateLocal(result, {
      settings: localStats.settings,
      story: live.state.story,
      scene: result.scene || Dialogue.sceneFor(localStats),
    });
    if (result.text !== originalText) {
      discardLineAppearance(result, activeAppearance());
      result = {
        ...result,
        appearanceEvent: null,
        appearanceEvents: [],
        sceneMark: undefined,
        sceneAction: undefined,
        sceneChange: undefined,
        delivery: undefined,
        spokenText: result.text,
        presentation: Presentation.segments(result.text),
        face: undefined,
        ...(result.moodDiagnostic
          ? {
              moodDiagnostic: {
                ...result.moodDiagnostic,
                finalPlan: null,
                fallback: true,
                reason: 'canonical-replacement',
              },
            }
          : {}),
      };
    }
    if (result.source === 'chat') {
      result.presentation ||= Presentation.segments(result.text);
      if (!result.face && result.presentation[0])
        result.face = { reaction: result.presentation[0].emotion, settle: result.presentation[0].emotion };
    }
    const expressionPolicy = characterPack.read('appearanceRules')?.expressionPolicy;
    const expressionPriority =
      result.moodDiagnostic?.event === 'user-harmed'
        ? 'harm'
        : result.moodDiagnostic?.finalPlan?.intent === 'decline'
          ? 'boundary'
          : null;
    const line = {
      expressionPolicy,
      expressionPriority,
      playbackVersion: 1,
      ...result,
      id: result.id || crypto.randomUUID(),
      time: result.time || Date.now(),
      kind: 'dialogue',
      source: result.source || (result.proactive ? 'proactive' : 'interaction'),
    };
    const context = journalContext(result);
    if (result.moodDiagnostic) {
      const d = result.moodDiagnostic;
      Object.assign(context, {
        moodRuleVersion: d.ruleVersion || '',
        moodAssociation: d.association || '',
        moodFallbackLevel: d.fallbackLevel || '',
        moodCorrections: JSON.stringify(d.corrections || []),
        moodOriginal: JSON.stringify(d.originalPlan),
        moodFinal: JSON.stringify(d.finalPlan),
        moodFallback: String(d.fallback),
        moodReason: d.reason,
        moodEvent: d.event,
        moodPlayback: d.playback,
        moodExpressions: JSON.stringify([...new Set((result.presentation || []).map((s) => s.emotion))]),
        moodResponse: JSON.stringify(d.response || null),
        moodError: d.error || '',
      });
    }
    if (!line.source.startsWith('world-'))
      writeJournal({
        id: line.id,
        time: line.time,
        kind: line.source === 'chat' ? 'chat' : 'interaction',
        role: 'assistant',
        text: line.text,
        context,
      });
    const surface = resolveDelivery(delivery, live.sceneWindow);
    if (surface === 'none') return { status: 'deferred' };
    if (
      surface === 'desktop' &&
      (!live.pet ||
        live.pet.isDestroyed() ||
        !live.pet.isVisible() ||
        live.state.settings.focusMode ||
        live.state.settings.clickThrough ||
        runtimeServices.windowsHidden())
    ) {
      discardLineAppearance(line);
      return { status: 'deferred' };
    }
    cancelDesktopInteraction();
    replyInteraction.begin(surface === 'scene' ? delivery.window : 'desktop', line);
    if (surface === 'scene') {
      // Local interactions already arrive through sceneContext; do not queue twice.
      if (['chat', 'local-fallback', 'important-event', 'proactive', 'appearance-manual'].includes(line.source))
        delivery.window.webContents.send('pet:speech', line);
      return { status: 'awaiting-receipt', id: line.id };
    }
    live.lastSpeech = line;
    desktopInteraction.prepare(line, !desktopUnavailable() && !line.appearanceEvent && !line.appearanceEvents?.length);
    if (replyInteraction.exclusive()) showToolbar(false);
    visualEffects.speak({ ...result, face: undefined }, Date.now(), {
      sleeping: S.sleeping(live.state),
      bathing: !!roleInteraction.bathSession,
    });
    orientation.attend(Date.now(), Math.min(6500, Math.max(2600, String(result.text || '').length * 120)));
    live.speechWanted = true;
    const current = snapshot();
    for (const w of windows())
      if (w && !w.isDestroyed() && !w.webContents.isDestroyed()) {
        sendState(w, current);
        if (w !== live.sceneWindow) w.webContents.send('pet:speech', live.lastSpeech);
      }
    ensureSpeechWindow().catch(() => {
      if (live.lastSpeech?.id === line.id) cancelDesktopInteraction();
      if (replyInteraction.finish('desktop', line.id)) broadcast();
      notify(nativeUi(($) => $['native-notice-message-card-failed']));
    });
    return { status: 'awaiting-receipt', id: line.id };
  }
  function cancelLocalPlayback(owner) {
    const current = replyInteraction.current;
    if (live.lastSpeech?.interactionOwner === owner) {
      const line = live.lastSpeech;
      cancelDesktopInteraction();
      discardLineAppearance(line);
      live.lastSpeech = null;
      live.speechWanted = false;
      live.speechHovered = false;
      if (current?.id === line.id) replyInteraction.finish(current.owner, line.id);
      if (live.pet && !live.pet.isDestroyed())
        live.pet.webContents.send('speech:page', {
          id: line.id,
          version: line.playbackVersion || 1,
          seq: Number.MAX_SAFE_INTEGER,
          elapsed: 0,
          offset: 0,
          phase: 'close',
          speaking: false,
        });
      visualEffects.clear();
    }
    if (live.sceneContext?.interactionOwner === owner) {
      if (current?.id === live.sceneContext.id) replyInteraction.finish(current.owner, live.sceneContext.id);
      live.sceneContext = { ...live.sceneContext, id: null, text: '', interactionOwner: null };
    }
  }
  return { speak, cancelLocalPlayback, sendBotMedia, deliverProactive, deliverReminder };
}
module.exports = { createSpeech };

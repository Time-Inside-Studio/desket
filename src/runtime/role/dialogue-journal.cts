function createDialogueJournal({ sceneStats, currentPose, live, recordChatRow, Presentation }) {
  type JournalContext = Partial<
    Record<
      | 'outfit'
      | 'pose'
      | 'scene'
      | 'part'
      | 'event'
      | 'relationship'
      | 'source'
      | 'channel'
      | 'libraryCategory'
      | 'libraryId',
      string
    >
  > & { canon?: { status?: string; reason?: string; review?: string; sourceIds?: string[] } };
  function journalContext(result: JournalContext = {}) {
    return {
      outfit: result.outfit || sceneStats().settings.outfit,
      pose: result.pose || currentPose(),
      scene: result.scene || sceneStats().sceneLocation,
      ...(result.part ? { part: result.part } : {}),
      ...(result.event ? { event: result.event } : {}),
      ...(result.relationship ? { relationship: result.relationship } : {}),
      ...(result.source ? { source: result.source } : {}),
      ...(result.channel ? { channel: result.channel } : {}),
      ...(result.libraryCategory ? { libraryCategory: result.libraryCategory, libraryId: result.libraryId } : {}),
      ...(result.canon
        ? {
            canonStatus: result.canon.status || '',
            canonReason: result.canon.reason || result.canon.review || '',
            canonSourceIds: (result.canon.sourceIds || []).join(','),
          }
        : {}),
    };
  }
  function writeJournal(rows) {
    if (!live.quitting) live.journal?.append(rows).catch(() => {});
  }
  function recordQQJournal(row) {
    if (live.quitting || live.clearingChat) return;
    writeJournal(row);
    if (row.role === 'assistant' && row.context?.source !== 'qq-reply') {
      const task = live.companion?.store?.data?.proactive?.task;
      const target = row.context?.source === 'qq-proactive' && task?.id === row.id ? task.sessionId : undefined;
      recordChatRow({ ...row, presentation: Presentation.segments(row.text), channel: 'qq' }, target);
    }
  }
  function notify(text) {
    live.systemNotice = text;
    for (const w of [live.pet, live.panel, live.mini])
      if (w && !w.isDestroyed()) w.webContents.send('pet:notice', { text });
  }
  return { writeJournal, journalContext, notify, recordQQJournal };
}
module.exports = { createDialogueJournal };

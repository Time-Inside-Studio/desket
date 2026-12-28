const { groupRecord, mergeGroupRecords } = require('./group-dialogue.cjs');
function head(row) {
  return [row.lines.length, row.lines.at(-1).id, row.renamedAt || 0, row.renamedAt ? row.topic : ''].join(':');
}

function exchangeGroups(settings, chat, input) {
  if (!chat) throw Error('请先打开电脑多人聊天服务');
  const { store } = chat;
  store.check();
  const sessions = store.data.sessions.filter(row => row.surface === 'window' && !row.collectionScene && !row.scenarioTravel &&
    !row.autonomous && row.status !== 'active' && row.participants.length <= 4 && row.lines.length);
  if (input.op === 'index') return { ids: sessions.map(row => row.id),
    heads: Object.fromEntries(sessions.map(row => [row.id, head(row)])) };
  if (input.op === 'read') {
    const session = sessions.find(row => row.id === input.id);
    if (!session) throw Error('共同聊天记录已更新');
    return { record: groupRecord(session) };
  }
  if (input.op !== 'append') throw Error('共同聊天同步操作无效');
  const { record } = mergeGroupRecords(undefined, input.record);
  const existing = store.data.sessions.find(row => row.id === record.id);
  if (existing) {
    if (!sessions.includes(existing) || chat.service?.summaryTask?.id === record.id || chat.service?.confirming || chat.service?.unsaved?.has(record.id)) return { added: false };
    const merged = mergeGroupRecords(existing, record);
    if (merged.changed) {
      const original = new Map(existing.lines.map(line => [line.id, line]));
      store.record({ ...existing, ...merged.record, participants: existing.participants,
        lines: merged.record.lines.map(line => original.get(line.id) || line),
        candidates: merged.appended ? [] : existing.candidates });
    }
    return { added: merged.changed };
  }
  if (store.data.sessions.length >= 100) throw Error('电脑共同记录已满');
  const participants = record.participants.map(person => {
    if (!settings.library.view().items.some(row => row.characterId === person.characterId && row.version === person.version))
      throw Error('请先在电脑安装参与角色的对应版本');
    const context = settings.context(person.characterId, person.version);
    try { return { ...person, profileId: context.profile.profileId }; }
    finally { context.dispose(); }
  });
  store.record({ ...record, participants, surface: 'window', autonomous: false, candidates: [], reason: '' });
  return { added: true };
}
module.exports = { exchangeGroups };

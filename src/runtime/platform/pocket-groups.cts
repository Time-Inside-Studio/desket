const { groupRecord } = require('./group-dialogue.cjs');
const { isDeepStrictEqual } = require('node:util');

function exchangeGroups(settings, chat, input) {
  if (!chat) throw Error('请先打开电脑多人聊天服务');
  const { store } = chat;
  store.check();
  const sessions = store.data.sessions.filter(row => row.surface === 'window' && !row.collectionScene && !row.scenarioTravel &&
    !row.autonomous && row.status !== 'active' && row.participants.length <= 4 && row.lines.length);
  if (input.op === 'index') return { ids: sessions.map(row => row.id) };
  if (input.op === 'read') {
    const session = sessions.find(row => row.id === input.id);
    if (!session) throw Error('共同聊天记录已更新');
    return { record: groupRecord(session) };
  }
  if (input.op !== 'append') throw Error('共同聊天同步操作无效');
  const record = groupRecord(input.record);
  const existing = store.data.sessions.find(row => row.id === record.id);
  if (existing) {
    if (!sessions.includes(existing) || !isDeepStrictEqual(groupRecord(existing), record)) throw Error('共同聊天标识冲突');
    return { added: false };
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

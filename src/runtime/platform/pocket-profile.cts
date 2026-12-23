const { join } = require('node:path');
const { isDeepStrictEqual } = require('node:util');
const { createHash } = require('node:crypto');
const { SessionStore } = require('../session-store.cjs');
const Companion = require('../companion-store.cjs');
const { portable, restore, kinds, carePatch } = require('./portable-profile.cjs');

function profileData(repo, target, incoming?, request?) {
  const { characterId, version, kind } = target;
  const live = repo.getLive(characterId);
  if (live && live.version !== version) throw Error('请先在电脑切换到相同角色版本');
  const context = repo.context(characterId, version);
  try {
    const { profile, dataRoot } = context;
    const database = repo.database;
    if (incoming) live?.checkChatWrite();
    if (kind === 'care') {
      const file = join(dataRoot, 'state.json');
      const state = live?.pocketState() ?? context.state.load(file);
      if (state.recoveryNotice) throw Error('请先在电脑检查角色存档');
      const rules = live?.careRules ?? context.state;
      if (request) {
        if (state.careAnchor?.actionId === request.actionId) return;
        const draft = structuredClone(state);
        rules.interact(draft, request.action, Date.now());
        if (!draft.careAnchor || draft.careAnchor.at === state.careAnchor?.at) return;
        incoming = { ...draft.careAnchor, actionId: request.actionId };
      }
      if (!incoming) return portable(kind, state);
      const now = Date.now();
      const next = { ...state, ...carePatch(incoming, now, state.settings), history: undefined };
      rules.advance(next, now, true);
      context.state.save(file, next);
      if (live) {
        const { history: _history, ...saved } = next;
        Object.assign(state, saved);
        live.refreshCare?.();
      }
      return;
    }
    if (kind === 'wardrobe') {
      const current = live?.pocketState().settings ?? repo.resolve(characterId, version).settings;
      if (!incoming) return portable(kind, current);
      const next = context.state.validateSettings({ ...current, ...incoming }, context.state.defaultSettings());
      if (!isDeepStrictEqual(portable(kind, next), incoming)) throw Error('搭配与本机素材或授权不匹配');
      repo.runtimeAppearance(characterId, version, next, incoming);
      return;
    }
    if (kind === 'summaries') {
      const store = new SessionStore(database, { ...profile, name: context.pack.manifest.name });
      const sessions = store.list().sessions;
      if (!incoming) return portable(kind, { rows: sessions.filter(item => item.summary) });
      const summaries = new Map(incoming.rows.map(item => [item.id, item.summary]));
      if (incoming.rows.some(item => !store.sessionRow(item.id))) throw Error('请先同步对应的对话记录');
      store.write(() => {
        for (const session of sessions) {
          const summary = summaries.get(session.id) ?? '';
          if (summary !== session.summary) store.saveMetadata(store.requireSession(session.id).session_key, { ...session, summary });
        }
      });
      return;
    }
    const store = live?.pocketStore() ?? new Companion.Store(join(dataRoot, 'companion.json'), { database, profile });
    if (store.fatal) throw Error(store.error);
    if (!incoming) return portable(kind, { rows: store.data[kind], deletedIds: store.data.deletedIds });
    if (database) {
      database.ensureChatProfile({ ...profile, name: context.pack.manifest.name });
      const collision = kind === 'memories'
        ? database.db.query('SELECT 1 FROM memories WHERE profile_id <> ? AND memory_id IN (SELECT value FROM json_each(?)) LIMIT 1')
        : database.db.query("SELECT 1 FROM important_events WHERE (owner_kind <> 'character' OR owner_id <> ?) AND event_id IN (SELECT value FROM json_each(?)) LIMIT 1");
      if (collision.get(kind === 'memories' ? profile.profileId : characterId, JSON.stringify(incoming.rows.map(item => item.id))))
        throw Error('资料标识与其他角色冲突');
    }
    if (kind === 'memories') live?.cancelMemory?.();
    store.change(data => restore(kind, incoming, data, Companion.hash));
    if (kind === 'memories') live?.refreshMemories?.();
  } finally { context.dispose(); }
}

function snapshot(repo, target) {
  const value = profileData(repo, target);
  const revision = createHash('sha256').update(JSON.stringify([target.characterId, target.version, target.kind, value])).digest('hex');
  return { value, revision, summary: target.kind };
}

function prepare(repo, target, input, revision) {
  const value = portable(target.kind, input);
  const current = snapshot(repo, target);
  const label = { memories: '长期记忆', events: '重要事件', summaries: '会话摘要', care: '养成状态', wardrobe: '衣柜搭配' }[target.kind];
  const change = value.rows ? current.value.rows.length + ' → ' + value.rows.length + ' 条' : JSON.stringify(value).slice(0, 300);
  return { summary: target.characterId + ' · 替换' + label + '：' + change, apply() {
    if (snapshot(repo, target).revision !== revision) throw Error('电脑资料已变化，请重新同步');
    profileData(repo, target, value);
  } };
}
function settle(repo, scope, request) {
  if (scope.kind !== 'care' || !['feed', 'play', 'rest', 'bath', 'schedule'].includes(request.action) ||
      typeof request.actionId !== 'string' || !/^[a-zA-Z0-9_-]{16,64}$/.test(request.actionId)) throw Error('养成动作无效');
  const before = snapshot(repo, scope);
  if (before.value.actionId === request.actionId || request.revision !== before.revision) return before;
  profileData(repo, scope, undefined, request);
  return snapshot(repo, scope);
}

module.exports = { kinds, snapshot, prepare, settle };

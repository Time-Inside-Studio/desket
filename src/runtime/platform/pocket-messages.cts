const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { Journal } = require('../journal.cjs');
const { SessionStore, safeId, MAX_SESSIONS, MEMORY_POLICIES } = require('../session-store.cjs');
const { createSessionRules, isSessionCreateInput } = require('./chat-session-contract.cjs');

const windowSize = 500;
const portable = `json_extract(payload_json, '$.channel') IN ('desktop','pocket')
  AND NOT coalesce(json_extract(payload_json, '$.localMemory'), 0)
  AND role IN ('user','assistant') AND json_extract(payload_json, '$.kind') IS NULL
  AND NOT coalesce(json_extract(payload_json, '$.incomplete'), 0)`;

type PortableMessage = {
  id: string; role: string; text: string; time: number; turnId?: string; sequence?: number; origin?: 'follow-up';
};

function message(row): PortableMessage {
  if (!safeId(row?.id) || !['user', 'assistant'].includes(row.role) || !Number.isSafeInteger(row.time) ||
      row.time < 0 || row.time >= 253402214400000 || typeof row.text !== 'string' || row.text.length > 12000 || !row.text.trim()) throw Error('对话消息格式无效');
  const { id, role, text, time, turnId, sequence } = row;
  if (turnId === undefined && sequence === undefined) return { id, role, text, time };
  if (!safeId(turnId) || !Number.isSafeInteger(sequence) || (role === 'user' ? sequence !== 0 : sequence < 1 || sequence > 4))
    throw Error('对话轮次格式无效');
  const followup = role === 'assistant' && sequence === 1 && row.origin === 'follow-up';
  return { id, role, text, time, turnId, sequence, ...(followup ? { origin: 'follow-up' } : {}) };
}

// Pair-only peers receive one assistant row per user and keep the first reply ID for retries.
function legacyPairs(rows: PortableMessage[]) {
  const result: PortableMessage[] = [];
  let pending: PortableMessage | undefined;
  let current: string | undefined;
  for (const row of rows) {
    if (row.origin === 'follow-up') continue;
    const { id, role, text, time } = row;
    if (role === 'user') {
      pending = { id, role, text, time };
      current = row.turnId;
    } else if (row.turnId === current && pending) {
      result.push(pending, { id, role, text, time });
      pending = undefined;
    } else if (current && row.turnId === current) {
      result[result.length - 1].text += text;
    }
  }
  return result;
}

function index(database, profileId) {
  const rows = database.db.query(`SELECT session_id AS id, session_key, message_count, updated_at,
    (SELECT json_extract(payload_json, '$.id') FROM messages WHERE session_key=s.session_key ORDER BY position DESC LIMIT 1) AS last
    FROM sessions s WHERE profile_id=?`).all(profileId);
  return rows.map(row => ({ id: row.id, revision: createHash('sha256').update(JSON.stringify(row)).digest('hex') }));
}

function read(database, store, input, revision) {
  const { id, known, offset = 0 } = input;
  if (!Array.isArray(known) || known.length > windowSize || !known.every(safeId) ||
      !Number.isInteger(offset) || offset < 0 || offset >= windowSize) throw Error('对话分页无效');
  const target = store.requireSession(id);
  const records = database.db.query(`SELECT payload_json FROM messages WHERE session_key=? AND ${portable}
    ORDER BY position DESC LIMIT ?`).all(target.session_key, windowSize).reverse();
  const messages = records.map(row => message(JSON.parse(row.payload_json)));
  const rows = input.multiReply === true ? messages : legacyPairs(messages);
  // A bounded window can start in the middle of a reply. Start at the next complete turn.
  while (rows[0]?.role === 'assistant' && rows[0].origin !== 'follow-up') rows.shift();
  const ids = rows.map(row => row.id);
  if (new Set(ids).size !== ids.length) throw Error('电脑存在重复消息标识，请检查对话记录');
  const skip = new Set(known);
  const page: ReturnType<typeof message>[] = [];
  let size = 0, next = offset;
  while (next < rows.length) {
    const row = rows[next];
    if (!skip.has(row.id)) {
      size += Buffer.byteLength(JSON.stringify(row));
      if (size > 1024 * 1024) break;
      page.push(row);
    }
    next++;
  }
  const { memoryPolicy, timelineId, timelineOrder } = JSON.parse(target.metadata_json);
  const firstUser = database.db.query(`SELECT (${portable}) AS allowed FROM messages
    WHERE session_key=? AND role='user' ORDER BY position LIMIT 1`).get(target.session_key);
  const title = firstUser?.allowed ? target.title : rows.find(row => row.role === 'user')?.text.slice(0, 24) ?? '';
  const info = rows.length ? { id, title, createdAt: target.created_at, memoryPolicy,
    ...(timelineId && timelineId !== 'default' ? { timelineId } : {}),
    ...(timelineOrder != null ? { timelineOrder } : {}) } : null;
  return { revision, info, ids, rows: page, next: next < rows.length ? next : null };
}

function append(database, store, input) {
  const { id, info, rows } = input;
  const options = { title: info?.title, memoryPolicy: info?.memoryPolicy, timelineId: info?.timelineId, timelineOrder: info?.timelineOrder };
  if (!isSessionCreateInput(options) || info?.id !== id || typeof info.title !== 'string' || info.title.length > 80 || !Number.isSafeInteger(info.createdAt) ||
      !MEMORY_POLICIES.includes(info.memoryPolicy) || !Array.isArray(rows) || !rows.length || rows.length > 20) {
    throw Error('手机会话格式无效');
  }
  const incoming = rows.map(message);
  if (new Set(incoming.map(row => row.id)).size !== rows.length) throw Error('手机对话包含重复消息');
  const turnIds = new Set(incoming.map(row => row.turnId).filter(Boolean));
  const legacy = [];
  for (let index = 0; index < incoming.length; index++) {
    const row = incoming[index];
    if (row.turnId) continue;
    const reply = incoming[++index];
    if (row.role !== 'user' || reply?.role !== 'assistant' || reply.turnId) throw Error('手机对话缺少完整的问答');
    legacy.push([row.id, reply.id]);
  }
  const rules = createSessionRules({ now: Date.now, newId: () => id });
  return store.write(() => {
    let target = store.sessionRow(id);
    if (!target) {
      const count = store.list().sessions.length;
      if (count >= MAX_SESSIONS) throw Error('电脑会话数量已达上限');
      const session = rules.create(count, options);
      store.insertSession({ ...session, createdAt: info.createdAt });
      target = store.requireSession(id);
    }
    const existing = database.db.query(`SELECT payload_json, (${portable}) AS allowed FROM messages WHERE session_key=?
      AND json_extract(payload_json, '$.id') IN (SELECT value FROM json_each(?))`).all(target.session_key, JSON.stringify(incoming.map(row => row.id)));
    const seen = new Set();
    for (const item of existing) {
      const original = message(JSON.parse(item.payload_json));
      const candidate = incoming.find(row => row.id === original.id);
      let comparable = original;
      if (item.allowed && original.turnId && candidate && !candidate.turnId) {
        const parts = database.db.query(`SELECT payload_json FROM messages WHERE session_key=? AND ${portable}
          AND json_extract(payload_json, '$.turnId')=? ORDER BY position`).all(target.session_key, original.turnId);
        comparable = legacyPairs(parts.map(item => message(JSON.parse(item.payload_json)))).find(row => row.id === original.id);
      }
      if (!item.allowed || JSON.stringify(comparable) !== JSON.stringify(candidate)) {
        throw Error('同一条消息在两台设备上内容不同，已保留各自记录');
      }
      seen.add(original.id);
    }
    for (const [user, reply] of legacy) {
      if (seen.has(user) !== seen.has(reply)) throw Error('现有对话与手机记录部分重叠，已保留各自记录');
    }
    const added = incoming.filter(row => !seen.has(row.id));
    if (!added.length) return added;
    if (turnIds.size) {
      const previous = database.db.query(`SELECT json_extract(payload_json, '$.turnId') AS turnId,
        max(json_extract(payload_json, '$.sequence')) AS last FROM messages WHERE session_key=? AND
        json_extract(payload_json, '$.turnId') IN (SELECT value FROM json_each(?)) GROUP BY turnId`)
        .all(target.session_key, JSON.stringify([...turnIds]));
      const latest = new Map<string, number>(previous.map(row => [row.turnId, row.last]));
      for (const row of added) {
        if (!row.turnId) continue;
        const prior = latest.get(row.turnId);
        const expected = prior === undefined ? (row.origin === 'follow-up' ? 1 : 0) : prior + 1;
        if (row.sequence !== expected || row.origin === 'follow-up' && prior !== undefined) throw Error('手机对话顺序无效');
        latest.set(row.turnId, row.sequence);
      }
    }
    const session = store.list().sessions.find(value => value.id === id);
    store.insertMessages(target.session_key, added.map(row => ({ ...row, channel: 'pocket' })),
      added.map(row => row.role === 'user' ? row.text.slice(0, 2000) : row.text));
    store.saveMetadata(target.session_key, rules.append(session, added));
    return added;
  });
}

async function syncMessages(settings, input, reserve?: () => object) {
  const { scope, id, op } = input;
  if (scope?.kind !== 'messages' || typeof scope.characterId !== 'string' || typeof scope.version !== 'string' ||
      !settings.library.view().items.some(item => item.characterId === scope.characterId && item.version === scope.version)) {
    throw Error('请在电脑上安装与手机相同版本的角色包');
  }
  if (op === 'care') return { handled: !!settings.getLive(scope.characterId, scope.version)?.handlesCare?.() };
  const { database } = settings;
  const context = settings.context(scope.characterId, scope.version);
  try {
    const profile = { ...context.profile, name: context.pack.manifest.name };
    const store = new SessionStore(database, profile);
    const sessions = () => index(database, profile.profileId);
    if (op === 'index') return { sessions: sessions() };
    if (!safeId(id)) throw Error('会话标识无效');
    const revision = () => sessions().find(row => row.id === id)?.revision ?? '';
    if (input.revision !== revision()) throw Error('电脑对话刚刚更新，请稍后同步');
    if (op === 'read') return read(database, store, input, input.revision);
    if (op === 'reserve' && reserve) {
      settings.getLive(scope.characterId)?.checkChatWrite();
      return reserve();
    }
    if (op !== 'append') throw Error('无效的对话操作');
    const live = settings.getLive(scope.characterId);
    live?.checkChatWrite();
    const appended = append(database, store, input);
    const added = appended.length;
    const saved = revision();
    if (added) live?.refreshChat(id, appended);
    const journal = live?.chatJournal ?? new Journal(join(context.dataRoot, 'journal'));
    await journal.append(input.rows.map(row => ({ ...message(row), kind: 'chat', context: { channel: 'pocket' } })));
    return { revision: saved, added };
  } finally { context.dispose(); }
}

module.exports = { syncMessages, message, legacyPairs };

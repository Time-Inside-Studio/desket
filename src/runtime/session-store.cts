// @ts-nocheck — Existing JavaScript contracts need explicit types.
const { randomUUID } = require('node:crypto');

const MAX_SESSIONS = 200;
const MEMORY_POLICIES = ['timeline', 'isolated', 'global'];
const safeId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
const cleanTitle = value => String(value ?? '').replace(/[\r\n\0]/g, ' ').trim().slice(0, 80);

function view(row) {
  return {
    automaticTitle: null,
    ...JSON.parse(row.metadata_json),
    id: row.session_id,
    title: row.title,
    summary: row.summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: row.message_count,
  };
}

function metadata({ automaticTitle, timelineId, timelineOrder, memoryPolicy, pinned, archived }) {
  return JSON.stringify({ automaticTitle, timelineId, timelineOrder, memoryPolicy, pinned, archived });
}

class SessionStore {
  constructor(database, profile, initial) {
    this.db = database.db;
    this.profileId = profile.profileId;
    if (!initial && this.activeRow()) return;
    this.write(() => {
      if (this.activeRow()) {
        if (initial) throw Error('聊天档案已初始化。');
        return;
      }
      database.ensureChatProfile(profile);
      if (initial) {
        for (const { session, rows, contextTexts } of [...initial.sessions].reverse()) {
          this.insertMessages(this.insertSession(session, rows.length), rows, contextTexts);
        }
        this.setActive(this.requireSession(initial.activeSessionId).session_key);
        return;
      }
      const now = Date.now();
      this.setActive(this.insertSession({
        id: 'default', title: '默认会话', automaticTitle: 'default', timelineId: 'default',
        timelineOrder: null, memoryPolicy: 'timeline', pinned: false, archived: false,
        summary: '', createdAt: now, updatedAt: now,
      }));
    });
  }

  write(action) {
    return this.db.transaction(action).immediate();
  }

  activeRow() {
    return this.db.query(`
      SELECT s.* FROM active_chat_sessions a JOIN sessions s ON s.session_key = a.session_key
      WHERE a.profile_id = ?
    `).get(this.profileId);
  }

  active() {
    return view(this.activeRow());
  }

  sessionRow(id) {
    if (!safeId(id)) return null;
    return this.db.query('SELECT * FROM sessions WHERE profile_id = ? AND session_id = ?').get(this.profileId, id);
  }

  requireSession(id) {
    const row = this.sessionRow(id);
    if (!row) throw Error('会话不存在');
    return row;
  }

  list() {
    const rows = this.db.query(`
      SELECT s.*, s.session_key = a.session_key AS is_active FROM sessions s
      JOIN active_chat_sessions a ON a.profile_id = s.profile_id
      WHERE s.profile_id = ? ORDER BY s.session_key DESC
    `).all(this.profileId);
    return { activeSessionId: rows.find(row => row.is_active)?.session_id, sessions: rows.map(view) };
  }

  insertSession(session, messageCount = 0) {
    return this.db.query(`
      INSERT INTO sessions(profile_id, session_id, title, summary, created_at, updated_at, metadata_json, message_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING session_key
    `).get(this.profileId, session.id, session.title, session.summary, session.createdAt, session.updatedAt,
      metadata(session), messageCount).session_key;
  }

  setActive(key) {
    this.db.query(`
      INSERT INTO active_chat_sessions(profile_id, session_key) VALUES (?, ?)
      ON CONFLICT(profile_id) DO UPDATE SET session_key = excluded.session_key
    `).run(this.profileId, key);
  }

  saveMetadata(key, session) {
    this.db.query(`
      UPDATE sessions SET title = ?, summary = ?, updated_at = ?, metadata_json = ?, message_count = ?
      WHERE session_key = ?
    `).run(session.title, session.summary, session.updatedAt, metadata(session), session.messageCount, key);
  }

  create({ title, timelineId = 'default', timelineOrder = null, memoryPolicy = 'timeline' } = {}) {
    return this.write(() => {
      const { count } = this.db.query('SELECT COUNT(*) AS count FROM sessions WHERE profile_id = ?').get(this.profileId);
      if (count >= MAX_SESSIONS) throw Error('会话数量已达上限');
      const now = Date.now();
      const customTitle = cleanTitle(title);
      const session = {
        id: randomUUID(),
        title: customTitle || '会话 ' + (count + 1),
        automaticTitle: customTitle ? null : count + 1,
        timelineId: typeof timelineId === 'string' && timelineId.trim() ? timelineId.trim().slice(0, 64) : 'default',
        timelineOrder: Number.isFinite(timelineOrder) ? Math.floor(timelineOrder) : null,
        memoryPolicy: MEMORY_POLICIES.includes(memoryPolicy) ? memoryPolicy : 'timeline',
        pinned: false, archived: false, createdAt: now, updatedAt: now, messageCount: 0, summary: '',
      };
      this.setActive(this.insertSession(session));
      return session;
    });
  }

  switchTo(id) {
    return this.write(() => {
      const target = this.requireSession(id);
      this.setActive(target.session_key);
      return view(target);
    });
  }

  update(id, patch = {}) {
    return this.write(() => {
      const target = this.requireSession(id);
      const session = view(target);
      const title = patch.title === undefined ? '' : cleanTitle(patch.title);
      if (title) {
        session.title = title;
        session.automaticTitle = null;
      }
      if (typeof patch.timelineId === 'string' && patch.timelineId.trim()) session.timelineId = patch.timelineId.trim().slice(0, 64);
      if (patch.timelineOrder !== undefined) session.timelineOrder = Number.isFinite(patch.timelineOrder) ? Math.floor(patch.timelineOrder) : null;
      if (MEMORY_POLICIES.includes(patch.memoryPolicy)) session.memoryPolicy = patch.memoryPolicy;
      if (typeof patch.pinned === 'boolean') session.pinned = patch.pinned;
      if (typeof patch.archived === 'boolean') session.archived = patch.archived;
      if (typeof patch.summary === 'string') session.summary = patch.summary.slice(0, 2000);
      session.updatedAt = Date.now();
      this.saveMetadata(target.session_key, session);
      return session;
    });
  }

  remove(id) {
    return this.write(() => {
      const target = this.requireSession(id);
      const replacement = this.db.query(`
        SELECT session_key FROM sessions WHERE profile_id = ? AND session_key <> ? ORDER BY session_key DESC LIMIT 1
      `).get(this.profileId, target.session_key);
      if (!replacement) throw Error('至少保留一个会话');
      if (this.activeRow().session_key === target.session_key) this.setActive(replacement.session_key);
      this.db.query('DELETE FROM sessions WHERE session_key = ?').run(target.session_key);
      return this.list();
    });
  }

  readMessages(id = this.active().id, { limit = 200 } = {}) {
    const target = this.sessionRow(id);
    if (!target) return [];
    const rows = this.db.query(`
      SELECT payload_json FROM messages WHERE session_key = ? ORDER BY position DESC LIMIT ?
    `).all(target.session_key, limit > 0 ? Math.floor(limit) : -1);
    return rows.reverse().map(row => JSON.parse(row.payload_json));
  }

  insertMessages(key, rows, contextTexts) {
    const insert = this.db.query('INSERT INTO messages(session_key, role, payload_json, context_text) VALUES (?, ?, ?, ?)');
    for (const [index, row] of rows.entries()) {
      if (typeof row?.id !== 'string' || typeof row.role !== 'string' || typeof row.text !== 'string' || !Number.isFinite(row.time)) {
        throw Error('聊天消息格式无效。');
      }
      const usable = (row.role === 'user' || row.role === 'assistant') && !row.incomplete;
      insert.run(key, row.role, JSON.stringify(row), contextTexts ? contextTexts[index] : usable ? row.text : null);
    }
  }

  append(id, rows, { contextTexts } = {}) {
    if (!Array.isArray(rows) || !rows.length) return;
    this.write(() => {
      const target = this.requireSession(id);
      const session = view(target);
      this.insertMessages(target.session_key, rows, contextTexts);
      const firstUser = rows.find(row => row.role === 'user' && row.text.trim());
      if (session.messageCount === 0 && session.automaticTitle !== null && firstUser) {
        session.title = cleanTitle(firstUser.text.slice(0, 24)) || session.title;
        session.automaticTitle = null;
      }
      session.messageCount += rows.length;
      session.updatedAt = Date.now();
      this.saveMetadata(target.session_key, session);
    });
  }

  resetContext(id = this.active().id) {
    this.write(() => {
      const target = this.requireSession(id);
      this.db.query(`
        UPDATE sessions SET context_after = (SELECT IFNULL(MAX(position), 0) FROM messages WHERE session_key = ?)
        WHERE session_key = ?
      `).run(target.session_key, target.session_key);
    });
  }

  clearAllMessages() {
    this.write(() => {
      this.db.query('DELETE FROM messages WHERE session_key IN (SELECT session_key FROM sessions WHERE profile_id = ?)')
        .run(this.profileId);
      this.db.query(`
        UPDATE sessions SET message_count = 0, summary = '', context_after = 0, updated_at = ? WHERE profile_id = ?
      `).run(Date.now(), this.profileId);
    });
  }

  historyForContext(id = this.active().id, maxTurns = 12) {
    const target = this.requireSession(id);
    return this.db.query(`
      SELECT role, context_text AS content FROM messages
      WHERE session_key = ? AND position > ? AND context_text IS NOT NULL
      ORDER BY position DESC LIMIT ?
    `).all(target.session_key, target.context_after, maxTurns).reverse();
  }
}

module.exports = { SessionStore, MAX_SESSIONS, MEMORY_POLICIES, safeId };

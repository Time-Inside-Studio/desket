// @ts-nocheck — Existing JavaScript contracts need explicit types.
const { randomUUID } = require('node:crypto');
const { ChatRepository } = require('./platform/chat-repository.cjs');
const { isSessionId: safeId } = require('./platform/chat-session-contract.cjs');

const MAX_SESSIONS = 200;
const MEMORY_POLICIES = ['timeline', 'isolated', 'global'];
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

class SessionStore {
  constructor(database, profile, initial) {
    this.repository = new ChatRepository(database, profile.profileId);
    if (!initial && this.activeRow()) return;
    this.write(() => {
      if (this.activeRow()) {
        if (initial) throw Error('聊天档案已初始化。');
        return;
      }
      this.repository.ensureProfile(profile);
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
    return this.repository.write(action);
  }

  activeRow() {
    return this.repository.active();
  }

  active() {
    return view(this.activeRow());
  }

  sessionRow(id) {
    if (!safeId(id)) return null;
    return this.repository.find(id);
  }

  requireSession(id) {
    const row = this.sessionRow(id);
    if (!row) throw Error('会话不存在');
    return row;
  }

  list() {
    const rows = this.repository.list();
    return { activeSessionId: rows.find(row => row.is_active)?.session_id, sessions: rows.map(view) };
  }

  insertSession(session, messageCount = 0) {
    return this.repository.insert(session, messageCount);
  }

  setActive(key) {
    this.repository.setActive(key);
  }

  saveMetadata(key, session) {
    this.repository.save(key, session);
  }

  create({ title, timelineId = 'default', timelineOrder = null, memoryPolicy = 'timeline' } = {}) {
    return this.write(() => {
      const count = this.repository.count();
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
      const replacement = this.repository.replacement(target.session_key);
      if (!replacement) throw Error('至少保留一个会话');
      if (this.activeRow().session_key === target.session_key) this.setActive(replacement.session_key);
      this.repository.remove(target.session_key);
      return this.list();
    });
  }

  readMessages(id = this.active().id, { limit = 200 } = {}) {
    const target = this.sessionRow(id);
    if (!target) return [];
    const rows = this.repository.readMessages(target.session_key, limit > 0 ? Math.floor(limit) : -1);
    return rows.reverse().map(row => JSON.parse(row.payload_json));
  }

  insertMessages(key, rows, contextTexts) {
    const entries = [];
    for (const [index, row] of rows.entries()) {
      if (typeof row?.id !== 'string' || typeof row.role !== 'string' || typeof row.text !== 'string' || !Number.isFinite(row.time)) {
        throw Error('聊天消息格式无效。');
      }
      const usable = (row.role === 'user' || row.role === 'assistant') && !row.incomplete;
      entries.push({ role: row.role, payload: JSON.stringify(row), context: contextTexts ? contextTexts[index] : usable ? row.text : null });
    }
    this.repository.insertMessages(key, entries);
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
      this.repository.resetContext(target.session_key);
    });
  }

  clearAllMessages() {
    this.write(() => {
      this.repository.clearAllMessages(Date.now());
    });
  }

  historyForContext(id = this.active().id, maxTurns = 12) {
    const target = this.requireSession(id);
    return this.repository.history(target.session_key, target.context_after, maxTurns).reverse();
  }
}

module.exports = { SessionStore, MAX_SESSIONS, MEMORY_POLICIES, safeId };

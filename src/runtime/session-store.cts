// @ts-nocheck — Existing JavaScript contracts need explicit types.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FORMAT = 'desket-sessions';
const VERSION = 1;
const DIR_NAME = 'sessions';
const INDEX_FILE = 'index.json';
const MAX_SESSIONS = 200;
const MEMORY_POLICIES = ['timeline', 'isolated', 'global'];

function safeId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
}

function cleanTitle(value, fallback) {
  const s = String(value ?? '').replace(/[\r\n\0]/g, ' ').trim().slice(0, 80);
  return s || fallback;
}

function automaticTitle(session) {
  if (session.automaticTitle !== undefined) return session.automaticTitle;
  if (session.id === 'default' && session.title === '默认会话') return 'default';
  const numbered = /^会话 ([1-9][0-9]*)$/.exec(session.title);
  return numbered ? Number(numbered[1]) : null;
}

function atomicWriteJson(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.tmp-${crypto.randomUUID()}`;
  const bytes = Buffer.from(JSON.stringify(data, null, 2) + '\n', 'utf8');
  let fd;
  try {
    fd = fs.openSync(temp, 'wx');
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    fs.renameSync(temp, file);
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
    if (fs.existsSync(temp)) {
      try { fs.unlinkSync(temp); } catch {}
    }
  }
}

class SessionStore {
  constructor(dataRoot, initialHistory = []) {
    this.root = path.join(dataRoot, DIR_NAME);
    this.indexFile = path.join(this.root, INDEX_FILE);
    this.index = this._loadOrInit(initialHistory);
  }

  _sessionFile(id) {
    if (!safeId(id)) throw Error('会话标识无效');
    return path.join(this.root, `${id}.jsonl`);
  }

  _loadOrInit(initialHistory) {
    try {
      if (fs.existsSync(this.indexFile)) {
        const parsed = JSON.parse(fs.readFileSync(this.indexFile, 'utf8'));
        if (parsed?.format === FORMAT && parsed.version === VERSION && Array.isArray(parsed.sessions) && parsed.sessions.length) {
          if (!parsed.sessions.some((s) => s.id === parsed.activeSessionId)) {
            parsed.activeSessionId = parsed.sessions[0].id;
          }
          return parsed;
        }
      }
    } catch {
      // Fall through to clean initialization if corrupted.
    }
    const now = Date.now();
    const defaultId = 'default';
    const migrated = Array.isArray(initialHistory)
      ? initialHistory
          .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
          .map((m, i) => ({
            id: `migrated-${i}`,
            role: m.role,
            text: m.content,
            time: now - (initialHistory.length - i) * 1000,
          }))
      : [];
    const index = {
      format: FORMAT,
      version: VERSION,
      activeSessionId: defaultId,
      sessions: [
        {
          id: defaultId,
          title: '默认会话',
          automaticTitle: 'default',
          timelineId: 'default',
          timelineOrder: null,
          memoryPolicy: 'timeline',
          pinned: false,
          archived: false,
          createdAt: now,
          updatedAt: now,
          messageCount: migrated.length,
          summary: '',
        },
      ],
    };
    this._saveIndex(index);
    if (migrated.length) {
      this._writeMessages(defaultId, migrated);
    }
    return index;
  }

  _saveIndex(index = this.index) {
    this.index = index;
    atomicWriteJson(this.indexFile, index);
  }

  _writeMessages(id, rows) {
    const file = this._sessionFile(id);
    fs.mkdirSync(this.root, { recursive: true });
    const lines = rows.map((row) => JSON.stringify(row)).join('\n') + (rows.length ? '\n' : '');
    const temp = `${file}.tmp-${crypto.randomUUID()}`;
    fs.writeFileSync(temp, lines, 'utf8');
    fs.renameSync(temp, file);
  }

  list() {
    return {
      activeSessionId: this.index.activeSessionId,
      sessions: this.index.sessions.map((s) => ({ ...s, automaticTitle: automaticTitle(s) })),
    };
  }

  active() {
    return this.index.sessions.find((s) => s.id === this.index.activeSessionId) || this.index.sessions[0];
  }

  get(id) {
    return this.index.sessions.find((s) => s.id === id) || null;
  }

  create({ title, timelineId = 'default', timelineOrder = null, memoryPolicy = 'timeline' } = {}) {
    if (this.index.sessions.length >= MAX_SESSIONS) throw Error('会话数量已达上限');
    const policy = MEMORY_POLICIES.includes(memoryPolicy) ? memoryPolicy : 'timeline';
    const order = Number.isFinite(timelineOrder) ? Math.floor(timelineOrder) : null;
    const now = Date.now();
    const number = this.index.sessions.length + 1;
    const customTitle = cleanTitle(title, '');
    const meta = {
      id: crypto.randomUUID(),
      title: customTitle || `会话 ${number}`,
      automaticTitle: customTitle ? null : number,
      timelineId: typeof timelineId === 'string' && timelineId.trim() ? timelineId.trim().slice(0, 64) : 'default',
      timelineOrder: order,
      memoryPolicy: policy,
      pinned: false,
      archived: false,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      summary: '',
    };
    this.index.sessions.unshift(meta);
    this.index.activeSessionId = meta.id;
    this._saveIndex();
    return { ...meta };
  }

  switchTo(id) {
    const target = this.get(id);
    if (!target) throw Error('会话不存在');
    this.index.activeSessionId = target.id;
    this._saveIndex();
    return { ...target };
  }

  update(id, patch = {}) {
    const target = this.get(id);
    if (!target) throw Error('会话不存在');
    if (patch.title !== undefined) {
      const title = cleanTitle(patch.title, '');
      if (title) {
        target.title = title;
        target.automaticTitle = null;
      }
    }
    if (patch.timelineId !== undefined && typeof patch.timelineId === 'string' && patch.timelineId.trim()) {
      target.timelineId = patch.timelineId.trim().slice(0, 64);
    }
    if (patch.timelineOrder !== undefined) {
      target.timelineOrder = Number.isFinite(patch.timelineOrder) ? Math.floor(patch.timelineOrder) : null;
    }
    if (patch.memoryPolicy !== undefined && MEMORY_POLICIES.includes(patch.memoryPolicy)) {
      target.memoryPolicy = patch.memoryPolicy;
    }
    if (typeof patch.pinned === 'boolean') target.pinned = patch.pinned;
    if (typeof patch.archived === 'boolean') target.archived = patch.archived;
    if (typeof patch.summary === 'string') target.summary = patch.summary.slice(0, 2000);
    target.updatedAt = Date.now();
    this._saveIndex();
    return { ...target };
  }

  remove(id) {
    if (this.index.sessions.length <= 1) throw Error('至少保留一个会话');
    const idx = this.index.sessions.findIndex((s) => s.id === id);
    if (idx === -1) throw Error('会话不存在');
    this.index.sessions.splice(idx, 1);
    if (this.index.activeSessionId === id) {
      this.index.activeSessionId = this.index.sessions[0].id;
    }
    this._saveIndex();
    try {
      const file = this._sessionFile(id);
      if (fs.existsSync(file)) fs.unlinkSync(file);
    } catch {}
    return this.list();
  }

  readMessages(id = this.index.activeSessionId, { limit = 200 } = {}) {
    const file = this._sessionFile(id);
    if (!fs.existsSync(file)) return [];
    const raw = fs.readFileSync(file, 'utf8');
    const rows = [];
    for (const line of raw.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        rows.push(JSON.parse(trimmed));
      } catch {}
    }
    return limit > 0 && rows.length > limit ? rows.slice(-limit) : rows;
  }

  append(id, rows) {
    const target = this.get(id);
    if (!target || !Array.isArray(rows) || !rows.length) return;
    const file = this._sessionFile(id);
    fs.mkdirSync(this.root, { recursive: true });
    const payload = rows.map((row) => JSON.stringify(row)).join('\n') + '\n';
    fs.appendFileSync(file, payload, 'utf8');
    target.messageCount += rows.length;
    target.updatedAt = Date.now();
    if (automaticTitle(target) !== null) {
      const firstUser = rows.find((r) => r.role === 'user' && typeof r.text === 'string' && r.text.trim());
      if (firstUser && target.messageCount <= rows.length) {
        target.title = cleanTitle(firstUser.text.slice(0, 24), target.title);
        target.automaticTitle = null;
      }
    }
    this._saveIndex();
  }

  clearMessages(id = this.index.activeSessionId) {
    const target = this.get(id);
    if (!target) return;
    this._writeMessages(id, []);
    target.messageCount = 0;
    target.summary = '';
    target.updatedAt = Date.now();
    this._saveIndex();
  }

  historyForContext(id = this.index.activeSessionId, maxTurns = 12) {
    const rows = this.readMessages(id, { limit: maxTurns * 2 });
    return rows
      .filter((r) => (r.role === 'user' || r.role === 'assistant') && !r.incomplete && typeof r.text === 'string')
      .slice(-maxTurns)
      .map((r) => ({ role: r.role, content: r.text }));
  }
}

module.exports = { SessionStore, FORMAT, VERSION, MEMORY_POLICIES };

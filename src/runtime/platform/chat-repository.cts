import type { SessionRecord } from '../../shared/core/chat-session';
import type { SessionRepository, SessionRow } from '../../shared/core/session-store';

type SqlValue = string | number | null;
type SqlStatement<Row> = {
  get(...values: SqlValue[]): Row | null;
  all(...values: SqlValue[]): Row[];
  run(...values: SqlValue[]): unknown;
};

type ChatDatabase = {
  db: { query<Row>(sql: string): SqlStatement<Row> };
  immediateTransaction<T>(action: () => T): T;
  ensureChatProfile(profile: { profileId: string; characterId: string; name: string }): void;
  onDataChanged?: (kind: string) => void;
};

function metadata({ automaticTitle, timelineId, timelineOrder, memoryPolicy, pinned, archived, storyKey }: SessionRecord) {
  return JSON.stringify({ automaticTitle, timelineId, timelineOrder, memoryPolicy, pinned, archived, storyKey });
}

class ChatRepository implements SessionRepository {
  private database: ChatDatabase;
  private profileId: string;

  constructor(database: ChatDatabase, profileId: string) {
    this.database = database;
    this.profileId = profileId;
  }

  private query<Row = unknown>(sql: string) {
    return this.database.db.query<Row>(sql);
  }

  write<T>(action: () => T): T {
    return this.database.immediateTransaction(action);
  }

  ensureProfile(profile: { profileId: string; characterId: string; name: string }) {
    this.database.ensureChatProfile(profile);
  }

  latestMessage() {
    const row = this.query<{ sessionId: string; text: string; time: number }>(
      `SELECT s.session_id AS sessionId, json_extract(m.payload_json, '$.text') AS text, json_extract(m.payload_json, '$.time') AS time
       FROM active_chat_sessions a JOIN sessions s ON s.session_key = a.session_key JOIN messages m ON m.session_key = a.session_key
       WHERE a.profile_id = ? ORDER BY m.position DESC LIMIT 1`,
    ).get(this.profileId);
    return row?.text ? { sessionId: row.sessionId, preview: row.text.slice(0, 120), time: row.time } : null;
  }

  active() {
    return this.query<SessionRow>(`
      SELECT s.* FROM active_chat_sessions a JOIN sessions s ON s.session_key = a.session_key
      WHERE a.profile_id = ?
    `).get(this.profileId);
  }

  find(id: string) {
    return this.query<SessionRow>('SELECT * FROM sessions WHERE profile_id = ? AND session_id = ?').get(this.profileId, id);
  }

  list() {
    return this.query<SessionRow & { is_active: number }>(`
      SELECT s.*, s.session_key = a.session_key AS is_active FROM sessions s
      JOIN active_chat_sessions a ON a.profile_id = s.profile_id
      WHERE s.profile_id = ? ORDER BY s.session_key DESC
    `).all(this.profileId);
  }

  count() {
    const row = this.query<{ count: number }>('SELECT COUNT(*) AS count FROM sessions WHERE profile_id = ?').get(this.profileId);
    if (!row) throw Error('Failed to count chat sessions');
    return row.count;
  }

  insert(session: SessionRecord, messageCount: number) {
    const row = this.query<{ session_key: number }>(`
      INSERT INTO sessions(profile_id, session_id, title, summary, created_at, updated_at, metadata_json, message_count)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) RETURNING session_key
    `).get(this.profileId, session.id, session.title, session.summary, session.createdAt, session.updatedAt,
      metadata(session), messageCount);
    if (!row) throw Error('Failed to create chat session');
    return row.session_key;
  }

  setActive(key: number) {
    this.query(`
      INSERT INTO active_chat_sessions(profile_id, session_key) VALUES (?, ?)
      ON CONFLICT(profile_id) DO UPDATE SET session_key = excluded.session_key
    `).run(this.profileId, key);
  }

  save(key: number, session: SessionRecord) {
    const previous = this.query<{ summary: string }>('SELECT summary FROM sessions WHERE session_key = ?').get(key);
    this.query(`
      UPDATE sessions SET title = ?, summary = ?, updated_at = ?, metadata_json = ?, message_count = ?
      WHERE session_key = ?
    `).run(session.title, session.summary, session.updatedAt, metadata(session), session.messageCount, key);
    if (previous && previous.summary !== session.summary) this.database.onDataChanged?.('summaries');
  }

  replacement(key: number) {
    return this.query<{ session_key: number }>(`
      SELECT session_key FROM sessions WHERE profile_id = ? AND session_key <> ? ORDER BY session_key DESC LIMIT 1
    `).get(this.profileId, key);
  }

  remove(key: number) {
    this.query('DELETE FROM sessions WHERE session_key = ?').run(key);
  }

  clearDirectory() {
    this.query('DELETE FROM active_chat_sessions WHERE profile_id = ?').run(this.profileId);
    this.query('DELETE FROM sessions WHERE profile_id = ?').run(this.profileId);
  }

  exportBatch(key: number, after: number) {
    return this.query<{ position: number; payload_json: string }>(
      'SELECT position, payload_json FROM messages WHERE session_key = ? AND position > ? ORDER BY position LIMIT 128',
    ).all(key, after);
  }

  readMessages(key: number, limit: number, contextAfter?: number) {
    if (contextAfter !== undefined) {
      return this.query<{ payload_json: string }>(`
        SELECT json_set(payload_json, '$.text', context_text) AS payload_json FROM messages
        WHERE session_key = ? AND position > ? AND context_text IS NOT NULL
        ORDER BY position DESC LIMIT ?
      `).all(key, contextAfter, limit);
    }
    return this.query<{ payload_json: string }>(`
      SELECT payload_json FROM messages WHERE session_key = ? ORDER BY position DESC LIMIT ?
    `).all(key, limit);
  }

  readMessagesByIds(key: number, ids: string[]) {
    const unique = [...new Set(ids)];
    if (!unique.length) return [];
    const placeholders = unique.map(() => '?').join(',');
    return this.query<{ id: string; role: string; position: number; payload_json: string; context_text: string | null }>(
      `SELECT json_extract(payload_json, '$.id') AS id, role, position, payload_json, context_text
       FROM messages
       WHERE session_key = ? AND json_extract(payload_json, '$.id') IN (${placeholders})`,
    ).all(key, ...unique);
  }

  insertMessages(key: number, entries: { role: string; payload: string; context: string | null }[]) {
    const insert = this.query('INSERT INTO messages(session_key, role, payload_json, context_text) VALUES (?, ?, ?, ?)');
    for (const entry of entries) insert.run(key, entry.role, entry.payload, entry.context);
  }

  resetContext(key: number) {
    this.query(`
      UPDATE sessions SET context_after = (SELECT IFNULL(MAX(position), 0) FROM messages WHERE session_key = ?)
      WHERE session_key = ?
    `).run(key, key);
  }

  clearAllMessages(now: number) {
    this.query('DELETE FROM messages WHERE session_key IN (SELECT session_key FROM sessions WHERE profile_id = ?)')
      .run(this.profileId);
    this.query(`
      UPDATE sessions SET message_count = 0, summary = '', context_after = 0, updated_at = ? WHERE profile_id = ?
    `).run(now, this.profileId);
  }

  history(key: number, after: number, limit: number, storyKey?: string) {
    if (storyKey) {
      return this.query<{ role: string; content: string }>(`
        SELECT role, json_extract(payload_json, '$.text') AS content FROM messages
        WHERE session_key = ? AND position > ? AND context_text IS NULL AND json_extract(payload_json, '$.storyKey') = ?
        ORDER BY position DESC LIMIT ?
      `).all(key, after, storyKey, limit);
    }
    // Read enough rows for four replies per turn, then fold only adjacent parts of the same reply.
    const rows = this.query<{ role: string; content: string; turnId: string | null }>(`
      SELECT role, context_text AS content, json_extract(payload_json, '$.turnId') AS turnId FROM messages
      WHERE session_key = ? AND position > ? AND context_text IS NOT NULL
      ORDER BY position DESC LIMIT ?
    `).all(key, after, limit * 4);
    const result: { role: string; content: string }[] = [];
    let previous: string | null = null;
    for (const { role, content, turnId } of rows) {
      if (role === 'assistant' && turnId && previous === turnId) {
        const reply = result[result.length - 1];
        reply.content = content + '\n' + reply.content;
      } else {
        if (result.length === limit) break;
        result.push({ role, content });
      }
      previous = role === 'assistant' ? turnId : null;
    }
    return result;
  }
}

module.exports = { ChatRepository };

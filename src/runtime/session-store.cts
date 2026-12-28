const { randomUUID } = require('node:crypto');
const { ChatRepository } = require('./platform/chat-repository.cjs');
const { SessionStore: CoreSessionStore, view: viewSession, isSessionId: safeId, MAX_SESSIONS, MEMORY_POLICIES } = require('./core-session-store.cjs');
const defaultHost = { now: () => Date.now(), newId: randomUUID };

class SessionStore extends CoreSessionStore {
  constructor(database, profile, initial, host = defaultHost) {
    const repository = new ChatRepository(database, profile.profileId);
    super(repository, profile, initial, host);
    this.replaceChats = (entries, activeId) => this.write(() => {
      repository.clearDirectory();
      for (const {info, messages} of entries) {
        const key = this.insertSession(info, messages.length);
        this.insertMessages(key, messages, messages.map(row => row.localMemory || row.incomplete || row.kind === 'event' ? null : row.text));
      }
      this.setActive(this.requireSession(activeId).session_key);
    });
    this.exportBatch = (id, after) => repository.exportBatch(this.requireSession(id).session_key, after);
    this.sessionInfo = (id) => {
      const row = this.sessionRow(id);
      return row ? viewSession(row) : null;
    };
    this.readMessagesByIds = (id, ids) => {
      const target = this.sessionRow(id);
      if (!target || !ids.length) return [];
      const uniqueIds = [...new Set(ids)];
      return repository.readMessagesByIds(target.session_key, uniqueIds).map((row) => {
        let message = null;
        try {
          message = JSON.parse(row.payload_json);
        } catch {
          message = null;
        }
        return { id: row.id, role: row.role, position: row.position, message, contextText: row.context_text };
      });
    };
  }
}

module.exports = { SessionStore, MAX_SESSIONS, MEMORY_POLICIES, safeId };

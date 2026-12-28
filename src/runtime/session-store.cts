const { randomUUID } = require('node:crypto');
const { ChatRepository } = require('./platform/chat-repository.cjs');
const { SessionStore: CoreSessionStore, isSessionId: safeId, MAX_SESSIONS, MEMORY_POLICIES } = require('./core-session-store.cjs');
const defaultHost = { now: () => Date.now(), newId: randomUUID };

class SessionStore extends CoreSessionStore {
  constructor(database, profile, initial, host = defaultHost) {
    const repository = new ChatRepository(database, profile.profileId);
    super(repository, profile, initial, host);
    this.exportBatch = (id, after) => repository.exportBatch(this.requireSession(id).session_key, after);
  }
}

module.exports = { SessionStore, MAX_SESSIONS, MEMORY_POLICIES, safeId };

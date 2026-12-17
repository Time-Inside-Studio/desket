const { randomUUID } = require('node:crypto');
const { ChatRepository } = require('./platform/chat-repository.cjs');
const { SessionStore: CoreSessionStore, isSessionId: safeId, MAX_SESSIONS, MEMORY_POLICIES } = require('./core-session-store.cjs');
const defaultHost = { now: () => Date.now(), newId: randomUUID };

class SessionStore extends CoreSessionStore {
  constructor(database, profile, initial, host = defaultHost) {
    super(new ChatRepository(database, profile.profileId), profile, initial, host);
  }
}

module.exports = { SessionStore, MAX_SESSIONS, MEMORY_POLICIES, safeId };

// Generated SQLite migration from schema v1 to v2.
module.exports = `
ALTER TABLE messages RENAME TO messages_v1;
ALTER TABLE sessions RENAME TO sessions_v1;

CREATE TABLE sessions (
  session_key INTEGER PRIMARY KEY,
  profile_id TEXT NOT NULL REFERENCES role_profiles(profile_id),
  session_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  metadata_json TEXT NOT NULL,
  message_count INTEGER NOT NULL DEFAULT 0 CHECK(message_count >= 0),
  context_after INTEGER NOT NULL DEFAULT 0,
  UNIQUE(profile_id, session_id),
  UNIQUE(profile_id, session_key)
);

CREATE TABLE messages (
  position INTEGER PRIMARY KEY,
  session_key INTEGER NOT NULL REFERENCES sessions(session_key) ON DELETE CASCADE,
  role TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  context_text TEXT
);

CREATE TABLE active_chat_sessions (
  profile_id TEXT PRIMARY KEY,
  session_key INTEGER NOT NULL,
  FOREIGN KEY(profile_id, session_key) REFERENCES sessions(profile_id, session_key)
);

INSERT INTO sessions(profile_id, session_id, title, summary, created_at, updated_at, metadata_json)
SELECT profile_id, session_id, title, summary, created_at, updated_at,
  '{"timelineId":"default","timelineOrder":null,"memoryPolicy":"timeline","pinned":false,"archived":false}'
FROM sessions_v1 ORDER BY created_at, rowid;

INSERT INTO messages(session_key, role, payload_json, context_text)
SELECT s.session_key, m.role, json_object('id', m.message_id, 'role', m.role, 'text', m.content, 'time', m.created_at),
  CASE WHEN m.role IN ('user', 'assistant') THEN m.content END
FROM messages_v1 m JOIN sessions s ON s.session_id = m.session_id
ORDER BY m.created_at, m.rowid;

UPDATE sessions SET message_count = (SELECT COUNT(*) FROM messages WHERE messages.session_key = sessions.session_key);
INSERT INTO active_chat_sessions(profile_id, session_key)
SELECT profile_id, MAX(session_key) FROM sessions GROUP BY profile_id;

DROP TABLE messages_v1;
DROP TABLE sessions_v1;

CREATE INDEX idx_sessions_profile ON sessions(profile_id, session_key DESC);
CREATE INDEX idx_messages_session ON messages(session_key, position);
CREATE INDEX idx_messages_context ON messages(session_key, position) WHERE context_text IS NOT NULL;
`;

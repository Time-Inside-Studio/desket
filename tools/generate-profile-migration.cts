// Generate a checked-in SQLite migration from the v4 schema definition.
const fs = require('node:fs');
const path = require('node:path');

const target = path.resolve(__dirname, '../src/runtime/platform/profile-schema-v3.cts');
const sql = `
CREATE TABLE graph_profile_overrides (
  group_id TEXT NOT NULL,
  node_id TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(group_id, node_id)
);

CREATE TABLE graph_relation_overrides (
  group_id TEXT NOT NULL,
  endpoint_a TEXT NOT NULL,
  endpoint_b TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY(group_id, endpoint_a, endpoint_b)
);

CREATE TABLE collection_workspaces (
  collection_id TEXT PRIMARY KEY,
  workspace_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_graph_profile_group ON graph_profile_overrides(group_id);
CREATE INDEX idx_graph_relation_group ON graph_relation_overrides(group_id);
`;

fs.writeFileSync(target, `// Generated SQLite migration from schema v2 to v3.\nmodule.exports = ${JSON.stringify(sql)};\n`, { encoding: 'utf8' });
console.log(target);

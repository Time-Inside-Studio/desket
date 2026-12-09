// Generate a checked-in SQLite migration from the v4 schema definition.
const fs = require('node:fs');
const path = require('node:path');

const target = path.resolve(__dirname, '../src/runtime/platform/profile-schema-v4.cts');
const sql = `
DELETE FROM package_activation;
UPDATE collections SET package_hash = NULL WHERE package_hash IS NOT NULL;
UPDATE characters SET package_hash = NULL WHERE package_hash IS NOT NULL;
DELETE FROM package_records;

ALTER TABLE package_records ADD COLUMN registry_json TEXT NOT NULL DEFAULT '{}';
ALTER TABLE package_records ADD COLUMN registry_order INTEGER NOT NULL DEFAULT 0;

CREATE TABLE package_registry (
  singleton INTEGER PRIMARY KEY CHECK(singleton = 1),
  generation INTEGER NOT NULL CHECK(generation > 0),
  transaction_id TEXT NOT NULL,
  metadata_json TEXT NOT NULL
);
`;

fs.writeFileSync(target, `// Generated SQLite migration from schema v3 to v4.\nmodule.exports = \`${sql}\`;\n`, { encoding: 'utf8' });
console.log(target);

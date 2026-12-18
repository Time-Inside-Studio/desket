type SqlValue = string | number | null;
type SqlStatement<Row> = {
  get(...values: SqlValue[]): Row | null;
  all(...values: SqlValue[]): Row[];
  run(...values: SqlValue[]): unknown;
};
type RegistryDatabase = {
  db: { query<Row>(sql: string): SqlStatement<Row>; run(sql: string): unknown };
  transaction<T>(callback: () => T): T;
  immediateTransaction<T>(callback: () => T): T;
};
type Manifest = { packageType: string; packageId: string; publisherId: string; version: string; [key: string]: unknown };
type RegistryRecord = { contentHash: string; manifest: Manifest; index: unknown; installedAt: string; [key: string]: unknown };
type RegistryState = { generation: number; records: RegistryRecord[]; active: Record<string, string>; [key: string]: unknown };
type RegistryRow = { generation: number; transaction_id: string; metadata_json: string };
type RecordRow = { content_hash: string; manifest_json: string; index_json: string; installed_at: string; registry_json: string };
type ActivationRow = { package_type: string; package_id: string; content_hash: string };

const packageContract: { fault(code: string): Error; LIMITS: { metadata: number } } = require('./package-contract.cjs');
function json(value: unknown) {
  const encoded = JSON.stringify(value ?? {});
  if (Buffer.byteLength(encoded) > packageContract.LIMITS.metadata) throw packageContract.fault('pkg-registry-capacity');
  return encoded;
}

class PackageRegistryRepository {
  private database: RegistryDatabase;

  constructor(database: RegistryDatabase) {
    this.database = database;
  }

  read() {
    return this.database.transaction(() => {
      const head = this.database.db.query<RegistryRow>('SELECT generation, transaction_id, metadata_json FROM package_registry WHERE singleton = 1').get();
      if (!head) return null;
      const records = this.database.db.query<RecordRow>(`SELECT content_hash, manifest_json, index_json, installed_at, registry_json
        FROM package_records ORDER BY registry_order`).all().map(row => ({
        ...JSON.parse(row.registry_json), contentHash: row.content_hash, manifest: JSON.parse(row.manifest_json),
        index: JSON.parse(row.index_json), installedAt: row.installed_at,
      }));
      const active = Object.fromEntries(this.database.db.query<ActivationRow>('SELECT package_type, package_id, content_hash FROM package_activation').all()
        .map(row => [row.package_type + ':' + row.package_id, row.content_hash]));
      return { transactionId: head.transaction_id, state: { ...JSON.parse(head.metadata_json), generation: head.generation, records, active } };
    });
  }

  write(state: RegistryState, transactionId: string) {
    return this.database.immediateTransaction(() => {
      const { generation, records, active, ...metadata } = state;
      const head = this.database.db.query<{ generation: number }>('SELECT generation FROM package_registry WHERE singleton = 1').get();
      if (generation !== (head?.generation ?? 0) + 1) throw packageContract.fault('pkg-revision-conflict');

      this.database.db.run('DELETE FROM package_activation');
      const hashes = new Set(records.map(record => record.contentHash));
      for (const { content_hash: hash } of this.database.db.query<{ content_hash: string }>('SELECT content_hash FROM package_records').all()) {
        if (hashes.has(hash)) continue;
        this.database.db.query('UPDATE collections SET package_hash = NULL WHERE package_hash = ?').run(hash);
        this.database.db.query('UPDATE characters SET package_hash = NULL WHERE package_hash = ?').run(hash);
        this.database.db.query('DELETE FROM package_records WHERE content_hash = ?').run(hash);
      }
      const saveRecord = this.database.db.query(`INSERT INTO package_records(content_hash, package_type, package_id, publisher_id,
        version, manifest_json, index_json, installed_at, registry_json, registry_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(content_hash) DO UPDATE SET manifest_json=excluded.manifest_json, index_json=excluded.index_json,
        installed_at=excluded.installed_at, registry_json=excluded.registry_json, registry_order=excluded.registry_order`);
      const activate = this.database.db.query(`INSERT INTO package_activation(package_type, package_id, content_hash, activated_at)
        VALUES (?, ?, ?, ?)`);
      for (const [position, record] of records.entries()) {
        const { contentHash, manifest, index, installedAt, ...details } = record;
        const { packageType, packageId, publisherId, version } = manifest;
        saveRecord.run(contentHash, packageType, packageId, publisherId, version, json(manifest), json(index),
          installedAt, json(details), position);
        if (active[packageType + ':' + packageId] === contentHash) activate.run(packageType, packageId, contentHash, new Date().toISOString());
      }
      this.database.db.query(`INSERT INTO package_registry(singleton, generation, transaction_id, metadata_json) VALUES (1, ?, ?, ?)
        ON CONFLICT(singleton) DO UPDATE SET generation=excluded.generation, transaction_id=excluded.transaction_id,
        metadata_json=excluded.metadata_json`).run(generation, transactionId, json(metadata));
    });
  }
}

module.exports = { PackageRegistryRepository };

// @ts-nocheck — Existing JavaScript contracts need explicit types.
'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {GROUP, entry, hash} = require('../dist/runtime/collection-worldbook-model.cjs');

const backgroundDigest = '282a00139f4f60a1d6dfb48f4433daeb68e38fbc9f42bae6b454c9b1dc979b1e';
const backdropCategories = new Set(['lore', 'organization', 'place', 'site', 'term']);
const removedIds = new Set(['world-worksite-context', 'world-causality', 'world-causality-conversation']);
const personalKeywords = new Set(['示例角色', '示例角色B', '示例角色C', '穴守', '狸丸', '雪之丞', '笹吉', '北野门', '布奇', '斑', '鹞鹰']);
const destination = path.resolve(__dirname, '../assets/series-canon/example-work/approved-background-lore.json');

function readPinned(file, digest) {
  const bytes = fs.readFileSync(file);
  assert.equal(hash(bytes.toString('utf8')), digest, '来源版本已变化');
  return JSON.parse(bytes);
}

function build(backgroundFile, catalogFile) {
  const background = readPinned(backgroundFile, backgroundDigest);
  const catalog = readPinned(catalogFile, background.source.sha256);
  assert.equal(background.format, 'kemono-worldbook-background-review');
  assert.equal(background.entries.length, 82);
  assert.equal(new Set(background.entries.map(row => row.id)).size, 82);
  const byId = new Map(catalog.entries.map(row => [row.id, row]));
  const sources = Object.create(null);
  const entries = background.entries.map(row => {
    const original = byId.get(row.id);
    assert.ok(original && backdropCategories.has(row.category) && !removedIds.has(row.id), row.id);
    assert.deepEqual(row.sourceIds, original.sourceIds, row.id);
    assert.equal(row.spoiler, original.spoiler, row.id);
    const keywords = original.keywords.filter(keyword => !personalKeywords.has(keyword));
    if (row.id === 'review-buchi-shared-labor') keywords.push('共同劳动', '一起劳动', '人兽共同劳动');
    const clean = entry({id:row.id, title:row.title, content:row.content, scope:row.scope,
      tier:'keyword', keywords, priority:original.priority, spoiler:row.spoiler});
    assert.deepEqual([clean.title, clean.content, clean.scope], [row.title, row.content, row.scope]);
    for (const id of row.sourceIds) {
      const evidence = original.evidenceRecords.find(record => record.id === id);
      assert.ok(evidence?.csvRows?.length && evidence.csvRows.every(line => Number.isSafeInteger(line) && line > 0), id);
      const position = {id, file:'Message.csv', csvRows:evidence.csvRows, conditionStatus:'pending'};
      if (sources[id]) assert.deepEqual(position, sources[id]);
      else sources[id] = position;
    }
    const record = {...clean, eligibility:'reviewed', sourceIds:row.sourceIds, sourceCount:row.sourceIds.length};
    return {...record, baseHash:hash(record)};
  });
  return {format:'pet-series-worldbook-approved', version:1, groupId:GROUP, sourceDigest:backgroundDigest, entries, sources};
}

if (require.main === module) {
  const [backgroundFile, catalogFile, option] = process.argv.slice(2);
  if (!backgroundFile || !catalogFile || (option && option !== '--check')) throw Error('需要背景版 JSON 和全量审核版 JSON，可选 --check');
  const result = build(backgroundFile, catalogFile);
  const bytes = JSON.stringify(result, null, 2) + '\n';
  if (option === '--check') assert.equal(fs.readFileSync(destination, 'utf8'), bytes);
  else fs.writeFileSync(destination, bytes);
  console.log(`${result.entries.length} 条背景，${Object.keys(result.sources).length} 个出处`);
}

// @ts-nocheck — Existing JavaScript contracts need explicit types.
const {test}=require('node:test'),assert=require('node:assert/strict');
const Policy=require('../../dist/runtime/platform/data-policy.cjs'),Backup=require('../../dist/runtime/data-backup.cjs');
test('R01 inventory covers eight categories, default preservation and external-service ownership',()=>{
  assert.equal(Object.keys(Policy.categories).length,8);
  for(const row of Policy.inventory)assert.ok(Policy.categories[row.category]);
  for(const category of ['persistent','authorAssets','recovery','diagnostics','runTemporary','derivedCache'])assert.equal(Policy.cleanupDecision(category),'retain-insufficient-evidence');
  assert.equal(Policy.cleanupDecision('unknown',{inactiveOwnerVerified:true}),'retain-unknown');
  assert.equal(Policy.cleanupDecision('runTemporary',{inactiveOwnerVerified:true}),'eligible-owned-temporary');
  assert.equal(Policy.cleanupDecision('runTemporary',{inactiveOwnerVerified:true,active:true}),'retain-active');
  assert.equal(Policy.cleanupDecision('recovery',{inactiveOwnerVerified:true}),'retain-insufficient-evidence');
  assert.equal(Policy.cleanupDecision('recovery',{inactiveOwnerVerified:true,transactionComplete:true}),'eligible-completed-recovery');
  assert.equal(Policy.cleanupDecision('external',{userConfirmed:true}),'disconnect-only');
  assert.equal(Policy.cleanupDecision('memory'),'release-references');
});
test('ordinary backup retains exact legacy groups and excludes diagnostics and recovery variants',()=>{
  assert.equal(Backup.group('state.json'),'state');assert.equal(Backup.group('companion.json'),'companion');
  assert.equal(Backup.group('workshop/projects/abcd.json'),'art');assert.equal(Backup.group('journal/2026-11-08.jsonl'),'journal');
  for(const file of ['platform-diagnostics/run/data.json','platform-diagnostics.bak/run/event.txt','platform-diagnostics.tmp/index.json','model-logs.json','restore-pending.json','state.json.tmp','credentials/key.bin'])assert.equal(Backup.group(file),null);
});

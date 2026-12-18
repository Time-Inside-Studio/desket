const { test } = require('node:test');
const assert = require('node:assert/strict');
const contract = require('../../dist/runtime/platform/package-preview-contract.cjs');
const { createPackageController } = require('../../dist/runtime/platform/package-controller.cjs');

test('preview requests and results have a bounded shared contract', () => {
  assert.equal(contract.isPackagePreviewRequest({ paths: ['C:/example.petpkg'] }), true);
  for (const input of [{}, { paths: [] }, { paths: ['bad.zip'] }, { paths: ['bad\0.petpkg'] }, { paths: Array(65).fill('a.petpkg') }]) {
    assert.equal(contract.isPackagePreviewRequest(input), false);
  }
  const plan = { token: 'preview', packages: [{ contentHash: 'a'.repeat(64), manifest: { name: '角色', version: '1.0.0', packageType: 'character' }, trust: { status: 'local-unsigned' }, duplicate: false, files: 2, bytes: 10 }], locks: [] };
  assert.equal(contract.isPackagePreviewPlan(plan), true);
  const update = { ...plan.packages[0], installedVersion: '0.9.0', update: true };
  assert.equal(contract.isPackagePreviewPlan({ ...plan, packages: [update] }), true);
  for (const invalid of [{ installedVersion: '' }, { duplicate: true }, { update: 'yes' }]) {
    assert.equal(contract.isPackagePreviewPlan({ ...plan, packages: [{ ...update, ...invalid }] }), false);
  }
  assert.equal(contract.isPackagePreviewPlan({ ...plan, packages: [{ ...plan.packages[0], bytes: -1 }] }), false);
  assert.equal(contract.isPackagePreviewPlan({ ...plan, locks: [{ packageId: 'example.role' }] }), false);
});

test('package preview rejects malformed requests before reaching the service', async () => {
  let calls = 0;
  const controller = createPackageController({ service: { preview: async () => { calls++; } }, dialog: {}, window: () => null });
  await assert.rejects(controller('preview', { paths: [] }), { code: 'pkg-input' });
  await assert.rejects(controller('preview', { paths: ['bad.zip'] }), { code: 'pkg-input' });
  assert.equal(calls, 0);
  await controller('preview', { paths: ['C:/example.petpkg'] });
  assert.equal(calls, 1);
});

const {test}=require('node:test'),assert=require('node:assert/strict'),path=require('node:path'),os=require('node:os');

test('startup samples report first, median and nearest-rank p95 separately',async()=>{
  const {summarizeTimings}=await import('../../tools/verify-mygo-runtime.ts');
  const summary=summarizeTimings([{profileReadyMs:5,navigationMs:100},{profileReadyMs:7,navigationMs:10},{navigationMs:30},{navigationMs:20}]);
  assert.deepEqual(summary.profileReadyMs,{firstMs:5,medianMs:6,remainingMedianMs:7,p95Ms:7});
  assert.deepEqual(summary.navigationMs,{firstMs:100,medianMs:25,remainingMedianMs:20,p95Ms:100});
  assert.equal(Object.hasOwn(summary,'chatReadyMs'),false);
});

test('startup verification rejects a missing executable before spawning',async()=>{
  const {verifyRuntime}=await import('../../tools/verify-mygo-runtime.ts');
  await assert.rejects(verifyRuntime(path.join(os.tmpdir(),'desket-nonexistent-runtime-fixture')),/missing its runtime executable/);
  await assert.rejects(verifyRuntime(path.join(os.tmpdir(),'desket-nonexistent-runtime-fixture'),undefined,{archive:'sample.petpkg'}),/requires a sample role/);
  await assert.rejects(verifyRuntime(path.join(os.tmpdir(),'desket-nonexistent-runtime-fixture'),undefined,{disconnect:true}),/requires a sample role/);
});

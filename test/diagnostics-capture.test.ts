import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  createCaptureStateController,
  describeAttemptOutcome,
  formatRemaining,
  getLatestCapturedItem,
  groupCapturedAttempts,
  type CaptureReadAttemptResult,
  type CaptureStatus,
  type CaptureSummaryItem,
} from '../src/renderer/main/platform/diagnostics-capture';

function makeItem(overrides: Partial<CaptureSummaryItem> = {}): CaptureSummaryItem {
  return {
    id: 'entry-1',
    batchId: 'batch-1',
    requestId: 'req-1',
    attempt: 1,
    startedAt: '2026-01-01T00:00:00.000Z',
    method: 'POST',
    routeCategory: 'chat/completions',
    complete: true,
    captureFailed: false,
    requestHasContent: true,
    requestTruncated: false,
    requestUnsafe: false,
    requestAvailable: true,
    responseHasContent: true,
    responseTruncated: false,
    responseExceeded: false,
    responseInterrupted: false,
    responseUnsafe: false,
    responseAvailable: true,
    operation: 'dialogue',
    status: 200,
    ...overrides,
  };
}

function makeStatus(overrides: Partial<CaptureStatus> = {}): CaptureStatus {
  return {
    active: true,
    batchId: 'batch-1',
    until: 600_000,
    capacity: 8,
    count: 0,
    inProgressCount: 0,
    items: [],
    evicted: [],
    ...overrides,
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

test('formatRemaining formats MM:SS and clamps negative or invalid values', () => {
  assert.equal(formatRemaining(512_000, 0), '08:32');
  assert.equal(formatRemaining(600_000, 0), '10:00');
  assert.equal(formatRemaining(1000, 1000), '00:00');
  assert.equal(formatRemaining(500, 1000), '00:00');
  assert.equal(formatRemaining(Number.NaN, 1000), '00:00');
});

test('groupCapturedAttempts orders newest-started groups and attempts first even within the same second', () => {
  const first = makeItem({
    id: 'e1',
    requestId: 'req-a',
    attempt: 1,
    startedAt: '2026-01-01T00:00:10.000Z',
    operation: 'dialogue',
    characterId: 'char-1',
  });
  const second = makeItem({
    id: 'e2',
    requestId: 'req-b',
    attempt: 1,
    startedAt: '2026-01-01T00:00:10.000Z',
    complete: false,
    operation: 'summary',
  });
  const retryA = makeItem({
    id: 'e3',
    requestId: 'req-a',
    attempt: 2,
    startedAt: '2026-01-01T00:00:10.500Z',
    operation: 'dialogue',
    characterId: 'char-1',
  });
  const groups = groupCapturedAttempts([first, second, retryA]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0].requestId, 'req-a');
  assert.equal(groups[0].characterId, 'char-1');
  assert.deepEqual(
    groups[0].items.map((item) => item.id),
    ['e3', 'e1'],
  );
  assert.equal(groups[1].requestId, 'req-b');
  assert.equal(getLatestCapturedItem([first, second])?.id, 'e2');
  assert.equal(getLatestCapturedItem([]), null);
});

test('describeAttemptOutcome classifies all capture outcomes accurately', () => {
  assert.equal(describeAttemptOutcome(makeItem({ complete: false })), 'in-progress');
  assert.equal(describeAttemptOutcome(makeItem({ complete: true, captureFailed: true })), 'capture-failed');
  assert.equal(
    describeAttemptOutcome(
      makeItem({
        method: 'GET',
        routeCategory: 'models',
        requestHasContent: false,
        requestAvailable: false,
        responseHasContent: false,
        responseAvailable: false,
      }),
    ),
    'no-body',
  );
  assert.equal(
    describeAttemptOutcome(
      makeItem({
        requestUnsafe: true,
        requestAvailable: false,
        responseHasContent: false,
        responseAvailable: false,
      }),
    ),
    'unavailable',
  );
  assert.equal(
    describeAttemptOutcome(
      makeItem({
        requestUnsafe: true,
        requestAvailable: false,
        responseUnsafe: true,
        responseAvailable: false,
      }),
    ),
    'unavailable',
  );
  assert.equal(
    describeAttemptOutcome(
      makeItem({
        requestUnsafe: true,
        requestAvailable: false,
        responseAvailable: true,
      }),
    ),
    'partial',
  );
  assert.equal(describeAttemptOutcome(makeItem({ responseTruncated: true })), 'partial');
  assert.equal(describeAttemptOutcome(makeItem({ responseExceeded: true })), 'partial');
  assert.equal(
    describeAttemptOutcome(
      makeItem({
        requestHasContent: false,
        requestAvailable: false,
        responseHasContent: false,
        responseAvailable: false,
        responseInterrupted: true,
        responseTruncated: true,
      }),
    ),
    'partial',
  );
  assert.equal(describeAttemptOutcome(makeItem()), 'available');
});

test('controller handles active empty vs inactive, same-batch refresh, eviction, stop/reopen, and expiry', async () => {
  let currentNow = 10_000;
  let statusResponse: CaptureStatus = makeStatus({ active: true, batchId: 'b1', until: 100_000, count: 0, items: [] });
  let readCalls = 0;

  const controller = createCaptureStateController({
    now: () => currentNow,
    callStatus: async () => statusResponse,
    callReadAttempt: async ({ batchId, requestId, entryId }) => {
      readCalls++;
      return {
        active: true,
        until: 100_000,
        batchId,
        found: true,
        item: makeItem({ id: entryId, batchId, requestId }),
        attempt: {
          ...makeItem({ id: entryId, batchId, requestId }),
          route: '/v1/chat/completions',
          request: '{"msg":"hi"}',
          response: '{"reply":"hello"}',
        },
      };
    },
  });

  // Active with 0 items
  await controller.pollOnce();
  assert.equal(controller.getState().summary.status?.active, true);
  assert.equal(controller.getState().summary.status?.count, 0);

  // Add 1 in-progress + 1 complete item (in-progress counts toward occupied count)
  const item1 = makeItem({ id: 'e1', batchId: 'b1', requestId: 'r1', attempt: 1 });
  const item2 = makeItem({ id: 'e2', batchId: 'b1', requestId: 'r2', attempt: 1, complete: false });
  statusResponse = makeStatus({
    active: true,
    batchId: 'b1',
    until: 100_000,
    count: 2,
    inProgressCount: 1,
    items: [item1, item2],
  });
  await controller.pollOnce();
  assert.equal(controller.getState().summary.status?.count, 2);
  assert.equal(controller.getState().summary.status?.inProgressCount, 1);

  // Select e1 -> reads once
  await controller.selectAttempt({ batchId: 'b1', requestId: 'r1', entryId: 'e1' });
  controller.setCopyStatus('bodyCopied');
  assert.equal(readCalls, 1);
  assert.equal(controller.getState().selection.result?.attempt?.response, '{"reply":"hello"}');

  // Routine same-batch refresh preserves selection, body, and copyStatus without redundant read
  await controller.pollOnce();
  assert.equal(readCalls, 1);
  assert.equal(controller.getState().selection.selected?.entryId, 'e1');
  assert.equal(controller.getState().selection.copyStatus, 'bodyCopied');
  assert.equal(controller.getState().selection.result?.attempt?.response, '{"reply":"hello"}');

  // Selected entry evicted in same batch -> clears body and preserves 'evicted' reason
  statusResponse = makeStatus({
    active: true,
    batchId: 'b1',
    until: 100_000,
    count: 1,
    inProgressCount: 1,
    items: [item2],
    evicted: [{ id: 'e1', requestId: 'r1', attempt: 1, startedAt: item1.startedAt }],
  });
  await controller.pollOnce();
  assert.equal(controller.getState().selection.result, null);
  assert.equal(controller.getState().selection.unavailableReason, 'evicted');

  // Select e2, then stop and reopen with new batchId 'b2' -> clears selection, body, and copyStatus
  await controller.selectAttempt({ batchId: 'b1', requestId: 'r2', entryId: 'e2' });
  controller.setCopyStatus('bodyCopied');
  statusResponse = makeStatus({ active: true, batchId: 'b2', until: 200_000, count: 0, items: [] });
  await controller.pollOnce();
  assert.equal(controller.getState().selection.selected, null);
  assert.equal(controller.getState().selection.result, null);
  assert.equal(controller.getState().selection.copyStatus, undefined);

  // Hidden across expiry -> immediate calibration on return clears selection & preview
  const itemB2 = makeItem({ id: 'e3', batchId: 'b2', requestId: 'r3', attempt: 1 });
  statusResponse = makeStatus({ active: true, batchId: 'b2', until: 200_000, count: 1, items: [itemB2] });
  await controller.pollOnce();
  await controller.selectAttempt({ batchId: 'b2', requestId: 'r3', entryId: 'e3' });
  currentNow = 250_000;
  statusResponse = makeStatus({ active: false, batchId: null, until: 0, count: 0, items: [] });
  await controller.pollOnce();
  assert.equal(controller.getState().summary.status?.active, false);
  assert.equal(controller.getState().selection.selected, null);
  assert.equal(controller.getState().selection.result, null);
});

test('summary failure retains last known status, marks stale without faking 0 items, and recovers on retry', async () => {
  let currentNow = 10_000;
  let shouldFail = false;
  const item1 = makeItem({ id: 'e1', batchId: 'b1', requestId: 'r1' });
  const activeStatus = makeStatus({ active: true, batchId: 'b1', until: 100_000, count: 1, items: [item1] });

  const controller = createCaptureStateController({
    now: () => currentNow,
    callStatus: async () => {
      if (shouldFail) throw new Error('ipc failed');
      return activeStatus;
    },
    callReadAttempt: async () => ({ active: true, until: 100_000, batchId: 'b1', found: false, reason: 'not-found' }),
  });

  await controller.pollOnce();
  assert.equal(controller.getState().summary.status?.count, 1);
  assert.equal(controller.getState().summary.stale, false);

  shouldFail = true;
  await controller.pollOnce();
  assert.equal(controller.getState().summary.stale, true);
  assert.equal(controller.getState().summary.error, true);
  assert.equal(controller.getState().summary.status?.active, true);
  assert.equal(controller.getState().summary.status?.count, 1);

  // checkExpiry before `until` preserves stale-on-error state
  currentNow = 50_000;
  controller.checkExpiry(currentNow);
  assert.equal(controller.getState().summary.stale, true);
  assert.equal(controller.getState().summary.status?.count, 1);

  // Retry recovers
  shouldFail = false;
  await controller.pollOnce();
  assert.equal(controller.getState().summary.stale, false);
  assert.equal(controller.getState().summary.error, false);
  assert.equal(controller.getState().summary.status?.count, 1);

  // Local expiry at `until` marks inactive and clears preview/selection, while subsequent checkExpiry keeps inactive
  currentNow = 100_000;
  controller.checkExpiry(currentNow);
  assert.equal(controller.getState().summary.status?.active, false);
});

test('non-overlapping pollOnce guard and toggle epoch invalidation discard stale status responses', async () => {
  const firstPoll = deferred<CaptureStatus>();
  let statusCalls = 0;
  let nextStatus = makeStatus({ active: false, batchId: null, until: 0 });

  const controller = createCaptureStateController({
    now: () => 1_000,
    callStatus: async () => {
      statusCalls++;
      if (statusCalls === 1) return firstPoll.promise;
      return nextStatus;
    },
    callReadAttempt: async () => ({ active: false, until: 0, batchId: null, found: false, reason: 'inactive' }),
    callToggle: async (enabled) => ({
      active: enabled,
      batchId: enabled ? 'b-new' : null,
      until: enabled ? 601_000 : 0,
    }),
  });

  const p1 = controller.pollOnce();
  const p2 = controller.pollOnce();
  assert.equal(statusCalls, 1);

  // Toggle while p1 is still in flight
  nextStatus = makeStatus({ active: true, batchId: 'b-new', until: 601_000, count: 0 });
  const togglePromise = controller.toggleCapture();
  assert.equal(controller.getState().summary.toggling, true);
  // Double-click ignored while toggling
  await controller.toggleCapture();
  await togglePromise;
  assert.equal(controller.getState().summary.toggling, false);
  assert.equal(controller.getState().summary.status?.batchId, 'b-new');

  // Resolve late p1 with old inactive status -> MUST NOT overwrite 'b-new'
  firstPoll.resolve(makeStatus({ active: false, batchId: null, until: 0 }));
  await Promise.all([p1, p2]);
  assert.equal(controller.getState().summary.status?.active, true);
  assert.equal(controller.getState().summary.status?.batchId, 'b-new');
});

test('A -> B -> A out-of-order body read responses discard stale responses and protect against post-stop reads', async () => {
  const refA = { batchId: 'b1', requestId: 'req-a', entryId: 'e-a' };
  const refB = { batchId: 'b1', requestId: 'req-b', entryId: 'e-b' };
  const d1 = deferred<CaptureReadAttemptResult>();
  const d2 = deferred<CaptureReadAttemptResult>();
  const d3 = deferred<CaptureReadAttemptResult>();
  const queue = [d1.promise, d2.promise, d3.promise];

  const controller = createCaptureStateController({
    now: () => 1_000,
    callStatus: async () =>
      makeStatus({
        active: true,
        batchId: 'b1',
        until: 100_000,
        count: 2,
        items: [makeItem({ id: 'e-a', requestId: 'req-a' }), makeItem({ id: 'e-b', requestId: 'req-b' })],
      }),
    callReadAttempt: async () => queue.shift()!,
  });

  await controller.pollOnce();

  const pA1 = controller.selectAttempt(refA);
  const pB2 = controller.selectAttempt(refB);
  const pA3 = controller.selectAttempt(refA);

  // Latest A3 resolves first
  d3.resolve({
    active: true,
    until: 100_000,
    batchId: 'b1',
    found: true,
    item: makeItem({ id: 'e-a', requestId: 'req-a' }),
    attempt: {
      ...makeItem({ id: 'e-a', requestId: 'req-a' }),
      route: '/v1/chat/completions',
      request: 'A3-req',
      response: 'A3-resp',
    },
  });
  await pA3;
  assert.equal(controller.getState().selection.result?.attempt?.response, 'A3-resp');
  assert.equal(controller.getState().selection.loading, false);

  // Stale B2 and stale A1 resolve late -> both discarded
  d2.resolve({
    active: true,
    until: 100_000,
    batchId: 'b1',
    found: true,
    item: makeItem({ id: 'e-b', requestId: 'req-b' }),
    attempt: {
      ...makeItem({ id: 'e-b', requestId: 'req-b' }),
      route: '/v1/chat/completions',
      request: 'B2-req',
      response: 'B2-resp',
    },
  });
  d1.reject(new Error('stale A1 failure'));
  await Promise.all([pA1, pB2]);
  assert.equal(controller.getState().selection.error, false);
  assert.equal(controller.getState().selection.selected?.entryId, 'e-a');
  assert.equal(controller.getState().selection.result?.attempt?.response, 'A3-resp');

  // Post-stop read response cannot populate selection
  const seqAfterStop = controller.beginSelect(refA);
  controller.applyStatus(makeStatus({ active: false, batchId: null, until: 0 }), 2_000);
  const accepted = controller.resolveRead(seqAfterStop, refA, {
    active: true,
    until: 100_000,
    batchId: 'b1',
    found: true,
    item: makeItem({ id: 'e-a', requestId: 'req-a' }),
    attempt: {
      ...makeItem({ id: 'e-a', requestId: 'req-a' }),
      route: '/v1/chat/completions',
      request: 'late',
      response: 'late',
    },
  });
  assert.equal(accepted, false);
  assert.equal(controller.getState().selection.result, null);
  assert.equal(controller.getState().selection.selected, null);
});

test('toggle failure retains previous status and unlocks button, and read failure allows local retry', async () => {
  let readFail = true;
  const controller = createCaptureStateController({
    now: () => 1_000,
    callStatus: async () =>
      makeStatus({
        active: true,
        batchId: 'b1',
        until: 100_000,
        count: 1,
        items: [makeItem({ id: 'e1', requestId: 'r1' })],
      }),
    callReadAttempt: async ({ batchId, requestId, entryId }) => {
      if (readFail) throw new Error('read failed');
      return {
        active: true,
        until: 100_000,
        batchId,
        found: true,
        item: makeItem({ id: entryId, batchId, requestId }),
        attempt: {
          ...makeItem({ id: entryId, batchId, requestId }),
          route: '/v1/chat/completions',
          request: 'ok-req',
          response: 'ok-resp',
        },
      };
    },
    callToggle: async () => {
      throw new Error('toggle failed');
    },
  });

  await controller.pollOnce();
  await controller.toggleCapture();
  assert.equal(controller.getState().summary.toggling, false);
  assert.equal(controller.getState().summary.toggleError, true);
  assert.equal(controller.getState().summary.status?.active, true);
  assert.equal(controller.getState().summary.status?.count, 1);

  await controller.selectAttempt({ batchId: 'b1', requestId: 'r1', entryId: 'e1' });
  assert.equal(controller.getState().selection.error, true);
  assert.equal(controller.getState().selection.result, null);

  readFail = false;
  await controller.retrySelected();
  assert.equal(controller.getState().selection.error, false);
  assert.equal(controller.getState().selection.result?.attempt?.response, 'ok-resp');
});

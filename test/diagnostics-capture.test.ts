import { test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  buildExportSelectionSummary,
  CAPTURE_WINDOW_MS,
  createCaptureStateController,
  describeAttemptOutcome,
  describeExportBodiesFeedback,
  filterAttemptSides,
  formatRemaining,
  getLatestCapturedItem,
  getSelectableSides,
  groupCapturedAttempts,
  isExportableAttempt,
  resolveConfirmPreviewItem,
  resolveExportBodiesResult,
  resolveTimelineCaptureMatch,
  summarizeTimelineBadgeKeys,
  validateExportSelection,
  type CaptureReadAttemptResult,
  type CaptureStatus,
  type CaptureSummaryItem,
  type ExportSelectionSummaryItem,
} from '../src/renderer/main/platform/diagnostics-capture';
import {
  CapturedAttemptViewer,
  CaptureSelectionPreview,
  copyAllowedAttemptSide,
} from '../src/renderer/main/platform/diagnostics';
import { diagnosticsCatalogs, type DiagnosticsKey } from '../src/renderer/main/platform/diagnostics-text';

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

test('resolveTimelineCaptureMatch matches strictly by requestId, isolates turn-ready, and preserves non-dialogue HTTP', () => {
  const until = 1_700_000_600_000;
  const startedAt = new Date(until - 300_000).toISOString();
  const dialogueItem = makeItem({
    id: 'e-dlg',
    batchId: 'b1',
    requestId: 'req-dlg',
    attempt: 1,
    startedAt,
    operation: 'dialogue',
    characterId: 'char-a',
  });
  const modelsItem = makeItem({
    id: 'e-models',
    batchId: 'b1',
    requestId: 'req-models',
    attempt: 1,
    startedAt,
    method: 'GET',
    routeCategory: 'models',
    operation: 'models',
    requestHasContent: false,
    requestAvailable: false,
    responseHasContent: true,
    responseAvailable: true,
  });
  const probeFailedItem = makeItem({
    id: 'e-probe',
    batchId: 'b1',
    requestId: 'req-probe',
    attempt: 1,
    startedAt,
    operation: 'probe',
    captureFailed: true,
    status: 500,
  });
  const summary = {
    status: makeStatus({
      active: true,
      batchId: 'b1',
      until,
      count: 3,
      items: [dialogueItem, modelsItem, probeFailedItem],
    }),
    loaded: true,
    stale: false,
    error: false,
  };

  assert.equal(
    resolveTimelineCaptureMatch({ code: 'model.request.started', utcTime: startedAt, details: { requestId: 'req-dlg' } }, summary).kind,
    'none',
  );

  // Same-second turn-ready event never matches captured HTTP item even with same timestamp / traceId / character
  const turnReadyMatch = resolveTimelineCaptureMatch(
    {
      code: 'model.request.finished',
      utcTime: startedAt,
      details: { operation: 'turn-ready', traceId: 't1', characterId: 'char-a' },
    },
    summary,
  );
  assert.equal(turnReadyMatch.kind, 'turn-ready');
  assert.deepEqual(turnReadyMatch.attempts, []);

  // Cross-character same-second event with a different requestId does NOT match char-a's item
  const otherCharSameSecond = resolveTimelineCaptureMatch(
    {
      code: 'model.request.finished',
      utcTime: startedAt,
      details: { operation: 'dialogue', requestId: 'req-other-char', route: 'chat/completions', characterId: 'char-b' },
    },
    summary,
  );
  assert.equal(otherCharSameSecond.kind, 'not-captured');
  assert.deepEqual(otherCharSameSecond.attempts, []);

  // Route present without requestId match is NOT labeled available
  const routeWithoutMatch = resolveTimelineCaptureMatch(
    {
      code: 'model.request.finished',
      utcTime: startedAt,
      details: { operation: 'dialogue', route: 'interactions', traceId: 'trace-x' },
    },
    summary,
  );
  assert.equal(routeWithoutMatch.kind, 'not-captured');

  // Exact requestId matches dialogue and non-dialogue real HTTP attempts
  const dlgMatch = resolveTimelineCaptureMatch(
    { code: 'model.request.finished', utcTime: startedAt, details: { operation: 'dialogue', requestId: 'req-dlg' } },
    summary,
  );
  assert.equal(dlgMatch.kind, 'matched');
  assert.deepEqual(summarizeTimelineBadgeKeys(dlgMatch.attempts), [{ attempt: 1, outcome: 'available' }]);

  const modelsMatch = resolveTimelineCaptureMatch(
    { code: 'model.request.finished', utcTime: startedAt, details: { operation: 'models', requestId: 'req-models' } },
    summary,
  );
  assert.equal(modelsMatch.kind, 'matched');
  assert.deepEqual(summarizeTimelineBadgeKeys(modelsMatch.attempts), [{ attempt: 1, outcome: 'available' }]);

  const probeMatch = resolveTimelineCaptureMatch(
    { code: 'model.request.finished', utcTime: startedAt, details: { operation: 'probe', requestId: 'req-probe' } },
    summary,
  );
  assert.equal(probeMatch.kind, 'matched');
  assert.deepEqual(summarizeTimelineBadgeKeys(probeMatch.attempts), [{ attempt: 1, outcome: 'capture-failed' }]);
});

test('multi-attempt request preserves attempt order and partial eviction flags evicted vs retained', () => {
  const until = 1_700_000_600_000;
  const startedAt = new Date(until - 100_000).toISOString();
  const attempt2 = makeItem({
    id: 'e-2',
    batchId: 'b1',
    requestId: 'req-multi',
    attempt: 2,
    startedAt: new Date(until - 99_000).toISOString(),
    responseTruncated: true,
  });
  const attempt3 = makeItem({
    id: 'e-3',
    batchId: 'b1',
    requestId: 'req-multi',
    attempt: 3,
    startedAt: new Date(until - 98_000).toISOString(),
  });
  const summary = {
    status: makeStatus({
      active: true,
      batchId: 'b1',
      until,
      count: 2,
      // Deliberately unsorted in input
      items: [attempt3, attempt2],
      evicted: [{ id: 'e-1', requestId: 'req-multi', attempt: 1, startedAt }],
    }),
    loaded: true,
    stale: false,
    error: false,
  };

  const match = resolveTimelineCaptureMatch(
    { code: 'model.request.finished', utcTime: startedAt, details: { operation: 'dialogue', requestId: 'req-multi' } },
    summary,
  );
  assert.equal(match.kind, 'matched');
  assert.deepEqual(
    match.attempts.map((a) => a.attempt),
    [2, 3],
  );
  assert.deepEqual(
    match.evicted.map((e) => e.attempt),
    [1],
  );
  assert.deepEqual(summarizeTimelineBadgeKeys(match.attempts), [
    { attempt: 2, outcome: 'partial' },
    { attempt: 3, outcome: 'available' },
  ]);

  // All attempts evicted -> kind: 'evicted'
  const fullyEvicted = resolveTimelineCaptureMatch(
    { code: 'model.request.finished', utcTime: startedAt, details: { operation: 'dialogue', requestId: 'req-gone' } },
    {
      ...summary,
      status: makeStatus({
        active: true,
        batchId: 'b1',
        until,
        count: 0,
        items: [],
        evicted: [{ id: 'e-g1', requestId: 'req-gone', attempt: 1, startedAt }],
      }),
    },
  );
  assert.equal(fullyEvicted.kind, 'evicted');
  assert.equal(fullyEvicted.evicted.length, 1);
});

test('pre-capture timestamp, stale summary unknown, and inactive stopReason transitions do not infer across toggles', async () => {
  const until = 1_700_000_600_000;
  const batchStart = until - CAPTURE_WINDOW_MS;
  const beforeBatch = new Date(batchStart - 1).toISOString();
  const insideBatch = new Date(batchStart + 1000).toISOString();

  // Never loaded -> summary-unknown
  assert.equal(
    resolveTimelineCaptureMatch(
      { code: 'model.request.finished', utcTime: insideBatch, details: { requestId: 'r1' } },
      { status: null, loaded: false, stale: false, error: false },
    ).kind,
    'summary-unknown',
  );

  // Never active -> inactive with stopReason null
  const neverActive = resolveTimelineCaptureMatch(
    { code: 'model.request.finished', utcTime: insideBatch, details: { requestId: 'r1' } },
    { status: makeStatus({ active: false, batchId: null, until: 0 }), loaded: true, stale: false, error: false },
  );
  assert.equal(neverActive.kind, 'inactive');
  assert.equal(neverActive.stopReason, null);

  // Active batch: pre-capture vs not-captured
  const activeSummary = {
    status: makeStatus({ active: true, batchId: 'b1', until, count: 0, items: [] }),
    loaded: true,
    stale: false,
    error: false,
  };
  assert.equal(
    resolveTimelineCaptureMatch(
      { code: 'model.request.finished', utcTime: beforeBatch, details: { requestId: 'r-old' } },
      activeSummary,
    ).kind,
    'pre-capture',
  );
  assert.equal(
    resolveTimelineCaptureMatch(
      { code: 'model.request.finished', utcTime: insideBatch, details: { requestId: 'r-missing' } },
      activeSummary,
    ).kind,
    'not-captured',
  );

  // Stale summary without match -> summary-unknown (NOT not-captured!)
  assert.equal(
    resolveTimelineCaptureMatch(
      { code: 'model.request.finished', utcTime: insideBatch, details: { requestId: 'r-missing' } },
      { ...activeSummary, stale: true, error: true },
    ).kind,
    'summary-unknown',
  );

  // Controller tracks stopped vs expired
  let nowMs = batchStart + 10_000;
  let statusResp = makeStatus({ active: true, batchId: 'b1', until, count: 0, items: [] });
  const controller = createCaptureStateController({
    now: () => nowMs,
    callStatus: async () => statusResp,
    callReadAttempt: async () => ({ active: false, until: 0, batchId: null, found: false, reason: 'inactive' }),
    callToggle: async (enabled) => ({
      active: enabled,
      batchId: enabled ? 'b2' : null,
      until: enabled ? nowMs + CAPTURE_WINDOW_MS : 0,
    }),
  });
  await controller.pollOnce();
  assert.equal(controller.getState().summary.stoppedOrExpired, null);

  // Stop capture
  statusResp = makeStatus({ active: false, batchId: null, until: 0 });
  await controller.toggleCapture();
  assert.equal(controller.getState().summary.stoppedOrExpired, 'stopped');

  // Reopen capture -> resets stoppedOrExpired; prior events before new batch are pre-capture
  const reopenUntil = nowMs + CAPTURE_WINDOW_MS;
  statusResp = makeStatus({ active: true, batchId: 'b2', until: reopenUntil, count: 0, items: [] });
  await controller.toggleCapture();
  assert.equal(controller.getState().summary.stoppedOrExpired, null);
  assert.equal(
    resolveTimelineCaptureMatch(
      { code: 'model.request.finished', utcTime: insideBatch, details: { requestId: 'r-from-b1' } },
      controller.getState().summary,
    ).kind,
    'pre-capture',
  );

  // Expire capture locally
  nowMs = reopenUntil;
  controller.checkExpiry(nowMs);
  assert.equal(controller.getState().summary.stoppedOrExpired, 'expired');
});

test('detail selection handles eviction via readAttempt, read error retry, out-of-order A->B, and post-stop discard', async () => {
  const ref1 = { batchId: 'b1', requestId: 'req-1', entryId: 'e-1' };
  const ref2 = { batchId: 'b1', requestId: 'req-2', entryId: 'e-2' };
  const item1 = makeItem({ id: 'e-1', batchId: 'b1', requestId: 'req-1', attempt: 1 });
  const item2 = makeItem({ id: 'e-2', batchId: 'b1', requestId: 'req-2', attempt: 1 });
  let mode: 'normal' | 'evicted' | 'error' | 'deferred' = 'normal';
  const pendingReads: Array<ReturnType<typeof deferred<CaptureReadAttemptResult>>> = [];

  const controller = createCaptureStateController({
    now: () => 10_000,
    callStatus: async () =>
      makeStatus({
        active: true,
        batchId: 'b1',
        until: 610_000,
        count: 2,
        items: [item1, item2],
      }),
    callReadAttempt: async ({ batchId, requestId, entryId }) => {
      if (mode === 'deferred') {
        const d = deferred<CaptureReadAttemptResult>();
        pendingReads.push(d);
        return d.promise;
      }
      if (mode === 'error') throw new Error('ipc timeout');
      if (mode === 'evicted') {
        return { active: true, until: 610_000, batchId, found: false, reason: 'evicted' };
      }
      return {
        active: true,
        until: 610_000,
        batchId,
        found: true,
        item: makeItem({ id: entryId, batchId, requestId }),
        attempt: {
          ...makeItem({ id: entryId, batchId, requestId }),
          route: '/v1/chat/completions',
          request: `req-${entryId}`,
          response: `resp-${entryId}`,
        },
      };
    },
  });

  await controller.pollOnce();

  // Normal read succeeds
  await controller.selectDetailAttempt(ref1);
  assert.equal(controller.getState().detailSelection.result?.attempt?.response, 'resp-e-1');

  // Eviction discovered on readAttempt clears open preview and flags evicted
  mode = 'evicted';
  await controller.selectDetailAttempt(ref1);
  assert.equal(controller.getState().detailSelection.result, null);
  assert.equal(controller.getState().detailSelection.unavailableReason, 'evicted');
  assert.equal(
    controller.getState().summary.status?.evicted.some((e) => e.id === 'e-1'),
    true,
  );

  // Read error sets error: true (not empty array) and local retry recovers
  mode = 'error';
  await controller.selectDetailAttempt(ref2);
  assert.equal(controller.getState().detailSelection.error, true);
  assert.equal(controller.getState().detailSelection.result, null);

  mode = 'normal';
  await controller.retryDetailSelected();
  assert.equal(controller.getState().detailSelection.error, false);
  assert.equal(controller.getState().detailSelection.result?.attempt?.response, 'resp-e-2');

  // A -> B out-of-order discard + post-stop discard
  mode = 'deferred';
  const pA = controller.selectDetailAttempt(ref1);
  const pB = controller.selectDetailAttempt(ref2);
  pendingReads[1].resolve({
    active: true,
    until: 610_000,
    batchId: 'b1',
    found: true,
    item: item2,
    attempt: { ...item2, route: '/v1/chat/completions', request: 'B', response: 'B-ok' },
  });
  await pB;
  pendingReads[0].resolve({
    active: true,
    until: 610_000,
    batchId: 'b1',
    found: true,
    item: item1,
    attempt: { ...item1, route: '/v1/chat/completions', request: 'A', response: 'A-stale' },
  });
  await pA;
  assert.equal(controller.getState().detailSelection.result?.attempt?.response, 'B-ok');

  // Post-stop discard
  const pLate = controller.selectDetailAttempt(ref2);
  controller.applyStatus(makeStatus({ active: false, batchId: null, until: 0 }), 12_000);
  pendingReads[2].resolve({
    active: true,
    until: 610_000,
    batchId: 'b1',
    found: true,
    item: item2,
    attempt: { ...item2, route: '/v1/chat/completions', request: 'late', response: 'late' },
  });
  await pLate;
  assert.equal(controller.getState().detailSelection.result, null);
  assert.equal(controller.getState().detailSelection.selected, null);
});

test('export selection helpers enforce selectable sides, block partial invalidation without shrinking, and format summary', () => {
  const inProgress = makeItem({ id: 'e-prog', complete: false, requestAvailable: true, responseAvailable: false });
  const bothUnsafe = makeItem({ id: 'e-unsafe', complete: true, requestUnsafe: true, requestAvailable: false, responseUnsafe: true, responseAvailable: false });
  const noBody = makeItem({ id: 'e-empty', complete: true, requestHasContent: false, requestAvailable: false, responseHasContent: false, responseAvailable: false });
  const reqOnly = makeItem({ id: 'e-req', requestId: 'r-1', attempt: 1, startedAt: '2026-01-01T00:00:01.000Z', requestAvailable: true, requestTruncated: true, responseAvailable: false, responseUnsafe: true });
  const both = makeItem({ id: 'e-both', requestId: 'r-2', attempt: 2, startedAt: '2026-01-01T00:00:02.000Z', characterId: 'char.alice', operation: 'dialogue', requestAvailable: true, responseAvailable: true, responseTruncated: true, responseInterrupted: true });

  assert.deepEqual(getSelectableSides(inProgress), []);
  assert.equal(isExportableAttempt(inProgress), false);
  assert.deepEqual(getSelectableSides(bothUnsafe), []);
  assert.equal(isExportableAttempt(bothUnsafe), false);
  assert.deepEqual(getSelectableSides(noBody), []);
  assert.equal(isExportableAttempt(noBody), false);
  assert.deepEqual(getSelectableSides(reqOnly), ['request']);
  assert.equal(isExportableAttempt(reqOnly), true);
  assert.deepEqual(getSelectableSides(both), ['request', 'response']);
  assert.equal(isExportableAttempt(both), true);

  const status = makeStatus({ active: true, batchId: 'batch-1', count: 2, items: [reqOnly, both] });
  // Empty selection invalid
  assert.deepEqual(validateExportSelection({}, status), { valid: false, invalidEntryIds: [], items: [] });

  // Valid selection preserves display order (newest group/attempt first)
  const validSel = {
    'e-req': { requestId: 'r-1', sides: ['request'] as Array<'request' | 'response'> },
    'e-both': { requestId: 'r-2', sides: ['response'] as Array<'request' | 'response'> },
  };
  const validRes = validateExportSelection(validSel, status);
  assert.equal(validRes.valid, true);
  assert.deepEqual(validRes.invalidEntryIds, []);
  assert.deepEqual(
    validRes.items.map((x) => x.entryId),
    ['e-both', 'e-req'],
  );

  const summary = buildExportSelectionSummary(validSel, status);
  assert.equal(summary.valid, true);
  assert.equal(summary.totalCount, 2);
  assert.deepEqual(
    summary.items.map((x) => ({ id: x.entryId, sides: x.sides, hasPartial: x.hasPartial, characterId: x.characterId })),
    [
      { id: 'e-both', sides: ['response'], hasPartial: true, characterId: 'char.alice' },
      { id: 'e-req', sides: ['request'], hasPartial: true, characterId: undefined },
    ],
  );

  // Partial invalidation (1 item evicted) blocks the ENTIRE export without silently shrinking
  const afterEviction = makeStatus({ active: true, batchId: 'batch-1', count: 1, items: [both] });
  const invalidRes = validateExportSelection(validSel, afterEviction);
  assert.equal(invalidRes.valid, false);
  assert.deepEqual(invalidRes.invalidEntryIds, ['e-req']);
  assert.deepEqual(invalidRes.items, []);

  // Inactive status invalidates all selected
  const inactiveRes = validateExportSelection(validSel, makeStatus({ active: false, batchId: null, items: [] }));
  assert.equal(inactiveRes.valid, false);
  assert.deepEqual(inactiveRes.invalidEntryIds.sort(), ['e-both', 'e-req']);
  assert.deepEqual(inactiveRes.items, []);
});

test('capture controller export selection defaults unselected, resets confirmation on change, and resets on batch change/stop/expiry', async () => {
  const item1 = makeItem({ id: 'e-1', batchId: 'b1', requestId: 'r-1', attempt: 1, requestAvailable: true, responseAvailable: true });
  const item2 = makeItem({ id: 'e-2', batchId: 'b1', requestId: 'r-2', attempt: 1, requestAvailable: true, responseAvailable: false, responseUnsafe: true });
  let nowMs = 10_000;
  let statusResp = makeStatus({ active: true, batchId: 'b1', until: 610_000, count: 2, items: [item1, item2] });

  const controller = createCaptureStateController({
    now: () => nowMs,
    callStatus: async () => statusResp,
    callReadAttempt: async ({ batchId, requestId, entryId }) => ({
      active: true,
      until: 610_000,
      batchId,
      found: true,
      item: makeItem({ id: entryId, batchId, requestId }),
      attempt: { ...makeItem({ id: entryId, batchId, requestId }), route: '/v1/chat/completions', request: 'req', response: 'resp' },
    }),
  });

  await controller.pollOnce();
  // Default unselected
  assert.deepEqual(controller.getState().exportSelection.selected, {});
  assert.equal(controller.getState().exportSelection.confirmOpen, false);

  // Checking an attempt defaults to all available sides
  controller.toggleExportAttempt(item1);
  assert.deepEqual(controller.getState().exportSelection.selected['e-1'], {
    requestId: 'r-1',
    sides: ['request', 'response'],
  });

  // Open confirmation, then changing a side resets confirmation cleanly
  controller.openExportConfirm();
  assert.equal(controller.getState().exportSelection.confirmOpen, true);
  controller.toggleExportSide(item1, 'request');
  assert.equal(controller.getState().exportSelection.confirmOpen, false);
  assert.deepEqual(controller.getState().exportSelection.selected['e-1'], {
    requestId: 'r-1',
    sides: ['response'],
  });

  // Toggling off the last side unchecks the attempt cleanly
  controller.toggleExportSide(item1, 'response');
  assert.equal('e-1' in controller.getState().exportSelection.selected, false);

  // Partial eviction in same active batch preserves selected id so validation blocks without shrinking
  controller.toggleExportAttempt(item1);
  controller.toggleExportAttempt(item2);
  statusResp = makeStatus({ active: true, batchId: 'b1', until: 610_000, count: 1, items: [item2] });
  await controller.pollOnce();
  const checkAfterEvict = validateExportSelection(controller.getState().exportSelection.selected, controller.getState().summary.status);
  assert.equal(checkAfterEvict.valid, false);
  assert.deepEqual(checkAfterEvict.invalidEntryIds, ['e-1']);

  // Batch change resets selection
  statusResp = makeStatus({ active: true, batchId: 'b2', until: 700_000, count: 0, items: [] });
  await controller.pollOnce();
  assert.deepEqual(controller.getState().exportSelection.selected, {});

  // Stop / expire resets selection
  const itemB2 = makeItem({ id: 'e-b2', batchId: 'b2', requestId: 'r-b2', attempt: 1 });
  statusResp = makeStatus({ active: true, batchId: 'b2', until: 700_000, count: 1, items: [itemB2] });
  await controller.pollOnce();
  controller.toggleExportAttempt(itemB2);
  assert.equal('e-b2' in controller.getState().exportSelection.selected, true);
  nowMs = 700_000;
  controller.checkExpiry(nowMs);
  assert.deepEqual(controller.getState().exportSelection.selected, {});
});

test('export bodies feedback mapping distinguishes full success, saved-cleanup-failed warning, and failures', () => {
  assert.deepEqual(resolveExportBodiesResult({ cancelled: true }), {
    feedback: { kind: 'cancelled' },
    closeConfirm: true,
    pollStatus: false,
  });

  const okRes = resolveExportBodiesResult({ ok: true, count: 2 });
  assert.deepEqual(okRes, {
    feedback: { kind: 'success', count: 2 },
    closeConfirm: true,
    pollStatus: false,
  });
  assert.deepEqual(describeExportBodiesFeedback(okRes.feedback), {
    tone: 'success',
    textKey: 'exportModelBodiesSuccess',
    count: 2,
  });

  const savedCleanupRes = resolveExportBodiesResult({ ok: true, count: 3, code: 'saved-cleanup-failed' });
  assert.deepEqual(savedCleanupRes, {
    feedback: { kind: 'saved-cleanup-failed', count: 3 },
    closeConfirm: true,
    pollStatus: false,
  });
  assert.deepEqual(describeExportBodiesFeedback(savedCleanupRes.feedback), {
    tone: 'warning',
    textKey: 'exportModelBodiesSavedCleanupFailed',
    count: 3,
  });

  const preCommitCleanupRes = resolveExportBodiesResult({ error: 'failed', code: 'cleanup-failed' });
  assert.deepEqual(preCommitCleanupRes, {
    feedback: { kind: 'cleanup-failed' },
    closeConfirm: false,
    pollStatus: false,
  });
  assert.deepEqual(describeExportBodiesFeedback(preCommitCleanupRes.feedback), {
    tone: 'error',
    textKey: 'exportCleanupFailed',
  });

  const invalidatedRes = resolveExportBodiesResult({ error: 'failed', code: 'selection-invalidated' });
  assert.deepEqual(invalidatedRes, {
    feedback: { kind: 'selection-invalidated' },
    closeConfirm: true,
    pollStatus: true,
  });
  assert.deepEqual(describeExportBodiesFeedback(invalidatedRes.feedback), {
    tone: 'warning',
    textKey: 'exportSelectionInvalidated',
  });
});

test('resolveConfirmPreviewItem strictly checks batchId, requestId, and entryId', () => {
  const exportItems: ExportSelectionSummaryItem[] = [
    {
      entryId: 'e-1',
      batchId: 'b-1',
      requestId: 'r-1',
      attempt: 1,
      startedAt: '2026-01-01T00:00:01.000Z',
      method: 'POST',
      routeCategory: 'chat/completions',
      sides: ['request'],
      requestTruncated: false,
      responseTruncated: false,
      responseExceeded: false,
      responseInterrupted: false,
      hasPartial: false,
    },
  ];
  assert.equal(resolveConfirmPreviewItem(null, exportItems), null);
  assert.equal(resolveConfirmPreviewItem({ batchId: 'b-1', requestId: 'r-1', entryId: 'e-1' }, exportItems), exportItems[0]);
  assert.equal(resolveConfirmPreviewItem({ batchId: 'b-2', requestId: 'r-1', entryId: 'e-1' }, exportItems), null);
  assert.equal(resolveConfirmPreviewItem({ batchId: 'b-1', requestId: 'r-2', entryId: 'e-1' }, exportItems), null);
  assert.equal(resolveConfirmPreviewItem({ batchId: 'b-1', requestId: 'r-1', entryId: 'e-2' }, exportItems), null);
  assert.equal(resolveConfirmPreviewItem({ batchId: 'b-1', requestId: 'r-1', entryId: 'e-1' }, []), null);
});

test('filterAttemptSides preserves canonical order and never falls back to both when empty', () => {
  assert.deepEqual(filterAttemptSides(undefined), ['request', 'response']);
  assert.deepEqual(filterAttemptSides(['request']), ['request']);
  assert.deepEqual(filterAttemptSides(['response']), ['response']);
  assert.deepEqual(filterAttemptSides(['response', 'request']), ['request', 'response']);
  assert.deepEqual(filterAttemptSides([]), []);
});

test('confirm preview clears copyStatus and preview on item switch, side change, A->B->A, and eviction', async () => {
  const itemA = makeItem({ id: 'e-a', batchId: 'b1', requestId: 'r-a', attempt: 1, requestAvailable: true, responseAvailable: true });
  const itemB = makeItem({ id: 'e-b', batchId: 'b1', requestId: 'r-b', attempt: 1, requestAvailable: true, responseAvailable: true });
  let statusResp = makeStatus({ active: true, batchId: 'b1', until: 610_000, count: 2, items: [itemA, itemB] });

  const controller = createCaptureStateController({
    now: () => 10_000,
    callStatus: async () => statusResp,
    callReadAttempt: async ({ batchId, requestId, entryId }) => ({
      active: true,
      until: 610_000,
      batchId,
      found: true,
      item: makeItem({ id: entryId, batchId, requestId }),
      attempt: {
        ...makeItem({ id: entryId, batchId, requestId }),
        route: '/v1/chat/completions',
        request: `req-${entryId}`,
        response: `resp-${entryId}`,
      },
    }),
  });

  await controller.pollOnce();
  controller.toggleExportAttempt(itemA);
  controller.toggleExportAttempt(itemB);

  // Copy in list view, then open confirm -> copyStatus must be cleared
  await controller.selectAttempt({ batchId: 'b1', requestId: 'r-a', entryId: 'e-a' });
  controller.setCopyStatus('bodyCopied');
  assert.equal(controller.getState().selection.copyStatus, 'bodyCopied');
  controller.openExportConfirm();
  assert.equal(controller.getState().selection.copyStatus, undefined);

  // Copy in confirm view, then switch to item B -> old result & copyStatus clear immediately
  controller.setCopyStatus('bodyCopied');
  const pB = controller.selectAttempt({ batchId: 'b1', requestId: 'r-b', entryId: 'e-b' });
  assert.equal(controller.getState().selection.result, null);
  assert.equal(controller.getState().selection.copyStatus, undefined);
  await pB;
  assert.equal(controller.getState().selection.result?.attempt?.id, 'e-b');

  // Switch back B -> A and modify export side -> copyStatus clears cleanly
  controller.setCopyStatus('bodyCopied');
  await controller.selectAttempt({ batchId: 'b1', requestId: 'r-a', entryId: 'e-a' });
  assert.equal(controller.getState().selection.copyStatus, undefined);
  controller.setCopyStatus('bodyCopied');
  controller.toggleExportSide(itemA, 'response');
  assert.equal(controller.getState().selection.copyStatus, undefined);

  // Remove A from export selection -> resolveConfirmPreviewItem returns null
  controller.toggleExportSide(itemA, 'request');
  const summaryAfterRemove = buildExportSelectionSummary(
    controller.getState().exportSelection.selected,
    controller.getState().summary.status,
  );
  assert.equal(resolveConfirmPreviewItem(controller.getState().selection.selected, summaryAfterRemove.items), null);

  // Evict B while selected -> immediately clears selection & preview
  controller.openExportConfirm();
  await controller.selectAttempt({ batchId: 'b1', requestId: 'r-b', entryId: 'e-b' });
  controller.setCopyStatus('bodyCopied');
  statusResp = makeStatus({
    active: true,
    batchId: 'b1',
    until: 610_000,
    count: 1,
    items: [itemA],
    evicted: [{ id: 'e-b', requestId: 'r-b', attempt: 1, startedAt: itemB.startedAt }],
  });
  await controller.pollOnce();
  assert.equal(controller.getState().selection.selected, null);
  assert.equal(controller.getState().selection.result, null);
  assert.equal(controller.getState().selection.copyStatus, undefined);
});

test('CapturedAttemptViewer and copy guard enforce allowedSides without CSS hiding', async () => {
  const catalog = diagnosticsCatalogs['zh-CN'];
  const text = (key: DiagnosticsKey) => catalog[key];
  const attempt = {
    ...makeItem({
      id: 'e-viewer',
      requestTruncated: true,
      requestUnsafe: false,
      responseTruncated: true,
      responseExceeded: true,
      responseInterrupted: true,
      responseUnsafe: true,
    }),
    route: '/v1/chat/completions',
    request: 'REQ_SENTINEL_ONLY',
    response: 'RESP_SENTINEL_ONLY',
  };

  // Omitted allowedSides -> renders both, response open by default
  const bothHtml = renderToStaticMarkup(
    React.createElement(CapturedAttemptViewer, {
      item: attempt,
      onCopyStatus: () => {},
      text,
    }),
  );
  assert.equal(bothHtml.includes(catalog.requestBody), true);
  assert.equal(bothHtml.includes(catalog.responseBody), true);
  assert.equal(bothHtml.includes('REQ_SENTINEL_ONLY'), true);
  assert.equal(bothHtml.includes(catalog.captureUnsafeNotice), true);

  // Request-only -> zero response DOM, request <details> open by default
  const reqOnlyHtml = renderToStaticMarkup(
    React.createElement(CapturedAttemptViewer, {
      item: attempt,
      allowedSides: ['request'],
      onCopyStatus: () => {},
      text,
    }),
  );
  assert.equal(reqOnlyHtml.includes(catalog.requestBody), true);
  assert.equal(reqOnlyHtml.includes('REQ_SENTINEL_ONLY'), true);
  assert.equal(reqOnlyHtml.includes(catalog.copyRequest), true);
  assert.equal(reqOnlyHtml.includes('<details open="">'), true);
  assert.equal(reqOnlyHtml.includes(catalog.responseBody), false);
  assert.equal(reqOnlyHtml.includes(catalog.copyResponse), false);
  assert.equal(reqOnlyHtml.includes(catalog.captureExceededHint), false);
  assert.equal(reqOnlyHtml.includes(catalog.captureInterruptedHint), false);
  assert.equal(reqOnlyHtml.includes(catalog.captureUnsafeNotice), false);

  // Response-only -> zero request DOM
  const respOnlyHtml = renderToStaticMarkup(
    React.createElement(CapturedAttemptViewer, {
      item: { ...attempt, responseUnsafe: false },
      allowedSides: ['response'],
      onCopyStatus: () => {},
      text,
    }),
  );
  assert.equal(respOnlyHtml.includes(catalog.responseBody), true);
  assert.equal(respOnlyHtml.includes('RESP_SENTINEL_ONLY'), true);
  assert.equal(respOnlyHtml.includes(catalog.copyResponse), true);
  assert.equal(respOnlyHtml.includes(catalog.requestBody), false);
  assert.equal(respOnlyHtml.includes('REQ_SENTINEL_ONLY'), false);
  assert.equal(respOnlyHtml.includes(catalog.copyRequest), false);

  // Explicitly empty allowedSides -> renders nothing (never falls back to both)
  const emptyHtml = renderToStaticMarkup(
    React.createElement(CapturedAttemptViewer, {
      item: attempt,
      allowedSides: [],
      onCopyStatus: () => {},
      text,
    }),
  );
  assert.equal(emptyHtml, '');

  // Neutral prompt when confirmPreviewItem is null
  const neutralHtml = renderToStaticMarkup(
    React.createElement(CaptureSelectionPreview, {
      selection: { selected: null, loading: false, readSeq: 0, result: null, error: false },
      selectedAttempt: undefined,
      allowedSides: [],
      onRetry: () => {},
      onCopyStatus: () => {},
      text,
      maxHeightClass: 'max-h-[45vh]',
    }),
  );
  assert.equal(neutralHtml.includes(catalog.captureSelectPrompt), true);
  assert.equal(neutralHtml.includes('<details'), false);
  assert.equal(neutralHtml.includes('<summary'), false);
  assert.equal(neutralHtml.includes('<pre'), false);
  assert.equal(neutralHtml.includes('<h4'), false);
  assert.equal(neutralHtml.includes('REQ_SENTINEL_ONLY'), false);
  assert.equal(neutralHtml.includes('RESP_SENTINEL_ONLY'), false);

  // Copy callback guard refuses disallowed sides before calling clipboard
  const copiedValues: string[] = [];
  const statuses: DiagnosticsKey[] = [];
  const blockedResp = await copyAllowedAttemptSide({
    side: 'response',
    allowedSides: ['request'],
    content: 'SECRET_RESP',
    writeClipboard: async (val) => {
      copiedValues.push(val);
    },
    onCopyStatus: (s) => statuses.push(s),
  });
  assert.equal(blockedResp, false);
  assert.deepEqual(copiedValues, []);
  assert.deepEqual(statuses, []);

  const blockedEmpty = await copyAllowedAttemptSide({
    side: 'request',
    allowedSides: [],
    content: 'SECRET_REQ',
    writeClipboard: async (val) => {
      copiedValues.push(val);
    },
    onCopyStatus: (s) => statuses.push(s),
  });
  assert.equal(blockedEmpty, false);
  assert.deepEqual(copiedValues, []);

  const allowedReq = await copyAllowedAttemptSide({
    side: 'request',
    allowedSides: ['request'],
    content: 'ALLOWED_REQ',
    writeClipboard: async (val) => {
      copiedValues.push(val);
    },
    onCopyStatus: (s) => statuses.push(s),
  });
  assert.equal(allowedReq, true);
  assert.deepEqual(copiedValues, ['ALLOWED_REQ']);
  assert.deepEqual(statuses, ['bodyCopied']);
});

test('direct export disk feedback retains failure reason and never interpolates IPC errors', () => {
  for (const code of ['selection-invalidated', 'window-untrusted', 'write-failed']) {
    const resolution = resolveExportBodiesResult({ code, targetState: 'empty-possible' });
    assert.equal(resolution.feedback.kind, code);
    assert.equal(resolution.pollStatus, code === 'selection-invalidated');
    assert.equal(resolution.closeConfirm, code === 'selection-invalidated');
    assert.equal(describeExportBodiesFeedback(resolution.feedback)?.detailKey, 'exportEmptyPossible');
  }
  const partial = resolveExportBodiesResult({ code: 'write-failed', targetState: 'content-possible' });
  assert.deepEqual(describeExportBodiesFeedback(partial.feedback), { tone: 'error', textKey: 'exportContentPossible' });
  for (const result of [undefined, { error: 'PRIVATE_DATA' }]) {
    const resolution = resolveExportBodiesResult(result);
    assert.deepEqual(resolution.feedback, { kind: 'failed' });
    assert.deepEqual(describeExportBodiesFeedback(resolution.feedback), { tone: 'error', textKey: 'exportUnknown' });
  }
});

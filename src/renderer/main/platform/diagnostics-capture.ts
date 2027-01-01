export const CAPTURE_WINDOW_MS = 10 * 60 * 1000;

export interface CaptureSummaryItem {
  id: string;
  batchId: string;
  requestId: string;
  attempt: number;
  startedAt: string;
  method: string;
  routeCategory: string;
  complete: boolean;
  captureFailed: boolean;
  requestHasContent: boolean;
  requestTruncated: boolean;
  requestUnsafe: boolean;
  requestAvailable: boolean;
  responseHasContent: boolean;
  responseTruncated: boolean;
  responseExceeded: boolean;
  responseInterrupted: boolean;
  responseUnsafe: boolean;
  responseAvailable: boolean;
  operation?: string;
  characterId?: string;
  status?: number;
}

export interface CaptureEvictedRef {
  id: string;
  requestId: string;
  attempt: number;
  startedAt: string;
}

export interface CaptureStatus {
  active: boolean;
  batchId: string | null;
  until: number;
  capacity: number;
  count: number;
  inProgressCount: number;
  items: CaptureSummaryItem[];
  evicted: CaptureEvictedRef[];
}

export interface CaptureAttemptRecord extends CaptureSummaryItem {
  route: string;
  request: string;
  response: string;
}

export interface CaptureReadAttemptResult {
  active: boolean;
  until: number;
  batchId: string | null;
  found: boolean;
  reason?: 'inactive' | 'batch-mismatch' | 'evicted' | 'not-found';
  item?: CaptureSummaryItem;
  attempt?: CaptureAttemptRecord;
}

export interface CaptureToggleResult {
  active: boolean;
  batchId: string | null;
  until: number;
}

export interface CaptureAttemptRef {
  batchId: string;
  requestId: string;
  entryId: string;
}

export type CaptureAttemptOutcome =
  'in-progress' | 'capture-failed' | 'partial' | 'unavailable' | 'no-body' | 'available';

export interface CaptureRequestGroup {
  requestId: string;
  latestStartedAt: string;
  operation?: string;
  characterId?: string;
  items: CaptureSummaryItem[];
}

export interface CaptureSummaryState {
  status: CaptureStatus | null;
  loaded: boolean;
  stale: boolean;
  toggling: boolean;
  error: boolean;
  toggleError: boolean;
  lastUpdatedAt: number;
  lastKnownBatchId?: string | null;
  stoppedOrExpired?: 'stopped' | 'expired' | null;
}

export interface CaptureSelectionState {
  selected: CaptureAttemptRef | null;
  loading: boolean;
  readSeq: number;
  result: CaptureReadAttemptResult | null;
  error: boolean;
  unavailableReason?: 'evicted' | 'not-found';
  copyStatus?: string;
}

export type ExportSide = 'request' | 'response';

export interface ExportSelectionEntry {
  requestId: string;
  sides: ExportSide[];
}

export type ExportSelectionMap = Record<string, ExportSelectionEntry>;

export interface ExportSelectionItem {
  entryId: string;
  requestId: string;
  sides: ExportSide[];
}

export interface ExportSelectionValidation {
  valid: boolean;
  invalidEntryIds: string[];
  items: ExportSelectionItem[];
}

export interface ExportSelectionSummaryItem {
  entryId: string;
  batchId: string;
  requestId: string;
  attempt: number;
  startedAt: string;
  method: string;
  routeCategory: string;
  characterId?: string;
  operation?: string;
  sides: ExportSide[];
  requestTruncated: boolean;
  responseTruncated: boolean;
  responseExceeded: boolean;
  responseInterrupted: boolean;
  hasPartial: boolean;
}

export interface ExportSelectionSummary {
  valid: boolean;
  totalCount: number;
  items: ExportSelectionSummaryItem[];
  invalidEntryIds: string[];
}

type ExportTargetState = 'empty-possible' | 'content-possible';

export type ExportBodiesFeedback =
  | { kind: 'success' | 'saved-cleanup-failed'; count: number }
  | {
      kind:
        | 'cancelled'
        | 'selection-invalidated'
        | 'file-exists'
        | 'write-failed'
        | 'cleanup-failed'
        | 'export-in-progress'
        | 'window-untrusted'
        | 'failed';
      targetState?: ExportTargetState;
    };

export interface ExportBodiesIpcResponse {
  targetState?: ExportTargetState;
  ok?: boolean;
  count?: number;
  cancelled?: boolean;
  error?: string;
  code?: string;
}

export interface ExportBodiesResolution {
  feedback: ExportBodiesFeedback;
  closeConfirm: boolean;
  pollStatus: boolean;
}

export type ExportBodiesNoticeTone = 'success' | 'warning' | 'error' | undefined;

export interface ExportBodiesNoticeDescriptor {
  tone: ExportBodiesNoticeTone;
  detailKey?: 'exportEmptyPossible';
  textKey:
    | 'exportUnknown'
    | 'exportEmptyWriteFailed'
    | 'exportContentPossible'
    | 'exportModelBodiesSuccess'
    | 'exportModelBodiesSavedCleanupFailed'
    | 'exportModelBodiesCancelled'
    | 'exportSelectionInvalidated'
    | 'exportFileExists'
    | 'exportWriteFailed'
    | 'exportCleanupFailed'
    | 'exportInProgress'
    | 'exportWindowUntrusted';
  count?: number;
}

export function resolveExportBodiesResult(result: ExportBodiesIpcResponse | undefined): ExportBodiesResolution {
  if (result?.cancelled) {
    return {
      feedback: { kind: 'cancelled' },
      closeConfirm: true,
      pollStatus: false,
    };
  }
  if (result?.ok && typeof result.count === 'number') {
    return {
      feedback:
        result.code === 'saved-cleanup-failed'
          ? { kind: 'saved-cleanup-failed', count: result.count }
          : { kind: 'success', count: result.count },
      closeConfirm: true,
      pollStatus: false,
    };
  }
  if (
    result?.code === 'selection-invalidated' ||
    result?.code === 'file-exists' ||
    result?.code === 'write-failed' ||
    result?.code === 'cleanup-failed' ||
    result?.code === 'export-in-progress' ||
    result?.code === 'window-untrusted'
  ) {
    const isInvalidated = result.code === 'selection-invalidated';
    return {
      feedback: result.targetState ? { kind: result.code, targetState: result.targetState } : { kind: result.code },
      closeConfirm: isInvalidated,
      pollStatus: isInvalidated,
    };
  }
  return {
    feedback: { kind: 'failed' },
    closeConfirm: false,
    pollStatus: false,
  };
}

export function describeExportBodiesFeedback(
  feedback: ExportBodiesFeedback | null,
): ExportBodiesNoticeDescriptor | null {
  if (!feedback) return null;
  const empty = 'targetState' in feedback && feedback.targetState === 'empty-possible';
  const detail = empty ? { detailKey: 'exportEmptyPossible' as const } : {};
  switch (feedback.kind) {
    case 'success':
      return { tone: 'success', textKey: 'exportModelBodiesSuccess', count: feedback.count };
    case 'saved-cleanup-failed':
      return { tone: 'warning', textKey: 'exportModelBodiesSavedCleanupFailed', count: feedback.count };
    case 'cancelled':
      return { tone: undefined, textKey: 'exportModelBodiesCancelled' };
    case 'selection-invalidated':
      return { tone: 'warning', textKey: 'exportSelectionInvalidated', ...detail };
    case 'file-exists':
      return { tone: 'warning', textKey: 'exportFileExists' };
    case 'write-failed':
      if (empty) return { tone: 'error', textKey: 'exportEmptyWriteFailed', ...detail };
      if (feedback.targetState === 'content-possible') return { tone: 'error', textKey: 'exportContentPossible' };
      return { tone: 'error', textKey: 'exportWriteFailed' };
    case 'cleanup-failed':
      return { tone: 'error', textKey: 'exportCleanupFailed' };
    case 'export-in-progress':
      return { tone: 'warning', textKey: 'exportInProgress' };
    case 'window-untrusted':
      return { tone: 'error', textKey: 'exportWindowUntrusted', ...detail };
    case 'failed':
      return { tone: 'error', textKey: 'exportUnknown' };
  }
}

export interface ExportSelectionState {
  selected: ExportSelectionMap;
  confirmOpen: boolean;
  exporting: boolean;
  feedback: ExportBodiesFeedback | null;
}

export interface CaptureState {
  summary: CaptureSummaryState;
  selection: CaptureSelectionState;
  detailSelection: CaptureSelectionState;
  exportSelection: ExportSelectionState;
}

export type TimelineCaptureMatchKind =
  | 'none'
  | 'turn-ready'
  | 'summary-unknown'
  | 'inactive'
  | 'pre-capture'
  | 'not-captured'
  | 'evicted'
  | 'matched';

export interface TimelineCaptureEventInput {
  code: string;
  utcTime: string;
  details?: Record<string, unknown>;
}

export interface TimelineCaptureSummaryInput {
  status: CaptureStatus | null;
  loaded: boolean;
  stale: boolean;
  error: boolean;
  lastKnownBatchId?: string | null;
  stoppedOrExpired?: 'stopped' | 'expired' | null;
}

export interface TimelineCaptureMatch {
  kind: TimelineCaptureMatchKind;
  attempts: CaptureSummaryItem[];
  evicted: CaptureEvictedRef[];
  stopReason?: 'stopped' | 'expired' | null;
}

export interface TimelineAttemptSummary {
  attempt: number;
  outcome: CaptureAttemptOutcome;
}

export interface CaptureControllerDeps {
  callStatus: () => Promise<CaptureStatus>;
  callReadAttempt: (input: CaptureAttemptRef) => Promise<CaptureReadAttemptResult>;
  callToggle?: (enabled: boolean) => Promise<CaptureToggleResult>;
  now?: () => number;
}

export function formatRemaining(until: number, now: number): string {
  if (!Number.isFinite(until) || !Number.isFinite(now)) return '00:00';
  const totalSeconds = Math.max(0, Math.floor((until - now) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function parseTimestamp(iso: string): number {
  const value = Date.parse(iso);
  return Number.isFinite(value) ? value : 0;
}

function compareIndexedItemsNewestFirst(
  a: { item: CaptureSummaryItem; index: number },
  b: { item: CaptureSummaryItem; index: number },
): number {
  const timeDiff = parseTimestamp(b.item.startedAt) - parseTimestamp(a.item.startedAt);
  if (timeDiff !== 0) return timeDiff;
  const attemptDiff = b.item.attempt - a.item.attempt;
  if (attemptDiff !== 0) return attemptDiff;
  return b.index - a.index;
}

export function getLatestCapturedItem(items: CaptureSummaryItem[]): CaptureSummaryItem | null {
  if (!items.length) return null;
  let best = { item: items[0], index: 0 };
  for (let i = 1; i < items.length; i++) {
    const candidate = { item: items[i], index: i };
    if (compareIndexedItemsNewestFirst(candidate, best) < 0) best = candidate;
  }
  return best.item;
}

export function groupCapturedAttempts(items: CaptureSummaryItem[]): CaptureRequestGroup[] {
  if (!items.length) return [];
  const buckets = new Map<string, Array<{ item: CaptureSummaryItem; index: number }>>();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const bucket = buckets.get(item.requestId);
    if (bucket) bucket.push({ item, index: i });
    else buckets.set(item.requestId, [{ item, index: i }]);
  }
  const groups: Array<{ group: CaptureRequestGroup; latestIndex: number }> = [];
  for (const [requestId, indexed] of buckets.entries()) {
    indexed.sort(compareIndexedItemsNewestFirst);
    const sortedItems = indexed.map((entry) => entry.item);
    const operation = sortedItems.find((entry) => entry.operation)?.operation;
    const characterId = sortedItems.find((entry) => entry.characterId)?.characterId;
    groups.push({
      group: {
        requestId,
        latestStartedAt: sortedItems[0].startedAt,
        ...(operation !== undefined ? { operation } : {}),
        ...(characterId !== undefined ? { characterId } : {}),
        items: sortedItems,
      },
      latestIndex: indexed[0].index,
    });
  }
  groups.sort((a, b) => {
    const timeDiff = parseTimestamp(b.group.latestStartedAt) - parseTimestamp(a.group.latestStartedAt);
    if (timeDiff !== 0) return timeDiff;
    return b.latestIndex - a.latestIndex;
  });
  return groups.map((entry) => entry.group);
}

export function describeAttemptOutcome(item: CaptureSummaryItem): CaptureAttemptOutcome {
  if (!item.complete) return 'in-progress';
  if (item.captureFailed) return 'capture-failed';
  const hasAnyContent = item.requestHasContent || item.responseHasContent;
  const hasAnyTruncationOrInterrupt =
    item.requestTruncated || item.responseTruncated || item.responseExceeded || item.responseInterrupted;
  if (!hasAnyContent && !hasAnyTruncationOrInterrupt) return 'no-body';
  if (hasAnyContent && !item.requestAvailable && !item.responseAvailable) return 'unavailable';
  if (
    hasAnyTruncationOrInterrupt ||
    (item.requestHasContent && !item.requestAvailable) ||
    (item.responseHasContent && !item.responseAvailable)
  ) {
    return 'partial';
  }
  return 'available';
}

export function summarizeTimelineBadgeKeys(attempts: CaptureSummaryItem[]): TimelineAttemptSummary[] {
  return [...attempts]
    .sort((a, b) => a.attempt - b.attempt || parseTimestamp(a.startedAt) - parseTimestamp(b.startedAt))
    .map((item) => ({
      attempt: item.attempt,
      outcome: describeAttemptOutcome(item),
    }));
}

export function resolveTimelineCaptureMatch(
  event: TimelineCaptureEventInput,
  summary: TimelineCaptureSummaryInput,
): TimelineCaptureMatch {
  if (event.code !== 'model.request.finished') {
    return { kind: 'none', attempts: [], evicted: [] };
  }
  if (event.details?.operation === 'turn-ready') {
    return { kind: 'turn-ready', attempts: [], evicted: [] };
  }
  if (!summary.loaded && !summary.status) {
    return { kind: 'summary-unknown', attempts: [], evicted: [] };
  }
  const status = summary.status;
  if (!status || !status.active) {
    if (summary.stale || summary.error) {
      return { kind: 'summary-unknown', attempts: [], evicted: [] };
    }
    return {
      kind: 'inactive',
      attempts: [],
      evicted: [],
      stopReason: summary.stoppedOrExpired ?? null,
    };
  }
  const rawRequestId = event.details?.requestId;
  const requestId = typeof rawRequestId === 'string' && rawRequestId.trim() ? rawRequestId : null;
  const attempts = requestId
    ? status.items
        .filter((item) => item.requestId === requestId)
        .sort((a, b) => a.attempt - b.attempt || parseTimestamp(a.startedAt) - parseTimestamp(b.startedAt))
    : [];
  const evicted = requestId
    ? status.evicted
        .filter((item) => item.requestId === requestId)
        .sort((a, b) => a.attempt - b.attempt || parseTimestamp(a.startedAt) - parseTimestamp(b.startedAt))
    : [];

  if (attempts.length > 0) {
    return { kind: 'matched', attempts, evicted };
  }
  if (evicted.length > 0) {
    return { kind: 'evicted', attempts: [], evicted };
  }
  if (summary.stale || summary.error) {
    return { kind: 'summary-unknown', attempts: [], evicted: [] };
  }
  const eventTimeMs = Date.parse(event.utcTime);
  if (status.until > 0 && Number.isFinite(eventTimeMs) && eventTimeMs < status.until - CAPTURE_WINDOW_MS) {
    return { kind: 'pre-capture', attempts: [], evicted: [] };
  }
  return { kind: 'not-captured', attempts: [], evicted: [] };
}

function toInactiveStatus(prev: CaptureStatus | null, next?: CaptureStatus | null): CaptureStatus {
  const capacity = next?.capacity ?? prev?.capacity ?? 8;
  return {
    active: false,
    batchId: null,
    until: 0,
    capacity,
    count: 0,
    inProgressCount: 0,
    items: [],
    evicted: [],
  };
}

function sameRef(a: CaptureAttemptRef | null, b: CaptureAttemptRef): boolean {
  return !!a && a.batchId === b.batchId && a.requestId === b.requestId && a.entryId === b.entryId;
}

type SelectionChannel = 'selection' | 'detailSelection';

export function getSelectableSides(item: CaptureSummaryItem): ExportSide[] {
  if (item.complete !== true) return [];
  const sides: ExportSide[] = [];
  if (item.requestAvailable === true) sides.push('request');
  if (item.responseAvailable === true) sides.push('response');
  return sides;
}

export function isExportableAttempt(item: CaptureSummaryItem): boolean {
  return item.complete === true && getSelectableSides(item).length > 0;
}

function orderedDisplayItems(status: CaptureStatus | null): CaptureSummaryItem[] {
  if (!status || !status.items.length) return [];
  return groupCapturedAttempts(status.items).flatMap((group) => group.items);
}

function normalizeSelectedSides(sides: ExportSide[], available: ExportSide[]): ExportSide[] | null {
  if (!Array.isArray(sides) || sides.length === 0 || sides.length > 2) return null;
  const unique = new Set<ExportSide>();
  for (const side of sides) {
    if ((side !== 'request' && side !== 'response') || unique.has(side) || !available.includes(side)) {
      return null;
    }
    unique.add(side);
  }
  return (['request', 'response'] as const).filter((side) => unique.has(side));
}

export function validateExportSelection(
  selected: ExportSelectionMap,
  status: CaptureStatus | null,
): ExportSelectionValidation {
  const entries = selected && typeof selected === 'object' ? Object.entries(selected) : [];
  if (!entries.length) {
    return { valid: false, invalidEntryIds: [], items: [] };
  }
  if (!status || !status.active || !status.batchId) {
    return {
      valid: false,
      invalidEntryIds: entries.map(([entryId]) => entryId),
      items: [],
    };
  }
  const byId = new Map<string, CaptureSummaryItem>();
  for (const item of status.items) {
    if (item.batchId === status.batchId) byId.set(item.id, item);
  }
  const invalidEntryIds: string[] = [];
  const validById = new Map<string, ExportSelectionItem>();

  for (const [entryId, sel] of entries) {
    const item = byId.get(entryId);
    if (!item || !sel || item.requestId !== sel.requestId || !isExportableAttempt(item)) {
      invalidEntryIds.push(entryId);
      continue;
    }
    const normalizedSides = normalizeSelectedSides(sel.sides, getSelectableSides(item));
    if (!normalizedSides) {
      invalidEntryIds.push(entryId);
      continue;
    }
    validById.set(entryId, {
      entryId,
      requestId: item.requestId,
      sides: normalizedSides,
    });
  }

  if (invalidEntryIds.length > 0 || validById.size === 0 || validById.size > 8) {
    return { valid: false, invalidEntryIds, items: [] };
  }

  const orderedItems: ExportSelectionItem[] = [];
  for (const displayItem of orderedDisplayItems(status)) {
    const match = validById.get(displayItem.id);
    if (match) orderedItems.push(match);
  }
  return {
    valid: orderedItems.length > 0 && orderedItems.length === validById.size,
    invalidEntryIds: [],
    items: orderedItems,
  };
}

export function buildExportSelectionSummary(
  selected: ExportSelectionMap,
  status: CaptureStatus | null,
): ExportSelectionSummary {
  const validation = validateExportSelection(selected, status);
  if (!status || !status.active || !status.batchId) {
    return {
      valid: false,
      totalCount: 0,
      items: [],
      invalidEntryIds: validation.invalidEntryIds,
    };
  }

  const summaryItems: ExportSelectionSummaryItem[] = [];
  for (const item of orderedDisplayItems(status)) {
    const sel = selected[item.id];
    if (!sel || item.batchId !== status.batchId || item.requestId !== sel.requestId || !isExportableAttempt(item)) {
      continue;
    }
    const sides = normalizeSelectedSides(sel.sides, getSelectableSides(item));
    if (!sides) continue;
    const reqPartial = sides.includes('request') && item.requestTruncated === true;
    const respTruncated = sides.includes('response') && item.responseTruncated === true;
    const respExceeded = sides.includes('response') && item.responseExceeded === true;
    const respInterrupted = sides.includes('response') && item.responseInterrupted === true;
    summaryItems.push({
      entryId: item.id,
      batchId: item.batchId,
      requestId: item.requestId,
      attempt: item.attempt,
      startedAt: item.startedAt,
      method: item.method,
      routeCategory: item.routeCategory,
      ...(item.characterId !== undefined ? { characterId: item.characterId } : {}),
      ...(item.operation !== undefined ? { operation: item.operation } : {}),
      sides,
      requestTruncated: reqPartial,
      responseTruncated: respTruncated,
      responseExceeded: respExceeded,
      responseInterrupted: respInterrupted,
      hasPartial: reqPartial || respTruncated || respExceeded || respInterrupted,
    });
  }

  return {
    valid: validation.valid,
    totalCount: summaryItems.length,
    items: summaryItems,
    invalidEntryIds: validation.invalidEntryIds,
  };
}

export function resolveConfirmPreviewItem(
  selected: CaptureAttemptRef | null,
  exportItems: ReadonlyArray<ExportSelectionSummaryItem>,
): ExportSelectionSummaryItem | null {
  if (!selected) return null;
  return (
    exportItems.find(
      (item) =>
        item.batchId === selected.batchId &&
        item.requestId === selected.requestId &&
        item.entryId === selected.entryId,
    ) ?? null
  );
}

export function filterAttemptSides(allowedSides: ReadonlyArray<ExportSide> | undefined): ExportSide[] {
  if (allowedSides === undefined) return ['request', 'response'];
  return (['request', 'response'] as const).filter((side) => allowedSides.includes(side));
}

function clearSelectionCopyStatus(sel: CaptureSelectionState): CaptureSelectionState {
  return sel.copyStatus !== undefined ? { ...sel, copyStatus: undefined } : sel;
}

function initialSelection(): CaptureSelectionState {
  return {
    selected: null,
    loading: false,
    readSeq: 0,
    result: null,
    error: false,
  };
}

function initialExportSelection(feedback: ExportBodiesFeedback | null = null): ExportSelectionState {
  return {
    selected: {},
    confirmOpen: false,
    exporting: false,
    feedback,
  };
}

function invalidatedExportSelection(current: ExportSelectionState): ExportSelectionState {
  const { feedback, confirmOpen, exporting } = current;
  const diskNotice = feedback && (feedback.kind === 'failed' || ('targetState' in feedback && feedback.targetState));
  return {
    ...initialExportSelection(confirmOpen && !diskNotice ? { kind: 'selection-invalidated' } : feedback),
    exporting,
  };
}

export function createCaptureStateController(deps: CaptureControllerDeps) {
  const now = deps.now ?? Date.now;
  const listeners = new Set<() => void>();
  let disposed = false;
  let statusEpoch = 0;
  let inFlightPoll: Promise<CaptureStatus | null> | null = null;

  let state: CaptureState = {
    summary: {
      status: null,
      loaded: false,
      stale: false,
      toggling: false,
      error: false,
      toggleError: false,
      lastUpdatedAt: 0,
      lastKnownBatchId: null,
      stoppedOrExpired: null,
    },
    selection: initialSelection(),
    detailSelection: initialSelection(),
    exportSelection: initialExportSelection(),
  };

  function emit() {
    for (const listener of listeners) listener();
  }

  function setState(next: CaptureState) {
    state = next;
    if (!disposed) emit();
  }

  function clearedSelection(readSeq: number, unavailableReason?: 'evicted' | 'not-found'): CaptureSelectionState {
    return {
      selected: null,
      loading: false,
      readSeq,
      result: null,
      error: false,
      ...(unavailableReason ? { unavailableReason } : {}),
      copyStatus: undefined,
    };
  }

  function hasSelectionContent(sel: CaptureSelectionState): boolean {
    return (
      sel.selected !== null ||
      sel.result !== null ||
      sel.loading ||
      sel.error ||
      sel.unavailableReason !== undefined ||
      sel.copyStatus !== undefined
    );
  }

  function reconcileSelectionOnStatus(
    sel: CaptureSelectionState,
    isActive: boolean,
    prevBatchId: string | null,
    normalized: CaptureStatus,
  ): CaptureSelectionState {
    if (!isActive || !normalized.batchId || prevBatchId !== normalized.batchId) {
      return hasSelectionContent(sel) ? clearedSelection(sel.readSeq + 1) : sel;
    }
    if (sel.selected) {
      const selected = sel.selected;
      const stillPresent = normalized.items.some((item) => item.id === selected.entryId);
      if (!stillPresent) {
        const wasEvicted = normalized.evicted.some(
          (ev) => ev.id === selected.entryId && ev.requestId === selected.requestId,
        );
        return clearedSelection(sel.readSeq + 1, wasEvicted ? 'evicted' : 'not-found');
      }
    }
    return sel;
  }

  function applyStatus(next: CaptureStatus, timestamp = now()) {
    if (disposed) return;
    const prevStatus = state.summary.status;
    const prevActive = prevStatus?.active === true;
    const prevBatchId = prevActive ? prevStatus.batchId : null;
    const isActive = next.active && !!next.batchId && next.until > timestamp;
    const normalized = isActive ? next : toInactiveStatus(prevStatus, next);

    let nextStoppedOrExpired = state.summary.stoppedOrExpired ?? null;
    if (isActive) {
      nextStoppedOrExpired = null;
    } else if (prevActive) {
      nextStoppedOrExpired = prevStatus.until > 0 && timestamp >= prevStatus.until ? 'expired' : 'stopped';
    }
    const nextLastKnownBatchId = isActive ? normalized.batchId : (prevBatchId ?? state.summary.lastKnownBatchId ?? null);
    const batchChangedOrInactive = !isActive || !normalized.batchId || prevBatchId !== normalized.batchId;
    const nextExportSelection = batchChangedOrInactive
      ? invalidatedExportSelection(state.exportSelection)
      : state.exportSelection;

    setState({
      summary: {
        ...state.summary,
        status: normalized,
        loaded: true,
        stale: false,
        error: false,
        lastUpdatedAt: timestamp,
        lastKnownBatchId: nextLastKnownBatchId,
        stoppedOrExpired: nextStoppedOrExpired,
      },
      selection: reconcileSelectionOnStatus(state.selection, isActive, prevBatchId, normalized),
      detailSelection: reconcileSelectionOnStatus(state.detailSelection, isActive, prevBatchId, normalized),
      exportSelection: nextExportSelection,
    });
  }

  function checkExpiry(timestamp = now()) {
    if (disposed) return;
    const current = state.summary.status;
    if (!current || !current.active || !current.until || timestamp < current.until) return;
    setState({
      summary: {
        ...state.summary,
        loaded: true,
        status: toInactiveStatus(current),
        lastKnownBatchId: current.batchId ?? state.summary.lastKnownBatchId ?? null,
        stoppedOrExpired: 'expired',
      },
      selection: clearedSelection(state.selection.readSeq + 1),
      detailSelection: clearedSelection(state.detailSelection.readSeq + 1),
      exportSelection: invalidatedExportSelection(state.exportSelection),
    });
  }

  function beginSelectOn(channel: SelectionChannel, ref: CaptureAttemptRef): number {
    const nextSeq = state[channel].readSeq + 1;
    setState({
      ...state,
      [channel]: {
        selected: ref,
        loading: true,
        readSeq: nextSeq,
        result: null,
        error: false,
        unavailableReason: undefined,
        copyStatus: undefined,
      },
    });
    return nextSeq;
  }

  function isCurrentReadOn(channel: SelectionChannel, seq: number, ref: CaptureAttemptRef): boolean {
    if (disposed) return false;
    if (seq !== state[channel].readSeq) return false;
    const status = state.summary.status;
    if (!status || !status.active || status.batchId !== ref.batchId) return false;
    return sameRef(state[channel].selected, ref);
  }

  function markStatusEntryEvicted(status: CaptureStatus | null, ref: CaptureAttemptRef): CaptureStatus | null {
    if (!status || status.batchId !== ref.batchId) return status;
    const idx = status.items.findIndex((item) => item.id === ref.entryId && item.requestId === ref.requestId);
    if (idx === -1) return status;
    const target = status.items[idx];
    const nextItems = status.items.filter((_, i) => i !== idx);
    const alreadyEvicted = status.evicted.some((ev) => ev.id === target.id && ev.requestId === target.requestId);
    const nextEvicted = alreadyEvicted
      ? status.evicted
      : [...status.evicted, { id: target.id, requestId: target.requestId, attempt: target.attempt, startedAt: target.startedAt }];
    return {
      ...status,
      count: nextItems.length,
      inProgressCount: nextItems.filter((item) => !item.complete).length,
      items: nextItems,
      evicted: nextEvicted,
    };
  }

  function resolveReadOn(
    channel: SelectionChannel,
    seq: number,
    ref: CaptureAttemptRef,
    result: CaptureReadAttemptResult,
  ): boolean {
    if (!isCurrentReadOn(channel, seq, ref)) return false;
    if (!result.active || result.reason === 'inactive') {
      const prev = state.summary.status;
      const stopReason = prev?.active && prev.until > 0 && now() >= prev.until ? 'expired' : 'stopped';
      setState({
        summary: {
          ...state.summary,
          loaded: true,
          status: toInactiveStatus(prev),
          lastKnownBatchId: prev?.batchId ?? state.summary.lastKnownBatchId ?? null,
          stoppedOrExpired: stopReason,
        },
        selection: clearedSelection(state.selection.readSeq + 1),
        detailSelection: clearedSelection(state.detailSelection.readSeq + 1),
        exportSelection: invalidatedExportSelection(state.exportSelection),
      });
      return true;
    }
    if (result.reason === 'batch-mismatch') {
      setState({
        ...state,
        [channel]: clearedSelection(state[channel].readSeq + 1),
      });
      return true;
    }
    if (!result.found) {
      const unavailableReason = result.reason === 'evicted' ? 'evicted' : 'not-found';
      const nextSummaryStatus =
        unavailableReason === 'evicted' ? markStatusEntryEvicted(state.summary.status, ref) : state.summary.status;
      setState({
        ...state,
        summary:
          nextSummaryStatus === state.summary.status
            ? state.summary
            : { ...state.summary, status: nextSummaryStatus },
        [channel]: {
          ...state[channel],
          loading: false,
          result: null,
          error: false,
          unavailableReason,
          copyStatus: undefined,
        },
      });
      return true;
    }
    setState({
      ...state,
      [channel]: {
        ...state[channel],
        loading: false,
        result,
        error: false,
        unavailableReason: undefined,
      },
    });
    return true;
  }

  function rejectReadOn(channel: SelectionChannel, seq: number, ref: CaptureAttemptRef): boolean {
    if (!isCurrentReadOn(channel, seq, ref)) return false;
    setState({
      ...state,
      [channel]: {
        ...state[channel],
        loading: false,
        result: null,
        error: true,
      },
    });
    return true;
  }

  async function selectAttemptOn(channel: SelectionChannel, ref: CaptureAttemptRef): Promise<void> {
    if (disposed) return;
    const seq = beginSelectOn(channel, ref);
    try {
      const result = await deps.callReadAttempt(ref);
      resolveReadOn(channel, seq, ref, result);
    } catch {
      rejectReadOn(channel, seq, ref);
    }
  }

  async function retrySelectedOn(channel: SelectionChannel): Promise<void> {
    const selected = state[channel].selected;
    if (!selected) return;
    await selectAttemptOn(channel, selected);
  }

  function clearSelectionOn(channel: SelectionChannel, unavailableReason?: 'evicted' | 'not-found') {
    if (disposed) return;
    setState({
      ...state,
      [channel]: clearedSelection(state[channel].readSeq + 1, unavailableReason),
    });
  }

  function setCopyStatusOn(channel: SelectionChannel, copyStatus?: string) {
    if (disposed) return;
    setState({
      ...state,
      [channel]: {
        ...state[channel],
        copyStatus,
      },
    });
  }

  async function pollOnce(): Promise<CaptureStatus | null> {
    if (disposed) return null;
    if (inFlightPoll) return inFlightPoll;
    const epoch = statusEpoch;
    const task = (async () => {
      try {
        const next = await deps.callStatus();
        if (disposed || epoch !== statusEpoch) return null;
        applyStatus(next, now());
        return next;
      } catch {
        if (disposed || epoch !== statusEpoch) return null;
        setState({
          ...state,
          summary: {
            ...state.summary,
            stale: true,
            error: true,
          },
        });
        return null;
      } finally {
        if (inFlightPoll === task) inFlightPoll = null;
      }
    })();
    inFlightPoll = task;
    return task;
  }

  async function toggleCapture(): Promise<void> {
    if (disposed || state.summary.toggling || !deps.callToggle) return;
    const targetEnabled = !(state.summary.status?.active === true);
    statusEpoch++;
    inFlightPoll = null;
    setState({
      ...state,
      summary: {
        ...state.summary,
        toggling: true,
        toggleError: false,
      },
    });
    let toggled: CaptureToggleResult;
    try {
      toggled = await deps.callToggle(targetEnabled);
    } catch {
      if (disposed) return;
      setState({
        ...state,
        summary: {
          ...state.summary,
          toggling: false,
          toggleError: true,
        },
      });
      return;
    }
    if (disposed) return;
    statusEpoch++;
    const postEpoch = statusEpoch;
    try {
      const refreshed = await deps.callStatus();
      if (disposed || postEpoch !== statusEpoch) return;
      applyStatus(refreshed, now());
      setState({
        ...state,
        summary: {
          ...state.summary,
          toggling: false,
          toggleError: false,
          ...(targetEnabled ? {} : { stoppedOrExpired: 'stopped' }),
        },
      });
    } catch {
      if (disposed || postEpoch !== statusEpoch) return;
      const fallback: CaptureStatus = toggled.active
        ? {
            active: true,
            batchId: toggled.batchId,
            until: toggled.until,
            capacity: state.summary.status?.capacity ?? 8,
            count: 0,
            inProgressCount: 0,
            items: [],
            evicted: [],
          }
        : toInactiveStatus(state.summary.status);
      applyStatus(fallback, now());
      setState({
        ...state,
        summary: {
          ...state.summary,
          toggling: false,
          stale: true,
          error: true,
          toggleError: false,
          ...(targetEnabled ? {} : { stoppedOrExpired: 'stopped' }),
        },
      });
    }
  }

  function cancelInFlight() {
    statusEpoch++;
    inFlightPoll = null;
    state = {
      ...state,
      selection: {
        ...state.selection,
        readSeq: state.selection.readSeq + 1,
        loading: false,
      },
      detailSelection: {
        ...state.detailSelection,
        readSeq: state.detailSelection.readSeq + 1,
        loading: false,
      },
    };
  }

  function toggleExportAttempt(item: CaptureSummaryItem) {
    if (disposed || state.exportSelection.exporting) return;
    const status = state.summary.status;
    if (!status?.active || status.batchId !== item.batchId) return;
    const current = state.exportSelection.selected;
    if (Object.hasOwn(current, item.id)) {
      const nextSelected = { ...current };
      delete nextSelected[item.id];
      setState({
        ...state,
        selection: clearSelectionCopyStatus(state.selection),
        exportSelection: {
          ...state.exportSelection,
          selected: nextSelected,
          confirmOpen: false,
          feedback: null,
        },
      });
      return;
    }
    const availableSides = getSelectableSides(item);
    if (!availableSides.length) return;
    setState({
      ...state,
      selection: clearSelectionCopyStatus(state.selection),
      exportSelection: {
        ...state.exportSelection,
        selected: {
          ...current,
          [item.id]: { requestId: item.requestId, sides: availableSides },
        },
        confirmOpen: false,
        feedback: null,
      },
    });
  }

  function toggleExportSide(item: CaptureSummaryItem, side: ExportSide) {
    if (disposed || state.exportSelection.exporting) return;
    const availableSides = getSelectableSides(item);
    if (!availableSides.includes(side)) return;
    const current = state.exportSelection.selected;
    const entry = current[item.id];
    if (!entry) return;
    const hasSide = entry.sides.includes(side);
    const nextSides = hasSide
      ? entry.sides.filter((s) => s !== side)
      : (['request', 'response'] as const).filter((s) => s === side || entry.sides.includes(s));
    const nextSelected = { ...current };
    if (nextSides.length === 0) {
      delete nextSelected[item.id];
    } else {
      nextSelected[item.id] = { requestId: entry.requestId, sides: nextSides };
    }
    setState({
      ...state,
      selection: clearSelectionCopyStatus(state.selection),
      exportSelection: {
        ...state.exportSelection,
        selected: nextSelected,
        confirmOpen: false,
        feedback: null,
      },
    });
  }

  function clearExportSelection() {
    if (disposed || state.exportSelection.exporting) return;
    setState({
      ...state,
      selection: clearSelectionCopyStatus(state.selection),
      exportSelection: initialExportSelection(),
    });
  }

  function openExportConfirm() {
    if (disposed || state.exportSelection.exporting) return;
    const check = validateExportSelection(state.exportSelection.selected, state.summary.status);
    if (!check.valid) return;
    setState({
      ...state,
      selection: clearSelectionCopyStatus(state.selection),
      exportSelection: {
        ...state.exportSelection,
        confirmOpen: true,
        feedback: null,
      },
    });
  }

  function closeExportConfirm() {
    if (disposed || state.exportSelection.exporting) return;
    if (!state.exportSelection.confirmOpen) return;
    setState({
      ...state,
      selection: clearSelectionCopyStatus(state.selection),
      exportSelection: {
        ...state.exportSelection,
        confirmOpen: false,
      },
    });
  }

  function setExporting(exporting: boolean) {
    if (disposed) return;
    setState({
      ...state,
      exportSelection: {
        ...state.exportSelection,
        exporting,
      },
    });
  }

  function setExportFeedback(feedback: ExportBodiesFeedback | null) {
    if (disposed) return;
    setState({
      ...state,
      exportSelection: {
        ...state.exportSelection,
        feedback,
      },
    });
  }

  function dispose() {
    disposed = true;
    statusEpoch++;
    inFlightPoll = null;
    state = {
      ...state,
      selection: clearedSelection(state.selection.readSeq + 1),
      detailSelection: clearedSelection(state.detailSelection.readSeq + 1),
      exportSelection: initialExportSelection(),
    };
    listeners.clear();
  }

  return {
    getState: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    applyStatus,
    checkExpiry,
    beginSelect: (ref: CaptureAttemptRef) => beginSelectOn('selection', ref),
    resolveRead: (seq: number, ref: CaptureAttemptRef, result: CaptureReadAttemptResult) =>
      resolveReadOn('selection', seq, ref, result),
    rejectRead: (seq: number, ref: CaptureAttemptRef) => rejectReadOn('selection', seq, ref),
    selectAttempt: (ref: CaptureAttemptRef) => selectAttemptOn('selection', ref),
    retrySelected: () => retrySelectedOn('selection'),
    clearSelection: () => clearSelectionOn('selection'),
    setCopyStatus: (copyStatus?: string) => setCopyStatusOn('selection', copyStatus),
    beginDetailSelect: (ref: CaptureAttemptRef) => beginSelectOn('detailSelection', ref),
    resolveDetailRead: (seq: number, ref: CaptureAttemptRef, result: CaptureReadAttemptResult) =>
      resolveReadOn('detailSelection', seq, ref, result),
    rejectDetailRead: (seq: number, ref: CaptureAttemptRef) => rejectReadOn('detailSelection', seq, ref),
    selectDetailAttempt: (ref: CaptureAttemptRef) => selectAttemptOn('detailSelection', ref),
    retryDetailSelected: () => retrySelectedOn('detailSelection'),
    clearDetailSelection: () => clearSelectionOn('detailSelection'),
    markDetailEvicted: () => clearSelectionOn('detailSelection', 'evicted'),
    setDetailCopyStatus: (copyStatus?: string) => setCopyStatusOn('detailSelection', copyStatus),
    toggleExportAttempt,
    toggleExportSide,
    clearExportSelection,
    openExportConfirm,
    closeExportConfirm,
    setExporting,
    setExportFeedback,
    pollOnce,
    toggleCapture,
    cancelInFlight,
    dispose,
  };
}

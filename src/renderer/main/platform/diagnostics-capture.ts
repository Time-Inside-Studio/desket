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
  stale: boolean;
  toggling: boolean;
  error: boolean;
  toggleError: boolean;
  lastUpdatedAt: number;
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

export interface CaptureState {
  summary: CaptureSummaryState;
  selection: CaptureSelectionState;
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

export function createCaptureStateController(deps: CaptureControllerDeps) {
  const now = deps.now ?? Date.now;
  const listeners = new Set<() => void>();
  let disposed = false;
  let statusEpoch = 0;
  let inFlightPoll: Promise<CaptureStatus | null> | null = null;

  let state: CaptureState = {
    summary: {
      status: null,
      stale: false,
      toggling: false,
      error: false,
      toggleError: false,
      lastUpdatedAt: 0,
    },
    selection: {
      selected: null,
      loading: false,
      readSeq: 0,
      result: null,
      error: false,
    },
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

  function applyStatus(next: CaptureStatus, timestamp = now()) {
    if (disposed) return;
    const isActive = next.active && !!next.batchId && next.until > timestamp;
    const normalized = isActive ? next : toInactiveStatus(state.summary.status, next);
    const prevBatchId = state.summary.status?.active ? state.summary.status.batchId : null;

    let nextSelection = state.selection;
    if (!isActive || !normalized.batchId || prevBatchId !== normalized.batchId) {
      if (
        state.selection.selected !== null ||
        state.selection.result !== null ||
        state.selection.loading ||
        state.selection.error ||
        state.selection.unavailableReason !== undefined ||
        state.selection.copyStatus !== undefined
      ) {
        nextSelection = clearedSelection(state.selection.readSeq + 1);
      }
    } else if (state.selection.selected) {
      const selected = state.selection.selected;
      const stillPresent = normalized.items.some((item) => item.id === selected.entryId);
      if (!stillPresent) {
        const wasEvicted = normalized.evicted.some(
          (ev) => ev.id === selected.entryId && ev.requestId === selected.requestId,
        );
        nextSelection = clearedSelection(state.selection.readSeq + 1, wasEvicted ? 'evicted' : 'not-found');
      }
    }

    setState({
      summary: {
        ...state.summary,
        status: normalized,
        stale: false,
        error: false,
        lastUpdatedAt: timestamp,
      },
      selection: nextSelection,
    });
  }

  function checkExpiry(timestamp = now()) {
    if (disposed) return;
    const current = state.summary.status;
    if (!current || !current.active || !current.until || timestamp < current.until) return;
    setState({
      summary: {
        ...state.summary,
        status: toInactiveStatus(current),
      },
      selection: clearedSelection(state.selection.readSeq + 1),
    });
  }

  function beginSelect(ref: CaptureAttemptRef): number {
    const nextSeq = state.selection.readSeq + 1;
    setState({
      ...state,
      selection: {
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

  function isCurrentRead(seq: number, ref: CaptureAttemptRef): boolean {
    if (disposed) return false;
    if (seq !== state.selection.readSeq) return false;
    const status = state.summary.status;
    if (!status || !status.active || status.batchId !== ref.batchId) return false;
    return sameRef(state.selection.selected, ref);
  }

  function resolveRead(seq: number, ref: CaptureAttemptRef, result: CaptureReadAttemptResult): boolean {
    if (!isCurrentRead(seq, ref)) return false;
    if (!result.active || result.reason === 'inactive') {
      setState({
        summary: {
          ...state.summary,
          status: toInactiveStatus(state.summary.status),
        },
        selection: clearedSelection(state.selection.readSeq + 1),
      });
      return true;
    }
    if (result.reason === 'batch-mismatch') {
      setState({
        ...state,
        selection: clearedSelection(state.selection.readSeq + 1),
      });
      return true;
    }
    if (!result.found) {
      setState({
        ...state,
        selection: {
          ...state.selection,
          loading: false,
          result,
          error: false,
          unavailableReason: result.reason === 'evicted' ? 'evicted' : 'not-found',
        },
      });
      return true;
    }
    setState({
      ...state,
      selection: {
        ...state.selection,
        loading: false,
        result,
        error: false,
        unavailableReason: undefined,
      },
    });
    return true;
  }

  function rejectRead(seq: number, ref: CaptureAttemptRef): boolean {
    if (!isCurrentRead(seq, ref)) return false;
    setState({
      ...state,
      selection: {
        ...state.selection,
        loading: false,
        result: null,
        error: true,
      },
    });
    return true;
  }

  async function selectAttempt(ref: CaptureAttemptRef): Promise<void> {
    if (disposed) return;
    const seq = beginSelect(ref);
    try {
      const result = await deps.callReadAttempt(ref);
      resolveRead(seq, ref, result);
    } catch {
      rejectRead(seq, ref);
    }
  }

  async function retrySelected(): Promise<void> {
    if (!state.selection.selected) return;
    await selectAttempt(state.selection.selected);
  }

  function clearSelection() {
    if (disposed) return;
    setState({
      ...state,
      selection: clearedSelection(state.selection.readSeq + 1),
    });
  }

  function setCopyStatus(copyStatus?: string) {
    if (disposed) return;
    setState({
      ...state,
      selection: {
        ...state.selection,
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
    };
  }

  function dispose() {
    disposed = true;
    statusEpoch++;
    inFlightPoll = null;
    state = {
      ...state,
      selection: clearedSelection(state.selection.readSeq + 1),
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
    beginSelect,
    resolveRead,
    rejectRead,
    selectAttempt,
    retrySelected,
    clearSelection,
    setCopyStatus,
    pollOnce,
    toggleCapture,
    cancelInFlight,
    dispose,
  };
}

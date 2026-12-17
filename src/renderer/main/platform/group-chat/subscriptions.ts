import { useEffect, useState } from 'react';
import { notify } from '../notifications';
import { chat } from './chat-api';
import type { ChatSnapshot } from './types';

export function useGroupChatSnapshot({
  expanded,
  recordsOpen,
  wantedRecord,
  showRoster,
}: {
  expanded: boolean;
  recordsOpen: boolean;
  wantedRecord: string;
  showRoster: boolean;
}) {
  const [snapshot, setSnapshot] = useState<ChatSnapshot | null>(null);
  useEffect(() => {
    if (!expanded) {
      setSnapshot(null);
      return;
    }
    let closed = false;
    let running = false;
    let again = false;
    async function refresh() {
      if (closed) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const next = await chat('view', { records: recordsOpen, recordId: wantedRecord, roster: showRoster });
        if (!closed) setSnapshot(next);
      } catch (error) {
        if (!closed) notify(error instanceof Error ? error.message : String(error), true);
      } finally {
        running = false;
        if (again) {
          again = false;
          void refresh();
        }
      }
    }
    const unsubscribe = window.platform.onChatChange(refresh);
    void refresh();
    return () => {
      closed = true;
      unsubscribe();
    };
  }, [expanded, recordsOpen, wantedRecord, showRoster]);
  return snapshot;
}

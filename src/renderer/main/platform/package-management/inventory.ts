import { useEffect, useRef, useState } from 'react';
import { packageCommand } from '../api';

export type PackageActionProps = {
  act: (action: () => Promise<void>) => Promise<void>;
  busy: boolean;
  notify: (text: string, error?: boolean) => void;
};

export type PackageRecord = {
  contentHash: string;
  activation: string;
  manifest: { packageType: string; packageId: string; name: string; version: string };
  locks: { sha256: string }[];
};

export const isActive = (record: PackageRecord) => ['active', 'running', 'stopped'].includes(record.activation);
export const packageKey = ({ manifest }: PackageRecord) => `${manifest.packageType}:${manifest.packageId}`;

export function dependencyOrder<RecordType extends PackageRecord>(records: RecordType[]): RecordType[] {
  const remaining = new Map(records.map((record) => [record.contentHash, record]));
  const ordered: RecordType[] = [];
  function visit(hash: string) {
    const record = remaining.get(hash);
    if (!record) return;
    remaining.delete(hash);
    for (const lock of record.locks) visit(lock.sha256);
    ordered.push(record);
  }
  for (const hash of remaining.keys()) visit(hash);
  return ordered;
}

export function usePackageInventory<View>(notify: (text: string, error?: boolean) => void) {
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState('');
  const serial = useRef(0);
  const locked = useRef(false);
  const live = useRef(true);

  async function refresh() {
    const generation = ++serial.current;
    setLoadError('');
    try {
      const result = await packageCommand('view');
      if (live.current && generation === serial.current) setView(result);
    } catch (error) {
      if (!live.current || generation !== serial.current) return;
      setLoadError(error instanceof Error ? error.message : String(error));
      throw error;
    }
  }

  async function act(action: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
    } finally {
      locked.current = false;
      if (live.current) {
        setBusy(false);
        await refresh().catch((error) => notify(error.message, true));
      }
    }
  }

  useEffect(() => {
    live.current = true;
    refresh().catch((error) => notify(error.message, true));
    const off = window.platform.onChange(() => {
      if (!locked.current) void refresh().catch((error) => notify(error.message, true));
    });
    return () => {
      live.current = false;
      serial.current++;
      off();
    };
  }, []);

  return { view, busy, loadError, act };
}

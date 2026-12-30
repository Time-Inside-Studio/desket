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
  availability: string;
  manifest: PackageManifest;
  locks: { sha256: string }[];
  inUse: { instanceId: string }[];
  trust: { status: string };
  diagnostic?: { code: string };
};

export type PackageManifest = {
  packageType: string;
  packageId: string;
  name: string;
  version: string;
  publisherId: string;
  permissions?: { id: string; required: boolean; purpose: string; origins?: string[] }[];
  contributions?: {
    kind: string;
    id: string;
    title: string;
    intervalMs: number;
    schedule: string;
    retry?: { maxAttempts: number; delayMs: number };
  }[];
};

export type PackageRuntime = {
  contentHash: string;
  settings?: { id: string; title: string }[];
  commands?: { id: string; title?: string; kind?: string }[];
  menus?: { id: string; title?: string; kind?: string }[];
};

export type PackageInventoryView = {
  pendingCount?: number;
  generation: number;
  targets: string[];
  storageScopes?: { target: string; label: string }[];
  readOnly?: boolean;
  error?: string;
  records: PackageRecord[];
  plugin: {
    errors: { id?: string; reason: string }[];
    publishers: { keyId: string; publisherId: string; revoked: boolean }[];
    runtime: PackageRuntime[];
  };
};

export type PackageListSelection = {
  checked: PackageRecord[];
  enabled: PackageRecord[];
  disabled: PackageRecord[];
};

export const isActive = (record: PackageRecord) => ['active', 'running', 'stopped'].includes(record.activation);
export const packageKey = ({ manifest }: PackageRecord) => `${manifest.packageType}:${manifest.packageId}`;

export function selectPackageRows(
  records: PackageRecord[],
  versions: Record<string, string>,
  typeFilter: string,
  query: string,
  characterName: (manifest: PackageManifest) => string,
) {
  const grouped = Map.groupBy(records, packageKey);
  const normalizedQuery = query.trim().toLowerCase();
  const rows = [...grouped.values()]
    .map(
      (recordsForPackage) =>
        recordsForPackage.find((record) => record.contentHash === versions[packageKey(record)]) ||
        recordsForPackage.find(isActive) ||
        recordsForPackage.at(-1)!,
    )
    .filter((record) => {
      if (typeFilter && record.manifest.packageType !== typeFilter) return false;
      if (!normalizedQuery) return true;
      const title = record.manifest.packageType === 'character' ? characterName(record.manifest) : record.manifest.name;
      return `${title} ${record.manifest.packageId}`.toLowerCase().includes(normalizedQuery);
    });
  return { grouped, rows };
}

export function getPackageListSelection(rows: PackageRecord[], selected: string[]): PackageListSelection {
  const checked = rows.filter((record) => selected.includes(record.contentHash));
  return {
    checked,
    enabled: checked.filter(isActive),
    disabled: checked.filter((record) => !isActive(record)),
  };
}

export async function runPackageBatch(
  command: 'activate' | 'deactivate' | 'uninstall',
  records: PackageRecord[],
  generation: number,
  execute: (
    command: 'activate' | 'deactivate' | 'uninstall',
    record: PackageRecord,
    generation: number,
  ) => Promise<number>,
  onActivated: (record: PackageRecord) => void,
  onUninstalled: (record: PackageRecord) => void,
) {
  const ordered = dependencyOrder(records);
  if (command !== 'activate') ordered.reverse();
  let currentGeneration = generation;
  const failed: string[] = [];
  for (const record of ordered) {
    try {
      currentGeneration = await execute(command, record, currentGeneration);
      if (command === 'activate') onActivated(record);
      if (command === 'uninstall') onUninstalled(record);
    } catch (error) {
      failed.push(
        `${record.manifest.name} ${record.manifest.version}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }
  return failed;
}

export function dependencyOrder<RecordType extends Pick<PackageRecord, 'contentHash' | 'locks'>>(
  records: RecordType[],
): RecordType[] {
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

export function usePackageInventory(notify: (text: string, error?: boolean) => void) {
  const [view, setView] = useState<PackageInventoryView | null>(null);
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

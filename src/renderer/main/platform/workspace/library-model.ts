import { localizedCollectionName, localizedRoleName } from '../../../shared/i18n';
import type { CharacterVersion } from '../character-card';

export type LibraryItem = CharacterVersion & {
  groupId: string;
  originalName?: string;
  current?: boolean;
  presentation?: {
    collectionId?: string;
    collectionName?: string;
    localized?: Record<string, { name?: string; collectionName?: string }>;
  };
};
export type LaunchHistory = { characterId: string; version?: string; startedAt: number };
export type LibraryView = {
  items: LibraryItem[];
  groups: { id: string; name: string; originalName?: string }[];
  libraryAvailable?: boolean;
  collectionRevision: number;
};

export function localizeLibrary<View extends LibraryView>(view: View, language: string, ungrouped: string) {
  if (!view) return view;
  const items = view.items?.map((item) => ({
    ...item,
    originalName: item.originalName || item.name,
    name: localizedRoleName(item, language),
  }));
  const groups = view.groups?.map((group) => {
    const originalName = group.originalName || group.name;
    const source = items?.find(
      (item) =>
        item.groupId === group.id &&
        item.presentation?.collectionId === group.id &&
        item.presentation.collectionName === originalName &&
        localizedCollectionName(item, language),
    );
    return {
      ...group,
      originalName,
      name: group.id === 'ungrouped' ? ungrouped : localizedCollectionName(source, language) || originalName,
    };
  });
  return { ...view, items, groups };
}

export function filterLibrary(groups: LibraryItem[][], group: string, query: string) {
  const normalized = query.trim().toLowerCase();
  return Map.groupBy(
    groups.filter(
      ([role]) =>
        (!group || role.groupId === group) && `${role.name} ${role.characterId}`.toLowerCase().includes(normalized),
    ),
    ([role]) => role.groupId,
  );
}

export function selectedVersion(rows: Pick<LibraryItem, 'version' | 'current'>[], requested?: string) {
  return (rows.find((row) => row.version === requested) ?? rows.find((row) => row.current) ?? rows[0]).version;
}

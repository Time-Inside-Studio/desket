export const CHARACTER_BACKUP_GROUPS = ['state', 'companion', 'library', 'worldbook', 'art', 'journal'] as const;
export type CharacterBackupGroup = (typeof CHARACTER_BACKUP_GROUPS)[number];
export type CharacterBackupRequest =
  | ['inventory' | 'preview']
  | ['export', { groups: CharacterBackupGroup[] }]
  | ['restore', { groups: CharacterBackupGroup[]; token: string }];

export function isCharacterBackupRequest(command: unknown, input: unknown): boolean {
  if (command === 'inventory' || command === 'preview') return input == null;
  if ((command !== 'export' && command !== 'restore') || !input || typeof input !== 'object' || Array.isArray(input))
    return false;
  const value = input as Record<string, unknown>;
  if (Object.keys(value).some((key) => key !== 'groups' && (command !== 'restore' || key !== 'token'))) return false;
  if (
    !Array.isArray(value.groups) ||
    value.groups.length > CHARACTER_BACKUP_GROUPS.length ||
    new Set(value.groups).size !== value.groups.length ||
    !value.groups.every(
      (group) => typeof group === 'string' && CHARACTER_BACKUP_GROUPS.includes(group as CharacterBackupGroup),
    )
  )
    return false;
  return command === 'export' || (typeof value.token === 'string' && /^[a-f0-9-]{1,128}$/i.test(value.token));
}

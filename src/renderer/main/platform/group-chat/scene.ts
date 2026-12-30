import type { ChatBackdrop, ChatParticipant, ChatSurface } from './types';

export function getSceneRoles(roles: ChatParticipant[], scene?: ChatBackdrop): ChatParticipant[] {
  if (!scene?.collectionId) return roles;
  return roles.filter(
    (role) => role.collectionId === scene.collectionId && (!scene.seats || scene.seats.includes(role.characterId)),
  );
}

export function getTextParticipantIds({
  surface,
  participants,
  scene,
  sceneId,
  stageSelections,
  savedIds,
  roles,
}: {
  surface?: ChatSurface;
  participants?: ChatParticipant[];
  scene?: ChatBackdrop;
  sceneId?: string;
  stageSelections: Record<string, string[]>;
  savedIds: string[];
  roles: ChatParticipant[];
}): string[] {
  const ids =
    surface === 'window'
      ? (participants || []).map((role) => role.characterId)
      : scene?.collectionId && sceneId
        ? (stageSelections[sceneId] ?? savedIds)
        : savedIds;
  return ids.filter((id) => roles.some((role) => role.characterId === id));
}

export function isSceneGroupValid({
  ids,
  capacity,
  requiredCast,
  roles,
}: {
  ids: string[];
  capacity: number;
  requiredCast: string[];
  roles: ChatParticipant[];
}): boolean {
  return (
    ids.length >= 2 &&
    ids.length <= capacity &&
    requiredCast.every((id) => ids.includes(id)) &&
    ids.every((id) => roles.find((role) => role.characterId === id)?.eligible)
  );
}

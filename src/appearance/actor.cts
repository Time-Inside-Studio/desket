type ActorIdentity = { characterName?: unknown; otherNames?: unknown[] };

// A local ownership veto for explicit named targets, independent of model intent.
export function otherTarget(text: unknown, identity: ActorIdentity = {}): boolean {
  const value = String(text || '').normalize('NFKC');
  return (identity.otherNames || []).some(
    (name) => typeof name === 'string' && name.length > 0 && value.includes(name) && name !== identity.characterName,
  );
}

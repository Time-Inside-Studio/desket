type CatalogLabel = { name: string; localizedNames?: Record<string, string> };

export function localizedCatalogLabel(item: CatalogLabel, language: string) {
  const names = item.localizedNames;
  return names && Object.hasOwn(names, language) && names[language] ? names[language] : item.name;
}

export function localizedSpeakerName(
  line: { kind?: string; speaker?: string; name: string },
  participants: Array<CatalogLabel & { characterId: string }> | undefined,
  language: string,
  you: string,
) {
  if (line.kind === 'user' && line.speaker === 'user' && line.name === '你') return you;
  if (line.kind !== 'assistant') return line.name;
  const person = participants?.find((item) => item.characterId === line.speaker && item.name === line.name);
  return person ? localizedCatalogLabel(person, language) : line.name;
}

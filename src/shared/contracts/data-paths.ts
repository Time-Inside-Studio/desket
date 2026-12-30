function normalize(file: string) {
  return String(file).replaceAll('\\', '/');
}

export function profileMetadataPath(file: string) {
  return /(?:^|\/)platform-profiles(?:[.-][^/]*)?(?:\/|$)/i.test(normalize(file));
}

export function extendedMemoryPath(file: string) {
  return /(?:^|\/)(?:model-routing-v1\.json|memory-catalog-v1\.json|memory-index-v1)(?:[./-]|$)|\.pet-memory-backup(?:[.-].*)?$/i.test(
    normalize(file),
  );
}

export function updateRecoveryPath(file: string) {
  return /(?:^|\/)update-(?:install|staging|transactions|selection|health|source|state)(?:[.-][^/]*)?(?:\/|$)/i.test(
    normalize(file),
  );
}

export function storyDataPath(file: string) {
  const value = normalize(file);
  if (/(?:^|\/)src\/story-studio\//i.test(value)) return false;
  return (
    /(?:^|\/)(?:story-studio|desketstorystudio)(?:[.-][^/]*)?\//i.test(value) ||
    /\.pet-(?:project|story(?:-backup)?)(?:[.-].*)?$/i.test(value)
  );
}

export function multiChatPath(file: string) {
  return /(?:^|\/)multi-chat(?:[.-][^/]*)?(?:\/|$)|\.pet-multi-chat-backup(?:[.-].*)?$/i.test(normalize(file));
}

export function graphViewPath(file: string) {
  return /(?:^|\/)graph-views\.json(?:[./-]|$)/i.test(normalize(file));
}

export function packageDataPath(file: string) {
  return /(?:^|\/)package-manager(?:[.-][^/]*)?(?:\/|$)|\.(?:petpkg|pet-package-snapshot|pet-plugin-data-backup)(?:[.-].*)?$/i.test(
    normalize(file),
  );
}

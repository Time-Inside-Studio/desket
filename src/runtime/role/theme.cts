type Artwork = Record<string, string>;
type Theme = { tokens?: Record<string, string>; resources?: Artwork; desktop?: { badge?: string; actions?: Artwork } };
type Presentation = { collectionId?: string; badge?: string; toolbarActions?: Artwork };
interface ThemePorts {
  platformContent?: { groupFor(characterId: string, presentation: Presentation): string | undefined };
  characterPack: { manifest: { characterId: string; presentation: Presentation }; file(relative: string): string };
  characterLibrary: {
    collectionSceneCatalog?(group?: string): { scenes: unknown[]; defaults?: unknown } | null;
    collectionTheme?(group: string): Theme | null;
    collectionRole?(id: string, version: string): unknown;
    resolve(id: string, version: string): unknown;
  };
  settingsVersion?: string;
}

function createTheme({ platformContent, characterPack, characterLibrary, settingsVersion }: ThemePorts) {
  function sceneCatalog() {
    const groupId =
      platformContent?.groupFor(characterPack.manifest.characterId, characterPack.manifest.presentation) ||
      characterPack.manifest.presentation.collectionId;
    const collection = characterLibrary.collectionSceneCatalog?.(groupId);
    return require('./scenario-backdrops.cjs').createCatalog(
      collection?.scenes || [],
      characterPack,
      collection?.defaults,
    );
  }
  function activeCollectionTheme() {
    const { characterId, presentation } = characterPack.manifest;
    const groupId = platformContent?.groupFor(characterId, presentation) || presentation.collectionId;
    return groupId ? characterLibrary.collectionTheme?.(groupId) : null;
  }
  function characterWindowTheme() {
    const { resolvePanelTheme, load } = require('./platform/ui-theme.cjs');
    const { characterId } = characterPack.manifest;
    return resolvePanelTheme(characterPack, activeCollectionTheme, () => {
      const pack = settingsVersion
        ? (characterLibrary.collectionRole?.(characterId, settingsVersion) ??
          characterLibrary.resolve(characterId, settingsVersion))
        : characterPack;
      return load(pack).theme;
    });
  }
  function floatingTheme() {
    try {
      return activeCollectionTheme();
    } catch {
      return null;
    }
  }
  function conversationColors() {
    const tokens = floatingTheme()?.tokens;
    if (!tokens) return;
    const { accent, background, foreground, muted } = tokens;
    return { accent, background, foreground, muted };
  }
  function toolbarArtwork() {
    const theme = floatingTheme();
    const media = Reflect.get(globalThis, Symbol.for('desket.host'))?.media;
    const collectionImage = (id?: string) => id ? media?.nativeFile(theme?.resources?.[id]) : undefined;
    const { badge, toolbarActions } = characterPack.manifest.presentation;
    const roleImage = (relative?: string) => {
      if (relative)
        try {
          return characterPack.file(relative);
        } catch {}
    };
    const images = (entries: Artwork | undefined, resolve: (id: string) => unknown) =>
      Object.fromEntries(Object.entries(entries || {}).map(([action, ref]) => [action, resolve(ref)]));
    return {
      collectionBadge: collectionImage(theme?.desktop?.badge),
      roleBadge: roleImage(badge),
      collectionActions: images(theme?.desktop?.actions, collectionImage),
      roleActions: images(toolbarActions, roleImage),
    };
  }
  return { toolbarArtwork, conversationColors, sceneCatalog, characterWindowTheme };
}
module.exports = { createTheme };

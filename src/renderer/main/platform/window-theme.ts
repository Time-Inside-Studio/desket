import { accentProperties, deriveThemePalette } from './theme-palette';

export type WindowTheme = {
  id: string;
  tokens?: { accent?: string; background?: string; foreground?: string; muted?: string; font?: string };
  components?: { surface?: string; button?: string; card?: string };
  resources: Record<string, string>;
};

export function windowThemeStyle(theme: WindowTheme): Record<string, string> {
  const { accent, background, foreground, muted, font } = theme.tokens ?? {};
  const surface = theme.components?.surface;
  const palette = deriveThemePalette(accent, background, surface);
  const light = palette ? accentProperties(palette.light) : {};
  const dark: Record<string, string> = palette ? accentProperties(palette.dark) : {};
  return {
    ...Object.fromEntries(Object.entries(light).map(([key, value]) => [key, `light-dark(${value}, ${dark[key]})`])),
    ...(palette ? { '--ring': 'var(--primary)' } : {}),
    ...(background
      ? { '--background': `light-dark(${background}, color-mix(in srgb, ${background} 10%, #18181c))` }
      : {}),
    ...(foreground
      ? { '--foreground': `light-dark(${foreground}, color-mix(in srgb, ${foreground} 10%, #ededf2))` }
      : {}),
    ...(muted ? { '--muted-foreground': `light-dark(${muted}, color-mix(in srgb, ${muted} 10%, #aaaab8))` } : {}),
    ...(font ? { '--role-theme-font': `"pet-theme-${theme.id}"` } : {}),
  };
}

type WindowPresentation = {
  currentRoleTheme(): Promise<WindowTheme | null>;
};

export function applyWindowTheme() {
  const api = (window as Window & { desket?: WindowPresentation }).desket;
  if (!api) return;
  const root = document.documentElement;
  void api
    .currentRoleTheme()
    .then(async (theme) => {
      if (!theme) return;
      const properties = windowThemeStyle(theme);
      const font = theme.tokens?.font;
      for (const [key, value] of Object.entries(properties)) root.style.setProperty(key, value);
      if (theme.tokens?.background) root.style.setProperty('--role-theme-background', 'var(--background)');
      root.dataset.roleButton = theme.components?.button ?? 'default';
      root.dataset.roleCard = theme.components?.card ?? 'default';
      root.dataset.roleSurface = theme.components?.surface ?? 'default';
      if (font) {
        try {
          const face = new FontFace(`pet-theme-${theme.id}`, `url("${theme.resources[font]}")`);
          document.fonts.add(await face.load());
        } catch {
          root.style.removeProperty('--role-theme-font');
        }
      }
    })
    .catch(() => {});
}

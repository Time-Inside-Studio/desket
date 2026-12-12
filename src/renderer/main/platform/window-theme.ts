import { accentProperties, deriveThemePalette } from './theme-palette';

type WindowTheme = {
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
    ...(background ? { '--background': `light-dark(${background}, color-mix(in srgb, ${background} 10%, #18181c))` } : {}),
    ...(foreground ? { '--foreground': `light-dark(${foreground}, color-mix(in srgb, ${foreground} 10%, #ededf2))` } : {}),
    ...(muted ? { '--muted-foreground': `light-dark(${muted}, color-mix(in srgb, ${muted} 10%, #aaaab8))` } : {}),
    ...(surface === 'worksite' ? { '--card': 'light-dark(#fffbf0, #3a3329)', '--border': 'light-dark(#cfbc99, #716147)' } : {}),
    ...(surface === 'paper' ? { '--card': 'light-dark(#f6f0df, #302a22)', '--border': 'light-dark(#ddcfb6, #695a45)' } : {}),
    ...(font ? { '--role-theme-font': `"pet-theme-${theme.id}"` } : {}),
  };
}

type WindowPresentation = {
  currentRoleTheme(): Promise<WindowTheme | null>;
  panelAppearance(): Promise<'light' | 'dark' | null>;
  onPanelAppearance(listener: (appearance: 'light' | 'dark') => void): () => void;
};

export function applyWindowTheme() {
  const api = (window as Window & { desket?: WindowPresentation }).desket;
  if (!api) return;
  const root = document.documentElement;
  const setAppearance = (appearance: 'light' | 'dark') => { root.dataset.platformAppearance = appearance; };
  const unsubscribe = api.onPanelAppearance(setAppearance);
  window.addEventListener('pagehide', unsubscribe, { once: true });
  void api.panelAppearance().then((appearance) => {
    if (appearance) setAppearance(appearance);
  }).catch(() => {});
  void api.currentRoleTheme().then(async (theme) => {
    if (!theme) return;
    const properties = windowThemeStyle(theme);
    const font = theme.tokens?.font;
    if (font) {
      try {
        const face = new FontFace(`pet-theme-${theme.id}`, `url("${theme.resources[font]}")`);
        document.fonts.add(await face.load());
      } catch {
        delete properties['--role-theme-font'];
      }
    }
    for (const [key, value] of Object.entries(properties)) root.style.setProperty(key, value);
    if (theme.tokens?.background) root.style.setProperty('--role-theme-background', 'var(--background)');
    if (properties['--role-theme-font']) root.style.setProperty('--ui-font', 'var(--role-theme-font), Geist, sans-serif');
    root.dataset.roleButton = theme.components?.button ?? 'default';
    root.dataset.roleCard = theme.components?.card ?? 'default';
  }).catch(() => {});
}

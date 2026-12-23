import {
  accentProperties,
  deriveCounterpartAccent,
  deriveThemePalettePair,
  normalizeHex,
} from '../main/platform/theme-palette';

export type AppearanceMode = 'light' | 'dark';

export interface ThemeAccentPreset {
  id: string;
  label: string;
  labelEn: string;
  source: string;
  light: string;
  dark: string;
}

export interface ThemeAccentPreference {
  mode: 'preset' | 'custom';
  presetId: string;
  customLight: string;
  customDark: string;
  customAutoPair: boolean;
  customAnchor: AppearanceMode;
}

export interface ThemeAccentPair {
  light: string;
  dark: string;
}

export const themeAccentKey = 'desket.platform.themeAccent';
export const defaultThemeAccentLight = '#3B322C';
export const defaultThemeAccentDark = '#DDD2C4';

export const THEME_ACCENT_PRESETS: readonly ThemeAccentPreset[] = [
  {
    id: 'default',
    label: '暖碳石墨',
    labelEn: 'Warm Charcoal',
    source: 'Desket',
    light: '#3B322C',
    dark: '#DDD2C4',
  },
  {
    id: 'desket-caramel',
    label: '暖棕',
    labelEn: 'Caramel',
    source: 'Desket',
    light: '#9B5722',
    dark: '#E4A972',
  },
  {
    id: 'desket-indigo',
    label: '靛蓝',
    labelEn: 'Indigo',
    source: 'Desket',
    light: '#4849CD',
    dark: '#A6ACFF',
  },
  {
    id: 'tailwind-blue',
    label: '晴空蓝',
    labelEn: 'Blue',
    source: 'Tailwind Blue',
    light: '#2563EB',
    dark: '#60A5FA',
  },
  {
    id: 'tailwind-sky',
    label: '天青',
    labelEn: 'Sky',
    source: 'Tailwind Sky',
    light: '#0369A1',
    dark: '#38BDF8',
  },
  {
    id: 'tailwind-teal',
    label: '青碧',
    labelEn: 'Teal',
    source: 'Tailwind Teal',
    light: '#0F766E',
    dark: '#2DD4BF',
  },
  {
    id: 'tailwind-emerald',
    label: '翡翠绿',
    labelEn: 'Emerald',
    source: 'Tailwind Emerald',
    light: '#047857',
    dark: '#34D399',
  },
  {
    id: 'tailwind-amber',
    label: '琥珀金',
    labelEn: 'Amber',
    source: 'Tailwind Amber',
    light: '#B45309',
    dark: '#FBBF24',
  },
  {
    id: 'tailwind-orange',
    label: '暖橙',
    labelEn: 'Orange',
    source: 'Tailwind Orange',
    light: '#C2410C',
    dark: '#FB923C',
  },
  {
    id: 'tailwind-rose',
    label: '玫瑰红',
    labelEn: 'Rose',
    source: 'Tailwind Rose',
    light: '#BE123C',
    dark: '#FB7185',
  },
  {
    id: 'tailwind-violet',
    label: '紫罗兰',
    labelEn: 'Violet',
    source: 'Tailwind Violet',
    light: '#7C3AED',
    dark: '#A78BFA',
  },
  {
    id: 'shadcn-zinc',
    label: '极简石墨',
    labelEn: 'Zinc',
    source: 'shadcn/ui Zinc',
    light: '#18181B',
    dark: '#FAFAFA',
  },
] as const;

export const DEFAULT_THEME_ACCENT_PREFERENCE: ThemeAccentPreference = {
  mode: 'preset',
  presetId: 'default',
  customLight: defaultThemeAccentLight,
  customDark: defaultThemeAccentDark,
  customAutoPair: true,
  customAnchor: 'light',
};

const accentPropertyKeys = [
  '--primary',
  '--primary-foreground',
  '--primary-fill',
  '--primary-fill-foreground',
  '--primary-fill-hover',
  '--selection',
] as const;

const listeners = new Set<() => void>();

export function subscribeThemeAccent(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === themeAccentKey) listener();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function notifyThemeAccentChange() {
  for (const listener of listeners) listener();
}

export function sanitizeThemeAccentPreference(raw: unknown): ThemeAccentPreference {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_THEME_ACCENT_PREFERENCE };
  const record = raw as Record<string, unknown>;
  const mode = record.mode === 'custom' ? 'custom' : 'preset';
  const presetId =
    typeof record.presetId === 'string' && THEME_ACCENT_PRESETS.some((item) => item.id === record.presetId)
      ? record.presetId
      : 'default';
  const customAnchor: AppearanceMode = record.customAnchor === 'dark' ? 'dark' : 'light';
  const customAutoPair = typeof record.customAutoPair === 'boolean' ? record.customAutoPair : true;
  const customLight = normalizeHex(record.customLight) ?? defaultThemeAccentLight;
  const customDark = normalizeHex(record.customDark) ?? defaultThemeAccentDark;
  return { mode, presetId, customLight, customDark, customAutoPair, customAnchor };
}

export function readThemeAccent(): ThemeAccentPreference {
  try {
    const raw = localStorage.getItem(themeAccentKey);
    if (!raw) return { ...DEFAULT_THEME_ACCENT_PREFERENCE };
    return sanitizeThemeAccentPreference(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_THEME_ACCENT_PREFERENCE };
  }
}

export function writeThemeAccent(preference: ThemeAccentPreference): ThemeAccentPreference {
  const clean = sanitizeThemeAccentPreference(preference);
  try {
    localStorage.setItem(themeAccentKey, JSON.stringify(clean));
  } catch {
    // Live accent still applies even if storage is unavailable.
  }
  notifyThemeAccentChange();
  return clean;
}

export function resolveThemeAccentPair(preference: ThemeAccentPreference): ThemeAccentPair {
  if (preference.mode === 'preset') {
    const preset = THEME_ACCENT_PRESETS.find((item) => item.id === preference.presetId) ?? THEME_ACCENT_PRESETS[0];
    return { light: preset.light, dark: preset.dark };
  }
  if (preference.customAutoPair) {
    if (preference.customAnchor === 'dark') {
      const dark = normalizeHex(preference.customDark) ?? defaultThemeAccentDark;
      const light = deriveCounterpartAccent(dark, 'light') ?? defaultThemeAccentLight;
      return { light, dark };
    }
    const light = normalizeHex(preference.customLight) ?? defaultThemeAccentLight;
    const dark = deriveCounterpartAccent(light, 'dark') ?? defaultThemeAccentDark;
    return { light, dark };
  }
  return {
    light: normalizeHex(preference.customLight) ?? defaultThemeAccentLight,
    dark: normalizeHex(preference.customDark) ?? defaultThemeAccentDark,
  };
}

export function applyThemeAccentPair(pair: ThemeAccentPair | null, appearance: AppearanceMode, target?: HTMLElement) {
  const root = target ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!root) return null;
  if (!pair) {
    for (const key of accentPropertyKeys) root.style.removeProperty(key);
    return null;
  }
  const palette = deriveThemePalettePair(pair.light, pair.dark);
  if (!palette) return null;
  const props = accentProperties(appearance === 'dark' ? palette.dark : palette.light);
  for (const [key, value] of Object.entries(props)) {
    root.style.setProperty(key, value);
  }
  return palette;
}

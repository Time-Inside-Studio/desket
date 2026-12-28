export type FontPresetId = 'default' | 'system' | 'serif' | 'mono';
export type FontSizeScaleId = 'compact' | 'default' | 'comfortable' | 'large' | 'xlarge';

export interface TypographyPreference {
  fontMode: 'preset' | 'system';
  fontPreset: FontPresetId;
  systemFontFamily: string;
  fontSize: FontSizeScaleId;
}

export const typographyKey = 'desket.platform.typography';

export const DEFAULT_TYPOGRAPHY_PREFERENCE: TypographyPreference = {
  fontMode: 'preset',
  fontPreset: 'default',
  systemFontFamily: '',
  fontSize: 'default',
};

const FALLBACK_FONT_CHAIN =
  'Geist, -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", sans-serif';

export const FONT_PRESETS: readonly { id: FontPresetId; stack: string }[] = [
  {
    id: 'default',
    stack: FALLBACK_FONT_CHAIN,
  },
  {
    id: 'system',
    stack: `-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei UI", "Segoe UI", ${FALLBACK_FONT_CHAIN}`,
  },
  {
    id: 'serif',
    stack: `"Source Han Serif SC", "Noto Serif SC", "Songti SC", "STSong", Georgia, ${FALLBACK_FONT_CHAIN}`,
  },
  {
    id: 'mono',
    stack: `"JetBrains Mono", "Cascadia Mono", "SFMono-Regular", Consolas, ${FALLBACK_FONT_CHAIN}`,
  },
] as const;

type TypographySizeToken =
  | '--ui-detail'
  | '--ui-micro'
  | '--ui-caption'
  | '--ui-body'
  | '--ui-reading'
  | '--ui-heading'
  | '--ui-title'
  | '--ui-display';

type TypographyControlHeightToken = '--ui-compact-height' | '--ui-small-height' | '--ui-field-height';

export const FONT_SIZE_SCALES: readonly {
  id: FontSizeScaleId;
  ratio: number;
  tokens: Record<TypographySizeToken, string>;
  controlHeights?: Partial<Record<TypographyControlHeightToken, string>>;
}[] = [
  {
    id: 'compact',
    ratio: 0.9,
    tokens: {
      '--ui-detail': '10px',
      '--ui-micro': '10px',
      '--ui-caption': '11px',
      '--ui-body': '12px',
      '--ui-reading': '13px',
      '--ui-heading': '14px',
      '--ui-title': '17px',
      '--ui-display': '22px',
    },
  },
  {
    id: 'default',
    ratio: 1,
    tokens: {
      '--ui-detail': '10px',
      '--ui-micro': '11px',
      '--ui-caption': '12px',
      '--ui-body': '13px',
      '--ui-reading': '14px',
      '--ui-heading': '15px',
      '--ui-title': '18px',
      '--ui-display': '24px',
    },
  },
  {
    id: 'comfortable',
    ratio: 1.1,
    tokens: {
      '--ui-detail': '11px',
      '--ui-micro': '12px',
      '--ui-caption': '13px',
      '--ui-body': '14px',
      '--ui-reading': '15.5px',
      '--ui-heading': '16.5px',
      '--ui-title': '19px',
      '--ui-display': '25.5px',
    },
  },
  {
    id: 'large',
    ratio: 1.22,
    tokens: {
      '--ui-detail': '12px',
      '--ui-micro': '13px',
      '--ui-caption': '14.5px',
      '--ui-body': '16px',
      '--ui-reading': '17px',
      '--ui-heading': '18px',
      '--ui-title': '20.5px',
      '--ui-display': '27px',
    },
    controlHeights: {
      '--ui-compact-height': '32px',
      '--ui-small-height': '34px',
      '--ui-field-height': '38px',
    },
  },
  {
    id: 'xlarge',
    ratio: 1.35,
    tokens: {
      '--ui-detail': '13px',
      '--ui-micro': '14px',
      '--ui-caption': '16px',
      '--ui-body': '17.5px',
      '--ui-reading': '19px',
      '--ui-heading': '20px',
      '--ui-title': '22px',
      '--ui-display': '29px',
    },
    controlHeights: {
      '--ui-compact-height': '34px',
      '--ui-small-height': '36px',
      '--ui-field-height': '40px',
    },
  },
] as const;

const SIZE_TOKEN_KEYS: readonly TypographySizeToken[] = [
  '--ui-detail',
  '--ui-micro',
  '--ui-caption',
  '--ui-body',
  '--ui-reading',
  '--ui-heading',
  '--ui-title',
  '--ui-display',
];

const CONTROL_HEIGHT_TOKEN_KEYS: readonly TypographyControlHeightToken[] = [
  '--ui-compact-height',
  '--ui-small-height',
  '--ui-field-height',
];

const MAX_FONT_FAMILY_LENGTH = 128;

function sanitizeFontFamily(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let result = '';
  for (let index = 0; index < raw.length; index++) {
    const code = raw.charCodeAt(index);
    const char = raw[index];
    if (code <= 0x1f || code === 0x7f || char === ';' || char === '{' || char === '}' || char === '\\') {
      continue;
    }
    result += char;
  }
  return result.trim().slice(0, MAX_FONT_FAMILY_LENGTH).trim();
}

const listeners = new Set<() => void>();

export function subscribeTypography(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === typographyKey) listener();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

function notifyTypographyChange() {
  for (const listener of listeners) listener();
}

export function sanitizeTypographyPreference(raw: unknown): TypographyPreference {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_TYPOGRAPHY_PREFERENCE };
  const record = raw as Record<string, unknown>;
  const fontPreset: FontPresetId =
    typeof record.fontPreset === 'string' && FONT_PRESETS.some((item) => item.id === record.fontPreset)
      ? (record.fontPreset as FontPresetId)
      : 'default';
  const fontSize: FontSizeScaleId =
    typeof record.fontSize === 'string' && FONT_SIZE_SCALES.some((item) => item.id === record.fontSize)
      ? (record.fontSize as FontSizeScaleId)
      : 'default';
  const systemFontFamily = sanitizeFontFamily(record.systemFontFamily);
  if (record.fontMode === 'system') {
    if (!systemFontFamily) {
      return {
        fontMode: 'preset',
        fontPreset: 'default',
        systemFontFamily: '',
        fontSize,
      };
    }
    return {
      fontMode: 'system',
      fontPreset,
      systemFontFamily,
      fontSize,
    };
  }
  return {
    fontMode: 'preset',
    fontPreset,
    systemFontFamily,
    fontSize,
  };
}

export function readTypography(): TypographyPreference {
  try {
    const raw = localStorage.getItem(typographyKey);
    if (!raw) return { ...DEFAULT_TYPOGRAPHY_PREFERENCE };
    return sanitizeTypographyPreference(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_TYPOGRAPHY_PREFERENCE };
  }
}

export function writeTypography(preference: TypographyPreference): TypographyPreference {
  const clean = sanitizeTypographyPreference(preference);
  try {
    localStorage.setItem(typographyKey, JSON.stringify(clean));
  } catch {
    // Live typography still applies even if storage is unavailable.
  }
  notifyTypographyChange();
  return clean;
}

export function resolveTypographyVars(preference: TypographyPreference): {
  userFontStack: string | null;
  sizeVars: Record<string, string>;
} {
  const scale = FONT_SIZE_SCALES.find((item) => item.id === preference.fontSize);
  if (!scale) {
    throw new Error(`Unknown font size scale: ${String(preference.fontSize)}`);
  }

  let userFontStack: string | null = null;
  if (preference.fontMode === 'system') {
    const cleanFamily = sanitizeFontFamily(preference.systemFontFamily);
    if (cleanFamily) {
      userFontStack = `${JSON.stringify(cleanFamily)}, ${FALLBACK_FONT_CHAIN}`;
    }
  } else {
    const preset = FONT_PRESETS.find((item) => item.id === preference.fontPreset);
    if (!preset) {
      throw new Error(`Unknown font preset: ${String(preference.fontPreset)}`);
    }
    if (preset.id !== 'default') {
      userFontStack = preset.stack;
    }
  }

  if (scale.id === 'default') {
    return { userFontStack, sizeVars: {} };
  }

  return {
    userFontStack,
    sizeVars: {
      ...scale.tokens,
      ...scale.controlHeights,
    },
  };
}

export function applyTypography(preference: TypographyPreference, target?: HTMLElement): void {
  const root = target ?? (typeof document !== 'undefined' ? document.documentElement : null);
  if (!root) return;
  const { userFontStack, sizeVars } = resolveTypographyVars(preference);
  if (userFontStack) {
    root.style.setProperty('--user-ui-font', userFontStack);
  } else {
    root.style.removeProperty('--user-ui-font');
  }

  for (const key of SIZE_TOKEN_KEYS) {
    const value = sizeVars[key];
    if (value !== undefined) root.style.setProperty(key, value);
    else root.style.removeProperty(key);
  }
  for (const key of CONTROL_HEIGHT_TOKEN_KEYS) {
    const value = sizeVars[key];
    if (value !== undefined) root.style.setProperty(key, value);
    else root.style.removeProperty(key);
  }
}

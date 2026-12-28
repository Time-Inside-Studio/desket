import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'desket-host';
import type { TypographyPreference } from '../renderer/shared/typography';

type Appearance = 'light' | 'dark';
type AccentPair = { light: string; dark: string };

const FONT_PRESET_IDS = new Set(['default', 'system', 'serif', 'mono']);
const FONT_SIZE_SCALE_IDS = new Set(['compact', 'default', 'comfortable', 'large', 'xlarge']);

function isAccentPair(value: unknown): value is AccentPair {
  return (
    !!value &&
    typeof value === 'object' &&
    typeof (value as AccentPair).light === 'string' &&
    typeof (value as AccentPair).dark === 'string'
  );
}

function isTypographyPreference(value: unknown): value is TypographyPreference {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Record<string, unknown>;
  return (
    (candidate.fontMode === 'preset' || candidate.fontMode === 'system') &&
    typeof candidate.fontPreset === 'string' &&
    FONT_PRESET_IDS.has(candidate.fontPreset) &&
    typeof candidate.systemFontFamily === 'string' &&
    candidate.systemFontFamily.length <= 128 &&
    typeof candidate.fontSize === 'string' &&
    FONT_SIZE_SCALE_IDS.has(candidate.fontSize)
  );
}

export function exposeWindowAppearance() {
  contextBridge.exposeInMainWorld('windowAppearance', {
    panelAppearance: (): Promise<Appearance | null> => ipcRenderer.invoke('appearance:get'),
    onPanelAppearance(listener: (mode: Appearance) => void) {
      const receive = (_event: IpcRendererEvent, mode: unknown) => {
        if (mode === 'light' || mode === 'dark') listener(mode);
      };
      ipcRenderer.on('appearance:changed', receive);
      return () => ipcRenderer.removeListener('appearance:changed', receive);
    },
    panelAccent: (): Promise<AccentPair | null> => ipcRenderer.invoke('accent:get'),
    onPanelAccent(listener: (pair: AccentPair) => void) {
      const receive = (_event: IpcRendererEvent, pair: unknown) => {
        if (isAccentPair(pair)) listener(pair);
      };
      ipcRenderer.on('accent:changed', receive);
      return () => ipcRenderer.removeListener('accent:changed', receive);
    },
    panelTypography: (): Promise<TypographyPreference | null> => ipcRenderer.invoke('typography:get'),
    onPanelTypography(listener: (pref: TypographyPreference) => void) {
      const receive = (_event: IpcRendererEvent, pref: unknown) => {
        if (isTypographyPreference(pref)) listener(pref);
      };
      ipcRenderer.on('typography:changed', receive);
      return () => ipcRenderer.removeListener('typography:changed', receive);
    },
  });
}

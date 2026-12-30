import { useLayoutEffect, useState } from 'react';
import {
  applyThemeAccentPair,
  readThemeAccent,
  resolveThemeAccentPair,
  subscribeThemeAccent,
  type ThemeAccentPair,
} from './theme-accent';
import {
  applyTypography,
  readTypography,
  sanitizeTypographyPreference,
  subscribeTypography,
  type TypographyPreference,
} from './typography';

type Appearance = 'light' | 'dark';
type WindowAppearance = {
  panelAppearance?: () => Promise<Appearance | null>;
  onPanelAppearance?: (listener: (mode: Appearance) => void) => () => void;
  panelAccent?: () => Promise<ThemeAccentPair | null>;
  onPanelAccent?: (listener: (pair: ThemeAccentPair) => void) => () => void;
  panelTypography?: () => Promise<TypographyPreference | null>;
  onPanelTypography?: (listener: (pref: TypographyPreference) => void) => () => void;
};

export const appearanceKey = 'desket.platform.appearance';
export const darkMode = '(prefers-color-scheme: dark)';

export function readAppearance(): Appearance | 'system' {
  try {
    const value = localStorage.getItem(appearanceKey);
    if (value === 'dark' || value === 'light') return value;
  } catch {
    // The host also supplies the resolved appearance to isolated WebViews.
  }
  return 'system';
}

export function useWindowAppearance(api: WindowAppearance | null = Reflect.get(window, 'windowAppearance')) {
  const [appearance, setAppearance] = useState<Appearance>(() => {
    const preference = readAppearance();
    return preference === 'system' ? (matchMedia(darkMode).matches ? 'dark' : 'light') : preference;
  });
  const [accentPair, setAccentPair] = useState<ThemeAccentPair>(() => resolveThemeAccentPair(readThemeAccent()));
  const [typography, setTypography] = useState<TypographyPreference>(() => readTypography());

  useLayoutEffect(() => {
    const fallbackApi = Reflect.get(window, 'windowAppearance') as WindowAppearance | null | undefined;
    const panelTypography = api?.panelTypography ?? fallbackApi?.panelTypography;
    const onPanelTypography = api?.onPanelTypography ?? fallbackApi?.onPanelTypography;

    // Subscribe first so a late initial reply cannot overwrite a more recent change.
    let pending = true;
    const unsubscribe = api?.onPanelAppearance?.((next) => {
      pending = false;
      setAppearance(next);
    });
    void api
      ?.panelAppearance?.()
      .then((initial) => {
        if (pending && initial) setAppearance(initial);
      })
      .catch(() => {});
    let pendingAccent = true;
    const unsubscribeAccent = api?.onPanelAccent?.((next) => {
      pendingAccent = false;
      setAccentPair(next);
    });
    void api
      ?.panelAccent?.()
      .then((initial) => {
        if (pendingAccent && initial) setAccentPair(initial);
      })
      .catch(() => {});
    let pendingTypography = true;
    const unsubscribeTypography = onPanelTypography?.((next) => {
      pendingTypography = false;
      setTypography(sanitizeTypographyPreference(next));
    });
    void panelTypography?.()
      .then((initial) => {
        if (pendingTypography && initial) setTypography(sanitizeTypographyPreference(initial));
      })
      .catch(() => {});
    const unsubscribeStorage = subscribeThemeAccent(() => setAccentPair(resolveThemeAccentPair(readThemeAccent())));
    const unsubscribeTypographyStorage = subscribeTypography(() => setTypography(readTypography()));
    return () => {
      pending = false;
      pendingAccent = false;
      pendingTypography = false;
      unsubscribe?.();
      unsubscribeAccent?.();
      unsubscribeTypography?.();
      unsubscribeStorage();
      unsubscribeTypographyStorage();
    };
  }, [api]);

  useLayoutEffect(() => {
    document.documentElement.dataset.platformAppearance = appearance;
    applyThemeAccentPair(accentPair, appearance);
    applyTypography(typography);
  }, [appearance, accentPair, typography]);
  return appearance;
}

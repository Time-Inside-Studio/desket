import { useLayoutEffect, useState } from 'react';

type Appearance = 'light' | 'dark';
type WindowAppearance = {
  panelAppearance?: () => Promise<Appearance | null>;
  onPanelAppearance?: (listener: (mode: Appearance) => void) => () => void;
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

  useLayoutEffect(() => {
    // Subscribe first so a late initial reply cannot overwrite a more recent change.
    let pending = true;
    const unsubscribe = api?.onPanelAppearance?.((next) => {
      pending = false;
      setAppearance(next);
    });
    void api?.panelAppearance?.().then((initial) => {
      if (pending && initial) setAppearance(initial);
    }).catch(() => {});
    return () => {
      pending = false;
      unsubscribe?.();
    };
  }, [api]);

  useLayoutEffect(() => {
    document.documentElement.dataset.platformAppearance = appearance;
  }, [appearance]);
  return appearance;
}

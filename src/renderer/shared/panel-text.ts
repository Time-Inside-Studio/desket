import i18n from 'i18next';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { registerFlatResources } from './i18n.ts';
import { createVisionStatusTranslator } from './panel-vision-messages.mts';
import zhCN from './locales/panel/zh-CN.ts';
import zhHK from './locales/panel/zh-HK.ts';
import zhTW from './locales/panel/zh-TW.ts';
import en from './locales/panel/en.ts';

export type PanelKey = keyof typeof zhCN;
export type PanelCatalog = Record<PanelKey, string>;
export type PanelSelector = (catalog: PanelCatalog) => string;
export type PanelValues = Record<string, string | number>;
export type PanelTranslate = (selector: PanelSelector, values?: PanelValues) => string;
export const panelResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
registerFlatResources('panel', panelResources);
export function usePanelTranslation(): PanelTranslate {
  const { t } = useTranslation('panel');
  return useCallback<PanelTranslate>((selector, values) => String(t(selector, values)), [t]);
}
export const panelTranslate: PanelTranslate = (selector, values) =>
  String(i18n.getFixedT(null, 'panel')(selector, values));
export const usePanelText = usePanelTranslation;
export const localizedVisionStatus = createVisionStatusTranslator(panelTranslate);

if (typeof window !== 'undefined') {
  window.panelTranslate = panelTranslate;
  window.panelVisionStatus = localizedVisionStatus;
}

declare global {
  interface Window {
    panelTranslate?: PanelTranslate;
    panelVisionStatus?: (source: string) => string;
  }
}

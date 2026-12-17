import i18n from 'i18next';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { registerFlatResources } from './i18n.ts';
import zhCN from './locales/creative/zh-CN.ts';
import zhHK from './locales/creative/zh-HK.ts';
import zhTW from './locales/creative/zh-TW.ts';
import en from './locales/creative/en.ts';

export type CreativeKey = keyof typeof zhCN;
export type CreativeCatalog = Record<CreativeKey, string>;
export type CreativeSelector = (catalog: CreativeCatalog) => string;
export type CreativeValues = Record<string, string | number>;
export type CreativeTranslate = (selector: CreativeSelector, values?: CreativeValues) => string;
export const creativeResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
registerFlatResources('creative', creativeResources);
export function useCreativeTranslation(): CreativeTranslate {
  const { t } = useTranslation('creative');
  return useCallback<CreativeTranslate>((selector, values) => String(t(selector, values)), [t]);
}
export const creativeTranslate: CreativeTranslate = (selector, values) =>
  String(i18n.getFixedT(null, 'creative')(selector, values));
export const useCreativeText = useCreativeTranslation;

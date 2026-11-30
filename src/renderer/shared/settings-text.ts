import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { registerFlatResources } from './i18n.ts';
import zhCN from './locales/settings/zh-CN.ts';
import zhHK from './locales/settings/zh-HK.ts';
import zhTW from './locales/settings/zh-TW.ts';
import en from './locales/settings/en.ts';

export type SettingsKey = keyof typeof zhCN;
export type SettingsCatalog = Record<SettingsKey, string>;
export type SettingsSelector = (catalog: SettingsCatalog) => string;
export type SettingsValues = Record<string, string | number>;
export type SettingsTranslate = (selector: SettingsSelector, values?: SettingsValues, language?: string) => string;
export const settingsResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
registerFlatResources('settings', settingsResources);
export function useSettingsTranslation() {
  const { t } = useTranslation();
  return t as unknown as SettingsTranslate;
}
export const settingsTranslate: SettingsTranslate = (selector, values, language) =>
  (i18n.t as unknown as SettingsTranslate)(selector, language ? { ...values, lng: language } : values);
export const useSettingsText = useSettingsTranslation;

if (typeof window !== 'undefined') window.settingsTranslate = settingsTranslate;

declare global {
  interface Window {
    settingsTranslate?: SettingsTranslate;
  }
}

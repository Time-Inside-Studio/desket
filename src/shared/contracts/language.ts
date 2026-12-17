export const APP_LANGUAGES = Object.freeze(['zh-CN', 'zh-HK', 'zh-TW', 'en'] as const);
export type AppLanguage = (typeof APP_LANGUAGES)[number];

export const DEFAULT_LANGUAGE: AppLanguage = 'zh-CN';
export const LANGUAGE_CHANNELS = Object.freeze({
  get: 'language:get',
  set: 'language:set',
  changed: 'language:changed',
} as const);

export function isAppLanguage(value: unknown): value is AppLanguage {
  return typeof value === 'string' && APP_LANGUAGES.some((language) => language === value);
}

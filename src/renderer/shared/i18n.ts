import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhCN from './locales/core/zh-CN.ts';
import zhHK from './locales/core/zh-HK.ts';
import zhTW from './locales/core/zh-TW.ts';
import en from './locales/core/en.ts';

export const SUPPORTED_LANGUAGES = ['zh-CN', 'zh-HK', 'zh-TW', 'en'] as const;
export type AppLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const resources = {
  'zh-CN': { translation: zhCN },
  'zh-HK': { translation: zhHK },
  'zh-TW': { translation: zhTW },
  en: { translation: en },
} as const;

type FlatCatalog = Record<string, string>;
const flatCatalogs = new Map<string, Record<AppLanguage, FlatCatalog>>();
export function registerFlatResources(name: string, catalogs: Record<AppLanguage, FlatCatalog>) {
  flatCatalogs.set(name, catalogs);
  if (i18n.isInitialized) {
    for (const language of SUPPORTED_LANGUAGES)
      i18n.addResourceBundle(language, 'translation', catalogs[language], true, true);
  }
}
function initialResources() {
  return Object.fromEntries(
    SUPPORTED_LANGUAGES.map((language) => [
      language,
      {
        translation: {
          ...resources[language].translation,
          ...Object.assign({}, ...[...flatCatalogs.values()].map((catalogs) => catalogs[language])),
        },
      },
    ]),
  );
}

export async function initAppI18n() {
  window.desketI18n = i18n;
  window.desketChatPhase = localizedChatPhase;
  if (!i18n.isInitialized) {
    await i18n.use(initReactI18next).init({
      resources: initialResources(),
      lng: 'zh-CN',
      fallbackLng: 'zh-CN',
      supportedLngs: SUPPORTED_LANGUAGES as unknown as string[],
      nonExplicitSupportedLngs: false,
      initAsync: false,
      keySeparator: false,
      interpolation: { escapeValue: false },
      react: { useSuspense: false },
    });
  }
  const updateDocumentLanguage = (language: string) => {
    document.documentElement.lang = language;
  };
  i18n.on('languageChanged', updateDocumentLanguage);
  updateDocumentLanguage(i18n.language);
  let changes = 0;
  window.interfaceLanguage?.onChange?.((language) => {
    changes++;
    if (SUPPORTED_LANGUAGES.includes(language as AppLanguage) && i18n.language !== language)
      void i18n.changeLanguage(language);
  });
  const beforeRead = changes;
  let preferred: AppLanguage | undefined;
  try {
    preferred = await window.interfaceLanguage?.get?.();
  } catch {
    preferred = 'zh-CN';
  }
  if (
    changes === beforeRead &&
    preferred &&
    SUPPORTED_LANGUAGES.includes(preferred as AppLanguage) &&
    i18n.language !== preferred
  )
    await i18n.changeLanguage(preferred);
  return i18n;
}

export function localizedChatPhase(source: string | undefined) {
  if (!source) return '';
  const exact: Record<string, (catalog: Record<string, string>) => string> = {
    判断表现: ($) => $['core-chat-phase-plan'],
    准备画面: ($) => $['core-chat-phase-prepare'],
    生成台词: ($) => $['core-chat-phase-dialogue'],
  };
  if (Object.hasOwn(exact, source)) return i18n.t(exact[source]);
  const prefixes: Array<[string, (catalog: Record<string, string>) => string]> = [
    ['正在生成：', ($) => $['core-chat-phase-generating']],
    ['已切换至备用模型：', ($) => $['core-chat-phase-switched']],
  ];
  for (const [prefix, selector] of prefixes) {
    if (source.startsWith(prefix)) return i18n.t(selector, { model: source.slice(prefix.length) });
  }
  return source;
}

export function changeAppLanguage(language: AppLanguage) {
  return window.interfaceLanguage
    ?.set?.(language)
    .then((result: any) => {
      if (!result?.error) void i18n.changeLanguage(language);
      return result;
    })
    .catch((error: Error) => ({ error: error.message }));
}

export function languageLabel(language: AppLanguage) {
  const selectors: Record<AppLanguage, (catalog: Record<string, string>) => string> = {
    'zh-CN': ($) => $['core-language-zh-cn'],
    'zh-HK': ($) => $['core-language-zh-hk'],
    'zh-TW': ($) => $['core-language-zh-tw'],
    en: ($) => $['core-language-en'],
  };
  return i18n.t(selectors[language]);
}

export function localizedRoleName(item: any, language: string) {
  const localized = Object.hasOwn(item?.presentation?.localized || {}, language)
    ? item.presentation.localized[language]
    : undefined;
  return localized?.name || item?.originalName || item?.name || item?.characterId || '';
}

export function localizedRoleDescription(item: any, language: string) {
  const localized = Object.hasOwn(item?.presentation?.localized || {}, language)
    ? item.presentation.localized[language]
    : undefined;
  return localized?.description || item?.presentation?.description || '';
}

export function localizedOption(
  options: Record<string, Record<string, string>> | undefined,
  language: string,
  id: string,
  fallback: string,
) {
  const labels = options?.[language];
  return labels && Object.hasOwn(labels, id) ? labels[id] : fallback;
}

export function localizedCollectionName(item: any, language: string) {
  const localized = Object.hasOwn(item?.presentation?.localized || {}, language)
    ? item.presentation.localized[language]
    : undefined;
  return localized?.collectionName || '';
}

declare global {
  interface Window {
    interfaceLanguage?: {
      get: () => Promise<AppLanguage>;
      set?: (language: AppLanguage) => Promise<any>;
      onChange: (callback: (language: string) => void) => () => void;
    };
    desketI18n?: typeof i18n;
    desketChatPhase?: (source: string | undefined) => string;
  }
}

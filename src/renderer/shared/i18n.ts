import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import zhCN from './locales/core/zh-CN.ts';
import zhHK from './locales/core/zh-HK.ts';
import zhTW from './locales/core/zh-TW.ts';
import en from './locales/core/en.ts';
import type { TranslationCatalog } from './i18next';
import { APP_LANGUAGES, DEFAULT_LANGUAGE, isAppLanguage, type AppLanguage } from '../../shared/contracts/language';

export const SUPPORTED_LANGUAGES = APP_LANGUAGES;
export type { AppLanguage };

export const resources = {
  'zh-CN': { translation: zhCN },
  'zh-HK': { translation: zhHK },
  'zh-TW': { translation: zhTW },
  en: { translation: en },
} as const;

type FlatCatalog = Record<string, string>;
const flatCatalogs = new Map<string, Record<AppLanguage, FlatCatalog>>();
const namespaceCatalogs = new Map<string, Record<AppLanguage, FlatCatalog>>();
export function registerNamespacedResources(name: string, catalogs: Record<AppLanguage, FlatCatalog>) {
  namespaceCatalogs.set(name, catalogs);
  if (i18n.isInitialized) {
    for (const language of SUPPORTED_LANGUAGES) {
      i18n.addResourceBundle(language, name, catalogs[language], true, true);
    }
  }
}
export function registerFlatResources(name: string, catalogs: Record<AppLanguage, FlatCatalog>) {
  flatCatalogs.set(name, catalogs);
  registerNamespacedResources(name, catalogs);
  if (i18n.isInitialized) {
    for (const language of SUPPORTED_LANGUAGES) {
      i18n.addResourceBundle(language, 'translation', catalogs[language], true, true);
    }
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
        ...Object.fromEntries([...namespaceCatalogs].map(([name, catalogs]) => [name, catalogs[language]])),
      },
    ]),
  );
}

let unsubscribeLanguage: (() => void) | undefined;
let languageRevision = 0;

function updateDocumentLanguage(language: string) {
  document.documentElement.lang = language;
}

export async function initAppI18n() {
  const beforeRead = ++languageRevision;
  window.desketI18n = i18n;
  window.desketChatPhase = localizedChatPhase;
  if (!i18n.isInitialized) {
    await i18n.use(initReactI18next).init({
      resources: initialResources(),
      lng: DEFAULT_LANGUAGE,
      fallbackLng: DEFAULT_LANGUAGE,
      supportedLngs: [...SUPPORTED_LANGUAGES],
      nonExplicitSupportedLngs: false,
      initAsync: false,
      keySeparator: false,
      interpolation: { escapeValue: false },
      react: { useSuspense: false },
    });
  }
  if (languageRevision !== beforeRead) return i18n;
  i18n.off('languageChanged', updateDocumentLanguage);
  i18n.on('languageChanged', updateDocumentLanguage);
  updateDocumentLanguage(i18n.language);
  unsubscribeLanguage?.();
  unsubscribeLanguage = window.interfaceLanguage?.onChange?.((language) => {
    if (!isAppLanguage(language)) return;
    languageRevision++;
    if (i18n.language !== language) void i18n.changeLanguage(language);
  });
  let preferred: AppLanguage | undefined;
  try {
    preferred = await window.interfaceLanguage?.get?.();
  } catch {
    preferred = DEFAULT_LANGUAGE;
  }
  if (
    languageRevision === beforeRead &&
    preferred &&
    isAppLanguage(preferred) &&
    i18n.language !== preferred
  )
    await i18n.changeLanguage(preferred);
  return i18n;
}

export function localizedChatPhase(source: string | undefined) {
  if (!source) return '';
  const exact: Record<string, (catalog: TranslationCatalog) => string> = {
    判断表现: ($) => $['core-chat-phase-plan'],
    准备画面: ($) => $['core-chat-phase-prepare'],
    生成台词: ($) => $['core-chat-phase-dialogue'],
  };
  if (Object.hasOwn(exact, source)) return i18n.t(exact[source]);
  const prefixes: Array<[string, (catalog: TranslationCatalog) => string]> = [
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
  const selectors: Record<AppLanguage, (catalog: TranslationCatalog) => string> = {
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

import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { createArchiveErrorTranslator } from './archive-messages.mts';
import { registerFlatResources } from './i18n';
import zhCN from './locales/archive/zh-CN';
import zhHK from './locales/archive/zh-HK';
import zhTW from './locales/archive/zh-TW';
import en from './locales/archive/en';

export type ArchiveKey = keyof typeof zhCN;
type ArchiveCatalog = Record<ArchiveKey, string>;
export type ArchiveSelector = (catalog: ArchiveCatalog) => string;
type ArchiveValues = Record<string, string | number>;
export type ArchiveTranslate = (selector: ArchiveSelector, values?: ArchiveValues) => string;
export const archiveResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } satisfies Record<
  string,
  ArchiveCatalog
>;
registerFlatResources('archive', archiveResources);

// Type the archive feature's selectors independently of other registered catalogs.
export function useArchiveTranslation() {
  const { t } = useTranslation();
  return { t: t as unknown as ArchiveTranslate };
}
export const archiveTranslate = (selector: ArchiveSelector, values?: ArchiveValues) =>
  (i18n.t as unknown as ArchiveTranslate)(selector, values);

export const translateArchiveError = createArchiveErrorTranslator(archiveTranslate);
if (typeof window !== 'undefined') {
  window.archiveTranslate = archiveTranslate;
  window.archiveError = translateArchiveError;
}

declare global {
  interface Window {
    archiveTranslate?: ArchiveTranslate;
    archiveError?: (message: string) => string;
  }
}

import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { registerFlatResources } from './i18n.ts';
import zhCN from './locales/graph/zh-CN.ts';
import zhHK from './locales/graph/zh-HK.ts';
import zhTW from './locales/graph/zh-TW.ts';
import en from './locales/graph/en.ts';

export type GraphKey = keyof typeof zhCN;
export type GraphCatalog = Record<GraphKey, string>;
export type GraphSelector = (catalog: GraphCatalog) => string;
export type GraphValues = Record<string, string | number>;
export type GraphTranslate = (selector: GraphSelector, values?: GraphValues) => string;
export const graphResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
registerFlatResources('graph', graphResources);
export function useGraphTranslation() {
  const { t } = useTranslation();
  return t as unknown as GraphTranslate;
}
export const graphTranslate: GraphTranslate = (selector, values) =>
  (i18n.t as unknown as GraphTranslate)(selector, values);
export const useGraphText = useGraphTranslation;

export const graphText = graphTranslate;

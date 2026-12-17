import i18n from 'i18next';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { registerFlatResources } from './i18n.ts';
import zhCN from './locales/companion/zh-CN.ts';
import zhHK from './locales/companion/zh-HK.ts';
import zhTW from './locales/companion/zh-TW.ts';
import en from './locales/companion/en.ts';

import recallZhCN from './locales/companionRecall/zh-CN.ts';
import recallZhHK from './locales/companionRecall/zh-HK.ts';
import recallZhTW from './locales/companionRecall/zh-TW.ts';
import recallEn from './locales/companionRecall/en.ts';

export type CompanionKey = keyof typeof zhCN;
export type CompanionCatalog = Record<CompanionKey, string>;
export type CompanionSelector = (catalog: CompanionCatalog) => string;
export type CompanionValues = Record<string, string | number>;
export type CompanionTranslate = (selector: CompanionSelector, values?: CompanionValues) => string;
export const companionResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
registerFlatResources('companion', companionResources);
export function useCompanionTranslation(): CompanionTranslate {
  const { t } = useTranslation('companion');
  return useCallback<CompanionTranslate>((selector, values) => String(t(selector, values)), [t]);
}
export const companionTranslate: CompanionTranslate = (selector, values) =>
  String(i18n.getFixedT(null, 'companion')(selector, values));
export const useCompanionText = useCompanionTranslation;

if (typeof window !== 'undefined') window.companionTranslate = companionTranslate;

declare global {
  interface Window {
    companionTranslate?: CompanionTranslate;
  }
}

export const companionRecallResources = {
  'zh-CN': recallZhCN,
  'zh-HK': recallZhHK,
  'zh-TW': recallZhTW,
  en: recallEn,
} as const;
registerFlatResources('companionRecall', companionRecallResources);
// These labels are fixed values emitted by the existing memory runtime.
type CompanionRecallCatalog = Record<keyof typeof recallZhCN, string>;
const recallSelectors: Record<string, (catalog: CompanionRecallCatalog) => string> = {
  关键词: ($) => $['companionRecall-keyword'],
  概念关联: ($) => $['companionRecall-concept-match'],
  限制关联: ($) => $['companionRecall-constraint-match'],
  置顶: ($) => $['companionRecall-pinned'],
  他人原文: ($) => $['companionRecall-another-person-s-words'],
  '条件／历史原文': ($) => $['companionRecall-conditional-historical-source'],
  '否定／待核对': ($) => $['companionRecall-negated-needs-review'],
  过敏: ($) => $['companionRecall-allergy'],
  限制: ($) => $['companionRecall-constraint'],
  偏好: ($) => $['companionRecall-preference'],
  事实: ($) => $['companionRecall-fact'],
};
export function createRecallLabelTranslator(
  translate: (selector: (catalog: CompanionRecallCatalog) => string) => string,
) {
  return (source: string) => (Object.hasOwn(recallSelectors, source) ? translate(recallSelectors[source]) : source);
}
export const localizedRecallLabel = createRecallLabelTranslator((selector) =>
  String(i18n.getFixedT(null, 'companionRecall')(selector)),
);
if (typeof window !== 'undefined') window.companionRecallLabel = localizedRecallLabel;
declare global {
  interface Window {
    companionRecallLabel?: typeof localizedRecallLabel;
  }
}

import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { registerFlatResources } from './i18n.ts';
import zhCN from './locales/dialogue/zh-CN.ts';
import zhHK from './locales/dialogue/zh-HK.ts';
import zhTW from './locales/dialogue/zh-TW.ts';
import en from './locales/dialogue/en.ts';

export type DialogueKey = keyof typeof zhCN;
export type DialogueCatalog = Record<DialogueKey, string>;
export type DialogueSelector = (catalog: DialogueCatalog) => string;
export type DialogueValues = Record<string, string | number>;
export type DialogueTranslate = (selector: DialogueSelector, values?: DialogueValues) => string;
export const dialogueResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
registerFlatResources('dialogue', dialogueResources);
export function useDialogueTranslation() {
  const { t } = useTranslation();
  return t as unknown as DialogueTranslate;
}
export const dialogueTranslate: DialogueTranslate = (selector, values) =>
  (i18n.t as unknown as DialogueTranslate)(selector, values);
export const useLibraryText = useDialogueTranslation;

if (typeof window !== 'undefined') window.dialogueTranslate = dialogueTranslate;

declare global {
  interface Window {
    dialogueTranslate?: DialogueTranslate;
  }
}

export const libraryText = dialogueTranslate;

import i18n from 'i18next';
import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { registerFlatResources } from './i18n.ts';
import zhCN from './locales/scene/zh-CN.ts';
import zhHK from './locales/scene/zh-HK.ts';
import zhTW from './locales/scene/zh-TW.ts';
import en from './locales/scene/en.ts';

export type SceneKey = keyof typeof zhCN;
export type SceneCatalog = Record<SceneKey, string>;
export type SceneSelector = (catalog: SceneCatalog) => string;
export type SceneValues = Record<string, string | number>;
export type SceneTranslate = (selector: SceneSelector, values?: SceneValues) => string;
export const sceneResources = { 'zh-CN': zhCN, 'zh-HK': zhHK, 'zh-TW': zhTW, en } as const;
registerFlatResources('scene', sceneResources);
export function useSceneTranslation(): SceneTranslate {
  const { t } = useTranslation('scene');
  return useCallback<SceneTranslate>((selector, values) => String(t(selector, values)), [t]);
}
export const sceneTranslate: SceneTranslate = (selector, values) =>
  String(i18n.getFixedT(null, 'scene')(selector, values));
export const useSceneText = useSceneTranslation;

if (typeof window !== 'undefined') window.sceneTranslate = sceneTranslate;

declare global {
  interface Window {
    sceneTranslate?: SceneTranslate;
  }
}

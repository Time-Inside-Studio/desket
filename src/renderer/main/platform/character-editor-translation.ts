import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { registerNamespacedResources } from '../../shared/i18n';
import { editorText } from './character-editor-text';

export type EditorLabels = Record<keyof typeof editorText.en, string>;

registerNamespacedResources('character-editor', editorText);

export function useEditorText(): EditorLabels {
  const { t, i18n } = useTranslation('character-editor');
  return useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(editorText.en) as Array<keyof EditorLabels>).map((key) => [key, t(($) => $[key])]),
      ) as EditorLabels,
    [t, i18n.resolvedLanguage],
  );
}

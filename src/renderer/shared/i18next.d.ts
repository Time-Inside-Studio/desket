import 'i18next';
import type catalog0 from './locales/archive/zh-CN';
import type catalog1 from './locales/backup/zh-CN';
import type catalog2 from './locales/companion/zh-CN';
import type catalog3 from './locales/companionRecall/zh-CN';
import type catalog4 from './locales/core/zh-CN';
import type catalog5 from './locales/creative/zh-CN';
import type catalog6 from './locales/dialogue/zh-CN';
import type catalog7 from './locales/graph/zh-CN';
import type catalog8 from './locales/group-chat/zh-CN';
import type catalog9 from './locales/package-author/zh-CN';
import type catalog10 from './locales/package-diagnostics/zh-CN';
import type catalog11 from './locales/package-errors/zh-CN';
import type catalog12 from './locales/package-inventory/zh-CN';
import type catalog13 from './locales/package-maintenance/zh-CN';
import type catalog14 from './locales/package-security/zh-CN';
import type catalog15 from './locales/package-ui/zh-CN';
import type catalog16 from './locales/panel/zh-CN';
import type catalog17 from './locales/platform-extra/zh-CN';
import type catalog18 from './locales/role-assets/zh-CN';
import type catalog19 from './locales/scene/zh-CN';
import type catalog20 from './locales/settings/zh-CN';
import type catalog22 from './locales/scenario-entry/zh-CN';
import type { editorText } from '../main/platform/character-editor-text';
import type { DevToolsKey } from '../main/platform/dev-tools-text';
import type { DiagnosticsKey } from '../main/platform/diagnostics-text';

export type TranslationKeys =
  | keyof typeof catalog0
  | keyof typeof catalog1
  | keyof typeof catalog2
  | keyof typeof catalog3
  | keyof typeof catalog4
  | keyof typeof catalog5
  | keyof typeof catalog6
  | keyof typeof catalog7
  | keyof typeof catalog8
  | keyof typeof catalog9
  | keyof typeof catalog10
  | keyof typeof catalog11
  | keyof typeof catalog12
  | keyof typeof catalog13
  | keyof typeof catalog14
  | keyof typeof catalog15
  | keyof typeof catalog16
  | keyof typeof catalog17
  | keyof typeof catalog18
  | keyof typeof catalog19
  | keyof typeof catalog20
  | keyof typeof catalog22;

export type TranslationCatalog = Record<TranslationKeys, string>;

declare module 'i18next' {
  interface CustomTypeOptions {
    enableSelector: 'optimize';
    resources: {
      translation: TranslationCatalog;
      archive: Record<keyof typeof catalog0, string>;
      companion: Record<keyof typeof catalog2, string>;
      companionRecall: Record<keyof typeof catalog3, string>;
      creative: Record<keyof typeof catalog5, string>;
      dialogue: Record<keyof typeof catalog6, string>;
      graph: Record<keyof typeof catalog7, string>;
      'group-chat': Record<keyof typeof catalog8, string>;
      'package-author': Record<keyof typeof catalog9, string>;
      'package-maintenance': Record<keyof typeof catalog13, string>;
      'package-security': Record<keyof typeof catalog14, string>;
      'package-ui': Record<keyof typeof catalog15, string>;
      panel: Record<keyof typeof catalog16, string>;
      scene: Record<keyof typeof catalog19, string>;
      settings: Record<keyof typeof catalog20, string>;
      'character-editor': Record<keyof typeof editorText.en, string>;
      'dev-tools': Record<DevToolsKey, string>;
      diagnostics: Record<DiagnosticsKey, string>;
    };
  }
}

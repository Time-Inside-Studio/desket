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
import type catalog21 from './locales/story-library/zh-CN';
import type catalog22 from './locales/scenario-entry/zh-CN';

type TranslationKeys =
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
  | keyof typeof catalog21
  | keyof typeof catalog22;

declare module 'i18next' {
  interface CustomTypeOptions {
    enableSelector: 'optimize';
    resources: {
      translation: Record<TranslationKeys, string>;
    };
  }
}

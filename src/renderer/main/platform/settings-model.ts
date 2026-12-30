import type { QuickMenuAction } from '../../../shared/contracts/quick-menu';
import type { SettingsSelector, SettingsTranslate } from '../../shared/settings-text';

type UiLabel = string | SettingsSelector;
export const uiLabel = (text: SettingsTranslate, value: UiLabel) => (typeof value === 'function' ? text(value) : value);

export type Field = {
  type: 'field';
  id: string;
  label: UiLabel;
  input: string;
  value: string | number | boolean;
  revision: number;
  options?: Record<string, UiLabel>;
  localizedOptions?: Record<string, Record<string, string>>;
  unavailableOption?: string;
  formatLabel?: (text: SettingsTranslator) => string;
  formatOption?: (key: string, label: UiLabel, text: SettingsTranslator) => string;
  min?: number;
  max?: number;
  step?: number | string;
  maxLength?: number;
  elementId?: string;
  className?: string;
  disabled?: boolean;
  help?: UiLabel;
  tip?: UiLabel;
  impact?: (text: SettingsTranslator) => string;
  attach?: (element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null) => void;
  commit?: () => void;
  change: (value: string | boolean) => void;
};
export type SettingsIcon =
  | 'general'
  | 'desktop'
  | 'sound'
  | 'appearance'
  | 'links'
  | 'bot'
  | 'chat'
  | 'presentation'
  | 'memory'
  | 'image'
  | 'database'
  | 'share'
  | 'heart'
  | 'clock'
  | 'bell'
  | 'book'
  | 'library'
  | 'music'
  | 'users'
  | 'package'
  | 'sparkles';

export type Block =
  | { type: 'bot-qr'; url: string; label: UiLabel }
  | {
      type: 'quick-menu';
      id?: string;
      value: QuickMenuAction[];
      defaultValue?: QuickMenuAction[];
      overridden?: boolean;
      disabled?: boolean;
      onOverride?: (enabled: boolean) => void;
      onChange: (next: QuickMenuAction[]) => void;
    }
  | Field
  | {
      type: 'note';
      text: UiLabel;
      id?: string;
      style?: 'help' | 'settings-intro' | 'source' | 'impact';
      pre?: boolean;
      live?: boolean;
      localized?: boolean;
      format?: (text: SettingsTranslator) => string;
    }
  | { type: 'heading'; title: UiLabel; help?: UiLabel; tip?: UiLabel; icon?: SettingsIcon }
  | {
      type: 'inherited';
      id: string;
      field: Field;
      override: Field;
      source: string;
      sourceValue?: {
        fieldId: string;
        collection?: boolean;
        value: string;
        label: string;
        selector?: SettingsSelector;
      };
    }
  | {
      type: 'group';
      kind:
        | 'grid'
        | 'actions'
        | 'fieldset'
        | 'card'
        | 'connections'
        | 'plain'
        | 'stepper'
        | 'callout'
        | 'purpose-grid'
        | 'purpose-card'
        | 'collapsible';
      title?: UiLabel;
      subtitle?: UiLabel;
      tip?: UiLabel;
      icon?: SettingsIcon;
      summary?: UiLabel;
      formatSummary?: (text: SettingsTranslator) => string;
      badge?: UiLabel;
      badgeTone?: 'ok' | 'warn' | 'muted' | 'accent';
      url?: string;
      meta?: Array<UiLabel | { format: (text: SettingsTranslator) => string }>;
      active?: boolean;
      defaultOpen?: boolean;
      headerToggle?: Field;
      localizeTitle?: boolean;
      id?: string;
      blocks: Block[];
    }
  | {
      type: 'action';
      label: UiLabel;
      id?: string;
      contributionId?: string;
      destructive?: boolean;
      selected?: boolean;
      disabled?: boolean;
      primary?: boolean;
      compact?: boolean;
      step?: string;
      subtitle?: UiLabel;
      badge?: string;
      badgeTone?: 'ok' | 'warn' | 'muted' | 'accent';
      run: () => void;
    };
type Tab = { id: string; title: UiLabel; selected: boolean; activate: () => void };
type SettingsTranslator = SettingsTranslate;
export type Model = {
  epoch: number;
  formEpoch: number;
  header?: Block[];
  chatGuide?: { current: number; services: boolean; fromChat: boolean; backHome?: () => void };
  assistInquiry?: {
    primaryModel: string;
    availableModels: string[];
    onConfirm: (choice: { mode: 'light' | 'primary'; lightModel?: string; alsoMemory?: boolean }) => void;
    onSkip: () => void;
  };
  petSize?: {
    characterId: string;
    version: string;
    name: string;
    min: number;
    max: number;
    standard: number;
    height: number;
    grouped: boolean;
    locked: boolean;
    open: boolean;
    edit(): void;
    save(height: number, scope: 'all' | 'collection' | 'role'): Promise<void>;
  };
  soundGuide?: boolean;
  defaultsGuide?: boolean;
  layout?: 'default' | 'split';
  content: Block[];
  controls?: Block[];
  tabs: Tab[];
  busy: boolean;
  save?: () => void;
  automatic?: boolean;
  retry?: boolean;
  saveLabel?: UiLabel;
  assets?: { characterId: string; version: string; name: string };
  grouping?: Block[];
};

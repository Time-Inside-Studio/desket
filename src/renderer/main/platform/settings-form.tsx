import { PetSize } from './pet-size';
import { QRCodeSVG } from 'qrcode.react';
import { TaskGuide, useGuidance } from './guidance';
import { Fragment, useId, useLayoutEffect, useRef, useState } from 'react';
import { Spotlight } from '../../shared/ui/guide';
import { useTranslation } from 'react-i18next';
import {
  BellRing,
  BookOpen,
  Bot,
  Brain,
  Loader2,
  Clock,
  Database,
  Heart,
  Image as ImageIcon,
  Library,
  Link2,
  MessageSquare,
  Monitor,
  Music,
  Package,
  Share2,
  Shirt,
  SlidersHorizontal,
  Sparkles,
  Users,
  Volume2,
  type LucideIcon,
} from 'lucide-react';
import { platformSettingsTabs, roleSettingsTabs, translateKnown } from '../../shared/dynamic-selectors';
import { useSettingsText } from '../../shared/settings-text';
import type { ReactNode } from 'react';
import { createWindowView } from '../../shared/window-view';
import { Action, Button } from '../../shared/ui/button';
import { Collapsible } from '../../shared/ui/collapsible';
import { Badge } from '../../shared/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';
import { Toolbar } from '../../shared/ui/page-layout';
import { FormControl, FormField } from './settings-fields';
import { QuickMenuEditor } from './quick-menu-editor';
import { SectionScheduleBar } from './visual-settings-controls';
import { uiLabel, type Model, type Field, type Block, type SettingsIcon } from './settings-model';
import { SegmentedControl } from '../../shared/ui/segmented-control';
import { InfoTip, renderMultilineCopy } from '../../shared/ui/tooltip';
import { cn } from '../../shared/ui/utils';

const empty: Model = { epoch: 0, formEpoch: 0, content: [], tabs: [], busy: false };
const platform = createWindowView(empty);
const role = createWindowView(empty);

export const settingsView = {
  publish: (mode: 'platform' | 'role', model: Model) => (mode === 'platform' ? platform : role).publish(model),
};

const noteClasses = {
  'settings-intro': 'settings-intro mb-panel text-caption leading-[1.9] text-muted-foreground',
  help: 'help mt-tight mb-control text-caption leading-relaxed text-muted-foreground',
  source: 'source',
  impact:
    'my-control rounded-control border border-border bg-muted/50 px-field py-row text-caption leading-relaxed [overflow-wrap:anywhere]',
};

const groups = {
  grid: 'settings-field-group mt-tight mb-row grid',
  actions: 'setting-actions mt-row mb-panel flex flex-wrap gap-control',
  connections:
    'connection-list mb-section grid grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))] gap-field empty:hidden',
  card: 'connection-card min-w-0 rounded-panel border border-border bg-card px-panel py-field wrap-anywhere transition-colors duration-(--motion-control)',
  plain: undefined,
  fieldset: undefined,
  stepper: 'links-subnav mb-panel flex flex-wrap items-center gap-compact border-b border-border pb-field',
  callout:
    'links-callout mb-panel flex flex-wrap items-center justify-between gap-field py-control text-body text-muted-foreground',
  'purpose-grid': 'purpose-stack grid gap-panel',
  'purpose-card': undefined,
  collapsible: undefined,
};

const sectionIcons: Record<SettingsIcon, LucideIcon> = {
  general: SlidersHorizontal,
  desktop: Monitor,
  sound: Volume2,
  appearance: Shirt,
  links: Link2,
  bot: Bot,
  chat: MessageSquare,
  presentation: Sparkles,
  memory: Brain,
  image: ImageIcon,
  database: Database,
  share: Share2,
  heart: Heart,
  clock: Clock,
  bell: BellRing,
  book: BookOpen,
  library: Library,
  music: Music,
  users: Users,
  package: Package,
  sparkles: Sparkles,
};

function SectionIcon({ icon }: { icon?: SettingsIcon }) {
  if (!icon) return null;
  const Icon = sectionIcons[icon];
  return Icon ? <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" /> : null;
}

function partitionControlSections(blocks: Block[]): Array<{ card: boolean; blocks: Block[] }> {
  const sections: Array<{ card: boolean; blocks: Block[] }> = [];
  let current: Block[] = [];
  const flush = () => {
    if (current.length > 0) {
      sections.push({ card: true, blocks: current });
      current = [];
    }
  };
  for (const block of blocks) {
    if (
      block.type === 'quick-menu' ||
      (block.type === 'group' && (block.kind === 'purpose-grid' || block.kind === 'purpose-card'))
    ) {
      flush();
      sections.push({ card: false, blocks: [block] });
      continue;
    }
    if (block.type === 'heading') {
      flush();
      current.push(block);
      continue;
    }
    current.push(block);
  }
  flush();
  return sections;
}

const badgeTones = { ok: 'success', accent: 'default', warn: 'warning', muted: 'secondary' } as const;

function HeaderSwitch({ field }: { field: Field }) {
  const uid = useId();
  const text = useSettingsText();
  const label = uiLabel(text, field.label);
  return (
    <label
      htmlFor={uid}
      className="settings-header-switch inline-flex shrink-0 cursor-pointer items-center gap-control text-caption font-medium text-muted-foreground select-none"
    >
      <span>{label}</span>
      <FormControl field={field} id={uid} />
    </label>
  );
}

function Blocks({ blocks, busy }: { blocks: Block[]; busy: boolean }) {
  const text = useSettingsText();
  return blocks.map((block, index) => {
    const key = ('id' in block && block.id) || index;
    switch (block.type) {
      case 'bot-qr':
        return (
          <QRCodeSVG
            key={key}
            value={block.url}
            title={uiLabel(text, block.label)}
            role="img"
            size={208}
            level="M"
            marginSize={4}
            className="h-auto max-w-full"
          />
        );
      case 'quick-menu':
        return (
          <Fragment key={key}>
            <QuickMenuEditor
              value={block.value}
              defaultValue={block.defaultValue}
              overridden={block.overridden}
              disabled={busy || block.disabled}
              onOverride={block.onOverride}
              onChange={block.onChange}
            />
          </Fragment>
        );
      case 'field':
        return (
          <Fragment key={key}>
            <FormField field={block} />
          </Fragment>
        );
      case 'inherited':
        return (
          <Fragment key={key}>
            <FormField field={block.field} inherited={block} />
          </Fragment>
        );
      case 'heading':
        return (
          <div key={key} className="settings-section-heading mb-field">
            <h3 className="flex items-center gap-compact font-semibold tracking-tight">
              <SectionIcon icon={block.icon} />
              <span>{uiLabel(text, block.title)}</span>
              {block.tip && <InfoTip label={uiLabel(text, block.title)} content={uiLabel(text, block.tip)} />}
            </h3>
            {block.help && (
              <p className="max-w-[68ch] leading-relaxed whitespace-pre-line">
                {renderMultilineCopy(uiLabel(text, block.help))}
              </p>
            )}
          </div>
        );
      case 'note':
        return block.pre ? (
          <pre key={key} id={block.id} className={cn(block.style && noteClasses[block.style], 'select-text')}>
            {block.format ? block.format(text) : uiLabel(text, block.text)}
          </pre>
        ) : (
          <p
            key={key}
            id={block.id}
            className={cn(block.style && noteClasses[block.style], 'whitespace-pre-line')}
            role={block.live ? 'status' : undefined}
            aria-live={block.live ? 'polite' : undefined}
          >
            {renderMultilineCopy(block.format ? block.format(text) : uiLabel(text, block.text))}
          </p>
        );
      case 'action':
        return (
          <Button
            key={key}
            id={block.id}
            type="button"
            data-contribution-id={block.contributionId}
            aria-pressed={block.selected}
            variant={
              block.destructive ? 'destructive' : block.compact ? 'ghost' : block.primary ? 'default' : 'outline'
            }
            size="sm"
            disabled={busy || block.disabled}
            onClick={block.run}
          >
            {uiLabel(text, block.label)}
          </Button>
        );
      case 'group': {
        if (block.kind === 'stepper') {
          return (
            <nav
              key={key}
              id={block.id}
              className={groups.stepper}
              aria-label={text(($) => $['settings-links-navigation'])}
            >
              {block.blocks.map((item, stepIndex) => {
                if (item.type !== 'action') return null;
                return (
                  <div
                    key={item.id || stepIndex}
                    data-active={item.primary ? 'true' : undefined}
                    onClick={() => {
                      if (!busy && !item.disabled) item.run();
                    }}
                    className={cn(
                      'inline-flex cursor-pointer items-center gap-control rounded-control px-field py-compact text-body transition-colors',
                      item.primary
                        ? 'bg-secondary font-medium text-foreground'
                        : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                      (busy || item.disabled) && 'pointer-events-none opacity-60',
                    )}
                  >
                    <Action
                      type="button"
                      id={item.id}
                      disabled={busy || item.disabled}
                      aria-current={item.primary ? 'page' : undefined}
                      onClick={(event) => {
                        event.stopPropagation();
                        item.run();
                      }}
                      className="bg-transparent p-0 text-left text-inherit outline-none focus-visible:underline"
                    >
                      {uiLabel(text, item.label)}
                    </Action>
                    {item.badge && <span className="text-micro font-normal text-muted-foreground">{item.badge}</span>}
                  </div>
                );
              })}
            </nav>
          );
        }
        const children = <Blocks blocks={block.blocks} busy={busy} />;
        if (block.kind === 'purpose-card') {
          return (
            <fieldset
              key={key}
              id={block.id}
              className="purpose-section settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
            >
              <div className="mb-field flex flex-wrap items-start justify-between gap-control">
                <div className="settings-section-heading min-w-0">
                  {block.title && (
                    <legend className="float-left m-0 flex items-center gap-compact p-0 text-heading font-semibold tracking-tight text-foreground">
                      <SectionIcon icon={block.icon} />
                      <span>{uiLabel(text, block.title)}</span>
                      {block.tip && <InfoTip label={uiLabel(text, block.title)} content={uiLabel(text, block.tip)} />}
                    </legend>
                  )}
                  {block.subtitle && (
                    <p className="mt-1 mb-0 clear-left max-w-[68ch] text-caption leading-relaxed whitespace-pre-line text-muted-foreground">
                      {renderMultilineCopy(uiLabel(text, block.subtitle))}
                    </p>
                  )}
                </div>
                {block.headerToggle && <HeaderSwitch field={block.headerToggle} />}
              </div>
              <div className="purpose-section-body">{children}</div>
            </fieldset>
          );
        }
        if (block.kind === 'collapsible') {
          const summary = block.formatSummary?.(text) ?? (block.summary ? uiLabel(text, block.summary) : '');
          return (
            <Collapsible
              key={key}
              id={block.id}
              open={block.defaultOpen}
              className="settings-collapsible"
              label={uiLabel(text, block.title ?? (($) => $['settings-advanced-parameters']))}
              summary={summary}
            >
              {children}
            </Collapsible>
          );
        }
        if (block.kind === 'fieldset')
          return (
            <fieldset key={key} id={block.id}>
              {block.title && <legend>{uiLabel(text, block.title)}</legend>}
              {children}
            </fieldset>
          );
        if (block.kind === 'card') {
          const tone = block.badgeTone ?? 'muted';
          return (
            <article
              key={key}
              id={block.id}
              className={cn(groups.card, block.active && 'border-primary/60 ring-2 ring-primary/15')}
            >
              {(block.title || block.badge) && (
                <div className="mb-compact flex flex-wrap items-center justify-between gap-control">
                  {block.title && (
                    <h3 className="m-0 text-reading font-semibold text-foreground">{uiLabel(text, block.title)}</h3>
                  )}
                  <div className="flex items-center gap-compact">
                    {block.active && <Badge>{text(($) => $['settings-editing'])}</Badge>}
                    {block.badge && <Badge variant={badgeTones[tone]}>{uiLabel(text, block.badge)}</Badge>}
                  </div>
                </div>
              )}
              {block.url && (
                <p className="mt-0 mb-control truncate font-mono text-caption text-muted-foreground" title={block.url}>
                  {block.url}
                </p>
              )}
              {block.meta && block.meta.length > 0 && (
                <div className="mb-control flex flex-wrap gap-compact">
                  {block.meta.map((chip, chipIndex) => (
                    <span
                      key={chipIndex}
                      className="rounded-control bg-muted px-control py-0.5 text-micro text-muted-foreground"
                    >
                      {typeof chip === 'object' ? chip.format(text) : uiLabel(text, chip)}
                    </span>
                  ))}
                </div>
              )}
              {children}
            </article>
          );
        }
        return (
          <div key={key} id={block.id} className={groups[block.kind]}>
            {children}
          </div>
        );
      }
    }
  });
}

export function SettingsTabs({
  mode,
  children,
  alternateSelected,
  onSelectTab,
}: {
  mode: 'platform' | 'role';
  children?: ReactNode;
  alternateSelected?: string;
  onSelectTab?: (id: string) => void;
}) {
  const { t } = useTranslation();
  const settingsText = useSettingsText();
  const { tabs, busy } = (mode === 'platform' ? platform : role).useSnapshot();
  const active = alternateSelected ?? tabs.find((tab) => tab.selected)?.id;

  return (
    <SegmentedControl
      as="nav"
      value={active}
      className="max-[880px]:relative min-[881px]:sticky min-[881px]:top-(--workspace-sticky-top) min-[881px]:grid min-[881px]:w-full"
      id={mode === 'platform' ? 'global-settings-tabs' : 'role-settings-tabs'}
      aria-label={
        mode === 'platform'
          ? t(($) => $['core-settings-ui-platform-categories'])
          : t(($) => $['core-settings-ui-role-categories'])
      }
    >
      {tabs.map((tab) => (
        <Button
          key={tab.id}
          type="button"
          size="sm"
          variant="ghost"
          data-settings-tab={tab.id}
          className="min-w-0 whitespace-normal min-[881px]:h-auto min-[881px]:min-h-8 min-[881px]:justify-start min-[881px]:py-compact min-[881px]:text-start"
          aria-current={active === tab.id ? 'page' : undefined}
          disabled={busy}
          onClick={
            !alternateSelected && tab.selected ? undefined : onSelectTab ? () => onSelectTab(tab.id) : tab.activate
          }
        >
          {translateKnown(
            t,
            mode === 'platform' ? platformSettingsTabs : roleSettingsTabs,
            tab.id,
            uiLabel(settingsText, tab.title),
          )}
        </Button>
      ))}
      {children}
    </SegmentedControl>
  );
}

function DefaultsGuide() {
  const { t } = useTranslation();
  const { preferences, update } = useGuidance();
  const [step, setStep] = useState<0 | 1>(0);
  if (!preferences || preferences.home === 'skipped' || preferences.dismissed.includes('defaults')) return null;
  const dismiss = () => update({ action: 'dismiss', task: 'defaults' });
  const target =
    step === 0 ? '#global-settings-tabs [data-settings-tab=desktop]' : '#global-settings-body .settings-section-card';
  const title =
    step === 0 ? t(($) => $['core-guide-defaults-title']) : t(($) => $['core-guide-defaults-priority-title']);
  return (
    <Spotlight key={`defaults:${step}`} id="defaults" target={target} title={title} onDismiss={dismiss}>
      <p className="m-0">
        {step === 0 ? t(($) => $['core-guide-defaults-intro']) : t(($) => $['core-guide-defaults-priority-body'])}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-control border-t border-border pt-control">
        <span className="text-micro tabular-nums text-muted-foreground">{step + 1} / 2</span>
        <div className="flex items-center gap-control">
          {step === 0 ? (
            <>
              <Button type="button" size="compact" variant="ghost" onClick={dismiss}>
                {t(($) => $['core-guide-skip'])}
              </Button>
              <Button type="button" size="compact" onClick={() => setStep(1)}>
                {t(($) => $['core-guide-next'])}
              </Button>
            </>
          ) : (
            <>
              <Button type="button" size="compact" variant="ghost" onClick={() => setStep(0)}>
                {t(($) => $['core-guide-prev'])}
              </Button>
              <Button type="button" size="compact" onClick={dismiss}>
                {t(($) => $['core-guide-finish'])}
              </Button>
            </>
          )}
        </div>
      </div>
    </Spotlight>
  );
}

function ProactiveAssistDialog({ inquiry, busy }: { inquiry: NonNullable<Model['assistInquiry']>; busy: boolean }) {
  const text = useSettingsText();
  const [mode, setMode] = useState<'light' | 'primary'>('light');
  const [lightModel, setLightModel] = useState(() => {
    const candidate = inquiry.availableModels.find(
      (id) => id !== inquiry.primaryModel && /mini|flash|haiku|lite|small|8b|7b/i.test(id),
    );
    return candidate || '';
  });
  const [alsoMemory, setAlsoMemory] = useState(true);

  const canConfirm = mode === 'primary' || lightModel.trim().length > 0;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) inquiry.onSkip();
      }}
    >
      <DialogContent className="sm:max-w-lg" showCloseButton={!busy}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-compact">
            <Sparkles className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <span>{text(($) => $['settings-assist-inquiry-title'])}</span>
          </DialogTitle>
          <DialogDescription>{text(($) => $['settings-assist-inquiry-desc'])}</DialogDescription>
        </DialogHeader>

        <div className="grid gap-control">
          <label
            className={cn(
              'grid cursor-pointer gap-control rounded-panel border p-panel transition-colors',
              mode === 'light' ? 'border-primary bg-selection/65' : 'border-border bg-card hover:bg-accent/45',
            )}
          >
            <div className="flex items-start gap-control">
              <input
                type="radio"
                name="assist-inquiry-mode"
                className="mt-1 accent-primary"
                checked={mode === 'light'}
                onChange={() => setMode('light')}
              />
              <div className="grid min-w-0 gap-0.5">
                <span className="text-body font-semibold text-foreground">
                  {text(($) => $['settings-assist-inquiry-light-title'])}
                </span>
                <span className="text-caption text-muted-foreground">
                  {text(($) => $['settings-assist-inquiry-light-desc'])}
                </span>
              </div>
            </div>
            {mode === 'light' && (
              <div className="grid gap-compact ps-6">
                {inquiry.availableModels.length > 0 && (
                  <NativeSelect
                    aria-label={text(($) => $['settings-assist-inquiry-light-placeholder'])}
                    value={inquiry.availableModels.includes(lightModel) ? lightModel : ''}
                    onChange={(event) => {
                      if (event.currentTarget.value) setLightModel(event.currentTarget.value);
                    }}
                  >
                    <option value="">{text(($) => $['settings-select-a-model-then-save'])}</option>
                    {inquiry.availableModels.map((id) => (
                      <option key={id} value={id}>
                        {id}
                      </option>
                    ))}
                  </NativeSelect>
                )}
                <Input
                  value={lightModel}
                  maxLength={500}
                  placeholder={text(($) => $['settings-assist-inquiry-light-placeholder'])}
                  onChange={(event) => setLightModel(event.currentTarget.value)}
                />
                <label className="mt-tight flex cursor-pointer items-center gap-compact text-caption text-muted-foreground">
                  <input
                    type="checkbox"
                    className="accent-primary"
                    checked={alsoMemory}
                    onChange={(event) => setAlsoMemory(event.currentTarget.checked)}
                  />
                  <span>{text(($) => $['settings-assist-inquiry-also-memory'])}</span>
                </label>
              </div>
            )}
          </label>

          <label
            className={cn(
              'flex cursor-pointer items-start gap-control rounded-panel border p-panel transition-colors',
              mode === 'primary' ? 'border-primary bg-selection/65' : 'border-border bg-card hover:bg-accent/45',
            )}
          >
            <input
              type="radio"
              name="assist-inquiry-mode"
              className="mt-1 accent-primary"
              checked={mode === 'primary'}
              onChange={() => setMode('primary')}
            />
            <div className="grid min-w-0 gap-0.5">
              <span className="text-body font-semibold text-foreground [overflow-wrap:anywhere]">
                {text(($) => $['settings-assist-inquiry-primary-title'], { model: inquiry.primaryModel })}
              </span>
              <span className="text-caption text-muted-foreground">
                {text(($) => $['settings-assist-inquiry-primary-desc'])}
              </span>
            </div>
          </label>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" disabled={busy} onClick={inquiry.onSkip}>
            {text(($) => $['settings-assist-inquiry-skip'])}
          </Button>
          <Button
            type="button"
            disabled={busy || !canConfirm}
            onClick={() => inquiry.onConfirm({ mode, lightModel: lightModel.trim(), alsoMemory })}
          >
            {text(($) => $['settings-assist-inquiry-confirm'])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function RoleGrouping() {
  const model = role.useSnapshot();
  return (
    <div
      id="role-grouping"
      className="settings-role-grouping mx-auto my-panel flex max-w-[1100px] flex-wrap items-center gap-x-field gap-y-tight rounded-panel border border-border bg-card px-panel py-control text-card-foreground"
      key={model.epoch}
      hidden={!model.grouping?.length}
    >
      {model.grouping && <Blocks blocks={model.grouping} busy={model.busy} />}
    </div>
  );
}

export function SettingsBody({
  mode,
  renderAssets,
  identityControls,
  generalControls,
}: {
  mode: 'platform' | 'role';
  renderAssets?: (owner: Model['assets']) => ReactNode;
  identityControls?: ReactNode;
  generalControls?: ReactNode;
}) {
  const { t } = useTranslation();
  const settingsText = useSettingsText();
  const model = (mode === 'platform' ? platform : role).useSnapshot();
  const body = useRef<HTMLDivElement>(null);
  const active = model.tabs.find((tab) => tab.selected)?.id;
  const guide = model.chatGuide;
  useLayoutEffect(() => {
    const panel = body.current;
    if (panel?.getClientRects().length && active) {
      panel.closest('[data-slot=scroll-area-viewport]')?.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [active]);

  return (
    <div
      ref={body}
      id={mode === 'platform' ? 'global-settings-body' : 'role-settings-body'}
      className="settings-body platform-enter min-w-0"
      key={model.epoch}
    >
      {model.header && model.header.length > 0 && <Blocks blocks={model.header} busy={model.busy} />}
      {guide && (
        <>
          <TaskGuide
            task="models"
            target={
              guide.current === 0
                ? '#global-settings-body [name=baseUrl]'
                : guide.current === 3 && guide.backHome
                  ? '#guide-return-home'
                  : guide.services
                    ? '#ai-tab-chat'
                    : guide.current === 1
                      ? '#pull-chat-models'
                      : '#global-settings-body .model-picker, #global-settings-body [name=chat-model]'
            }
            title={t(
              guide.current === 0
                ? ($) => $['core-guide-service']
                : guide.current === 1
                  ? ($) => $['core-guide-pull-models']
                  : guide.current === 2
                    ? ($) => $['core-guide-model']
                    : ($) => $['core-guide-talk'],
            )}
          >
            <p>
              {renderMultilineCopy(
                guide.current === 0
                  ? t(($) => $['core-guide-serviceHint'])
                  : guide.current === 1
                    ? t(($) => $['core-guide-pull-models-hint'])
                    : guide.current === 2
                      ? t(($) => $['core-guide-modelHint'])
                      : t(($) => $['core-guide-saved']),
              )}
            </p>
          </TaskGuide>
          {guide.fromChat && (
            <p className="mb-field text-caption whitespace-pre-line text-muted-foreground">
              {renderMultilineCopy(t(($) => $['core-guide-origin']))}
            </p>
          )}
          {guide.backHome && (
            <div className="mb-field">
              <Button
                id="guide-return-home"
                type="button"
                size="sm"
                variant="outline"
                disabled={model.busy}
                onClick={guide.backHome}
              >
                {t(($) => $['core-guide-back'])}
              </Button>
            </div>
          )}
        </>
      )}
      {model.assistInquiry && <ProactiveAssistDialog inquiry={model.assistInquiry} busy={model.busy} />}
      {model.petSize && <PetSize model={model.petSize} busy={model.busy} />}
      {model.soundGuide && (
        <TaskGuide
          task="sound"
          target="#role-settings-body [data-guide-target=voiceVolume]"
          title={t(($) => $['core-guide-volume'])}
        >
          {t(($) => $['core-guide-sound'])}
        </TaskGuide>
      )}
      {mode === 'platform' && model.defaultsGuide && <DefaultsGuide />}
      <div
        className={cn(
          model.layout === 'split' &&
            'settings-split grid min-w-0 items-start gap-section min-[940px]:grid-cols-[minmax(0,1fr)_minmax(340px,420px)]',
        )}
      >
        {model.content.length > 0 && (
          <div className="min-w-0">
            <Blocks blocks={model.content} busy={model.busy} />
          </div>
        )}
        {model.save && (
          <form
            key={model.formEpoch}
            className={cn(
              'settings-editor grid min-w-0 gap-panel',
              model.layout === 'split' && 'min-[940px]:sticky min-[940px]:top-(--workspace-sticky-top)',
            )}
            onSubmit={(event) => {
              event.preventDefault();
              model.save();
            }}
          >
            {partitionControlSections(model.controls ?? []).map((section, index) =>
              section.card ? (
                <section
                  key={index}
                  className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
                >
                  <Blocks blocks={section.blocks} busy={model.busy} />
                  <SectionScheduleBar blocks={section.blocks} />
                </section>
              ) : (
                <Fragment key={index}>
                  <Blocks blocks={section.blocks} busy={model.busy} />
                </Fragment>
              ),
            )}
            {(!model.automatic || model.retry) && (
              <Toolbar className="settings-save sticky bottom-0 z-2 justify-between gap-x-panel rounded-panel border border-border bg-card/92 px-inset py-field shadow-raised backdrop-blur-sm">
                {model.busy && <small role="status">{t(($) => $['core-settings-busy'])}</small>}
                <Button type="submit" disabled={model.busy} aria-busy={model.busy}>
                  {model.busy && <Loader2 className="motion-safe:animate-spin" aria-hidden="true" />}
                  {model.saveLabel
                    ? uiLabel(settingsText, model.saveLabel)
                    : t(($) => $['core-settings-ui-save-section'])}
                </Button>
              </Toolbar>
            )}
          </form>
        )}
      </div>
      {mode === 'role' && active === 'assets' && <RoleGrouping />}
      {model.assets && renderAssets?.(model.assets)}
      {active === 'persona' && identityControls}
      {mode === 'platform' && active === 'general' && generalControls && (
        <div className="mt-panel grid min-w-0 gap-panel">{generalControls}</div>
      )}
    </div>
  );
}

declare global {
  interface Window {
    renderPlatformSettings: typeof settingsView.publish;
  }
}

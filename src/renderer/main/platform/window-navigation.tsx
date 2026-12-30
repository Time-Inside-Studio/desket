import { defaultShortcuts, formatShortcut, shortcutFromEvent } from '../../../shared/contracts/desktop-shortcuts';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PointerEvent, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Blocks,
  Bot,
  ChevronRight,
  LayoutGrid,
  Bug,
  Ellipsis,
  Globe,
  House,
  Laptop,
  Library,
  MessageCircle,
  Monitor,
  Moon,
  Network,
  Package,
  PanelLeft,
  RefreshCw,
  Settings,
  Smartphone,
  Sun,
} from 'lucide-react';
import { Popover as PopoverPrimitive, Select as SelectPrimitive } from 'radix-ui';
import { changeAppLanguage, languageLabel, SUPPORTED_LANGUAGES, type AppLanguage } from '../../shared/i18n';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel } from '../../shared/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../shared/ui/tooltip';
import type { BotSummary, PocketSyncSummary, RoleTarget } from './workspace/model';
import { UpdateIndicator } from './workspace/app-update';
import { settings as settingsApi } from './api';
import { ThemeScope } from './theme';
import { WindowToaster } from '../../shared/ui/sonner';
import { DesketWordmark } from '../../shared/ui/brand-mark';
import { appearanceKey, darkMode, readAppearance } from '../../shared/window-appearance';
import {
  applyThemeAccentPair,
  readThemeAccent,
  resolveThemeAccentPair,
  subscribeThemeAccent,
} from '../../shared/theme-accent';
import { applyTypography, readTypography, subscribeTypography } from '../../shared/typography';

type Layout = 'side' | 'top';
type Appearance = 'system' | 'light' | 'dark';
export function PlatformBrand() {
  return (
    <span className="space-brand inline-flex shrink-0 items-center gap-control whitespace-nowrap text-reading font-[650]">
      <img
        src="/assets/icon.png"
        className="size-6 object-contain"
        width={24}
        height={24}
        alt=""
        data-brand-intro-target="icon"
      />
      <DesketWordmark className="space-brand-wordmark h-[12px] w-auto translate-y-[0.5px] text-foreground" />
      <span className="sr-only">Desket</span>
    </span>
  );
}

type BotControls = {
  bots?: BotSummary[];
  botRoleName: (role: RoleTarget) => string;
  onManageBot: (role?: RoleTarget) => Promise<unknown>;
};

function BotStatus({
  bots = [],
  botRoleName,
  onManageBot,
  onError,
}: BotControls & { onError: (message: string, error: boolean) => void }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  if (!bots.length) return null;
  const labels = {
    missing: t(($) => $['platform-extra-bot-missing']),
    inactive: t(($) => $['platform-extra-bot-inactive']),
    disabled: t(($) => $['platform-extra-bot-disabled']),
    identifying: t(($) => $['platform-extra-bot-identifying']),
    unbound: t(($) => $['platform-extra-bot-unbound']),
    connecting: t(($) => $['platform-extra-bot-connecting']),
    online: t(($) => $['platform-extra-bot-online']),
    paused: t(($) => $['platform-extra-bot-paused']),
    error: t(($) => $['platform-extra-bot-error']),
  };
  const online = bots.filter((bot) => !bot.missingKey && bot.roles.some((role) => role.state === 'online')).length;
  const summary = t(($) => $['platform-extra-bot-summary'], { online, total: bots.length });
  const states = bots.flatMap((bot) => bot.roles.map((role) => role.state));
  const problem = bots.some((bot) => bot.missingKey) || states.includes('error');
  const dot = problem
    ? 'bg-destructive'
    : states.includes('unbound')
      ? 'bg-amber-500'
      : states.includes('connecting') || states.includes('identifying')
        ? 'bg-sky-500'
        : online === bots.length
          ? 'bg-emerald-500'
          : online
            ? 'bg-amber-500'
            : 'bg-muted-foreground/50';
  function manage(role?: RoleTarget) {
    setOpen(false);
    onManageBot(role && { characterId: role.characterId, version: role.version }).catch((error) =>
      onError(error.message, true),
    );
  }
  return (
    <PopoverPrimitive.Root open={open} onOpenChange={setOpen}>
      <Tooltip open={open ? false : undefined}>
        <TooltipTrigger asChild>
          <PopoverPrimitive.Trigger asChild>
            <Button
              id="titlebar-bots"
              type="button"
              variant="ghost"
              size="icon-sm"
              className="relative"
              aria-label={summary}
            >
              <Bot aria-hidden="true" />
              <span
                aria-hidden="true"
                className={
                  'pointer-events-none absolute top-1.5 end-1.5 size-2 rounded-full ring-2 ring-background ' + dot
                }
              />
            </Button>
          </PopoverPrimitive.Trigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{summary}</TooltipContent>
      </Tooltip>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align="end"
          sideOffset={8}
          aria-label={summary}
          className="platform-language-options z-50 grid w-80 max-w-[calc(100vw-24px)] gap-field rounded-panel border border-border bg-popover p-panel text-popover-foreground shadow-floating outline-none"
        >
          <div className="text-body font-semibold" aria-live="polite">
            {summary}
          </div>
          <div className="grid max-h-[45vh] gap-tight overflow-y-auto">
            {bots.map((bot) => (
              <div key={bot.id} className="grid min-w-0 gap-tight">
                <span className="text-body font-medium [overflow-wrap:anywhere]">{bot.name}</span>
                {bot.missingKey || !bot.roles.length ? (
                  <span className="text-caption text-muted-foreground">
                    {bot.missingKey ? labels.missing : labels.inactive}
                  </span>
                ) : (
                  bot.roles.map((role) => (
                    <Button
                      key={role.characterId}
                      variant="ghost"
                      size="sm"
                      className="h-auto min-w-0 justify-between py-1 text-start"
                      onClick={() => manage(role)}
                    >
                      <span className="min-w-0 flex-1 whitespace-normal [overflow-wrap:anywhere]">
                        {botRoleName(role)}
                      </span>
                      <Badge
                        variant={
                          role.state === 'online'
                            ? 'success'
                            : role.state === 'error'
                              ? 'destructive'
                              : role.state === 'unbound'
                                ? 'warning'
                                : 'secondary'
                        }
                      >
                        {labels[role.state]}
                      </Badge>
                      <ChevronRight aria-hidden="true" />
                    </Button>
                  ))
                )}
              </div>
            ))}
          </div>
          <p className="text-caption text-muted-foreground">{t(($) => $['platform-extra-bot-hint'])}</p>
          <Button variant="outline" size="sm" onClick={() => manage()}>
            {t(($) => $['platform-extra-bot-manage'])}
          </Button>
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  );
}

export function PlatformTitleBar({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <header
      className="platform-window-bar relative [grid-area:1/1/2/-1] flex items-center gap-control bg-background ps-[max(14px,var(--caption-inset-left))] pe-[calc(var(--caption-controls)+8px)] select-none [-webkit-app-region:drag]"
      aria-label={t(($) => $['core-platform-title-bar'])}
    >
      {children}
    </header>
  );
}
type Preferences = { layout?: Layout; width?: number };
type NavigationItem = { id?: string; page: string; label: string; children?: NavigationItem[] };
type NavigationGroup = { id: string; label: string; items: NavigationItem[] };

const storageKey = 'desket.platform.navigation';
const storageFormat = 'desket-platform-navigation';
const wideWindow = '(min-width: 1024px)';
const minWidth = 168;
const maxWidth = 320;
const icons = {
  home: House,
  inbox: MessageCircle,
  library: Library,
  more: LayoutGrid,
  graph: Network,
  runtime: Activity,
  plugins: Blocks,
  settings: Settings,
  pocket: Smartphone,
  packages: Package,
  devtools: Bug,
};

function readPreferences(): Preferences {
  try {
    const value = JSON.parse(localStorage.getItem(storageKey) ?? '{}');
    if (value?.format !== storageFormat) return {};
    return {
      layout: value?.layout === 'side' || value?.layout === 'top' ? value.layout : undefined,
      width: Number.isFinite(value?.width) ? Math.min(maxWidth, Math.max(minWidth, value.width)) : undefined,
    };
  } catch {
    return {};
  }
}

function fitWidth(width: number) {
  return Math.round(Math.max(minWidth, Math.min(width, maxWidth, innerWidth * 0.36)));
}

function revealAppearance(button: HTMLButtonElement | null, update: () => void) {
  if (!button || !document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
    update();
    return;
  }
  const rect = button.getBoundingClientRect();
  const centerX = rect.left + rect.width / 2;
  const centerY = rect.top + rect.height / 2;
  const radius = Math.hypot(Math.max(centerX, innerWidth - centerX), Math.max(centerY, innerHeight - centerY));
  const style = document.documentElement.style;
  style.setProperty('--appearance-origin', `${centerX}px ${centerY}px`);
  style.setProperty('--appearance-radius', `${Math.ceil(radius)}px`);
  document.startViewTransition({ types: ['platform-appearance'], update: () => flushSync(update) });
}

function nativePalette() {
  const style = getComputedStyle(document.documentElement);
  const color = (name: string) => style.getPropertyValue(name).trim();
  return {
    background: color('--background'),
    surface: color('--card'),
    surfaceHover: color('--secondary'),
    surfacePressed: color('--accent'),
    border: color('--border'),
    text: color('--foreground'),
    textMuted: color('--muted-foreground'),
    accent: color('--primary-fill'),
    accentText: color('--primary-fill-foreground'),
    accentHover: color('--primary-fill-hover'),
    focus: color('--ring'),
    selection: color('--selection'),
    danger: color('--destructive'),
  };
}

export function PlatformWindow({
  groups,
  mac = false,
  navigationShortcut = defaultShortcuts(mac).navigation,
  page,
  revision,
  libraryCount,
  bots,
  botRoleName,
  onManageBot,
  pocketSync,
  version,
  windowBackdrop = 'off',
  onNavigate,
  onError,
  children,
}: BotControls & {
  groups: NavigationGroup[];
  mac?: boolean;
  navigationShortcut?: string;
  page: string;
  revision: string | number | undefined;
  libraryCount: number | undefined;
  pocketSync?: PocketSyncSummary;
  version: string | undefined;
  windowBackdrop?: 'off' | 'frosted' | 'mica';
  onNavigate: (page: string) => Promise<unknown>;
  onError: (message: string, error: boolean) => void;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [preferences, setPreferences] = useState(readPreferences);
  const [appearancePreference, setAppearancePreference] = useState(readAppearance);
  const [themeAccent, setThemeAccent] = useState(readThemeAccent);
  const [typography, setTypography] = useState(readTypography);
  const [systemDark, setSystemDark] = useState(() => matchMedia(darkMode).matches);
  const appearance = appearancePreference === 'system' ? (systemDark ? 'dark' : 'light') : appearancePreference;
  const dark = appearance === 'dark';
  const [wide, setWide] = useState(() => matchMedia(wideWindow).matches);
  const side = preferences.layout ? preferences.layout === 'side' : wide;
  const shell = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const navContainer = useRef<HTMLDivElement>(null);
  const [navOverflow, setNavOverflow] = useState(false);
  const [syncPopoverOpen, setSyncPopoverOpen] = useState(false);
  const [syncTriggering, setSyncTriggering] = useState(false);
  const [expandedItems, setExpandedItems] = useState<Record<string, boolean>>({});
  const syncDot: 'realtime' | 'syncing' | 'pending' | 'offline' | undefined = pocketSync?.configured
    ? pocketSync.hasPending || pocketSync.needsReview
      ? 'pending'
      : pocketSync.syncing
        ? 'syncing'
        : pocketSync.realtime || pocketSync.onlineCount > 0
          ? 'realtime'
          : 'offline'
    : undefined;
  useEffect(() => {
    const parent = groups
      .flatMap((group) => group.items)
      .find((item) => item.children?.some((child) => child.page === page));
    if (!parent) return;
    setExpandedItems((previous) => (previous[parent.page] ? previous : { ...previous, [parent.page]: true }));
  }, [groups, page]);
  const toggle = useRef<HTMLButtonElement>(null);
  const layoutTransition = useRef<{
    transition: ViewTransition;
    target: Layout;
    reverse: (() => void) | null;
  } | null>(null);
  const appearanceButton = useRef<HTMLButtonElement>(null);
  const highlight = useRef<HTMLSpanElement>(null);
  const highlightTarget = useRef<{
    page: string;
    side: boolean;
    transform: string;
    width: string;
    height: string;
  } | null>(null);
  const drag = useRef<{ pointer: number; start: number; edge: number; width: number | null; fold: boolean } | null>(
    null,
  );
  const itemKeys = groups
    .flatMap(({ items }) =>
      items.flatMap((item) => [
        item.id ?? item.page,
        ...(expandedItems[item.page] && item.children ? item.children.map((child) => child.id ?? child.page) : []),
      ]),
    )
    .join('|');

  useEffect(() => subscribeThemeAccent(() => setThemeAccent(readThemeAccent())), []);
  useEffect(() => subscribeTypography(() => setTypography(readTypography())), []);

  useLayoutEffect(() => {
    document.documentElement.dataset.platformAppearance = appearance;
    const accentPair = resolveThemeAccentPair(themeAccent);
    applyThemeAccentPair(accentPair, appearance);
    applyTypography(typography);
    void window.platform
      .setAppearance(appearance, nativePalette(), appearancePreference, accentPair, typography)
      .catch(() => {});
  }, [appearance, appearancePreference, themeAccent, typography]);

  useLayoutEffect(() => {
    if (windowBackdrop === 'off') delete document.documentElement.dataset.windowBackdrop;
    else document.documentElement.dataset.windowBackdrop = windowBackdrop;
  }, [windowBackdrop]);

  useEffect(() => {
    const query = matchMedia(darkMode);
    const sync = () => {
      const update = () => setSystemDark(query.matches);
      if (appearancePreference === 'system') revealAppearance(appearanceButton.current, update);
      else update();
    };
    setSystemDark(query.matches);
    query.addEventListener('change', sync);
    return () => query.removeEventListener('change', sync);
  }, [appearancePreference]);

  function chooseAppearance(next: Appearance) {
    const nextDark = next === 'system' ? systemDark : next === 'dark';
    const update = () => setAppearancePreference(next);
    if (nextDark === dark) update();
    else revealAppearance(appearanceButton.current, update);
    try {
      localStorage.setItem(appearanceKey, next);
    } catch {
      // The live appearance also works without browser storage.
    }
  }

  const save = useCallback((next: Preferences) => {
    setPreferences(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ format: storageFormat, ...next }));
    } catch {
      // The live layout still works when the storage partition is unavailable.
    }
  }, []);

  const toggleNavigation = useCallback(
    function toggleNavigation() {
      const active = layoutTransition.current;
      if (active) {
        // Cancel two clicks before the update. Once moving, finish the slide before reversing it.
        if (active.target !== (side ? 'side' : 'top')) {
          layoutTransition.current = null;
          active.transition.skipTransition();
        } else {
          active.reverse = active.reverse ? null : toggleNavigation;
        }
        return;
      }
      const next = side ? 'top' : 'side';
      const changeLayout = () => save({ ...preferences, layout: next });
      if (
        document.hidden ||
        !document.startViewTransition ||
        !CSS.supports('selector(:active-view-transition-type(platform-navigation))') ||
        matchMedia('(prefers-reduced-motion: reduce)').matches
      ) {
        flushSync(changeLayout);
        return;
      }
      const transition = document.startViewTransition({
        types: ['platform-navigation', next === 'side' ? 'expand-sidebar' : 'collapse-sidebar'],
        update: () => {
          if (layoutTransition.current?.transition === transition && shell.current) flushSync(changeLayout);
        },
      });
      layoutTransition.current = { transition, target: next, reverse: null };
      // WebKit rejects ready when a second toggle or a hidden window skips the animation.
      void transition.ready.catch(() => {});
      const clear = () => {
        const motion = layoutTransition.current;
        if (motion?.transition !== transition) return;
        layoutTransition.current = null;
        if (shell.current) motion.reverse?.();
      };
      void transition.finished.then(clear, clear);
    },
    [preferences, save, side],
  );

  useEffect(() => {
    const query = matchMedia(wideWindow);
    const onResize = () => setWide(query.matches);
    query.addEventListener('change', onResize);
    return () => query.removeEventListener('change', onResize);
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        event.isComposing ||
        event.defaultPrevented ||
        shortcutFromEvent(event) !== navigationShortcut
      )
        return;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      event.preventDefault();
      toggleNavigation();
    };
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  }, [navigationShortcut, toggleNavigation]);

  useLayoutEffect(() => {
    const element = shell.current;
    if (preferences.width) element?.style.setProperty('--sidebar-preferred-width', preferences.width + 'px');
    else element?.style.removeProperty('--sidebar-preferred-width');
  }, [preferences.width]);

  useLayoutEffect(() => {
    if (side) return;
    drag.current = null;
    shell.current?.removeAttribute('data-sidebar-fold');
    shell.current?.style.removeProperty('--sidebar-drag-width');
  }, [side]);

  useLayoutEffect(() => {
    const list = nav.current;
    const indicator = highlight.current;
    if (!list || !indicator) return;
    const active = list.querySelector<HTMLButtonElement>('[aria-current="page"]');
    if (!active) {
      highlightTarget.current = null;
      indicator.hidden = true;
      return;
    }
    const update = () => {
      const rowRect = active.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      const transform = `translate(${rowRect.left - listRect.left}px, ${rowRect.top - listRect.top}px)`;
      const width = rowRect.width + 'px';
      const height = rowRect.height + 'px';
      const previous = highlightTarget.current;
      if (
        previous?.side === side &&
        previous.page === page &&
        previous.transform === transform &&
        previous.width === width &&
        previous.height === height
      )
        return;
      highlightTarget.current = { page, side, transform, width, height };
      indicator.style.transition = previous?.side === side && previous.page !== page ? '' : 'none';
      Object.assign(indicator.style, { transform, width, height });
      indicator.hidden = false;
    };
    update();
    if (!side) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const observer = new ResizeObserver(update);
    observer.observe(list);
    for (const button of list.querySelectorAll('button')) observer.observe(button);
    return () => observer.disconnect();
  }, [page, side, navOverflow, revision, itemKeys, i18n.language]);

  useLayoutEffect(() => {
    const list = nav.current;
    const container = navContainer.current;
    if (side || !list || !container) return;
    const update = () => setNavOverflow(list.scrollWidth > container.clientWidth);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(container);
    observer.observe(list);
    return () => observer.disconnect();
  }, [side, itemKeys, i18n.language]);

  function endResize(event: PointerEvent, commit: boolean) {
    const session = drag.current;
    if (session?.pointer !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const width = session.width;
    if (commit && session.fold) {
      toggle.current?.focus();
      shell.current?.removeAttribute('data-sidebar-fold');
      toggleNavigation();
      return;
    } else if (commit && width !== null) {
      flushSync(() => save({ ...preferences, width }));
    }
    shell.current?.style.removeProperty('--sidebar-drag-width');
    shell.current?.removeAttribute('data-sidebar-fold');
    const defaultWidth = Number.parseFloat(
      getComputedStyle(shell.current!).getPropertyValue('--sidebar-default-width'),
    );
    const restored = preferences.width ?? defaultWidth;
    event.currentTarget.setAttribute(
      'aria-valuenow',
      String(fitWidth(commit && !session.fold && width !== null ? width : restored)),
    );
  }

  const toggleLabel = side
    ? t(($) => $['core-platform-collapse-sidebar'])
    : t(($) => $['core-platform-expand-sidebar']);
  return (
    <ThemeScope
      ref={shell}
      theme={null}
      className="app-shell grid h-dvh grid-cols-[var(--sidebar-size)_minmax(0,1fr)] grid-rows-[var(--caption-height)_minmax(0,1fr)] overflow-hidden"
      data-navigation={side ? 'side' : 'top'}
    >
      <PlatformTitleBar>
        <div className="platform-titlebar-brand flex min-w-0 shrink-0 items-center gap-control">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                ref={toggle}
                type="button"
                variant="ghost"
                size="icon-sm"
                className="platform-sidebar-toggle"
                aria-label={toggleLabel}
                aria-controls="platform-navigation"
                aria-expanded={side}
                aria-keyshortcuts={navigationShortcut.replace(/(Left|Right|Up|Down)$/, 'Arrow$1')}
                onClick={toggleNavigation}
              >
                <PanelLeft aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {toggleLabel + ' (' + formatShortcut(navigationShortcut, mac) + ')'}
            </TooltipContent>
          </Tooltip>
          <PlatformBrand />
        </div>
        <div className="platform-titlebar-workspace flex min-w-0 items-center gap-control">
          <div className="platform-caption-actions ms-auto flex shrink-0 items-center gap-tight">
            <UpdateIndicator onOpen={() => void onNavigate('about').catch((error) => onError(error.message, true))} />
            <BotStatus bots={bots} botRoleName={botRoleName} onManageBot={onManageBot} onError={onError} />
            {pocketSync?.configured && (
              <PopoverPrimitive.Root open={syncPopoverOpen} onOpenChange={setSyncPopoverOpen}>
                <Tooltip open={syncPopoverOpen ? false : undefined}>
                  <TooltipTrigger asChild>
                    <PopoverPrimitive.Trigger asChild>
                      <Button
                        id="titlebar-pocket-sync"
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="relative"
                        aria-label={t(($) => $['platform-extra-pocket-title'])}
                      >
                        <Smartphone aria-hidden="true" />
                        <span
                          className={
                            'pointer-events-none absolute top-1.5 end-1.5 size-2 rounded-full ring-2 ring-background ' +
                            (syncDot === 'realtime'
                              ? 'bg-emerald-500'
                              : syncDot === 'syncing'
                                ? 'animate-pulse bg-sky-500'
                                : syncDot === 'pending'
                                  ? 'bg-amber-500'
                                  : 'bg-muted-foreground/50')
                          }
                          aria-hidden="true"
                        />
                      </Button>
                    </PopoverPrimitive.Trigger>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {t(($) => $['platform-extra-pocket-home-summary'], {
                      online: pocketSync.onlineCount,
                      total: Math.max(1, pocketSync.totalCount),
                    })}
                  </TooltipContent>
                </Tooltip>
                <PopoverPrimitive.Portal>
                  <PopoverPrimitive.Content
                    align="end"
                    sideOffset={8}
                    className="platform-language-options z-50 w-76 rounded-panel border border-border bg-popover p-panel text-popover-foreground shadow-floating outline-none"
                  >
                    <div className="grid gap-field">
                      <div className="flex items-center justify-between gap-control">
                        <span className="font-semibold text-body">{t(($) => $['platform-extra-pocket-trusted'])}</span>
                        <Badge
                          variant={
                            pocketSync.hasPending || pocketSync.needsReview
                              ? 'warning'
                              : pocketSync.realtime || pocketSync.onlineCount > 0
                                ? 'success'
                                : 'secondary'
                          }
                        >
                          {!pocketSync.running
                            ? t(($) => $['platform-extra-pocket-status-paused'])
                            : pocketSync.hasPending || pocketSync.needsReview
                              ? t(($) => $['platform-extra-pocket-status-pending'])
                              : pocketSync.syncing
                                ? t(($) => $['platform-extra-pocket-status-syncing'])
                                : pocketSync.realtime
                                  ? t(($) => $['platform-extra-pocket-status-realtime'])
                                  : pocketSync.onlineCount > 0
                                    ? `${pocketSync.onlineCount}/${Math.max(1, pocketSync.totalCount)} ${t(($) => $['platform-extra-pocket-status-online'])}`
                                    : t(($) => $['platform-extra-pocket-status-offline'])}
                        </Badge>
                      </div>
                      <div className="grid gap-tight">
                        {(pocketSync.peers ?? []).map((peer) => {
                          const Icon = peer.platform === 'PC' ? Laptop : Smartphone;
                          const name =
                            peer.platform === 'iOS'
                              ? 'iPhone / iPad'
                              : peer.platform === 'Android'
                                ? 'Android 手机'
                                : peer.platform === 'PC'
                                  ? '电脑'
                                  : peer.label.split(' · ')[0] || '设备';
                          const stateLabel = !pocketSync.running
                            ? t(($) => $['platform-extra-pocket-status-paused'])
                            : peer.pending
                              ? t(($) => $['platform-extra-pocket-status-pending'])
                              : peer.syncing
                                ? t(($) => $['platform-extra-pocket-status-syncing'])
                                : peer.realtime
                                  ? t(($) => $['platform-extra-pocket-status-realtime'])
                                  : peer.connected
                                    ? t(($) => $['platform-extra-pocket-status-online'])
                                    : t(($) => $['platform-extra-pocket-status-offline']);
                          return (
                            <div
                              key={peer.id}
                              className="flex items-center justify-between gap-control rounded-control bg-secondary/45 px-control py-tight"
                            >
                              <div className="flex min-w-0 items-center gap-control">
                                <span
                                  className={
                                    'size-2 shrink-0 rounded-full ' +
                                    (peer.pending
                                      ? 'bg-amber-500'
                                      : peer.syncing
                                        ? 'animate-pulse bg-sky-500'
                                        : peer.connected
                                          ? 'bg-emerald-500'
                                          : 'bg-muted-foreground/45')
                                  }
                                />
                                <Icon size={14} className="shrink-0 text-muted-foreground" aria-hidden="true" />
                                <span className="truncate text-caption font-medium">{name}</span>
                              </div>
                              <span className="shrink-0 text-micro text-muted-foreground">{stateLabel}</span>
                            </div>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between gap-control border-t border-border pt-control">
                        {pocketSync.running && !pocketSync.needsReview ? (
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={syncTriggering}
                            onClick={() => {
                              setSyncTriggering(true);
                              void settingsApi('pocket-exchange')
                                .catch((err) => onError(err instanceof Error ? err.message : String(err), true))
                                .finally(() => setSyncTriggering(false));
                            }}
                          >
                            <RefreshCw
                              size={13}
                              className={syncTriggering || pocketSync.syncing ? 'animate-spin' : undefined}
                            />
                            {t(($) => $['platform-extra-pocket-now'])}
                          </Button>
                        ) : (
                          <span />
                        )}
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setSyncPopoverOpen(false);
                            void onNavigate('pocket').catch((err) => onError(err.message, true));
                          }}
                        >
                          {t(($) => $['platform-extra-pocket-home-manage'])}
                          <ArrowRight size={13} aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </PopoverPrimitive.Content>
                </PopoverPrimitive.Portal>
              </PopoverPrimitive.Root>
            )}
            <Select
              value={i18n.language}
              onValueChange={(language: AppLanguage) => {
                void changeAppLanguage(language)?.then((result) => {
                  if (result?.error) onError(result.error, true);
                });
              }}
            >
              <Tooltip>
                <TooltipTrigger asChild>
                  <SelectPrimitive.Trigger asChild>
                    <Button
                      id="interface-language"
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t(($) => $['core-language-label'])}
                    >
                      <Globe aria-hidden="true" />
                    </Button>
                  </SelectPrimitive.Trigger>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t(($) => $['core-language-label'])}</TooltipContent>
              </Tooltip>
              <SelectContent className="platform-language-options" align="end">
                <SelectGroup>
                  {SUPPORTED_LANGUAGES.map((language) => (
                    <SelectItem key={language} value={language}>
                      {languageLabel(language)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Select value={appearancePreference} onValueChange={chooseAppearance}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <SelectPrimitive.Trigger asChild>
                    <Button
                      ref={appearanceButton}
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={t(($) => $['core-platform-appearance'])}
                    >
                      {appearancePreference === 'system' ? (
                        <Monitor aria-hidden="true" />
                      ) : dark ? (
                        <Moon aria-hidden="true" />
                      ) : (
                        <Sun aria-hidden="true" />
                      )}
                    </Button>
                  </SelectPrimitive.Trigger>
                </TooltipTrigger>
                <TooltipContent side="bottom">{t(($) => $['core-platform-appearance'])}</TooltipContent>
              </Tooltip>
              <SelectContent className="platform-language-options" align="end">
                <SelectGroup>
                  <SelectItem value="system">{t(($) => $['core-platform-appearance-system'])}</SelectItem>
                  <SelectItem value="light">{t(($) => $['core-platform-appearance-light'])}</SelectItem>
                  <SelectItem value="dark">{t(($) => $['core-platform-appearance-dark'])}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </div>
      </PlatformTitleBar>
      <WindowToaster label={t(($) => $['core-platform-notifications'])} theme={appearance} />
      <div
        ref={navContainer}
        className="platform-navigation [grid-area:2/1] flex min-h-0 min-w-0 flex-col border-e border-border bg-background"
      >
        <ScrollArea
          className="platform-navigation-scroll flex-1"
          horizontal={!side}
          vertical={side}
          viewport={{ tabIndex: undefined }}
        >
          <nav
            id="platform-navigation"
            ref={nav}
            className="platform-navigation-list relative grid content-start gap-panel pt-tight pr-compact pb-tight pl-tight"
            aria-label={t(($) => $['core-platform-navigation'])}
          >
            <span
              ref={highlight}
              className="nav-highlight pointer-events-none absolute [inset:0_auto_auto_0] rounded-panel bg-card"
              aria-hidden="true"
              hidden
            />
            {groups.map(({ id, label, items }) => (
              <div className="nav-group grid min-w-0" key={id}>
                <p className="nav-label text-micro text-muted-foreground">{label}</p>
                {items.map((item) => {
                  const Icon = icons[item.page as keyof typeof icons] || Blocks;
                  const children = item.children;
                  const hasActiveChild = Boolean(children?.some((child) => child.page === page));
                  const expanded = Boolean(expandedItems[item.page]);
                  const dotClass =
                    'ms-auto size-2 shrink-0 rounded-full ' +
                    (syncDot === 'realtime'
                      ? 'bg-emerald-500'
                      : syncDot === 'syncing'
                        ? 'animate-pulse bg-sky-500'
                        : syncDot === 'pending'
                          ? 'bg-amber-500'
                          : 'bg-muted-foreground/45');
                  if (children && side) {
                    return (
                      <div key={item.id || item.page} className="grid min-w-0">
                        <Button
                          type="button"
                          variant="ghost"
                          className="nav-item relative flex min-w-0 items-center justify-start gap-control px-control py-0 leading-[16px] text-secondary-foreground has-[>svg]:px-control"
                          aria-expanded={expanded}
                          aria-current={page === item.page || (!expanded && hasActiveChild) ? 'page' : undefined}
                          data-page={item.page}
                          onClick={() => setExpandedItems((previous) => ({ ...previous, [item.page]: !expanded }))}
                        >
                          <Icon aria-hidden="true" />
                          <span>{item.label}</span>
                          {item.page === 'more' && syncDot && !expanded && (
                            <span className={dotClass} aria-hidden="true" />
                          )}
                          <ChevronRight
                            className={
                              (item.page === 'more' && syncDot && !expanded ? 'ms-tight' : 'ms-auto') +
                              ' size-3.5 shrink-0 text-muted-foreground transition-transform duration-200 ease-out motion-reduce:transition-none ' +
                              (expanded ? 'rotate-90' : '')
                            }
                            aria-hidden="true"
                          />
                        </Button>
                        <div
                          className={
                            'grid transition-[grid-template-rows,opacity] duration-200 ease-out motion-reduce:transition-none ' +
                            (expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0')
                          }
                          aria-hidden={!expanded}
                          inert={!expanded}
                        >
                          <div className="min-h-0 overflow-hidden">
                            <div className="grid min-w-0 gap-[2px] ps-4 pt-[2px]">
                              {children.map((child) => {
                                const ChildIcon = icons[child.page as keyof typeof icons] || Blocks;
                                return (
                                  <Button
                                    key={child.id || child.page}
                                    variant="ghost"
                                    className="nav-item relative flex min-w-0 items-center justify-start gap-control px-control py-0 leading-[16px] text-secondary-foreground has-[>svg]:px-control"
                                    aria-current={expanded && page === child.page ? 'page' : undefined}
                                    data-page={child.page}
                                    data-contribution-id={child.id}
                                    onClick={() =>
                                      onNavigate(child.page).catch((error) => onError(error.message, true))
                                    }
                                  >
                                    <ChildIcon aria-hidden="true" />
                                    <span>{child.label}</span>
                                    {child.page === 'pocket' && syncDot && (
                                      <span className={dotClass} aria-hidden="true" />
                                    )}
                                  </Button>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  }
                  return (
                    <Button
                      key={item.id || item.page}
                      variant="ghost"
                      className="nav-item relative flex min-w-0 items-center justify-start gap-control px-control py-0 leading-[16px] text-secondary-foreground has-[>svg]:px-control"
                      aria-current={page === item.page || hasActiveChild ? 'page' : undefined}
                      data-page={item.page}
                      data-contribution-id={item.id}
                      onClick={() => onNavigate(item.page).catch((error) => onError(error.message, true))}
                    >
                      <Icon aria-hidden="true" />
                      <span>{item.label}</span>
                      {item.page === 'inbox' && (
                        <ArrowUpRight
                          className="nav-external ms-auto shrink-0 text-muted-foreground opacity-70"
                          aria-hidden="true"
                        />
                      )}
                      {item.page === 'library' && libraryCount !== undefined && (
                        <span
                          className="nav-count ms-auto text-micro text-muted-foreground tabular-nums"
                          id="nav-count"
                        >
                          {libraryCount}
                        </span>
                      )}
                      {item.page === 'more' && syncDot && <span className={dotClass} aria-hidden="true" />}
                    </Button>
                  );
                })}
              </div>
            ))}
          </nav>
        </ScrollArea>
        {!side && navOverflow && (
          <Select
            value={page}
            onValueChange={(name) => {
              void onNavigate(name).catch((error) => onError(error.message, true));
            }}
          >
            <Tooltip>
              <TooltipTrigger asChild>
                <SelectPrimitive.Trigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    className="platform-nav-more"
                    aria-label={t(($) => $['core-platform-more-navigation'])}
                  >
                    <Ellipsis aria-hidden="true" />
                  </Button>
                </SelectPrimitive.Trigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t(($) => $['core-platform-more-navigation'])}</TooltipContent>
            </Tooltip>
            <SelectContent className="platform-language-options" align="end">
              {groups.map(({ id, label, items }) => (
                <SelectGroup key={id}>
                  <SelectLabel>{label}</SelectLabel>
                  {items.flatMap((item) =>
                    item.children
                      ? item.children.map((child) => (
                          <SelectItem key={child.id || child.page} value={child.page}>
                            {child.label}
                          </SelectItem>
                        ))
                      : [
                          <SelectItem key={item.id || item.page} value={item.page}>
                            {item.label}
                          </SelectItem>,
                        ],
                  )}
                </SelectGroup>
              ))}
            </SelectContent>
          </Select>
        )}
        {side && (
          <footer className="platform-sidebar-footer flex flex-wrap justify-start gap-tight border-t border-border px-inset pt-control pb-row text-micro text-muted-foreground">
            <small id="app-version">{version}</small>
          </footer>
        )}
      </div>
      {side && (
        <div
          className="platform-sidebar-edge [grid-area:2/2/-1/3] relative z-[3] ms-[-4px] w-[8px] touch-none cursor-col-resize justify-self-start [-webkit-app-region:no-drag]"
          role="separator"
          aria-label={t(($) => $['core-platform-sidebar-width'])}
          aria-orientation="vertical"
          aria-controls="platform-navigation"
          aria-valuemin={minWidth}
          aria-valuemax={fitWidth(maxWidth)}
          aria-valuenow={fitWidth(preferences.width ?? (innerWidth <= 859 ? 184 : 212))}
          tabIndex={0}
          onPointerDown={(event) => {
            if (event.button !== 0 || drag.current) return;
            event.preventDefault();
            const edge = event.currentTarget.getBoundingClientRect();
            event.currentTarget.setPointerCapture(event.pointerId);
            drag.current = {
              pointer: event.pointerId,
              start: event.clientX,
              edge: edge.x + edge.width / 2,
              width: null,
              fold: false,
            };
          }}
          onPointerMove={(event) => {
            const session = drag.current;
            if (session?.pointer !== event.pointerId) return;
            const desired = session.edge + event.clientX - session.start;
            session.fold = desired < minWidth - 40;
            session.width = fitWidth(desired);
            shell.current?.toggleAttribute('data-sidebar-fold', session.fold);
            shell.current?.style.setProperty('--sidebar-drag-width', session.width + 'px');
            event.currentTarget.setAttribute('aria-valuenow', String(session.width));
          }}
          onPointerUp={(event) => endResize(event, true)}
          onPointerCancel={(event) => endResize(event, false)}
          onLostPointerCapture={(event) => endResize(event, false)}
          onKeyDown={(event) => {
            const direction = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
            if (!direction) return;
            event.preventDefault();
            const edge = event.currentTarget.getBoundingClientRect();
            save({ ...preferences, width: fitWidth(edge.x + edge.width / 2 + direction * (event.shiftKey ? 32 : 8)) });
          }}
        />
      )}
      {children}
    </ThemeScope>
  );
}

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MouseEvent, PointerEvent, ReactNode } from 'react';
import { flushSync } from 'react-dom';
import {
  Activity,
  Blocks,
  Bug,
  Globe,
  House,
  Library,
  Moon,
  Network,
  Package,
  PanelLeft,
  Settings,
  Sun,
} from 'lucide-react';
import { Select as SelectPrimitive } from 'radix-ui';
import { changeAppLanguage, languageLabel, SUPPORTED_LANGUAGES, type AppLanguage } from '../../shared/i18n';
import { Button } from '../../shared/ui/button';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { Select, SelectContent, SelectGroup, SelectItem } from '../../shared/ui/select';
import { ThemeScope } from './theme';
import { WindowToaster } from '../../shared/ui/sonner';

type Layout = 'side' | 'top';
export function PlatformBrand() {
  return (
    <span className="space-brand inline-flex shrink-0 items-center gap-2 whitespace-nowrap text-[14px] font-[650]">
      <img src="/assets/icon.png" className="size-6 object-contain" width={24} height={24} alt="" />
      Desket
    </span>
  );
}

export function PlatformTitleBar({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <header
      className="platform-window-bar relative [grid-area:1/1/2/-1] flex items-center gap-[8px] bg-background ps-[max(14px,var(--caption-inset-left))] pe-[calc(var(--caption-controls)+8px)] select-none [-webkit-app-region:drag]"
      aria-label={t(($) => $['core-platform-title-bar'])}
    >
      {children}
    </header>
  );
}
type Preferences = { layout?: Layout; width?: number };
type NavigationGroup = { id: string; label: string; items: { id?: string; page: string; label: string }[] };

const storageKey = 'desket.platform.navigation';
const storageFormat = 'desket-platform-navigation';
const appearanceKey = 'desket.platform.appearance';
const wideWindow = '(min-width: 1024px)';
const minWidth = 168;
const maxWidth = 320;
const icons = {
  home: House,
  library: Library,
  graph: Network,
  runtime: Activity,
  plugins: Blocks,
  settings: Settings,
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

function readAppearance(): 'light' | 'dark' {
  try {
    return localStorage.getItem(appearanceKey) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

export function PlatformWindow({
  groups,
  page,
  revision,
  libraryCount,
  version,
  onNavigate,
  onError,
  children,
}: {
  groups: NavigationGroup[];
  page: string;
  revision: string | number | undefined;
  libraryCount: number | undefined;
  version: string | undefined;
  onNavigate: (page: string) => Promise<unknown>;
  onError: (message: string, error: boolean) => void;
  children: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  const [preferences, setPreferences] = useState(readPreferences);
  const [appearance, setAppearance] = useState(readAppearance);
  const dark = appearance === 'dark';
  const [wide, setWide] = useState(() => matchMedia(wideWindow).matches);
  const side = preferences.layout ? preferences.layout === 'side' : wide;
  const shell = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const highlight = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ pointer: number; start: number; edge: number; width: number | null } | null>(null);
  const transition = useRef<ViewTransition | null>(null);
  const transitionUpdating = useRef(false);
  const itemKeys = groups.flatMap(({ items }) => items.map((item) => item.id ?? item.page)).join('|');

  useLayoutEffect(() => {
    document.documentElement.dataset.platformAppearance = appearance;
    void window.platform.setAppearance(appearance).catch(() => {});
  }, [appearance]);

  const runTransition = useCallback((type: string, update: () => void) => {
    if (transitionUpdating.current) return;
    if (!document.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
      update();
      return;
    }
    transition.current?.skipTransition();
    transitionUpdating.current = true;
    const change = document.startViewTransition({
      update: () => {
        transitionUpdating.current = false;
        flushSync(update);
      },
      types: [type],
    });
    transition.current = change;
    const timer = setTimeout(() => change.skipTransition(), 1500);
    const finish = () => {
      clearTimeout(timer);
      if (transition.current === change) {
        transitionUpdating.current = false;
        transition.current = null;
      }
    };
    void change.finished.then(finish, finish);
  }, []);

  function toggleAppearance(event: MouseEvent<HTMLButtonElement>) {
    if (transitionUpdating.current) return;
    const root = document.documentElement;
    const button = event.currentTarget.getBoundingClientRect();
    const x = button.left + button.width / 2;
    const y = button.top + button.height / 2;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty('--appearance-origin', `${x}px ${y}px`);
    root.style.setProperty('--appearance-radius', `${Math.ceil(radius)}px`);

    runTransition('platform-appearance', () => {
      const next = dark ? 'light' : 'dark';
      setAppearance(next);
      try {
        localStorage.setItem(appearanceKey, next);
      } catch {
        // The live appearance also works without browser storage.
      }
    });
  }

  const save = useCallback((next: Preferences) => {
    setPreferences(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify({ format: storageFormat, ...next }));
    } catch {
      // The live layout still works when the storage partition is unavailable.
    }
  }, []);

  const toggleNavigation = useCallback(() => {
    runTransition('platform-navigation', () => save({ ...preferences, layout: side ? 'top' : 'side' }));
  }, [preferences, runTransition, save, side]);

  useEffect(() => {
    const query = matchMedia(wideWindow);
    const onResize = () => setWide(query.matches);
    query.addEventListener('change', onResize);
    return () => query.removeEventListener('change', onResize);
  }, []);

  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (event.code !== 'KeyS' || !event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey || event.repeat)
        return;
      event.preventDefault();
      if (document.querySelector('.platform-import-loading[data-state="open"]')) return;
      toggleNavigation();
    };
    window.addEventListener('keydown', keydown, true);
    return () => window.removeEventListener('keydown', keydown, true);
  }, [toggleNavigation]);

  useLayoutEffect(() => {
    const element = shell.current;
    if (preferences.width) element?.style.setProperty('--sidebar-preferred-width', preferences.width + 'px');
    else element?.style.removeProperty('--sidebar-preferred-width');
  }, [preferences.width]);

  useLayoutEffect(() => {
    const list = nav.current;
    const indicator = highlight.current;
    if (!list || !indicator) return;
    const active = list.querySelector<HTMLButtonElement>('[aria-current="page"]');
    if (!active) {
      indicator.hidden = true;
      return;
    }
    const update = (animate: boolean) => {
      const rowRect = active.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();
      const offset = `translate(${rowRect.left - listRect.left}px, ${rowRect.top - listRect.top}px)`;
      const width = rowRect.width + 'px';
      const height = rowRect.height + 'px';
      if (
        !indicator.hidden &&
        indicator.style.transform === offset &&
        indicator.style.width === width &&
        indicator.style.height === height
      )
        return;
      indicator.style.transition = animate && !indicator.hidden ? '' : 'none';
      indicator.style.transform = offset;
      indicator.style.width = width;
      indicator.style.height = height;
      indicator.hidden = false;
    };
    update(!transition.current);
    if (!side) active.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    const observer = new ResizeObserver(() => update(false));
    observer.observe(list);
    for (const button of list.querySelectorAll('button')) observer.observe(button);
    return () => observer.disconnect();
  }, [page, side, revision, itemKeys, i18n.language]);

  function endResize(event: PointerEvent, commit: boolean) {
    const session = drag.current;
    if (session?.pointer !== event.pointerId) return;
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const width = session.width;
    if (commit && width !== null) flushSync(() => save({ ...preferences, width }));
    shell.current?.style.removeProperty('--sidebar-drag-width');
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
        <Button
          ref={toggle}
          type="button"
          variant="ghost"
          size="icon-sm"
          className="platform-sidebar-toggle"
          aria-label={toggleLabel}
          aria-controls="platform-navigation"
          aria-expanded={side}
          aria-keyshortcuts="Control+Shift+S"
          title={toggleLabel + ' (Ctrl+Shift+S)'}
          onClick={toggleNavigation}
        >
          <PanelLeft aria-hidden="true" />
        </Button>
        <PlatformBrand />
        <div className="platform-caption-actions ms-auto flex w-(--caption-actions-width) shrink-0 items-center justify-between">
          <Select
            value={i18n.language}
            onValueChange={(language: AppLanguage) => {
              void changeAppLanguage(language)?.then((result) => {
                if (result?.error) onError(result.error, true);
              });
            }}
          >
            <SelectPrimitive.Trigger asChild>
              <Button
                id="interface-language"
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={t(($) => $['core-language-label'])}
                title={t(($) => $['core-language-label'])}
              >
                <Globe aria-hidden="true" />
              </Button>
            </SelectPrimitive.Trigger>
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
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={t(($) => $['core-platform-dark-mode'])}
            aria-pressed={dark}
            title={
              dark ? t(($) => $['core-platform-light-mode-action']) : t(($) => $['core-platform-dark-mode-action'])
            }
            onClick={toggleAppearance}
          >
            {dark ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
          </Button>
        </div>
      </PlatformTitleBar>
      <WindowToaster label={t(($) => $['core-platform-notifications'])} theme={appearance} />
      <div className="platform-navigation [grid-area:2/1] flex min-h-0 min-w-0 flex-col border-e border-border bg-background">
        <ScrollArea className="platform-navigation-scroll flex-1" horizontal={!side} viewport={{ tabIndex: undefined }}>
          <nav
            id="platform-navigation"
            ref={nav}
            className="platform-navigation-list relative grid content-start gap-(--panel-gap) pt-[3px] pr-[6px] pb-[3px] pl-[3px]"
            aria-label={t(($) => $['core-platform-navigation'])}
          >
            <span
              ref={highlight}
              className="nav-highlight pointer-events-none absolute [inset:0_auto_auto_0] rounded-(--radius) bg-card"
              aria-hidden="true"
              hidden
            />
            {groups.map(({ id, label, items }) => (
              <div className="nav-group grid min-w-0" key={id}>
                <p className="nav-label text-[11px] text-muted-foreground">{label}</p>
                {items.map((item) => {
                  const Icon = icons[item.page as keyof typeof icons] || Blocks;
                  return (
                    <Button
                      key={item.id || item.page}
                      variant="ghost"
                      className="nav-item relative flex min-w-0 items-center justify-start gap-[9px] px-[8px] py-0 leading-[16px] text-secondary-foreground has-[>svg]:px-[8px]"
                      aria-current={page === item.page ? 'page' : undefined}
                      data-page={item.page}
                      data-contribution-id={item.id}
                      onClick={() => onNavigate(item.page).catch((error) => onError(error.message, true))}
                    >
                      <Icon aria-hidden="true" />
                      <span>{item.label}</span>
                      {item.page === 'library' && libraryCount !== undefined && (
                        <span
                          className="nav-count ms-auto text-[11px] text-muted-foreground tabular-nums"
                          id="nav-count"
                        >
                          {libraryCount}
                        </span>
                      )}
                    </Button>
                  );
                })}
              </div>
            ))}
          </nav>
        </ScrollArea>
        {side && (
          <footer className="platform-sidebar-footer flex flex-wrap justify-between gap-[4px] border-t border-border px-[18px] pt-[8px] pb-[10px] text-[11px] text-muted-foreground">
            <span>{t(($) => $['core-platform-developer-build'])}</span>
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
          aria-valuenow={fitWidth(preferences.width ?? (wide ? 192 : 168))}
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
            };
          }}
          onPointerMove={(event) => {
            const session = drag.current;
            if (session?.pointer !== event.pointerId) return;
            const desired = session.edge + event.clientX - session.start;
            if (desired < minWidth - 64) {
              endResize(event, false);
              toggle.current?.focus();
              toggleNavigation();
              return;
            }
            session.width = fitWidth(desired);
            shell.current?.style.setProperty('--sidebar-drag-width', session.width + 'px');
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

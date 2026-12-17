import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  status as statusSelectors,
  translateKnown,
} from '../../shared/dynamic-selectors';
import { setNonce } from 'get-nonce';
import {
  Library,
  Upload,
  MessageCircle,
} from 'lucide-react';
import { command, settings } from './api';
import { Button } from '../../shared/ui/button';
import { Collapsible } from '../../shared/ui/collapsible';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Input } from '../../shared/ui/input';
import { Badge } from '../../shared/ui/badge';
import { ActionRow } from '../../shared/ui/page-layout';
import { ThemeScope, ActionButton, ThemeCard, useRoleTheme, RuntimeComposition } from './theme';
import { CharacterCard } from './character-card';
import { Roster } from './roster';
import { RoleAssets } from './assets';
import { ArchiveSurface } from './archive-surface';
import { GlobalSettingsSurface, RoleSettingsSurface } from './settings-surface';
import type { RecordView } from './record-view';
import { Breadcrumbs, nextBreadcrumbs, type PageLocation } from './breadcrumbs';
import { notify } from './notifications';
import type { GraphRoute } from '../relationship-graph';
import { PlatformWindow } from './window-navigation';
import { PackageImport, type ImportRequest } from './package-import';
import { localizedRoleName, localizedCollectionName } from '../../shared/i18n';
import { registerPlatformExtraResources } from '../../shared/locales/platform-extra';
import { SeriesBindings } from './workspace/series-bindings';
import { WorldInteractions } from './workspace/world-interactions';
import { LibraryToolbar } from './workspace/library-toolbar';
import { HomeHistory } from './workspace/home-history';
import { PluginsPage } from './workspace/plugins-page';
import { HomeHero } from './workspace/home-hero';
import { Collection } from './workspace/collection';

registerPlatformExtraResources();

const Packages = React.lazy(() => import('./packages'));
const RelationshipGraph = React.lazy(() => import('../relationship-graph'));
const DevTools = React.lazy(() => import('./dev-tools'));
const Diagnostics = React.lazy(() => import('./diagnostics'));
function localizeLibrary(view: any, language: string, ungrouped: string) {
  if (!view) return view;
  const items = view.items?.map((item: any) => ({
    ...item,
    originalName: item.originalName || item.name,
    name: localizedRoleName(item, language),
  }));
  const groups = view.groups?.map((group: any) => {
    const originalName = group.originalName || group.name;
    const source = items?.find(
      (item: any) =>
        item.groupId === group.id &&
        item.presentation?.collectionId === group.id &&
        item.presentation?.collectionName === originalName &&
        localizedCollectionName(item, language),
    );
    return {
      ...group,
      originalName,
      name: group.id === 'ungrouped' ? ungrouped : localizedCollectionName(source, language) || originalName,
    };
  });
  return { ...view, items, groups };
}
// Only host Radix scroll-lock styles may use this CSP nonce. Packs supply no CSS.
setNonce('cGxhdGZvcm0tdWktY29tcG9uZW50cw==');
function ImmersiveBackground() {
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    let active = true;
    command('immersive-background')
      .then((result) => {
        if (active && result.url) setUrl(result.url);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);
  return url ? (
    <div className="immersive-background" aria-hidden="true">
      <img className="immersive-background-tint" alt="" src={url} draggable={false} onError={() => setUrl(undefined)} />
      <img className="immersive-background-depth" alt="" src={url} draggable={false} />
    </div>
  ) : null;
}

function Workspace({
  children,
  viewportRef,
  backdrop,
}: {
  children: React.ReactNode;
  viewportRef: React.Ref<HTMLDivElement>;
  backdrop?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <ScrollArea
      className="workspace-scroll [grid-area:2/1/-1/-1]"
      backdrop={backdrop}
      viewport={{
        ref: viewportRef,
        role: 'region',
        'aria-label': t(($) => $['core-platform-current-page']),
        onScroll: ({ currentTarget }) => currentTarget.toggleAttribute('data-scrolled', currentTarget.scrollTop > 0),
      }}
    >
      <main className="workspace-content mx-auto max-w-[1640px] px-(--workspace-gutter) pb-8">{children}</main>
    </ScrollArea>
  );
}

export function App({ onStartup }: { onStartup: (status: 'ready' | 'failed') => void }) {
  const { t, i18n } = useTranslation();
  const pageNames = useMemo(
    () => ({
      home: t(($) => $['core-nav-home']),
      library: t(($) => $['core-nav-library']),
      graph: t(($) => $['core-nav-graph']),
      runtime: t(($) => $['core-nav-runtime']),
      role: t(($) => $['core-nav-role']),
      settings: t(($) => $['core-nav-settings']),
      plugins: t(($) => $['core-nav-plugins']),
      packages: t(($) => $['core-nav-packages']),
      diagnostics: t(($) => $['core-nav-diagnostics']),
      archive: t(($) => $['core-nav-archive']),
      ...(window.platform.devMemory ? { devtools: 'DevTools' } : {}),
    }),
    [i18n.language, t],
  );
  const [chatOpen, setChatOpen] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [opening, setOpening] = useState('');
  const [pluginError, setPluginError] = useState('');
  const [navigationMetric, setNavigationMetric] = useState<{ page: string; started: number } | null>(null);
  const [devToolsOpened, setDevToolsOpened] = useState(false);
  const [pluginView, setPluginView] = useState<RecordView>('list');
  const [packageView, setPackageView] = useState<RecordView>('list');
  const [breadcrumbs, setBreadcrumbs] = useState<PageLocation[]>([{ page: 'home' }]);
  const [graphRoute, setGraphRoute] = useState<GraphRoute | null>(null);
  const [importRequest, setImportRequest] = useState<ImportRequest | null>(null);
  const importInProgress = useRef(false);
  const [view, setView] = useState<any>(null),
    [page, setPage] = useState('home'),
    [busy, setBusy] = useState(false),
    [pendingAction, setPendingAction] = useState(''),
    [versions, setVersions] = useState<any>({}),
    [query, setQuery] = useState(''),
    [group, setGroup] = useState(''),
    [windowDragging, setWindowDragging] = useState(false),
    [archiveTarget, setArchiveTarget] = useState<any>(null),
    [roleTarget, setRoleTarget] = useState<any>(null),
    [diagnosticTrace, setDiagnosticTrace] = useState(''),
    [diagnosticIncident, setDiagnosticIncident] = useState(''),
    [plugins, setPlugins] = useState<any>(null),
    [collectionName, setCollectionName] = useState(''),
    [brokenTheme, setBrokenTheme] = useState('');
  const current = useRef<any>(null),
    operation = useRef(0),
    refreshSerial = useRef(0),
    callbacks = useRef<any>({});
  const pageViewport = useRef<HTMLDivElement>(null);
  const workspaceHeader = useRef<HTMLElement>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const leaveRequest = useRef<Promise<boolean> | null>(null);
  const graphOpening = useRef<Promise<GraphRoute & { error?: string }> | null>(null);
  const navigationSequence = useRef(0);
  const pagePositions = useRef(new Map<string, { top: number; focus: HTMLElement | null; key?: string }>());
  const destination = useRef<{ restore: boolean; chat: boolean } | null>(null);
  current.current = view;
  const runtime = view?.runtime || { phase: 'idle' },
    runningRole = view?.items.find((r: any) => r.characterId === runtime.characterId && r.version === runtime.version);
  const revision = view?.collectionRevision ?? 0;
  const windowBackdrop: 'off' | 'frosted' | 'mica' =
    view?.vibrancySupported && (view?.general?.windowBackdrop === 'frosted' || view?.general?.windowBackdrop === 'mica')
      ? view.general.windowBackdrop
      : 'off';
  const backgroundMode = view?.general?.backgroundMode ?? 'off';
  const backgroundScope = view?.general?.backgroundScope === 'all' ? 'all' : 'home';
  const backgroundKey =
    backgroundMode === 'image'
      ? view.general.imageId
      : JSON.stringify([
          backgroundMode,
          revision,
          backgroundMode === 'recent' ? view?.launchHistory?.[0] : view?.general?.collectionId,
        ]);
  const roleTheme = useRoleTheme(roleTarget, revision),
    runtimeTheme = useRoleTheme(runningRole, revision);

  useLayoutEffect(() => {
    const viewport = pageViewport.current;
    if (!viewport || !destination.current || opening) return;
    const { restore, chat } = destination.current;
    destination.current = null;
    const chatPanel = chat ? viewport.querySelector<HTMLElement>('#inline-chat') : null;
    if (chatPanel) {
      chatPanel.scrollIntoView({ block: 'nearest' });
      chatPanel.focus({ preventScroll: true });
      return;
    }
    const stored = restore ? pagePositions.current.get(page) : undefined;
    viewport.scrollTop = stored?.top ?? 0;
    const trigger = stored?.key
      ? viewport.querySelector<HTMLElement>(`[data-return-focus="${CSS.escape(stored.key)}"]`)
      : stored?.focus;
    (trigger?.getClientRects().length && !trigger.closest(':disabled') ? trigger : pageTitle.current)?.focus({ preventScroll: true });
  }, [page, opening, breadcrumbs]);

  useEffect(() => {
    const viewport = pageViewport.current;
    if (!navigationMetric || navigationMetric.page !== page || opening || !viewport) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(check);
    });
    function check() {
      frame = 0;
      const pending = viewport!.querySelectorAll('.page-skeleton, [aria-busy="true"]') as NodeListOf<HTMLElement>;
      if (Array.from(pending).some((element) => element.getClientRects().length > 0)) return;
      observer.disconnect();
      window.platform.startup?.('page-ready', performance.now() - navigationMetric!.started, page);
      setNavigationMetric(null);
    }
    observer.observe(viewport, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'aria-busy', 'class', 'style'] });
    frame = requestAnimationFrame(check);
    const timer = setTimeout(() => observer.disconnect(), 30000);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [navigationMetric, opening, page]);

  useEffect(() => {
    if (page !== 'plugins') return;
    let visible = true;
    setPluginError('');
    settings('plugins').then(
      (result) => { if (visible) setPlugins(result); },
      (error: Error) => { if (visible) setPluginError(error.message); },
    );
    return () => { visible = false; };
  }, [page]);

  useLayoutEffect(() => {
    const header = workspaceHeader.current;
    if (!header) return;
    const resize = () =>
      header.parentElement?.style.setProperty('--workspace-header-height', header.offsetHeight + 'px');
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  const lastRefreshError = useRef('');
  async function refresh() {
    const serial = ++refreshSerial.current;
    try {
      await refreshView(serial);
      if (serial === refreshSerial.current) {
        setStartupError('');
        onStartup('ready');
      }
    } catch (error) {
      if (serial !== refreshSerial.current) return;
      if (!window.__platformReady) {
        setStartupError(error instanceof Error ? error.message : String(error));
        onStartup('failed');
      }
      throw error;
    }
  }
  async function refreshView(serial: number) {
    const result = await command('view');
    if (serial !== refreshSerial.current) return;
    const localized = localizeLibrary(
      result,
      i18n.language,
      t(($) => $['core-nav-ungrouped']),
    );
    current.current = localized;
    setView(localized);
    if (!result.ui?.items.some((item: any) => item.kind === 'navigation' && item.page === 'graph')) {
      setPage((activePage) => (activePage === 'graph' ? 'home' : activePage));
      setBreadcrumbs((trail) => (trail.at(-1)?.page === 'graph' ? [{ page: 'home' }] : trail));
      setGraphRoute(null);
    }
    await window.PlatformSettings.reconcile(result.ui, result.runtime.phase);
    window.PlatformSettings.refreshRuntime();
    const errors = [
      result.shutdown?.error,
      result.runtime.error,
      result.historyError,
      result.error,
      ...(result.errors || []).map((e: any) => e.error),
    ].filter(Boolean);
    const error = errors.join('；');
    if (error !== lastRefreshError.current) {
      lastRefreshError.current = error;
      notify(error, true);
    }
  }

  useEffect(() => {
    setView((currentView: any) => {
      const localized = localizeLibrary(
        currentView,
        i18n.language,
        t(($) => $['core-nav-ungrouped']),
      );
      current.current = localized;
      return localized;
    });
  }, [i18n.language]);
  async function act(fn: any, interrupt = false, actionKey = '') {
    if (operation.current && !interrupt) return;
    operation.current++;
    setBusy(true);
    if (actionKey) setPendingAction(actionKey);
    try {
      await fn();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      operation.current--;
      setBusy(operation.current > 0);
      if (actionKey) setPendingAction((currentAction) => (currentAction === actionKey ? '' : currentAction));
      try {
        await refresh();
      } catch (e: any) {
        notify(e.message, true);
      }
    }
  }
  function selection(rows: any) {
    const id = rows[0].characterId;
    const running = current.current.instances?.find((instance: any) => instance.leaseHeld && instance.characterId === id);
    const requested = running?.version || versions[id];
    return (rows.find((row: any) => row.version === requested) || rows.find((row: any) => row.current) || rows[0]).version;
  }
  async function navigate(name: string, target?: any, breadcrumbIndex?: number) {
    if (importInProgress.current) return false;
    const v = current.current;
    if (name === 'assets') {
      const id = target?.characterId || v?.launchHistory?.[0]?.characterId || v?.activeId;
      const rows = v?.items.filter((row: any) => row.characterId === id) || [];
      if (rows.length) return navigate('role', { characterId: id, version: selection(rows), section: 'assets' });
      notify(t(($) => $['platform-extra-choose-asset-role']));
      name = 'library';
    }

    const sequence = ++navigationSequence.current;
    const isCurrent = () => sequence === navigationSequence.current;
    const started = performance.now();
    const viewport = pageViewport.current;
    const trigger = document.activeElement;
    if (!opening && viewport && page !== name) {
      const focus = trigger instanceof HTMLElement && viewport.contains(trigger) ? trigger : null;
      pagePositions.current.set(page, { top: viewport.scrollTop, focus, key: focus?.dataset.returnFocus });
    }
    try {
      if (name === page && !target && !(name === 'graph' && graphOpening.current)) return true;
      if (!v && name !== 'diagnostics') return false;
      if (!pageNames[name]) throw Error(t(($) => $['platform-extra-invalid-entry']));
      if ((name === 'archive' || name === 'role') && (!target?.characterId || !target?.version)) {
        throw Error(t(($) => $['platform-extra-choose-role']));
      }
      if (name === 'runtime' && !['launch', 'chat'].includes(target?.section) && !canOpenRuntime) {
        notify(t(($) => $['platform-extra-enable-desktop']), true);
        return false;
      }
      leaveRequest.current ??= (async () => {
        if (page === 'graph' && window.RelationGraph && !(await window.RelationGraph.leave())) return false;
        return window.PlatformSettings.leave();
      })();
      if (!(await leaveRequest.current) || !isCurrent()) return false;

      setOpening(['settings', 'role', 'graph'].includes(name) ? name : '');
      const result = await openPage(name, target, breadcrumbIndex, isCurrent);
      if (result && isCurrent()) setNavigationMetric({ page: name, started });
      return result;
    } catch (error) {
      if (isCurrent()) throw error;
      return false;
    } finally {
      if (isCurrent()) {
        leaveRequest.current = null;
        setOpening('');
      }
    }
  }
  async function openPage(name: string, target: any, breadcrumbIndex: number | undefined, isCurrent: () => boolean) {
    const v = current.current;
    const previousRoleSection = page === 'role' ? window.PlatformSettings.roleSection() : undefined;
    if (name === 'graph') {
      // The graph service keeps one session, so the latest destination must open last.
      await graphOpening.current?.catch(() => {});
      if (!isCurrent()) return false;
      const request = window.platform.graph('open', {
        uiRevision: v.ui?.revision,
        characterId: target?.characterId,
        version: target?.version,
      });
      graphOpening.current = request;
      const route = await request.finally(() => {
        if (graphOpening.current === request) graphOpening.current = null;
      });
      if (!isCurrent()) return false;
      if (route.error) throw Error(route.error);
      window.PlatformSettings.clear();
      setGraphRoute(route);
    } else if (name === 'settings' || (name === 'diagnostics' && v)) {
      if (!(await window.PlatformSettings.openPlatform(name === 'settings' ? target?.section : undefined, isCurrent)) || !isCurrent()) return false;
    } else if (name === 'role') {
      if (!(await window.PlatformSettings.openRole(target.characterId, target.version, target.section, isCurrent)) || !isCurrent()) return false;
      setRoleTarget({ ...target });
    } else {
      window.PlatformSettings.clear();
    }
    if (page === 'graph' && name !== 'graph') setGraphRoute(null);
    if (name === 'archive') {
      setArchiveTarget({ ...target });
    }
    if (name === 'diagnostics') {
      setDiagnosticTrace(target?.traceId || '');
      setDiagnosticIncident(target?.incidentId || '');
    }
    setBreadcrumbs((trail) => {
      const destination = { page: name, target };
      if (breadcrumbIndex !== undefined) return [...trail.slice(0, breadcrumbIndex), destination];
      const last = trail.at(-1);
      const currentTrail =
        previousRoleSection && last?.page === 'role'
          ? [...trail.slice(0, -1), { ...last, target: { ...last.target, section: previousRoleSection } }]
          : trail;
      return nextBreadcrumbs(currentTrail, destination);
    });
    destination.current = { restore: breadcrumbIndex !== undefined, chat: name === 'runtime' && target?.section === 'chat' };
    setPage(name);
    if (name === 'devtools') setDevToolsOpened(true);
    if (name === 'runtime' && target?.section === 'chat') setChatOpen(true);
    return true;
  }
  async function launch(characterId: string, version?: string, actionKey?: string) {
    const v = current.current,
      rows = v.items.filter((r: any) => r.characterId === characterId);
    if (!rows.length) {
      notify(
        t(($) => $['platform-extra-missing-role']),
        true,
      );
      return;
    }
    version = version || selection(rows);
    const item = rows.find((r: any) => r.version === version);
    if (!item) {
      notify(
        t(($) => $['platform-extra-missing-version']),
        true,
      );
      return;
    }
    const active = v.instances?.find((r: any) => r.leaseHeld && r.characterId === characterId);
    if (active && active.version !== version) {
      notify(
        t(($) => $['platform-extra-fixed-version']),
        true,
      );
      return;
    }
    if (!active && !v.canStart) {
      notify(
        t(($) => $['platform-extra-capacity-full']),
        true,
      );
      return;
    }
    if (!active && v.canLaunch === false) {
      notify(
        t(($) => $['platform-extra-enable-desktop']),
        true,
      );
      return;
    }
    await act(
      async () => {
        if (page !== 'home' && page !== 'library' && page !== 'runtime' && !(await navigate('runtime', { section: 'launch' }))) return;
        if (active) await command('show', { instanceId: active.instanceId });
        else {
          notify(t(($) => $['platform-extra-starting'], { name: item.name }));
          const r = await command('start', { characterId, version, actionId: 'launch', uiRevision: v.ui.revision });
          notify(
            r.cancelled
              ? t(($) => $['platform-extra-cancelled'])
              : t(($) => $['platform-extra-started'], { name: item.name }),
          );
        }
      },
      false,
      actionKey || `launch:${characterId}`,
    );
  }
  function requestImport(paths?: string[], origin?: HTMLElement) {
    if (!canImport || busy || opening || leaveRequest.current || importInProgress.current || document.querySelector('[role="dialog"]')) return;
    if (paths && (!paths.length || paths.some((path) => !/\.petpkg$/i.test(path)))) {
      notify(t(($) => $['core-home-resource-hint']), true);
      return;
    }
    importInProgress.current = true;
    const active = document.activeElement;
    setImportRequest({ paths, origin: origin ?? (active instanceof HTMLElement && active !== document.body ? active : pageTitle.current) });
  }
  function closeImport() {
    importInProgress.current = false;
    setImportRequest(null);
  }
  callbacks.current = { navigate, launch, requestImport, notify, refresh };
  useEffect(() => {
    let dragDepth = 0;
    const clearDrag = () => {
      dragDepth = 0;
      setWindowDragging(false);
    };
    const drop = (paths: string[]) => {
      clearDrag();
      void callbacks.current.requestImport(paths);
    };
    const off = window.platform.onNativeFileDrop?.(({ paths }) => drop(paths));
    const dragEnter = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      dragDepth++;
      setWindowDragging(true);
    };
    const dragOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    const dragLeave = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) clearDrag();
    };
    const fileDrop = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      clearDrag();
      if (!off) drop(Array.from(event.dataTransfer.files, (file) => window.platform.droppedPath(file)));
    };
    window.addEventListener('dragenter', dragEnter);
    window.addEventListener('dragover', dragOver);
    window.addEventListener('dragleave', dragLeave);
    window.addEventListener('drop', fileDrop);
    window.addEventListener('blur', clearDrag);
    return () => {
      off?.();
      window.removeEventListener('dragenter', dragEnter);
      window.removeEventListener('dragover', dragOver);
      window.removeEventListener('dragleave', dragLeave);
      window.removeEventListener('drop', fileDrop);
      window.removeEventListener('blur', clearDrag);
    };
  }, []);
  useEffect(() => {
    const c = () => callbacks.current;
    const openIncident = (event: Event) => {
      const incidentId = (event as CustomEvent<string>).detail;
      void c()
        .navigate('diagnostics', { incidentId })
        .catch((error: Error) => c().notify(error.message, true));
    };
    window.addEventListener('desket:diagnostic-incident', openIncident);
    window.PlatformSettings.connect({
      library: () => current.current,
      navigate: (...args: any[]) =>
        c()
          .navigate(...args)
          .catch((e: any) => c().notify(e.message, true)),
      status: (...args: any[]) => c().notify(...args),
      runtime: (characterId?: string) =>
        characterId
          ? current.current?.instances?.find((r: any) => r.characterId === characterId) || { phase: 'idle' }
          : current.current?.runtime,
      launch: (...args: any[]) => c().launch(...args),
    });
    let changeTimer: any;
    const offNavigate = window.platform.onNavigate((t: any) =>
        c()
          .navigate(t.page, t)
          .catch((e: any) => c().notify(e.message, true)),
      ),
      offChange = window.platform.onChange(() => {
        clearTimeout(changeTimer);
        changeTimer = setTimeout(
          () =>
            c()
              .refresh()
              .catch((e: any) => c().notify(e.message, true)),
          40,
        );
      });
    refresh().catch((e) => notify(e.message, true));
    return () => {
      clearTimeout(changeTimer);
      window.removeEventListener('desket:diagnostic-incident', openIncident);
      offNavigate();
      offChange();
    };
  }, []);
  function cards(groups: any[], history?: any) {
    return groups.map((rows) => {
      const version = history?.version || selection(rows),
        chosen = rows.find((row: any) => row.version === version),
        item = chosen || rows[0],
        available = !!chosen,
        active = view.instances?.find(
          (r: any) => r.leaseHeld && r.characterId === item.characterId && r.version === version,
        );
      const launchKey = `launch:${item.characterId}`;
      return (
        <CharacterCard
          key={item.characterId}
          rows={rows}
          item={item}
          version={version}
          available={available}
          active={!!active}
          busy={busy}
          canLaunch={!!view.canStart && view.canLaunch !== false}
          pending={pendingAction === launchKey}
          history={history}
          onVersionChange={(next) => setVersions({ ...versions, [item.characterId]: next })}
          onSettings={() => navigate('role', {
            characterId: item.characterId,
            version: available ? version : selection(rows),
            section: 'assets',
          }).catch((error) => notify(error.message, true))}
          onArchive={() => navigate('archive', { characterId: item.characterId, version }).catch((error) => notify(error.message, true))}
          onLaunch={() => launch(item.characterId, version, launchKey)}
        />
      );
    });
  }
  const groups = view ? [...Map.groupBy(view.items, (r: any) => r.characterId).values()] : [],
    history = view?.launchHistory || [],
    recent =
      (runtime.phase === 'running' ? runningRole : null) ||
      view?.items.find((r: any) => r.characterId === history[0]?.characterId && r.version === history[0]?.version),
    recentInstance = view?.instances.find(
      (r: any) => r.phase === 'running' && r.characterId === recent?.characterId && r.version === recent?.version,
    ),
    canImport = !!view?.canManage,
    firstRole = !groups.length && !history.length,
    canOpenRuntime =
      runtime.leaseHeld || view?.canLaunch || !!view?.multiChat || view?.ui?.items.some((i: any) => i.kind === 'navigation' && i.page === 'runtime');
  const presentedPage = opening || page;
  const showBreadcrumbs = !opening && (['role', 'archive', 'diagnostics'].includes(page) || (page === 'graph' && breadcrumbs.length > 2));
  const effectiveTheme = (r: any) => (r.theme?.id === brokenTheme ? null : r.theme);
  const breadcrumbLabels = breadcrumbs.map(({ page: entry, target }, index) => {
    if (entry === 'graph') return pageNames.graph;
    const item = view?.items.find(
      (role: any) => role.characterId === target?.characterId && role.version === target?.version,
    );
    return index === breadcrumbs.length - 1
      ? item?.name || pageNames[entry]
      : item
        ? `${item.name} · ${pageNames[entry]}`
        : pageNames[entry];
  });
  const libraryQuery = query.trim().toLowerCase();
  const visibleGroups =
    page === 'library'
      ? Map.groupBy(
          groups.filter(
            ([role]: any) =>
              (!group || role.groupId === group) &&
              (role.name + ' ' + role.characterId).toLowerCase().includes(libraryQuery),
          ),
          ([role]: any) => role.groupId,
        )
      : new Map();
  const resourceError = (id: string) => {
    setBrokenTheme(id);
    notify(
      t(($) => $['platform-extra-theme-fallback']),
      true,
    );
  };
  const spaceNav = [
    { page: 'home', label: t(($) => $['core-nav-home']) },
    { page: 'library', label: t(($) => $['core-nav-library']) },
    ...(view?.ui?.items || [])
      .filter((i: any) => i.kind === 'navigation')
      .map((item: any) => ({ ...item, label: pageNames[item.page] || item.label })),
    ...(canOpenRuntime && !view?.ui?.items.some((i: any) => i.kind === 'navigation' && i.page === 'runtime')
      ? [{ page: 'runtime', label: t(($) => $['core-nav-runtime']) }]
      : []),
  ];
  const manageNav = [
    { page: 'packages', label: t(($) => $['core-nav-packages']) },
    { page: 'plugins', label: t(($) => $['core-nav-plugins']) },
    { page: 'settings', label: t(($) => $['core-nav-settings']) },
  ];
  const navigationPage = presentedPage === 'diagnostics' ? 'settings' : ['role', 'archive'].includes(presentedPage)
    ? (opening ? page : breadcrumbs.slice(0, -1).reverse().find((entry) => ['home', 'library', 'runtime'].includes(entry.page))?.page) || 'library'
    : presentedPage;
  const showImmersiveBackground = backgroundMode !== 'off' && (backgroundScope === 'all' || presentedPage === 'home');
  const breadcrumbNode = showBreadcrumbs ? (
    <Breadcrumbs
      entries={breadcrumbLabels}
      onNavigate={(index) => {
        const entry = breadcrumbs[index];
        navigate(entry.page, entry.target, index).catch((error) => notify(error.message, true));
      }}
    />
  ) : undefined;
  return (
    <PlatformWindow
      groups={[
        { id: 'space', label: t(($) => $['core-nav-space']), items: spaceNav },
        { id: 'manage', label: t(($) => $['core-nav-manage']), items: manageNav },
        ...(window.platform.devMemory
          ? [
              {
                id: 'dev',
                label: i18n.language.startsWith('zh') ? '开发' : 'Development',
                items: [{ page: 'devtools', label: 'DevTools' }],
              },
            ]
          : []),
      ]}
      page={navigationPage}
      revision={view?.ui?.revision}
      libraryCount={view ? groups.length : undefined}
      version={view?.version}
      windowBackdrop={windowBackdrop}
      breadcrumbs={breadcrumbNode}
      onNavigate={navigate}
      onError={notify}
    >
      {showImmersiveBackground && windowBackdrop === 'off' && <ImmersiveBackground key={backgroundKey} />}
      <Workspace
        viewportRef={pageViewport}
        backdrop={showImmersiveBackground && windowBackdrop !== 'off' ? <ImmersiveBackground key={backgroundKey} /> : undefined}
      >
        <header
          className="topbar mb-(--panel-gap) flex flex-wrap items-center justify-between gap-x-(--panel-gap) gap-y-(--control-gap) pt-4 pb-2"
          ref={workspaceHeader}
        >
          <h1 id="page-title" ref={pageTitle} tabIndex={-1}>
            {pageNames[presentedPage]}
          </h1>
          {presentedPage === 'runtime' && !!view?.multiChat && (
            <Button size="sm" variant="outline" id="multi-chat" disabled={busy || !view.canManage} onClick={() => act(() => command('multi-chat'))}>
              <MessageCircle aria-hidden="true" />{t(($) => $['core-platform-multi-chat'])}
            </Button>
          )}
        </header>
        {view?.shutdown?.phase === 'blocked' && (
          <Button id="retry-quit" onClick={() => act(() => command('quit'))}>
            {t(($) => $['platform-extra-retry-quit'])}
          </Button>
        )}
        {startupError && page !== 'diagnostics' && (
          <div role="alert" className="flex items-center gap-3">
            {startupError}
            <Button onClick={() => refresh().catch((error) => notify(error.message, true))}>
              {t(($) => $['core-common-retry'])}
            </Button>
          </div>
        )}
        {opening && (
          <div className="route-placeholder">
            <PageSkeleton layout={opening === 'graph' ? 'graph' : 'settings'} label={pageNames[opening]} />
          </div>
        )}
        {page === 'graph' && graphRoute && (
          <React.Suspense fallback={<PageSkeleton layout="graph" label={t(($) => $['platform-extra-opening-graph'])} />}>
            <RelationshipGraph key={graphRoute.session} route={graphRoute} />
          </React.Suspense>
        )}
        {page === 'packages' && (
          <section className="page platform-enter @container mx-auto min-w-0 max-w-[1180px]" id="page-packages">
            <React.Suspense fallback={<PageSkeleton label={t(($) => $['platform-extra-opening-packages'])} />}>
              <Packages
                notify={notify}
                onDefaultVersion={(id, version) => setVersions((previous: any) => ({ ...previous, [id]: version }))}
                onImport={(origin) => requestImport(undefined, origin)}
                openAllDiagnostics={() => {
                  void navigate('diagnostics');
                }}
                recordView={packageView}
                onRecordViewChange={setPackageView}
                characterName={(manifest: any) =>
                  view?.items.find(
                    (item: any) => item.characterId === manifest.packageId && item.packageVersion === manifest.version,
                  )?.name || manifest.name
                }
              />
            </React.Suspense>
          </section>
        )}
        {windowDragging && canImport && !busy && (
          <div className="platform-drop-overlay" aria-hidden="true">
            <div className="platform-drop-card">
              <Upload size={26} />
              <strong>{t(($) => $['platform-extra-drop-import-overlay'])}</strong>
              <span>{t(($) => $['core-home-resource-hint'])}</span>
            </div>
          </div>
        )}
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1180px] grid content-start gap-(--panel-gap)"
          id="page-home"
          hidden={page !== 'home' || !view}
        >
          {view && page === 'home' && (
            <>
              <HomeHero firstRole={firstRole} busy={busy} canImport={canImport} canStart={!!view.canStart}
                canLaunch={view.canLaunch !== false} recent={recent} recentInstance={recentInstance}
                hasHistory={!!history.length} pendingAction={pendingAction} requestImport={requestImport}
                navigate={navigate} launch={launch} act={act} />
              {!firstRole && !!view.instances.length && canOpenRuntime && <Roster view={view} navigate={navigate} summary />}
              {!firstRole && <HomeHistory history={history} items={view.items} cards={cards} navigate={navigate} />}
            </>
          )}
        </section>
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1180px]"
          id="page-library"
          hidden={page !== 'library' || !view}
        >
          {view && page === 'library' && (
            <>
              <LibraryToolbar groups={groups} collections={view.groups} group={group} setGroup={setGroup} query={query} setQuery={setQuery} />
              <div id="library-characters">
                {view.libraryAvailable === false ? (
                  <div className="empty-state text-center col-span-full rounded-[9px] border border-border bg-card p-[35px] text-muted-foreground flex flex-col items-center gap-[9px]">
                    {t(($) => $['core-library-unavailable'])}
                  </div>
                ) : (
                  view.groups.map((g: any) => {
                    const rows = visibleGroups.get(g.id);
                    return rows?.length ? (
                      <Collection
                        key={g.id}
                        group={g}
                        rows={rows}
                        selection={selection}
                        renderCards={cards}
                        launch={launch}
                        notify={notify}
                        busy={busy}
                        revision={view.collectionRevision}
                      />
                    ) : null;
                  })
                )}
                {view.libraryAvailable !== false && !visibleGroups.size && (
                  <div className="empty-state text-center col-span-full rounded-[9px] border border-border bg-card p-[35px] text-muted-foreground flex flex-col items-center gap-[9px]">
                    <Library aria-hidden="true" />
                    <h3>
                      {groups.length
                        ? t(($) => $['core-platform-library-no-match'])
                        : t(($) => $['core-platform-library-empty'])}
                    </h3>
                    {groups.length ? (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setGroup('');
                          setQuery('');
                        }}
                      >
                        {t(($) => $['core-common-clear-filter'])}
                      </Button>
                    ) : (
                      <Button size="sm" disabled={busy || !canImport} onClick={(event) => requestImport(undefined, event.currentTarget)}>
                        {t(($) => $['core-home-choose-package'])}
                      </Button>
                    )}
                  </div>
                )}
              </div>
              <Collapsible
                className="platform-surface group-create min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground mt-[30px] border-t border-border pt-[18px] text-[12px] text-muted-foreground"
                label={t(($) => $['platform-extra-manage-groups'])}
              >
                <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                  <Input
                    id="new-collection-name"
                    maxLength={60}
                    placeholder={t(($) => $['platform-extra-group-placeholder'])}
                    value={collectionName}
                    onChange={(e) => setCollectionName(e.target.value)}
                  />
                  <Button
                    variant="outline"
                    id="create-collection"
                    disabled={busy || !collectionName.trim()}
                    onClick={() =>
                      act(async () => {
                        const a = await settings('assets');
                        await settings('group-save', { name: collectionName, revision: a.revision });
                        setCollectionName('');
                        notify(t(($) => $['platform-extra-group-added']));
                      })
                    }
                  >
                    {t(($) => $['platform-extra-add-group'])}
                  </Button>
                </div>
              </Collapsible>
            </>
          )}
        </section>
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1180px] grid content-start gap-(--panel-gap)"
          id="page-runtime"
          hidden={page !== 'runtime'}
        >
          <ThemeScope theme={effectiveTheme(runtimeTheme)} className="runtime-theme">
            {runtimeTheme.warning && (
              <p
                className="theme-warning mb-[16px] rounded-[6px] border border-[color-mix(in_srgb,var(--warning)_24%,var(--border))]! bg-(--warning-soft) px-[14px] py-[10px] text-[12px] text-[color:var(--warning)]"
                role="status"
              >
                {runtimeTheme.warning}
              </p>
            )}
            {effectiveTheme(runtimeTheme)?.runtime ? (
              <RuntimeComposition
                theme={effectiveTheme(runtimeTheme)}
                role={runningRole}
                runtime={runtime}
                actions={{
                  show: () => act(() => command('show', { instanceId: runtime.instanceId })),
                  stop: () =>
                    act(() => command('stop', { instanceId: runtime.instanceId }), runtime.phase === 'starting'),
                  launch: () => runningRole && launch(runningRole.characterId, runningRole.version),
                  assets: () => navigate('assets', { characterId: runtime.characterId }),
                  library: () => navigate('library'),
                  resourceError: () => resourceError(runtimeTheme.theme.id),
                  disabled: (a: string) =>
                    busy ||
                    (a === 'show' && runtime.phase !== 'running') ||
                    (a === 'stop' &&
                      ![
                        'starting',
                        'running',
                        'save-failed',
                        'stop-blocked',
                        'dispose-failed',
                        'restart-failed',
                      ].includes(runtime.phase)),
                }}
              />
            ) : (
              <ThemeCard className="platform-surface runtime-summary min-w-0 gap-x-panel gap-y-control rounded-panel border border-border bg-card p-inset text-card-foreground">
                <div className="platform-record-copy min-w-0">
                  <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-(--control-gap)">
                    <h2 id="runtime-name">{runningRole?.name || t(($) => $['core-common-current-role'])}</h2>
                    <Badge
                      variant={runtime.error ? 'destructive' : runtime.phase === 'running' ? 'success' : 'secondary'}
                      id="runtime-phase"
                    >
                      {translateKnown(t, statusSelectors, runtime.phase, runtime.phase)}
                    </Badge>
                  </div>
                  <p id="runtime-description">
                    {runtime.error ||
                      (runtime.phase === 'idle'
                        ? t(($) => $['core-runtime-ui-idle-hint'])
                        : t(($) => $['core-runtime-ui-active-hint']))}
                  </p>
                </div>
                <ActionRow className="platform-record-actions min-w-0 justify-end">
                  <ActionButton
                    id="show-character"
                    disabled={busy || runtime.phase !== 'running'}
                    onClick={() => act(() => command('show', { instanceId: runtime.instanceId }))}
                  >
                    {t(($) => $['core-platform-show-role'])}
                  </ActionButton>
                  <ActionButton
                    variant="outline"
                    id="stop-character"
                    disabled={
                      (busy && runtime.phase !== 'starting') ||
                      ![
                        'starting',
                        'running',
                        'save-failed',
                        'stop-blocked',
                        'dispose-failed',
                        'restart-failed',
                      ].includes(runtime.phase)
                    }
                    onClick={() =>
                      act(() => command('stop', { instanceId: runtime.instanceId }), runtime.phase === 'starting')
                    }
                  >
                    {runtime.phase === 'starting'
                      ? t(($) => $['core-roster-cancel-start'])
                      : runtime.phase === 'running'
                        ? t(($) => $['core-runtime-ui-save-stop'])
                        : t(($) => $['core-runtime-ui-retry-stop'])}
                  </ActionButton>
                  {runtime.phase === 'failed' && (
                    <Button variant="outline" id="restart-platform" onClick={() => act(() => command('restart'))}>
                      {t(($) => $['core-runtime-ui-restart'])}
                    </Button>
                  )}
                </ActionRow>
              </ThemeCard>
            )}
          </ThemeScope>
          {view && <Roster view={view} busy={busy} pendingAction={pendingAction} act={act} navigate={navigate} />}
          {view && (
            <WorldInteractions
              view={view}
              busy={busy}
              act={act}
              pageVisible={page === 'runtime'}
              chatOpen={chatOpen}
              setChatOpen={setChatOpen}
            />
          )}
        </section>
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1640px]"
          id="page-settings"
          hidden={page !== 'settings' && page !== 'diagnostics'}
        >
          <GlobalSettingsSurface
            diagnosticsLabel={pageNames.diagnostics}
            diagnosticsSelected={page === 'diagnostics'}
            onDiagnostics={() => { if (page !== 'diagnostics') void navigate('diagnostics'); }}
            onSelectTab={(section) => { void navigate('settings', { section }); }}
            diagnostics={page === 'diagnostics' && (
              <React.Suspense fallback={<PageSkeleton layout="logs" label={pageNames.diagnostics} />}>
                <Diagnostics key={diagnosticIncident || diagnosticTrace || 'all'} initialTrace={diagnosticTrace} initialIncident={diagnosticIncident} />
              </React.Suspense>
            )}
          />
        </section>
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1640px]"
          id="page-role"
          hidden={page !== 'role'}
        >
          <ThemeScope theme={effectiveTheme(roleTheme)} className="role-theme">
            {roleTheme.warning && (
              <p
                role="status"
                className="theme-warning mb-[16px] rounded-[6px] border border-[color-mix(in_srgb,var(--warning)_24%,var(--border))]! bg-(--warning-soft) px-[14px] py-[10px] text-[12px] text-[color:var(--warning)]"
              >
                {roleTheme.warning}
              </p>
            )}
            <RoleSettingsSurface
              renderAssets={(owner) => (
                <RoleAssets owner={owner} notify={notify} onImport={() => requestImport()}
                  onVersion={(version: string) => navigate('role', { characterId: owner.characterId, version, section: 'assets' })
                    .catch((error) => notify(error.message, true))} />
              )}
              identityControls={<SeriesBindings target={roleTarget} busy={busy} act={act} revision={revision} />}
            />
          </ThemeScope>
        </section>
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1100px]"
          id="page-archive"
          hidden={page !== 'archive'}
        >
          <ArchiveSurface target={archiveTarget} active={page === 'archive'} navigate={navigate} notify={notify} />
        </section>
        <PluginsPage active={page === 'plugins'} plugins={plugins} setPlugins={setPlugins} error={pluginError}
          recordView={pluginView} setRecordView={setPluginView} busy={busy} act={act} label={pageNames.plugins} />
        {devToolsOpened && window.platform.devMemory && (
          <section
            className="page platform-enter @container mx-auto min-w-0 max-w-[1180px]"
            hidden={page !== 'devtools'}
          >
            <React.Suspense fallback={<PageSkeleton layout="logs" label="DevTools" />}>
              <DevTools active={page === 'devtools'} sample={window.platform.devMemory} />
            </React.Suspense>
          </section>
        )}
      </Workspace>
      {importRequest && (
        <PackageImport
          request={importRequest}
          close={closeImport}
          viewPackages={page === 'packages' ? undefined : () => {
            closeImport();
            void navigate('packages').catch((error) => notify(error.message, true));
          }}
        />
      )}
    </PlatformWindow>
  );
}

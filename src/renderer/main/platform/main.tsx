import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSettingsText } from '../../shared/settings-text';
import { status as statusSelectors, translateKnown } from '../../shared/dynamic-selectors';
import { setNonce } from 'get-nonce';
import { Upload, MessageCircle } from 'lucide-react';
import { command, settings } from './api';
import { Button } from '../../shared/ui/button';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { PageSkeleton } from '../../shared/ui/skeleton';
import { Badge } from '../../shared/ui/badge';
import { ActionRow, Notice } from '../../shared/ui/page-layout';
import { ThemeScope, ThemeWarning, ActionButton, ThemeCard, useRoleTheme, RuntimeComposition } from './theme';
import { CharacterCard } from './character-card';
import { Roster } from './roster';
import { RoleAssets } from './assets';
import { ArchiveSurface } from './archive-surface';
import { GlobalSettingsSurface, RoleSettingsSurface } from './settings-surface';
import { ThemeAccentSettings } from './theme-accent-settings';
import { TypographySettings } from './typography-settings';
import { MorePage } from './workspace/more-page';
import { PocketSync } from './pocket-sync';
import { Shortcuts } from './shortcuts';
import { GlobalUsage } from './global-usage';
import type { RecordView } from './record-view';
import { Breadcrumbs, nextBreadcrumbs, morePages, settingsPages, type PageLocation } from './breadcrumbs';
import { notify } from './notifications';
import type { GraphRoute } from '../relationship-graph';
import { PlatformWindow } from './window-navigation';
import { PackageImport, type ImportRequest } from './package-import';
import { registerPlatformExtraResources } from '../../shared/locales/platform-extra';
import { SeriesBindings } from './workspace/series-bindings';
import { WorldInteractions } from './workspace/world-interactions';
import { LibraryPage } from './workspace/library-page';
import { localizeLibrary, selectedVersion, type LibraryItem, type LaunchHistory } from './workspace/library-model';
import { HomeHistory } from './workspace/home-history';
import { PluginsPage, type PluginData } from './workspace/plugins-page';
import { AboutPage, DataUsagePage } from './workspace/about-page';
import { ChangelogPage } from './workspace/changelog-page';
import type { WorkspaceView, WorkspaceTarget, RoleTarget } from './workspace/model';
import { GuideHelp, TaskGuide, useGuidance } from './guidance';
import type { GuideModule } from '../../../shared/contracts/operation-guide';
import { AiChoiceDialog, SyncMilestoneCard } from './ai-choice-dialog';
import { MultilineCopy } from '../../shared/ui/tooltip';
import { activeGoal, freshWorkspace } from './workspace/guide-plan';
import { HomeGuide } from './workspace/home-guide';
import { HomeHero } from './workspace/home-hero';
import {
  usePageReadiness,
  useWindowFileDrop,
  useWorkspaceAction,
  useWorkspaceBridge,
} from './workspace/workspace-hooks';

registerPlatformExtraResources();

window.addEventListener(
  'dragstart',
  (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('[draggable="true"]')) return;
    if (target.closest('img, picture, svg')) {
      event.preventDefault();
    }
  },
  true,
);

const Packages = React.lazy(() => import('./packages'));
const RelationshipGraph = React.lazy(() => import('../relationship-graph'));
const DevTools = React.lazy(() => import('./dev-tools'));
const Diagnostics = React.lazy(() => import('./diagnostics'));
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
  heading,
  actions,
}: {
  children: React.ReactNode;
  viewportRef: React.Ref<HTMLDivElement>;
  backdrop?: React.ReactNode;
  heading: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="workspace-pane relative [grid-area:2/1/-1/-1] flex min-h-0 min-w-0 flex-col overflow-hidden">
      {backdrop}
      <header className="topbar mx-auto flex w-full max-w-[1640px] shrink-0 items-center justify-between gap-control px-(--workspace-gutter) py-field">
        {heading}
        {actions}
      </header>
      <ScrollArea
        className="workspace-scroll flex-1"
        viewport={{
          ref: viewportRef,
          role: 'region',
          'aria-label': t(($) => $['core-platform-current-page']),
          onScroll: ({ currentTarget }) => currentTarget.toggleAttribute('data-scrolled', currentTarget.scrollTop > 0),
        }}
      >
        <main className="workspace-content mx-auto max-w-[1640px] px-(--workspace-gutter) pb-8">{children}</main>
      </ScrollArea>
    </div>
  );
}

export function App({ onStartup }: { onStartup: (status: 'ready' | 'failed') => void }) {
  const { t, i18n } = useTranslation();
  const settingsText = useSettingsText();
  const settingsSectionLabels = useMemo(
    () => ({
      general: settingsText(($) => $['settings-general']),
      desktop: t(($) => $['core-settings-tabs-platform-desktop']),
      links: t(($) => $['core-settings-tabs-platform-links']),
      connections: t(($) => $['core-settings-tabs-platform-connections']),
    }),
    [settingsText, t],
  );
  const pageNames = useMemo(
    () => ({
      home: t(($) => $['core-nav-home']),
      library: t(($) => $['core-nav-library']),
      more: t(($) => $['core-nav-more']),
      graph: t(($) => $['core-nav-graph']),
      runtime: t(($) => $['core-nav-runtime']),
      role: t(($) => $['core-nav-role']),
      settings: t(($) => $['core-nav-settings']),
      pocket: t(($) => $['platform-extra-pocket-title']),
      usage: t(($) => $['platform-extra-usage-title']),
      plugins: t(($) => $['core-nav-plugins']),
      about: t(($) => $['core-nav-about']),
      tutorials: t(($) => $['core-nav-tutorials']),
      'data-usage': t(($) => $['core-data-usage-title']),
      changelog: t(($) => $['core-nav-changelog']),
      packages: t(($) => $['core-nav-packages']),
      shortcuts: t(($) => $['core-nav-shortcuts']),
      diagnostics: t(($) => $['core-nav-diagnostics']),
      archive: t(($) => $['core-nav-archive']),
      ...(window.platform.devMemory ? { devtools: 'DevTools' } : {}),
    }),
    [i18n.language, t],
  );
  const guide = useGuidance();
  const [chatOpen, setChatOpen] = useState(false);
  const [startupError, setStartupError] = useState('');
  const [openingTrail, setOpeningTrail] = useState<PageLocation[] | null>(null);
  const opening = openingTrail?.at(-1)?.page ?? '';
  const [pluginError, setPluginError] = useState('');
  const [navigationMetric, setNavigationMetric] = useState<{ page: string; started: number } | null>(null);
  const [devToolsOpened, setDevToolsOpened] = useState(false);
  const [pluginView, setPluginView] = useState<RecordView>('list');
  const [packageView, setPackageView] = useState<RecordView>('list');
  const [breadcrumbs, setBreadcrumbs] = useState<PageLocation[]>([{ page: 'home' }]);
  const presentedTrail = openingTrail ?? breadcrumbs;
  const [graphRoute, setGraphRoute] = useState<GraphRoute | null>(null);
  const [importRequest, setImportRequest] = useState<ImportRequest | null>(null);
  const [pendingFiles, setPendingFiles] = useState<string[]>([]);
  const [activated, setActivated] = useState<RoleTarget[]>([]);
  const [aiChoiceOpen, setAiChoiceOpen] = useState(false);
  const [aiChoiceRoleName, setAiChoiceRoleName] = useState('');
  const hadRunningPet = useRef(false);
  const importInProgress = useRef(false);
  const [view, setView] = useState<WorkspaceView | null>(null),
    [page, setPage] = useState('home'),
    [versions, setVersions] = useState<Record<string, string>>({}),
    [archiveTarget, setArchiveTarget] = useState<(RoleTarget & { restoring: boolean }) | null>(null),
    [roleTarget, setRoleTarget] = useState<RoleTarget | null>(null),
    [diagnosticTrace, setDiagnosticTrace] = useState(''),
    [diagnosticIncident, setDiagnosticIncident] = useState(''),
    [plugins, setPlugins] = useState<PluginData | null>(null),
    [brokenTheme, setBrokenTheme] = useState('');
  const current = useRef<WorkspaceView | null>(null);
  const refreshSerial = useRef(0);
  const pageViewport = useRef<HTMLDivElement>(null);
  const pageTitle = useRef<HTMLHeadingElement>(null);
  const leaveRequest = useRef<Promise<boolean> | null>(null);
  const syncDraft = useRef(false);
  useEffect(() => {
    window.__desketCanRelease = () =>
      !syncDraft.current && !importInProgress.current && !pendingFiles.length && !document.querySelector('[data-chat-draft]');
    return () => {
      delete window.__desketCanRelease;
    };
  }, [pendingFiles]);
  const graphOpening = useRef<Promise<GraphRoute & { error?: string }> | null>(null);
  const navigationSequence = useRef(0);
  const pagePositions = useRef(new Map<string, { top: number; focus: HTMLElement | null; key?: string }>());
  const destination = useRef<{ restore: boolean; chat: boolean } | null>(null);
  current.current = view;
  const runtime: WorkspaceView['runtime'] = view?.runtime || { phase: 'idle' };
  const runningRole = view?.items.find(
    (role) => role.characterId === runtime.characterId && role.version === runtime.version,
  );
  const revision = view?.collectionRevision ?? 0;
  const windowBackdrop: 'off' | 'frosted' | 'mica' =
    view?.vibrancySupported && (view?.general?.windowBackdrop === 'frosted' || view?.general?.windowBackdrop === 'mica')
      ? view.general.windowBackdrop
      : 'off';
  const backgroundMode = view?.general?.backgroundMode ?? 'recent';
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
    (trigger?.getClientRects().length && !trigger.closest(':disabled') ? trigger : pageTitle.current)?.focus({
      preventScroll: true,
    });
  }, [page, opening, breadcrumbs]);

  usePageReadiness(navigationMetric, setNavigationMetric, page, opening, pageViewport);

  useEffect(() => {
    if (page !== 'plugins') return;
    let visible = true;
    setPluginError('');
    settings('plugins').then(
      (result) => {
        if (visible) setPlugins(result);
      },
      (error: Error) => {
        if (visible) setPluginError(error.message);
      },
    );
    return () => {
      visible = false;
    };
  }, [page]);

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
    const result: WorkspaceView = await command('view');
    if (serial !== refreshSerial.current) return;
    const localized = localizeLibrary(
      result,
      i18n.language,
      t(($) => $['core-nav-ungrouped']),
    );
    current.current = localized;
    setView(localized);
    if (!result.ui?.items.some((item) => item.kind === 'navigation' && item.page === 'graph')) {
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
      ...(result.errors || []).map((entry) => entry.error),
    ].filter(Boolean);
    const error = errors.join('；');
    if (error !== lastRefreshError.current) {
      lastRefreshError.current = error;
      notify(error, true);
    }
  }

  useEffect(() => {
    setView((currentView: WorkspaceView | null) => {
      const localized = localizeLibrary(
        currentView,
        i18n.language,
        t(($) => $['core-nav-ungrouped']),
      );
      current.current = localized;
      return localized;
    });
  }, [i18n.language]);
  const { act, busy, pendingAction } = useWorkspaceAction(refresh, notify);
  function selection(rows: LibraryItem[]) {
    const id = rows[0].characterId;
    const running = current.current?.instances?.find((instance) => instance.leaseHeld && instance.characterId === id);
    return selectedVersion(rows, running?.version || versions[id]);
  }
  async function navigate(name: string, target?: WorkspaceTarget, breadcrumbIndex?: number): Promise<boolean> {
    if (importInProgress.current) return false;
    const v = current.current;
    if (name === 'assets') {
      const id = target?.characterId || v?.launchHistory?.[0]?.characterId || v?.activeId;
      const rows = v?.items.filter((row) => row.characterId === id) || [];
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
        notify(
          t(($) => $['platform-extra-enable-desktop']),
          true,
        );
        return false;
      }
      leaveRequest.current ??= (async () => {
        if (
          page === 'pocket' &&
          syncDraft.current &&
          !(await settings('confirm', { message: t(($) => $['platform-extra-scope-leave']) })).approved
        )
          return false;
        if (page === 'graph' && window.RelationGraph && !(await window.RelationGraph.leave())) return false;
        return window.PlatformSettings.leave();
      })();
      if (!(await leaveRequest.current) || !isCurrent()) return false;

      const result = await openPage(name, target, breadcrumbIndex, isCurrent);
      if (result && isCurrent()) setNavigationMetric({ page: name, started });
      return result;
    } catch (error) {
      if (isCurrent()) throw error;
      return false;
    } finally {
      if (isCurrent()) {
        leaveRequest.current = null;
        setOpeningTrail(null);
      }
    }
  }
  async function openPage(
    name: string,
    target: WorkspaceTarget | undefined,
    breadcrumbIndex: number | undefined,
    isCurrent: () => boolean,
  ) {
    const v = current.current;
    const previousSection =
      page === 'role' || page === 'settings' ? window.PlatformSettings.currentSection() : undefined;
    const last = breadcrumbs.at(-1);
    const currentTrail =
      previousSection && last?.page === page
        ? [...breadcrumbs.slice(0, -1), { ...last, target: { ...last.target, section: previousSection } }]
        : breadcrumbs;
    let nextTrail =
      breadcrumbIndex === undefined
        ? nextBreadcrumbs(currentTrail, { page: name, target })
        : presentedTrail.slice(0, breadcrumbIndex + 1);
    const showPlaceholder = ['settings', 'role', 'graph'].includes(name);
    // Hiding the current page resets its scroll position. Restore it if opening is cancelled or fails.
    if (showPlaceholder && name !== page) destination.current = { restore: true, chat: false };
    setOpeningTrail(showPlaceholder ? nextTrail : null);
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
    } else if (name === 'settings' || (settingsPages.includes(name) && v)) {
      const section = name === 'usage' ? 'links' : target?.section;
      if (!(await window.PlatformSettings.openPlatform(section, isCurrent)) || !isCurrent()) return false;
      if (name === 'settings') {
        nextTrail = nextBreadcrumbs(currentTrail, {
          page: name,
          target: { section: window.PlatformSettings.currentSection() },
        });
      }
    } else if (name === 'role') {
      if (
        !(await window.PlatformSettings.openRole(target.characterId, target.version, target.section, isCurrent)) ||
        !isCurrent()
      )
        return false;
      setRoleTarget({ characterId: target.characterId, version: target.version });
    } else {
      window.PlatformSettings.clear();
    }
    if (page === 'graph' && name !== 'graph') setGraphRoute(null);
    if (name === 'archive') {
      setArchiveTarget({
        characterId: target.characterId,
        version: target.version,
        restoring: breadcrumbIndex !== undefined,
      });
    }
    if (name === 'diagnostics') {
      setDiagnosticTrace(target?.traceId || '');
      setDiagnosticIncident(target?.incidentId || '');
    }
    setBreadcrumbs(nextTrail);
    destination.current = {
      restore: breadcrumbIndex !== undefined,
      chat: name === 'runtime' && target?.section === 'chat',
    };
    setPage(name);
    setActivated([]);
    if (name === 'devtools') setDevToolsOpened(true);
    if (name === 'runtime' && target?.section === 'chat') setChatOpen(true);
    return true;
  }
  async function launch(characterId: string, version?: string, actionKey?: string) {
    const v = current.current,
      rows = v?.items.filter((role) => role.characterId === characterId) || [];
    if (!rows.length) {
      notify(
        t(($) => $['platform-extra-missing-role']),
        true,
      );
      return;
    }
    version = version || selection(rows);
    const item = rows.find((role) => role.version === version);
    if (!item) {
      notify(
        t(($) => $['platform-extra-missing-version']),
        true,
      );
      return;
    }
    const active = v.instances?.find((instance) => instance.leaseHeld && instance.characterId === characterId);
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
        if (
          page !== 'home' &&
          page !== 'library' &&
          page !== 'runtime' &&
          !(await navigate('runtime', { section: 'launch' }))
        )
          return;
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
  async function restartRole(instanceId: string) {
    await act(async () => {
      const view = current.current;
      const instance = view?.instances.find((row) => row.instanceId === instanceId);
      if (!view || instance?.phase !== 'running') return;
      if (view.canLaunch === false) {
        notify(
          t(($) => $['platform-extra-enable-desktop']),
          true,
        );
        return;
      }
      const stopped = await command('stop', { instanceId });
      if (stopped.cancelled || !stopped.closed) return;
      const { characterId, version } = instance;
      const result = await command('start', { characterId, version, actionId: 'launch', uiRevision: view.ui.revision });
      if (result.cancelled) notify(t(($) => $['platform-extra-cancelled']));
    });
  }
  function requestImport(paths?: string[], origin?: HTMLElement) {
    if (
      !canImport ||
      busy ||
      opening ||
      leaveRequest.current ||
      importInProgress.current ||
      document.querySelector('[role="dialog"]')
    )
      return;
    if (paths && (!paths.length || paths.some((path) => !/\.petpkg$/i.test(path)))) {
      notify(
        t(($) => $['core-home-resource-hint']),
        true,
      );
      return;
    }
    importInProgress.current = true;
    setActivated([]);
    const active = document.activeElement;
    setImportRequest({
      paths,
      origin: origin ?? (active instanceof HTMLElement && active !== document.body ? active : pageTitle.current),
    });
  }
  function closeImport() {
    importInProgress.current = false;
    setImportRequest(null);
  }
  useWorkspaceBridge(current, { navigate, launch, restartRole, notify, refresh });
  const windowDragging = useWindowFileDrop(requestImport);
  function cards(groups: LibraryItem[][], history?: LaunchHistory) {
    return groups.map((rows) => {
      const version = history?.version || selection(rows),
        chosen = rows.find((row) => row.version === version),
        item = chosen || rows[0],
        available = !!chosen,
        active = view.instances?.find(
          (instance) => instance.leaseHeld && instance.characterId === item.characterId && instance.version === version,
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
          onVersionChange={(next) => setVersions((previous) => ({ ...previous, [item.characterId]: next }))}
          onSettings={() =>
            navigate('role', {
              characterId: item.characterId,
              version: available ? version : selection(rows),
              section: 'persona',
            }).catch((error) => notify(error.message, true))
          }
          onArchive={() =>
            navigate('archive', { characterId: item.characterId, version }).catch((error) =>
              notify(error.message, true),
            )
          }
          onLaunch={() => launch(item.characterId, version, launchKey)}
        />
      );
    });
  }
  const fresh = !!view && freshWorkspace(view);
  const paused = view?.guidesPaused || view?.instances.some((row) => row.focusMode);
  const goal = paused || view?.error || view?.historyError ? null : activeGoal(guide.preferences, fresh);
  useEffect(() => {
    if (page === 'home' && fresh && guide.preferences?.home === 'new')
      guide.update({ action: 'choose', goal: 'desktop' });
  }, [page, fresh, guide.preferences?.home]);
  const replay = async () => {
    if (!(await navigate('home'))) return;
    guide.update({ action: 'replay' });
    pageTitle.current?.focus({ preventScroll: true });
  };
  const replayModule = async (mod: GuideModule) => {
    guide.update({ action: 'replay-module', module: mod });
    if (mod === 'install' || mod === 'companion') {
      await navigate('home');
      pageTitle.current?.focus({ preventScroll: true });
      return;
    }
    if (mod === 'ai') {
      await navigate('home');
      setAiChoiceRoleName(recent?.name || '');
      setAiChoiceOpen(true);
      return;
    }
    if (mod === 'long-chat') {
      if (recentInstance) {
        await command('chat-window', { instanceId: recentInstance.instanceId });
      } else {
        await command('open-inbox');
      }
      return;
    }
    if (mod === 'pure-chat') {
      await navigate('home');
      return;
    }
    if (mod === 'sync') {
      await navigate('pocket');
    }
  };
  useEffect(() => {
    if (view?.instances.some((row) => row.leaseHeld)) {
      hadRunningPet.current = true;
    }
  }, [view?.instances]);
  const groups = view ? [...Map.groupBy(view.items, (role: LibraryItem) => role.characterId).values()] : [],
    history = view?.launchHistory || [],
    recent =
      (runtime.phase === 'running' ? runningRole : null) ||
      view?.items.find(
        (role) => role.characterId === history[0]?.characterId && role.version === history[0]?.version,
      ) ||
      (!history.length && groups.length === 1
        ? groups[0].find((item) => item.version === selection(groups[0]))
        : undefined),
    recentInstance = view?.instances.find(
      (instance) =>
        instance.phase === 'running' &&
        instance.characterId === recent?.characterId &&
        instance.version === recent?.version,
    ),
    canImport = !!view?.canManage,
    firstRole = !groups.length && (!history.length || !!goal),
    canOpenRuntime =
      runtime.leaseHeld ||
      view?.canLaunch ||
      !!view?.multiChat ||
      view?.ui?.items.some((item) => item.kind === 'navigation' && item.page === 'runtime');
  const presentedPage = opening || page;
  useEffect(() => {
    if (!view?.hasPackageOpens) return;
    void command('take-package-opens')
      .then(({ paths }) => {
        if (paths.length) setPendingFiles((files) => [...new Set<string>([...files, ...paths])]);
      })
      .catch((error) => notify(error.message, true));
  }, [view]);
  useEffect(() => {
    if (!pendingFiles.length || !canImport || busy || opening || importRequest) return;
    const timer = setInterval(() => {
      if (leaveRequest.current || importInProgress.current || document.querySelector('[role="dialog"]')) return;
      clearInterval(timer);
      requestImport(pendingFiles.slice(0, 64));
      setPendingFiles((files) => files.slice(64));
    }, 150);
    return () => clearInterval(timer);
  }, [pendingFiles, canImport, busy, opening, importRequest]);
  const effectiveTheme = ({ theme }: ReturnType<typeof useRoleTheme>) => (theme?.id === brokenTheme ? null : theme);
  const resourceError = (id: string) => {
    setBrokenTheme(id);
    notify(
      t(($) => $['platform-extra-theme-fallback']),
      true,
    );
  };
  const spaceNav = [
    { page: 'home', label: t(($) => $['core-nav-home']) },
    { page: 'inbox', label: t(($) => $['core-nav-chat']) },
    { page: 'library', label: t(($) => $['core-nav-library']) },
    ...(view?.ui?.items || [])
      .filter((item) => item.kind === 'navigation' && item.page && !morePages.includes(item.page))
      .map((item) => ({ ...item, label: pageNames[item.page] || item.label })),
    ...(canOpenRuntime && !view?.ui?.items.some((item) => item.kind === 'navigation' && item.page === 'runtime')
      ? [{ page: 'runtime', label: t(($) => $['core-nav-runtime']) }]
      : []),
  ];
  const graphItem = view?.ui?.items.find((item) => item.kind === 'navigation' && item.page === 'graph');
  const moreItems = [
    { page: 'pocket', label: t(($) => $['platform-extra-pocket-title']) },
    ...(graphItem ? [{ id: graphItem.id, page: 'graph', label: pageNames.graph }] : []),
    { page: 'plugins', label: pageNames.plugins },
  ];
  const manageNav = [
    { page: 'packages', label: t(($) => $['core-nav-packages']) },
    { page: 'more', label: pageNames.more, children: moreItems },
    { page: 'settings', label: t(($) => $['core-nav-settings']) },
  ];
  let navigationPage = presentedPage;
  if (settingsPages.includes(presentedPage)) navigationPage = 'settings';
  else if (['role', 'archive'].includes(presentedPage)) {
    const parent = presentedTrail.findLast((entry) => ['home', 'library', 'runtime'].includes(entry.page));
    navigationPage = parent?.page || 'library';
  }
  const showImmersiveBackground = backgroundMode !== 'off' && (backgroundScope === 'all' || presentedPage === 'home');
  return (
    <PlatformWindow
      groups={[
        { id: 'space', label: t(($) => $['core-nav-space']), items: spaceNav },
        { id: 'manage', label: t(($) => $['core-nav-manage']), items: manageNav },
        ...(window.platform.devMemory
          ? [
              {
                id: 'dev',
                label: t(($) => $['core-nav-development']),
                items: [{ page: 'devtools', label: 'DevTools' }],
              },
            ]
          : []),
      ]}
      page={navigationPage}
      mac={view?.platform === 'darwin'}
      navigationShortcut={view?.shortcutBindings?.navigation}
      revision={view?.ui?.revision}
      libraryCount={view ? groups.length : undefined}
      bots={view?.bots}
      botRoleName={(role) =>
        view?.items.find((item) => item.characterId === role.characterId && item.version === role.version)?.name ||
        role.characterId
      }
      onManageBot={(role) =>
        role ? navigate('role', { ...role, section: 'models' }) : navigate('settings', { section: 'connections' })
      }
      pocketSync={view?.pocketSync}
      version={view?.version}
      windowBackdrop={windowBackdrop}
      onNavigate={(next) => {
        if (next === 'inbox') return command('open-inbox');
        if (next === 'settings' && page === 'home' && goal === 'chat' && recentInstance) {
          return navigate('settings', { section: 'chat-setup' });
        }
        return navigate(next);
      }}
      onError={notify}
    >
      {showImmersiveBackground && windowBackdrop === 'off' && <ImmersiveBackground key={backgroundKey} />}
      <Workspace
        viewportRef={pageViewport}
        backdrop={
          showImmersiveBackground && windowBackdrop !== 'off' ? <ImmersiveBackground key={backgroundKey} /> : undefined
        }
        heading={
          <Breadcrumbs
            entries={presentedTrail}
            labels={pageNames}
            sectionLabels={settingsSectionLabels}
            characters={view?.items}
            headingRef={pageTitle}
            onNavigate={(index) => {
              const entry = presentedTrail[index];
              const request =
                entry.page === 'settings' && !entry.target?.section
                  ? navigate('settings', { section: 'general' })
                  : navigate(entry.page, entry.target, index);
              request.catch((error) => notify(error.message, true));
            }}
          />
        }
        actions={
          presentedPage === 'runtime' &&
          !!view?.multiChat && (
            <Button
              size="sm"
              variant="outline"
              id="multi-chat"
              disabled={busy || !view.canManage}
              onClick={() => act(() => command('multi-chat'))}
            >
              <MessageCircle aria-hidden="true" />
              {t(($) => $['core-platform-multi-chat'])}
            </Button>
          )
        }
      >
        {view?.shutdown?.phase === 'blocked' && (
          <Button id="retry-quit" onClick={() => act(() => command('quit'))}>
            {t(($) => $['platform-extra-retry-quit'])}
          </Button>
        )}
        {startupError && page !== 'diagnostics' && (
          <Notice tone="error" className="flex flex-wrap items-center gap-field">
            {startupError}
            <Button onClick={() => refresh().catch((error) => notify(error.message, true))}>
              {t(($) => $['core-common-retry'])}
            </Button>
          </Notice>
        )}
        {opening && (
          <div className="route-placeholder">
            <PageSkeleton layout={opening === 'graph' ? 'graph' : 'settings'} label={pageNames[opening]} />
          </div>
        )}
        {page === 'graph' && graphRoute && (
          <React.Suspense
            fallback={<PageSkeleton layout="graph" label={t(($) => $['platform-extra-opening-graph'])} />}
          >
            <RelationshipGraph key={graphRoute.session} route={graphRoute} />
          </React.Suspense>
        )}
        {page === 'more' && (
          <MorePage
            graph={view?.ui?.items.find((item) => item.kind === 'navigation' && item.page === 'graph')}
            navigate={(next) => void navigate(next).catch((error) => notify(error.message, true))}
          />
        )}
        {page === 'pocket' && (
          <section id="page-pocket" className="page platform-enter mx-auto min-w-0 max-w-[920px]">
            <PocketSync dirty={syncDraft} />
          </section>
        )}
        {page === 'packages' && (
          <section className="page platform-enter @container mx-auto min-w-0 max-w-[1180px]" id="page-packages">
            {activated.some((role) =>
              view?.items.some((item) => item.characterId === role.characterId && item.version === role.version),
            ) && (
              <TaskGuide task="import" target="[data-page=library]" title={t(($) => $['core-home-browse'])}>
                {t(($) => $['package-ui-updated'])}
              </TaskGuide>
            )}
            <React.Suspense fallback={<PageSkeleton label={t(($) => $['platform-extra-opening-packages'])} />}>
              <Packages
                initialTab={breadcrumbs.at(-1)?.target?.section}
                notify={notify}
                onDefaultVersion={(id, version) => setVersions((previous) => ({ ...previous, [id]: version }))}
                onImport={(origin, paths) => requestImport(paths, origin)}
                openAllDiagnostics={() => {
                  void navigate('diagnostics');
                }}
                recordView={packageView}
                onRecordViewChange={setPackageView}
                characterName={(manifest) =>
                  view?.items.find(
                    (item) => item.characterId === manifest.packageId && item.packageVersion === manifest.version,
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
          className="page platform-enter @container mx-auto min-w-0 max-w-[1180px] grid content-start gap-panel"
          id="page-home"
          hidden={page !== 'home' || !view}
        >
          {view && page === 'home' && (
            <>
              {goal && !importRequest && !aiChoiceOpen && !windowDragging && (
                <HomeGuide
                  goal={goal}
                  name={recent?.name}
                  hasCharacter={!!groups.length}
                  instance={recentInstance}
                  canStart={view.canStart && view.canLaunch !== false}
                  navigate={(next, target) => void navigate(next, target).catch((error) => notify(error.message, true))}
                />
              )}
              <HomeHero
                firstRole={firstRole}
                busy={busy}
                canImport={canImport}
                canStart={!!view.canStart}
                canLaunch={view.canLaunch !== false}
                recent={recent}
                recentInstance={recentInstance}
                hasHistory={!!history.length}
                pendingAction={pendingAction}
                requestImport={requestImport}
                navigate={navigate}
                launch={launch}
                act={act}
              />
              {!firstRole &&
                !!history.length &&
                view.pocketSync &&
                !view.pocketSync.paired &&
                !paused &&
                guide.preferences &&
                guide.preferences.home !== 'skipped' &&
                !guide.preferences.dismissed.includes('sync-hint') && (
                  <SyncMilestoneCard
                    onDismiss={() => guide.update({ action: 'dismiss', task: 'sync-hint' })}
                    onOpenSync={() => {
                      guide.update({ action: 'dismiss', task: 'sync-hint' });
                      void navigate('pocket').catch((error) => notify(error.message, true));
                    }}
                  />
                )}
              {!firstRole && !!view.instances.length && canOpenRuntime && (
                <Roster view={view} navigate={navigate} summary />
              )}
              {!firstRole && <HomeHistory history={history} items={view.items} cards={cards} navigate={navigate} />}
            </>
          )}
        </section>
        <LibraryPage
          openGraph={
            view?.ui?.items.some((item) => item.kind === 'navigation' && item.page === 'graph')
              ? (characterId, version) =>
                  navigate('graph', { characterId, version }).catch((error) => notify(error.message, true))
              : undefined
          }
          active={page === 'library'}
          view={view}
          groups={groups}
          busy={busy}
          canImport={canImport}
          selection={selection}
          renderCards={cards}
          launch={launch}
          requestImport={requestImport}
          act={act}
        />
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1180px] grid content-start gap-panel"
          id="page-runtime"
          hidden={page !== 'runtime'}
        >
          <ThemeScope theme={effectiveTheme(runtimeTheme)} className="runtime-theme empty:hidden">
            <ThemeWarning>{runtimeTheme.warning}</ThemeWarning>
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
            ) : runtime.error || !['idle', 'running'].includes(runtime.phase) ? (
              <ThemeCard className="platform-surface runtime-summary min-w-0 gap-x-panel gap-y-control rounded-panel border border-border bg-card p-inset text-card-foreground">
                <div className="platform-record-copy min-w-0">
                  <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-control">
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
            ) : null}
          </ThemeScope>
          {page === 'runtime' &&
            !paused &&
            !chatOpen &&
            view?.instances.some(
              (row) =>
                row.phase === 'running' &&
                row.visible &&
                row.surface !== 'scene' &&
                !row.clickThrough &&
                !row.lockPosition,
            ) && (
              <TaskGuide
                task="desktop"
                target="#page-runtime [data-guide-target=locate]"
                title={t(($) => $['core-roster-locate'])}
              >
                {t(($) => $['core-guide-desktopHint'])}
              </TaskGuide>
            )}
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
          hidden={page !== 'settings' && !settingsPages.includes(page)}
        >
          <GlobalSettingsSurface
            labels={pageNames}
            page={page}
            onNavigate={(next) => {
              if (page !== next) void navigate(next);
            }}
            onSelectTab={(section) => {
              void navigate('settings', { section });
            }}
            generalControls={
              <>
                <ThemeAccentSettings />
                <TypographySettings />
              </>
            }
          >
            {page === 'about' && view && (
              <AboutPage
                version={view.version}
                buildId={view.buildId}
                bunVersion={view.bunVersion}
                onDataUsage={() => void navigate('data-usage')}
                onOpenTutorials={() => {
                  void navigate('tutorials');
                }}
              />
            )}
            {page === 'tutorials' && (
              <GuideHelp
                onBack={() => {
                  void navigate('about');
                }}
                onReplay={replay}
                onReplayModule={replayModule}
              />
            )}
            {page === 'data-usage' && <DataUsagePage />}
            {page === 'changelog' && <ChangelogPage />}
            {page === 'shortcuts' && (
              <Shortcuts
                mac={view?.platform === 'darwin'}
                bindings={view?.shortcutBindings}
                status={view?.shortcutStatus}
              />
            )}
            {page === 'usage' && <GlobalUsage />}
            {page === 'diagnostics' && (
              <div className="min-w-0">
                <React.Suspense fallback={<PageSkeleton layout="logs" label={pageNames.diagnostics} />}>
                  <Diagnostics
                    key={diagnosticIncident || diagnosticTrace || 'all'}
                    initialTrace={diagnosticTrace}
                    initialIncident={diagnosticIncident}
                  />
                </React.Suspense>
              </div>
            )}
          </GlobalSettingsSurface>
        </section>
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1640px]"
          id="page-role"
          hidden={page !== 'role'}
        >
          <ThemeScope theme={effectiveTheme(roleTheme)} className="role-theme">
            <ThemeWarning>{roleTheme.warning}</ThemeWarning>
            <RoleSettingsSurface
              onArchive={
                roleTarget &&
                view?.items.some(
                  (item) =>
                    item.characterId === roleTarget.characterId &&
                    item.version === roleTarget.version &&
                    item.features?.archive,
                )
                  ? () => void navigate('archive', roleTarget).catch((error) => notify(error.message, true))
                  : undefined
              }
              renderAssets={(owner) => (
                <RoleAssets
                  owner={owner}
                  notify={notify}
                  onImport={() => requestImport()}
                  onVersion={(version: string) =>
                    navigate('role', { characterId: owner.characterId, version, section: 'assets' }).catch((error) =>
                      notify(error.message, true),
                    )
                  }
                />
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
          <ArchiveSurface
            target={archiveTarget}
            active={page === 'archive'}
            navigate={navigate}
            notify={notify}
            restoring={archiveTarget?.restoring}
            canOpenGraph={view?.ui?.items.some((item) => item.kind === 'navigation' && item.page === 'graph')}
          />
        </section>
        <PluginsPage
          active={page === 'plugins'}
          plugins={plugins}
          setPlugins={setPlugins}
          error={pluginError}
          recordView={pluginView}
          setRecordView={setPluginView}
          busy={busy}
          act={act}
          label={pageNames.plugins}
        />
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
      {!paused &&
        !importRequest &&
        !aiChoiceOpen &&
        !goal &&
        view &&
        groups.length > 0 &&
        !view.instances.some((row) => row.leaseHeld) &&
        (hadRunningPet.current || history.length > 0) && (
          <TaskGuide task="pure-chat" target="[data-page=inbox]" title={t(($) => $['core-guide-pure-chat-title'])}>
            <MultilineCopy text={t(($) => $['core-guide-pure-chat-desc'])} />
            <Button
              size="sm"
              type="button"
              onClick={() => {
                guide.update({ action: 'dismiss', task: 'pure-chat' });
                void command('open-inbox');
              }}
            >
              <MessageCircle className="size-3.5" aria-hidden="true" />
              {t(($) => $['core-guide-pure-chat-cta'])}
            </Button>
          </TaskGuide>
        )}
      <AiChoiceDialog
        open={aiChoiceOpen}
        roleName={aiChoiceRoleName}
        onDismiss={() => {
          setAiChoiceOpen(false);
          guide.update({ action: 'dismiss', task: 'ai-choice' });
        }}
        onChooseAi={() => {
          setAiChoiceOpen(false);
          guide.update({ action: 'dismiss', task: 'ai-choice' });
          guide.update({ action: 'choose', goal: 'chat' });
          void navigate('settings', { section: 'chat-setup' }).catch((error) => notify(error.message, true));
        }}
        onChooseOffline={() => {
          setAiChoiceOpen(false);
          guide.update({ action: 'dismiss', task: 'ai-choice' });
          guide.update({ action: 'choose', goal: 'desktop' });
          if (page !== 'home' && page !== 'library') {
            void navigate('home').catch((error) => notify(error.message, true));
          }
        }}
      />
      {importRequest && (
        <PackageImport
          request={importRequest}
          close={closeImport}
          onActivated={(characters) => {
            const enabled = Object.fromEntries(characters.map(({ characterId, version }) => [characterId, version]));
            setVersions((previous) => ({ ...previous, ...enabled }));
            setActivated(characters);
            guide.update({ action: 'dismiss', task: 'import' });
            void refresh()
              .then(async () => {
                if (!characters.length) return;
                if (guide.preferences?.home === 'skipped' || guide.preferences?.dismissed.includes('ai-choice')) {
                  return;
                }
                const status = await command('guide-chat-status').catch(() => null);
                if (status && status.available !== false && !status.configured) {
                  const first = characters[0];
                  const matched = current.current?.items.find(
                    (item) => item.characterId === first.characterId && item.version === first.version,
                  );
                  setAiChoiceRoleName(matched?.name || '');
                  setAiChoiceOpen(true);
                }
              })
              .catch((error) => notify(error.message, true));
            notify(t(($) => $['package-ui-updated']));
          }}
          viewPackages={
            page === 'packages'
              ? undefined
              : () => {
                  closeImport();
                  void navigate('packages').catch((error) => notify(error.message, true));
                }
          }
        />
      )}
    </PlatformWindow>
  );
}

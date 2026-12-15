import { NativeSelect } from '../../shared/ui/native-select';
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  status as statusSelectors,
  roster as rosterSelectors,
  platformExtra as platformExtraSelectors,
  translateKnown,
} from '../../shared/dynamic-selectors';
import { setNonce } from 'get-nonce';
import {
  Library,
  Activity,
  Plus,
  ArrowRight,
  Package,
  Upload,
  Search,
  MessageCircle,
  FolderOpen,
  History,
} from 'lucide-react';
import { command, settings } from './api';
import { Button } from '../../shared/ui/button';
import { Collapsible } from '../../shared/ui/collapsible';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { PageSkeleton, Skeleton } from '../../shared/ui/skeleton';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '../../shared/ui/select';
import { Input } from '../../shared/ui/input';
import { Badge } from '../../shared/ui/badge';
import { CardContent, CardHeader, CardTitle, CardDescription } from '../../shared/ui/card';
import { Dialog, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '../../shared/ui/dialog';
import { ThemeScope, ActionButton, ThemeCard, useRoleTheme, RuntimeComposition } from './theme';
import { CollectionScene } from './scene';
import { RoleAssets } from './assets';
import { ArchiveSurface } from './archive-surface';
import { GlobalSettingsSurface, RoleSettingsSurface } from './settings-surface';
import { InlineChat } from './inline-chat';
import { RecordViewToggle, type RecordView } from './record-view';
import { Breadcrumbs, nextBreadcrumbs, type PageLocation } from './breadcrumbs';
import { notify } from './notifications';
import type { GraphRoute } from '../relationship-graph';
import { PlatformWindow } from './window-navigation';
import { ImportDialogContent, useImportLoading } from './import-dialog-content';
import { localizedRoleName, localizedRoleDescription, localizedCollectionName } from '../../shared/i18n';
import { registerPlatformExtraResources } from '../../shared/locales/platform-extra';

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
const portraitCache = new Map();
function Portrait({ item }: any) {
  const [url, setUrl] = useState(null),
    key = item.characterId + '|' + item.version;
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (!portraitCache.has(key))
      portraitCache.set(
        key,
        command('portrait', { characterId: item.characterId, version: item.version }).catch(() => ({ url: null })),
      );
    portraitCache.get(key).then((r: any) => {
      if (alive) setUrl(r.url);
    });
    return () => {
      alive = false;
    };
  }, [key]);
  return (
    <span className="avatar grid size-[46px] shrink-0 place-items-center overflow-hidden rounded-[10px] border border-border bg-secondary text-[20px] font-semibold text-secondary-foreground">
      {url ? <img src={url} alt="" /> : item.name.slice(0, 1)}
    </span>
  );
}

function Collection({ group, rows, selection, renderCards, launch, notify, busy, revision }: any) {
  const { t } = useTranslation();
  const roleSelection = JSON.stringify(
    rows.slice(0, 24).map((versions: any) => ({
      characterId: versions[0].characterId,
      version: selection(versions),
    })),
  );
  const requestKey = JSON.stringify([group.id, revision, roleSelection]);
  const [result, setResult] = useState<any>(null);
  const [brokenScene, setBrokenScene] = useState<any>(null);
  useEffect(() => {
    let live = true;
    command('collection-theme', { groupId: group.id, roles: JSON.parse(roleSelection) })
      .then((data) => {
        if (live) setResult({ ...data, requestKey });
      })
      .catch(() => {
        if (live) setResult(null);
      });
    return () => {
      live = false;
    };
  }, [group.id, roleSelection, requestKey]);
  const current = result?.requestKey === requestKey ? result : null;
  const theme = current === brokenScene ? null : current?.theme;
  return (
    <ThemeScope theme={theme} className="collection-panel mb-[30px]" data-collection-id={group.id}>
      {current?.warning && (
        <p
          className="theme-warning mb-[16px] rounded-[6px] border border-[color-mix(in_srgb,var(--warning)_24%,var(--border))]! bg-(--warning-soft) px-[14px] py-[10px] text-[12px] text-[color:var(--warning)]"
          role="status"
        >
          {current.warning}
        </p>
      )}
      <div className="collection-heading flex justify-between items-center mb-[15px]">
        <h2>{group.name}</h2>
        <Badge variant="outline">{t(($) => $['core-platform-installed-count'], { count: rows.length })}</Badge>
      </div>
      {theme?.scene && (
        <CollectionScene
          key={requestKey}
          layers={current.layers}
          onLaunch={launch}
          busy={busy}
          onResourceError={() => {
            setBrokenScene(current);
            notify(
              t(($) => $['platform-extra-theme-failed']),
              true,
            );
          }}
        />
      )}
      <div className="character-grid grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-[16px]">
        {renderCards(rows)}
      </div>
    </ThemeScope>
  );
}

function SeriesBindings({ target, busy, act, revision }: any) {
  const { t } = useTranslation();
  const [data, setData] = useState<any>(null),
    [choices, setChoices] = useState<any>({}),
    [error, setError] = useState(''),
    generation = useRef(0);
  useEffect(() => {
    const token = ++generation.current;
    setData(null);
    setChoices({});
    setError('');
    if (target)
      command('series', target)
        .then((d) => {
          if (token === generation.current) setData(d);
        })
        .catch((e) => {
          if (token === generation.current) setError(e.message);
        });
    return () => {
      generation.current++;
    };
  }, [target?.characterId, target?.version, revision]);
  const status: any = {
    declared: t(($) => $['core-series-declared']),
    reviewed: t(($) => $['core-series-reviewed']),
    manual: t(($) => $['core-series-manual']),
    pending: t(($) => $['core-series-pending']),
    stale: t(($) => $['core-series-stale']),
  };
  const save = (r: any, remove = false) =>
    act(async () => {
      const token = generation.current;
      const [targetCharacterId, targetVersion] = (choices[r.id] || '').split('|');
      await command(remove ? 'series-unbind' : 'series-bind', {
        ...target,
        relationId: r.id,
        targetCharacterId,
        targetVersion,
        revision: data.revision,
      });
      const fresh = await command('series', target);
      notify(remove ? t(($) => $['core-series-unbound']) : t(($) => $['core-series-saved']));
      if (token === generation.current) {
        setData(fresh);
        setChoices({});
      }
    });
  return (
    <ThemeCard className="series-bindings">
      <CardHeader>
        <CardTitle>{t(($) => $['core-series-title'])}</CardTitle>
        <CardDescription>{t(($) => $['core-series-help'])}</CardDescription>
      </CardHeader>
      <CardContent>
        {error ? (
          <p role="alert">{error}</p>
        ) : !data ? (
          <PageSkeleton label={t(($) => $['core-series-loading'])} />
        ) : data.relations.length === 0 ? (
          <p>{t(($) => $['core-series-empty'])}</p>
        ) : (
          data.relations.map((r: any) => (
            <div
              className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]"
              key={r.id}
              data-series-relation={r.id}
            >
              <label>
                {r.name} <Badge variant="outline">{status[r.status] || t(($) => $['core-series-pending'])}</Badge>
                <span className="small muted text-[12px]">
                  {' '}
                  → {r.targetName || t(($) => $['core-series-no-match'])}
                  {r.entityId ? ' · ' + r.entityId : ''}
                </span>
                <NativeSelect
                  aria-label={t(($) => $['core-series-identity'], { name: r.name })}
                  value={choices[r.id] || ''}
                  disabled={busy || !!r.declared}
                  onChange={(e) => setChoices((c) => ({ ...c, [r.id]: e.target.value }))}
                >
                  <option value="">{t(($) => $['core-series-choose'])}</option>
                  {data.candidates.map((i: any) => (
                    <option key={i.characterId + '|' + i.version} value={i.characterId + '|' + i.version}>
                      {i.name} · {i.packageVersion}
                    </option>
                  ))}
                </NativeSelect>
              </label>
              <Button variant="outline" disabled={busy || !choices[r.id] || !!r.declared} onClick={() => save(r)}>
                {t(($) => $['core-series-save'])}
              </Button>
              {r.manual ? (
                <Button variant="outline" disabled={busy} onClick={() => save(r, true)}>
                  {t(($) => $['core-series-unbind'])}
                </Button>
              ) : null}
              {r.warning ? <span role="status">{r.warning}</span> : null}
            </div>
          ))
        )}
      </CardContent>
    </ThemeCard>
  );
}

function Roster({ view, busy, act, navigate }: any) {
  const { t } = useTranslation();
  const rows = view.instances || [];
  return (
    <ThemeCard className="roster-card m-[18px_0]">
      <CardHeader className="roster-heading grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto] items-center gap-x-[12px]">
        <CardTitle>
          <h2>{t(($) => $['core-roster-title'])}</h2>
        </CardTitle>
        <CardDescription>
          {t(($) => $['core-roster-capacity-used'], {
            count: rows.filter((r: any) => r.leaseHeld).length,
            capacity: view.capacity,
          })}
        </CardDescription>
        <div className="action-row roster-controls items-center m-[20px_0_10px] flex flex-wrap gap-[10px]">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !view.canManage || !view.lastRoster?.length}
            onClick={() => act(() => command('restore', { uiRevision: view.ui.revision }))}
          >
            <History />
            {t(($) => $['core-roster-restore'])}
          </Button>
          <label>
            {t(($) => $['core-roster-capacity'])}{' '}
            <NativeSelect
              aria-label={t(($) => $['core-roster-capacity-label'])}
              value={view.capacity}
              disabled={busy || !view.canManage}
              onChange={(e) =>
                act(async () => {
                  const p = await settings('platform');
                  await command('capacity', { maxInstances: Number(e.target.value), revision: p.revision });
                })
              }
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  {n}
                  {n > 4 ? ` · ${t(($) => $['core-roster-experimental'])}` : ''}
                </option>
              ))}
            </NativeSelect>
          </label>
        </div>
      </CardHeader>
      <CardContent>
        {!rows.length && (
          <p className="roster-empty py-[15px] text-[13px] text-muted-foreground">{t(($) => $['core-roster-empty'])}</p>
        )}
        {rows.map((r: any) => {
          const item = view.items.find((i: any) => i.characterId === r.characterId && i.version === r.version);
          const queued = view.budget?.queued?.some((q: any) => q.owner === r.instanceId);
          return (
            <div
              key={r.instanceId}
              className="roster-row p-[16px_0] border-b border-border"
              data-instance-id={r.instanceId}
            >
              <div className="character-heading roster-identity flex items-center gap-[13px]">
                {item && <Portrait item={item} />}
                <strong>{item?.name || r.characterId}</strong>
                <Badge variant={!queued && r.phase === 'running' ? 'success' : 'secondary'}>
                  {queued ? t(($) => $['core-status-queued']) : translateKnown(t, statusSelectors, r.phase, r.phase)}
                </Badge>
                {view.selectedInstanceId === r.instanceId && <Badge>{t(($) => $['core-roster-current'])}</Badge>}
              </div>
              {(r.error || r.syncError) && <p role="status">{r.error || r.syncError}</p>}
              <div className="action-row roster-row-actions items-center m-[20px_0_10px] flex flex-wrap gap-[10px]">
                {['select', 'show', 'chat', 'hide'].map((a, i) => (
                  <Button
                    key={a}
                    variant="outline"
                    disabled={busy || r.phase !== 'running'}
                    onClick={() => act(() => command(a, { instanceId: r.instanceId }))}
                  >
                    {translateKnown(t, rosterSelectors, ['select', 'locate', 'chat', 'hide'][i], a)}
                  </Button>
                ))}
                <Button
                  variant="outline"
                  disabled={busy || !item}
                  onClick={() => navigate('role', { characterId: r.characterId, version: r.version })}
                >
                  {t(($) => $['core-common-settings'])}
                </Button>
                {r.syncError && (
                  <Button disabled={busy} onClick={() => act(() => command('resync', { instanceId: r.instanceId }))}>
                    {t(($) => $['core-roster-retry-sync'])}
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={busy && r.phase !== 'starting'}
                  onClick={() => act(() => command('stop', { instanceId: r.instanceId }), r.phase === 'starting')}
                >
                  {r.phase === 'starting'
                    ? t(($) => $['core-roster-cancel-start'])
                    : r.phase === 'running'
                      ? t(($) => $['core-roster-save-stop'])
                      : t(($) => $['core-roster-retry-stop'])}
                </Button>
              </div>
            </div>
          );
        })}
        {view.restoreErrors?.map((r: any) => (
          <p key={r.characterId} role="status">
            {r.characterId}：{r.error}
          </p>
        ))}
      </CardContent>
    </ThemeCard>
  );
}

function WorldInteractions({ view, busy, act, pageVisible, chatOpen, setChatOpen }: any) {
  const { t } = useTranslation();
  const [chosen, setChosen] = useState<string[]>([]);
  const rows = (view.instances || []).filter((r: any) => r.phase === 'running');
  const selected = chosen.filter((id) => rows.some((r: any) => r.instanceId === id));
  const name = (id: string) => {
    const row = rows.find((r: any) => r.instanceId === id);
    return view.items.find((r: any) => r.characterId === row?.characterId && r.version === row?.version)?.name || id;
  };
  const world = view.world;
  if (!world && !view.multiChat) return null;
  const blocked = busy || !view.canManage || !!view.multiChat?.active,
    worldDisabled = blocked || selected.length < 2 || !world;
  const actions = (
    <>
      <Button
        id="world-greet"
        variant="outline"
        disabled={worldDisabled}
        onClick={() => act(() => command('world-start', { instanceIds: selected, kind: 'greet' }))}
      >
        {t(($) => $['core-world-greet'])}
      </Button>
      <Button
        id="world-together"
        variant="outline"
        disabled={worldDisabled}
        onClick={() => act(() => command('world-start', { instanceIds: selected, kind: 'together' }))}
      >
        {t(($) => $['core-world-together'])}
      </Button>
    </>
  );
  return (
    <ThemeCard id="world-interactions">
      <CardHeader>
        <CardTitle>{t(($) => $['core-world-title'])}</CardTitle>
      </CardHeader>
      <CardContent>
        <fieldset className="action-row inline-chat-roles p-0 min-w-0 items-center m-[20px_0_10px] flex flex-wrap gap-[10px] flex-wrap border-0">
          <legend>
            {t(($) => $['core-world-participants'])}{' '}
            <span className="small muted text-[12px]">
              {t(($) => $['core-world-selected'], { count: selected.length })}
            </span>
          </legend>
          {rows.map((r: any) => (
            <label key={r.instanceId}>
              <Input
                type="checkbox"
                aria-label={t(($) => $['core-world-invite'], { name: name(r.instanceId) })}
                checked={selected.includes(r.instanceId)}
                disabled={blocked || (!selected.includes(r.instanceId) && selected.length >= 4)}
                onChange={(e) =>
                  setChosen(
                    e.target.checked ? [...selected, r.instanceId] : selected.filter((id) => id !== r.instanceId),
                  )
                }
              />
              {name(r.instanceId)}
            </label>
          ))}
          {!rows.length && <span className="small muted text-[12px]">{t(($) => $['core-world-empty'])}</span>}
        </fieldset>
        <InlineChat
          pageVisible={pageVisible}
          open={chatOpen}
          setOpen={setChatOpen}
          manageable={!busy && view.canManage && !!view.multiChat}
          status={view.multiChat}
          selected={selected}
          roleName={name}
          characterName={(id: string, fallback: string) =>
            view.items.find((item: any) => item.characterId === id)?.name || fallback
          }
          actions={actions}
        >
          {(view.pluginInteractions || []).length > 0 && (
            <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
              {view.pluginInteractions.map((item: any) => (
                <Button
                  key={item.hash + ':' + item.id}
                  variant="outline"
                  disabled={worldDisabled}
                  onClick={() =>
                    act(() => command('world-plugin-start', { hash: item.hash, id: item.id, instanceIds: selected }))
                  }
                >
                  {item.title} · {item.packageId}
                </Button>
              ))}
            </div>
          )}
          {world?.suspended && <p role="status">{t(($) => $['core-world-paused'])}</p>}
          {world?.sessions
            .filter((session: any) => session.id !== view.multiChat?.sessionId)
            .map((s: any) => (
              <div className="roster-row p-[16px_0] border-b border-border" key={s.id} data-world-session={s.id}>
                <strong>{s.instanceIds.map(name).join(' · ')}</strong>
                <p className="world-phase" aria-live="polite">
                  {s.label} · {s.turn}/{s.total}
                </p>
                {s.degraded.map((text: string) => (
                  <p className="small muted text-[12px]" key={text}>
                    {text}
                  </p>
                ))}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => act(() => command('world-cancel', { sessionId: s.id }))}
                >
                  {t(($) => $['core-world-end'])}
                </Button>
              </div>
            ))}
          {view.multiChat?.active && !chatOpen && (
            <p className="small muted text-[12px]" role="status">
              {t(($) => $['core-world-chatting'])}
            </p>
          )}
          {world?.contacts.length > 0 && (
            <p className="small muted text-[12px]" role="status">
              {t(($) => $['core-world-contacts'], {
                contacts: world.contacts.map((c: any) => name(c.a) + ' ↔ ' + name(c.b)).join('；'),
              })}
            </p>
          )}
        </InlineChat>
        {world && (
          <Collapsible
            className="inline-chat-details mt-[5px] border-t border-border"
            label={t(($) => $['core-world-recent'])}
          >
            <div className="inline-chat-disclosure grid gap-[8px] p-[0_0_8px] min-w-0">
              {!world.history.length && (
                <p className="small muted text-[12px]">{t(($) => $['core-world-no-recent'])}</p>
              )}
              {world.history.slice(0, 3).map((s: any) => (
                <p className="small muted text-[12px]" key={s.id}>
                  {(s.names || s.instanceIds.map(name)).join(' · ')}：{s.reason}
                  {s.degraded.length ? '（' + s.degraded.join('；') + '）' : ''}
                </p>
              ))}
              <p className="small muted text-[12px]">{t(($) => $['core-world-canon-note'])}</p>
            </div>
          </Collapsible>
        )}
      </CardContent>
    </ThemeCard>
  );
}

function Workspace({ children, viewportRef }: { children: React.ReactNode; viewportRef: React.Ref<HTMLDivElement> }) {
  const { t } = useTranslation();
  return (
    <ScrollArea
      className="workspace-scroll [grid-area:2/2/3/-1]"
      viewport={{ ref: viewportRef, role: 'region', 'aria-label': t(($) => $['core-platform-current-page']) }}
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
      diagnostics: i18n.language.startsWith('zh')
        ? /^zh-(HK|TW)/i.test(i18n.language)
          ? '日誌與診斷'
          : '日志与诊断'
        : 'Logs & Diagnostics',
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
  const { importStatus, withImportLoading } = useImportLoading();
  const [view, setView] = useState<any>(null),
    [page, setPage] = useState('home'),
    [busy, setBusy] = useState(false),
    [versions, setVersions] = useState<any>({}),
    [query, setQuery] = useState(''),
    [group, setGroup] = useState(''),
    [preview, setPreview] = useState<any>(null),
    [previewOpen, setPreviewOpen] = useState(false),
    [resource, setResource] = useState<any>(null),
    [dragging, setDragging] = useState(false),
    [archiveTarget, setArchiveTarget] = useState<any>(null),
    [roleTarget, setRoleTarget] = useState<any>(null),
    [diagnosticTrace, setDiagnosticTrace] = useState(''),
    [diagnosticIncident, setDiagnosticIncident] = useState(''),
    [plugins, setPlugins] = useState<any>(null),
    [collectionName, setCollectionName] = useState(''),
    [revision, setRevision] = useState(0),
    [brokenTheme, setBrokenTheme] = useState('');
  const current = useRef<any>(null),
    operation = useRef(0),
    refreshSerial = useRef(0),
    callbacks = useRef<any>({});
  const pageViewport = useRef<HTMLDivElement>(null);
  const workspaceHeader = useRef<HTMLElement>(null);
  const graphNavigationPending = useRef(false);
  const navigationSequence = useRef(0);
  current.current = view;
  const runtime = view?.runtime || { phase: 'idle' },
    runningRole = view?.items.find((r: any) => r.characterId === runtime.characterId && r.version === runtime.version);
  const roleTheme = useRoleTheme(roleTarget, revision),
    runtimeTheme = useRoleTheme(runningRole, revision);

  useLayoutEffect(() => {
    if (pageViewport.current) pageViewport.current.scrollTop = 0;
  }, [page]);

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
  async function act(fn: any, interrupt = false) {
    if (operation.current && !interrupt) return;
    operation.current++;
    setBusy(true);
    try {
      await fn();
    } catch (e: any) {
      notify(e.message, true);
    } finally {
      operation.current--;
      setBusy(operation.current > 0);
      try {
        await refresh();
      } catch (e: any) {
        notify(e.message, true);
      }
    }
  }
  function selection(rows: any) {
    const v = versions[rows[0].characterId],
      v0 = current.current;
    return rows.some((r: any) => r.version === v)
      ? v
      : rows.some((r: any) => r.characterId === v0.activeId && r.version === v0.activeVersion)
        ? v0.activeVersion
        : (rows.find((r: any) => r.current) || rows[0]).version;
  }
  async function navigate(name: string, target?: any, breadcrumbIndex?: number) {
    if (opening || graphNavigationPending.current) return false;
    const sequence = ++navigationSequence.current;
    const started = performance.now();
    const showPlaceholder = ['settings', 'role', 'graph'].includes(name);
    if (showPlaceholder) setOpening(name);
    try {
      const result = await openPage(name, target, breadcrumbIndex);
      if (result && sequence === navigationSequence.current && name !== 'assets') setNavigationMetric({ page: name, started });
      return result;
    } finally {
      if (showPlaceholder) setOpening('');
    }
  }
  async function openPage(name: string, target?: any, breadcrumbIndex?: number) {
    const v = current.current;
    if (!v && name === 'diagnostics') {
      setDiagnosticTrace(target?.traceId || '');
      setDiagnosticIncident(target?.incidentId || '');
      setBreadcrumbs([{ page: 'home' }, { page: name }]);
      setPage(name);
      return true;
    }
    if (!v || graphNavigationPending.current) return false;
    if (name === 'assets') {
      const id = target?.characterId || v.launchHistory?.[0]?.characterId || v.activeId,
        rows = v.items.filter((r: any) => r.characterId === id);
      if (rows.length) return navigate('role', { characterId: id, version: selection(rows), section: 'assets' });
      notify(t(($) => $['platform-extra-choose-asset-role']));
      name = 'library';
    }
    if (!pageNames[name]) throw Error(t(($) => $['platform-extra-invalid-entry']));
    if ((name === 'archive' || name === 'role') && (!target?.characterId || !target?.version)) {
      throw Error(t(($) => $['platform-extra-choose-role']));
    }
    const previousRoleSection = page === 'role' ? window.PlatformSettings.roleSection() : undefined;
    if (
      name === 'runtime' &&
      target?.section !== 'chat' &&
      !v.ui.items.some((i: any) => i.kind === 'navigation' && i.page === 'runtime') &&
      !v.runtime.leaseHeld
    ) {
      notify(
        t(($) => $['platform-extra-enable-desktop']),
        true,
      );
      return false;
    }
    if (page === 'graph' || name === 'graph') {
      if (page === 'graph' && name === 'graph' && !target?.characterId) return true;
      graphNavigationPending.current = true;
      try {
        if (window.RelationGraph && !(await window.RelationGraph.leave())) return false;
        if (name === 'graph') {
          if (!(await window.PlatformSettings.leave())) return false;
          const route = await window.platform.graph('open', {
            uiRevision: v.ui?.revision,
            characterId: target?.characterId,
            version: target?.version,
          });
          if (route.error) throw Error(route.error);
          window.PlatformSettings.clear();
          setGraphRoute(route);
        }
      } finally {
        graphNavigationPending.current = false;
      }
    }
    if (name === 'settings') {
      if (!(await window.PlatformSettings.openPlatform(target?.section))) return false;
    } else if (name === 'role') {
      if (!target || !(await window.PlatformSettings.openRole(target.characterId, target.version, target.section)))
        return false;
      setRoleTarget({ ...target });
    } else if (name !== 'graph') {
      if (!(await window.PlatformSettings.leave())) return false;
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
    setPage(name);
    if (name === 'devtools') setDevToolsOpened(true);
    if (name === 'runtime' && target?.section === 'chat') setChatOpen(true);
    if (name === 'plugins') {
      setPluginError('');
      try {
        setPlugins(await settings('plugins'));
      } catch (error) {
        setPluginError(error instanceof Error ? error.message : String(error));
        throw error;
      }
    }
    return true;
  }
  async function launch(characterId: string, version?: string) {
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
    await act(async () => {
      if (page === 'graph' && !(await navigate('runtime'))) return;
      if (!(await window.PlatformSettings.leave())) return;
      window.PlatformSettings.clear();
      setPage('runtime');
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
    });
  }
  async function identify(path?: string) {
    if (!(await navigate('home'))) return;
    await act(async () => {
      try {
        if (!path) {
          const selected = await command('select-import-folder');
          if (selected.cancelled) {
            setResource({ textKey: 'folderCancelled' });
            return;
          }
          path = selected.path;
        }
        setResource({ loading: true });
        const r = await withImportLoading(
          t(($) => $['platform-extra-checking']),
          () => command('identify', { path }),
        );
        if (r.kind === 'package') {
          setResource({
            textKey: 'identified',
            info: r.info,
          });
          setPreview(r);
          setPreviewOpen(true);
        } else
          setResource({
            ...r,
            scope: current.current.items.length ? 'role' : 'group',
            owner: current.current.items[0]?.characterId || '',
            group: current.current.groups[0]?.id || '',
            pending: null,
          });
      } catch (e: any) {
        setResource({ text: e.message, error: true });
        throw e;
      }
    });
  }

  useEffect(() =>
    window.platform.onNativeFileDrop?.(({ paths, x, y }) => {
      if (!document.elementFromPoint(x, y)?.closest('#resource-zone')) return;
      setDragging(false);
      if (busy || !canImport) return;
      if (paths.length !== 1) {
        notify(
          t(($) => $['platform-extra-one-folder']),
          true,
        );
        return;
      }
      void identify(paths[0]);
    }),
  );
  const resourceChange = (patch: any) => setResource((r: any) => ({ ...r, ...patch, pending: null }));
  async function cancelPreview() {
    if (operation.current) return;
    setPreviewOpen(false);
    await act(() => command('cancel'));
  }
  callbacks.current = { navigate, launch, identify, notify, refresh };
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
      const item = rows[0],
        version = history?.version || selection(rows),
        available = rows.some((r: any) => r.version === version),
        active = view.instances?.find(
          (r: any) => r.leaseHeld && r.characterId === item.characterId && r.version === version,
        );
      return (
        <ThemeCard
          key={item.characterId}
          className="character-card shadow-none gap-[18px]"
          data-character-id={item.characterId}
        >
          <CardHeader>
            <div className="character-heading flex items-center gap-[13px]">
              <Portrait item={item} />
              <div>
                <CardTitle>{item.name}</CardTitle>
                <CardDescription className="character-id text-[10px] [overflow-wrap:anywhere]">
                  {item.characterId}
                </CardDescription>
                {localizedRoleDescription(item, i18n.language) && (
                  <CardDescription>{localizedRoleDescription(item, i18n.language)}</CardDescription>
                )}
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="card-meta flex items-center justify-between gap-[7px] text-[11px] text-muted-foreground mb-[14px]">
              <span className={active ? 'running-indicator text-[color:var(--success)]' : ''}>
                {active ? t(($) => $['core-status-running']) : t(($) => $['core-common-installed'])}
              </span>
              <NativeSelect
                aria-label={t(($) => $['core-platform-resource-version'], { name: item.name })}
                value={version}
                disabled={busy || !!active || !!history}
                onChange={(e) => setVersions({ ...versions, [item.characterId]: e.target.value })}
              >
                {!available && (
                  <option value={version}>
                    {version} · {t(($) => $['core-platform-unavailable'])}
                  </option>
                )}
                {rows.map((r: any) => (
                  <option key={r.version} value={r.version}>
                    {r.packageVersion}
                    {r.builtin ? ` · ${t(($) => $['core-platform-bundled'])}` : ''}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="character-actions grid gap-[8px]">
              <ActionButton
                className={'button ' + (active ? 'secondary' : 'primary')}
                disabled={busy || !available || (!active && (!view.canStart || view.canLaunch === false))}
                onClick={() => launch(item.characterId, version)}
              >
                {active ? t(($) => $['core-platform-show-role']) : t(($) => $['core-common-launch'])}
              </ActionButton>
              <ActionButton
                className="button secondary"
                variant="outline"
                onClick={() =>
                  navigate('role', {
                    characterId: item.characterId,
                    version: available ? version : selection(rows),
                    section: 'assets',
                  }).catch((e) => notify(e.message, true))
                }
              >
                {t(($) => $['core-platform-personal-assets'])}
              </ActionButton>
              {rows.find((r: any) => r.version === version)?.features?.archive && (
                <Button
                  variant="outline"
                  disabled={busy || !available}
                  data-open-archive={item.characterId}
                  onClick={() =>
                    navigate('archive', { characterId: item.characterId, version }).catch((e: any) =>
                      notify(e.message, true),
                    )
                  }
                >
                  {t(($) => $['core-nav-archive'])}
                </Button>
              )}
            </div>
            {history && (
              <small className="history-time block text-muted-foreground mt-[16px] text-[10px]">
                {t(($) => $['core-platform-last-launched'])} ·{' '}
                {new Date(history.startedAt).toLocaleString(i18n.language, {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </small>
            )}
          </CardContent>
        </ThemeCard>
      );
    });
  }
  const groups = view ? [...Map.groupBy(view.items, (r: any) => r.characterId).values()] : [],
    history = view?.launchHistory || [],
    recent =
      (runtime.phase === 'running' ? runningRole : null) ||
      view?.items.find((r: any) => r.characterId === history[0]?.characterId && r.version === history[0]?.version),
    recentRunning = !!view?.instances.some(
      (r: any) => r.phase === 'running' && r.characterId === recent?.characterId && r.version === recent?.version,
    ),
    canImport = !!view?.canManage && view.libraryAvailable !== false,
    firstRole = !groups.length && !history.length,
    canOpenRuntime =
      runtime.leaseHeld || view?.ui?.items.some((i: any) => i.kind === 'navigation' && i.page === 'runtime');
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
  const installedPluginCount = plugins?.items.length ?? 0;
  const enabledPluginCount = plugins?.items.filter((plugin: any) => plugin.enabled).length ?? 0;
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
    ...(runtime.leaseHeld && !view?.ui?.items.some((i: any) => i.kind === 'navigation' && i.page === 'runtime')
      ? [{ page: 'runtime', label: t(($) => $['core-nav-runtime']) }]
      : []),
  ];
  const manageNav = [
    { page: 'packages', label: t(($) => $['core-nav-packages']) },
    { page: 'diagnostics', label: pageNames.diagnostics },
    { page: 'plugins', label: t(($) => $['core-nav-plugins']) },
    { page: 'settings', label: t(($) => $['core-nav-settings']) },
  ];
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
      page={page}
      revision={view?.ui?.revision}
      libraryCount={view ? groups.length : undefined}
      version={view?.version}
      onNavigate={navigate}
      onError={notify}
    >
      <Workspace viewportRef={pageViewport}>
        <header
          className="topbar sticky top-0 z-[2] mb-(--panel-gap) flex flex-wrap items-center justify-between gap-x-(--panel-gap) gap-y-(--control-gap) pt-4 pb-3 border-b border-border bg-background"
          ref={workspaceHeader}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-(--control-gap) gap-y-1">
            <h1 id="page-title" key={page}>
              {pageNames[opening || page]}
            </h1>
            <Breadcrumbs
              entries={breadcrumbLabels}
              onNavigate={(index) => {
                const entry = breadcrumbs[index];
                navigate(entry.page, entry.target, index).catch((error) => notify(error.message, true));
              }}
            />
          </div>
          <div className="topbar-actions flex flex-wrap items-center gap-1.5">
            <Button
              size="sm"
              variant="ghost"
              id="multi-chat"
              disabled={busy || !view?.canManage}
              onClick={() => act(() => command('multi-chat'))}
            >
              <MessageCircle />
              {t(($) => $['core-platform-multi-chat'])}
            </Button>
            <Button size="sm" id="import" disabled={busy || !canImport} onClick={() => identify()}>
              <Plus />
              {t(($) => $['core-platform-import-resources'])}
            </Button>
          </div>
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
        {page === 'diagnostics' && (
          <React.Suspense fallback={<PageSkeleton layout="logs" label={pageNames.diagnostics} />}>
            <Diagnostics
              key={diagnosticIncident || diagnosticTrace || 'all'}
              initialTrace={diagnosticTrace}
              initialIncident={diagnosticIncident}
            />
          </React.Suspense>
        )}
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1180px] grid content-start gap-(--panel-gap)"
          id="page-home"
          hidden={page !== 'home' || !view}
        >
          {view && page === 'home' && (
            <>
              <ThemeCard className="continue-card grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-[clamp(14px,2.5vw,26px)] p-[clamp(20px,3vw,32px)] bg-[linear-gradient(105deg,var(--selection),var(--card)_78%)] shadow-none">
                <div id="continue-avatar" aria-hidden="true">
                  {recent ? (
                    <Portrait item={recent} />
                  ) : (
                    <span className="continue-symbol">
                      <Library />
                    </span>
                  )}
                </div>
                <div className="continue-copy min-w-0 [overflow-wrap:anywhere]">
                  {recent && !recentRunning && (
                    <span className="continue-label text-[12px] font-semibold text-primary">
                      {t(($) => $['core-home-last-companion'])}
                    </span>
                  )}
                  <h2 id="continue-name">
                    {recent?.name ||
                      (history.length
                        ? t(($) => $['core-home-last-unavailable'])
                        : groups.length
                          ? t(($) => $['core-home-start'])
                          : t(($) => $['core-home-add-first']))}
                  </h2>
                  <p id="continue-note">
                    {recentRunning
                      ? t(($) => $['core-home-locate'])
                      : firstRole
                        ? t(($) => $['core-home-import-first'])
                        : t(($) => $['core-home-choose-role'])}
                  </p>
                </div>
                <Button
                  id="browse"
                  disabled={busy || (!!recent && !recentRunning && (!view.canStart || view.canLaunch === false))}
                  onClick={() => {
                    if (recent) return launch(recent.characterId, recent.version);
                    if (firstRole && canImport) return navigate('packages');
                    return navigate('library');
                  }}
                >
                  {recentRunning
                    ? t(($) => $['core-platform-show-role'])
                    : recent
                      ? t(($) => $['core-home-continue'])
                      : firstRole && canImport
                        ? t(($) => $['core-platform-import-role'])
                        : t(($) => $['core-home-browse'])}
                  <ArrowRight size={16} />
                </Button>
              </ThemeCard>
              <div className="home-overview grid items-start gap-(--panel-gap) min-[851px]:grid-cols-[minmax(0,1fr)_minmax(210px,30%)]">
                <Roster view={view} busy={busy} act={act} navigate={navigate} />
                <section
                  className="stats min-w-0 overflow-hidden rounded-[12px] border border-border bg-card"
                  aria-labelledby="home-overview-title"
                >
                  <h2 id="home-overview-title">{t(($) => $['core-home-overview'])}</h2>
                  {[
                    [
                      Library,
                      t(($) => $['core-home-installed']),
                      groups.length,
                      'overview-characters',
                      'stat-characters',
                      () => navigate('library'),
                      false,
                    ],
                    [
                      Activity,
                      t(($) => $['core-home-running']),
                      view.instances.filter((r: any) => r.phase === 'running').length,
                      'overview-running',
                      'stat-running',
                      () => navigate('runtime'),
                      !canOpenRuntime,
                    ],
                    [
                      Package,
                      t(($) => $['core-home-extensions']),
                      view.extensions.filter((e: any) => e.current).length,
                      'overview-assets',
                      'stat-extensions',
                      () => navigate('assets'),
                      !groups.length,
                    ],
                  ].map(([Icon, title, count, id, statId, click, disabled]: any) => (
                    <Button
                      variant="ghost"
                      key={id}
                      type="button"
                      className="stat grid items-center gap-[10px] w-full px-[14px] py-[9px] border-t border-border grid-cols-[minmax(0,_1fr)_auto_auto] text-start"
                      id={id}
                      disabled={disabled}
                      onClick={() => click().catch((e: any) => notify(e.message, true))}
                    >
                      <span className="stat-label flex items-center gap-[8px] text-[12px]">
                        <Icon size={16} aria-hidden="true" />
                        {title}
                      </span>
                      <strong id={statId}>{count}</strong>
                      <ArrowRight size={14} aria-hidden="true" className="stat-arrow text-muted-foreground" />
                    </Button>
                  ))}
                </section>
              </div>
              <section
                className={
                  'resource-zone rounded-[12px] border border-dashed bg-(--surface-subtle) ' +
                  (dragging ? 'dragging' : '')
                }
                id="resource-zone"
                aria-labelledby="resource-title"
                onDragOver={(e) => {
                  if (e.dataTransfer.types.includes('Files')) {
                    e.preventDefault();
                    if (!busy && canImport) setDragging(true);
                  }
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (window.platform.onNativeFileDrop) return;
                  if (busy || !canImport) return;
                  if (e.dataTransfer.files.length !== 1) {
                    notify(
                      t(($) => $['platform-extra-one-folder']),
                      true,
                    );
                    return;
                  }
                  const path = window.platform.droppedPath(e.dataTransfer.files[0]);
                  if (path) identify(path);
                }}
              >
                <div className="resource-intro flex flex-wrap items-center gap-(--control-gap) p-(--panel-padding)">
                  <span className="resource-symbol grid size-9 shrink-0 place-items-center rounded-[8px] bg-secondary text-secondary-foreground">
                    <Upload size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <h2 id="resource-title">{t(($) => $['core-home-resource-title'])}</h2>
                    <p>
                      {canImport ? t(($) => $['core-home-resource-hint']) : t(($) => $['core-home-resource-disabled'])}
                    </p>
                  </div>
                  <Button
                    variant="outline"
                    id="identify-resource"
                    disabled={busy || !canImport}
                    onClick={() => identify()}
                  >
                    <FolderOpen />
                    {t(($) => $['core-home-choose-folder'])}
                  </Button>
                </div>
                {resource && (
                  <div
                    id="resource-result"
                    className={
                      'resource-result p-[20px] text-[12px] border-t border-dashed border-border ' +
                      (resource.error ? 'error' : '')
                    }
                    role="status"
                  >
                    {resource.loading
                      ? <Skeleton label={t(($) => $['platform-extra-identifying'])} />
                      : resource.textKey
                        ? translateKnown(
                            t,
                            platformExtraSelectors,
                            resource.textKey,
                            resource.textKey,
                            resource.info
                              ? {
                                  type: t(
                                    resource.info.packageType === 'extension'
                                      ? ($) => $['platform-extra-extension']
                                      : ($) => $['platform-extra-character'],
                                  ),
                                  name: localizedRoleName(resource.info, i18n.language),
                                }
                              : undefined,
                          )
                        : resource.text || (
                            <>
                              <h3>{t(($) => $['platform-extra-identified-media'])}</h3>
                              <p>
                                {t(($) => $['platform-extra-media-summary'], {
                                  count: resource.files,
                                  size: (resource.bytes / 1024 / 1024).toFixed(1),
                                })}
                              </p>
                              <div className="form-grid grid gap-[16px] m-[18px_0] grid-cols-[repeat(2,minmax(0,1fr))]">
                                <label>
                                  {t(($) => $['platform-extra-media-name'])}
                                  <Input
                                    name="identify-name"
                                    value={resource.name}
                                    maxLength={80}
                                    onChange={(e) => resourceChange({ name: e.target.value })}
                                  />
                                </label>
                                <label>
                                  {t(($) => $['platform-extra-media-scope'])}
                                  <NativeSelect
                                    name="identify-scope"
                                    value={resource.scope}
                                    onChange={(e) => resourceChange({ scope: e.target.value })}
                                  >
                                    <option value="role">{t(($) => $['platform-extra-role-only'])}</option>
                                    <option value="group">{t(($) => $['platform-extra-shared'])}</option>
                                  </NativeSelect>
                                </label>
                                <label>
                                  {t(($) => $['platform-extra-bind-role'])}
                                  <NativeSelect
                                    name="identify-role"
                                    value={resource.owner}
                                    disabled={resource.scope !== 'role'}
                                    onChange={(e) => resourceChange({ owner: e.target.value })}
                                  >
                                    {groups.map((r: any) => (
                                      <option key={r[0].characterId} value={r[0].characterId}>
                                        {r[0].name}
                                      </option>
                                    ))}
                                  </NativeSelect>
                                </label>
                                <label>
                                  {t(($) => $['platform-extra-collection'])}
                                  <NativeSelect
                                    name="identify-group"
                                    value={resource.group}
                                    disabled={resource.scope !== 'group'}
                                    onChange={(e) => resourceChange({ group: e.target.value })}
                                  >
                                    {view.groups.map((g: any) => (
                                      <option key={g.id} value={g.id}>
                                        {g.name}
                                      </option>
                                    ))}
                                  </NativeSelect>
                                </label>
                              </div>
                              <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                                <Button
                                  variant="outline"
                                  disabled={busy}
                                  onClick={() =>
                                    act(async () => {
                                      const rows = view.items.filter((r: any) => r.characterId === resource.owner),
                                        r = await command('identify-bind', {
                                          token: resource.token,
                                          name: resource.name,
                                          scope: resource.scope,
                                          characterId: resource.owner,
                                          version: rows.length ? selection(rows) : undefined,
                                          groupId: resource.group,
                                        });
                                      setResource((old: any) => ({ ...old, pending: r }));
                                    })
                                  }
                                >
                                  {t(($) => $['platform-extra-preview-binding'])}
                                </Button>
                                <Button
                                  disabled={busy || !resource.pending}
                                  onClick={() =>
                                    act(async () => {
                                      await settings('asset-install', { token: resource.pending.token });
                                      setResource({ textKey: 'mediaInstalled' });
                                      notify(t(($) => $['platform-extra-media-saved']));
                                    })
                                  }
                                >
                                  {t(($) => $['platform-extra-install-media'])}
                                </Button>
                              </div>
                              {resource.pending && (
                                <p>
                                  {t(($) => $['platform-extra-pending-media'], {
                                    name: resource.pending.name,
                                    count: resource.pending.files,
                                    scope:
                                      resource.scope === 'role'
                                        ? t(($) => $['platform-extra-role-only'])
                                        : t(($) => $['platform-extra-shared']),
                                  })}
                                </p>
                              )}
                            </>
                          )}
                  </div>
                )}
              </section>
              {!!history.length && (
                <section
                  className="platform-surface home-history min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground p-(--panel-padding)"
                  aria-labelledby="home-history-title"
                >
                  <div className="section-heading mt-[30px] mb-[18px] flex items-center justify-between gap-[20px]">
                    <h2 id="home-history-title">{t(($) => $['core-home-recent'])}</h2>
                    <Button variant="ghost" id="all-characters" onClick={() => navigate('library')}>
                      {t(($) => $['core-home-all-characters'])}
                      <ArrowRight size={14} />
                    </Button>
                  </div>
                  <div
                    id="home-characters"
                    className="character-grid grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-(--panel-gap)"
                  >
                    {history.slice(0, 6).map((h: any) => {
                      const rows = view.items.filter((r: any) => r.characterId === h.characterId);
                      return rows.length ? (
                        cards([rows], h)
                      ) : (
                        <ThemeCard
                          key={h.characterId}
                          className="empty-state text-center col-span-full rounded-[9px] border border-border bg-card p-[35px] text-muted-foreground flex flex-col items-center gap-[9px]"
                        >
                          {t(($) => $['platform-extra-history-unavailable'], { id: h.characterId })}
                          <Button variant="outline" onClick={() => navigate('library')}>
                            {t(($) => $['platform-extra-choose-version'])}
                          </Button>
                        </ThemeCard>
                      );
                    })}
                  </div>
                </section>
              )}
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
              <div className="platform-surface page-toolbar library-toolbar min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground flex flex-wrap items-center justify-between gap-(--control-gap) px-(--panel-padding) py-2.5 mb-(--panel-gap)">
                <span className="page-toolbar-summary flex-auto text-[13px] text-muted-foreground tabular-nums">
                  {t(($) => $['core-platform-installed-count'], { count: groups.length })}
                </span>
                <div className="library-search">
                  <Select
                    value={group ? 'group:' + group : 'all'}
                    onValueChange={(value) => setGroup(value === 'all' ? '' : value.slice(6))}
                  >
                    <SelectTrigger id="group-filter" aria-label={t(($) => $['core-library-group'])} size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectGroup>
                        <SelectItem value="all">{t(($) => $['core-library-all-groups'])}</SelectItem>
                        {view.groups.map((g: any) => (
                          <SelectItem key={g.id} value={'group:' + g.id}>
                            {g.name}（{groups.filter(([role]: any) => role.groupId === g.id).length}）
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </SelectContent>
                  </Select>
                  <div className="platform-search relative min-w-0 flex-[1_1_205px]">
                    <Search aria-hidden="true" />
                    <Input
                      id="search"
                      type="search"
                      placeholder={t(($) => $['core-library-search'])}
                      aria-label={t(($) => $['core-library-search-label'])}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                  </div>
                </div>
              </div>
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
                      <Button size="sm" disabled={busy || !canImport} onClick={() => navigate('packages')}>
                        {t(($) => $['core-platform-import-role'])}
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
              <ThemeCard className="platform-surface runtime-summary gap-x-(--panel-gap) gap-y-(--control-gap) p-(--panel-padding) min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground">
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
                <div className="action-row platform-record-actions flex min-w-0 flex-wrap justify-end gap-(--control-gap) items-center m-[20px_0_10px] flex flex-wrap gap-[10px]">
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
                </div>
              </ThemeCard>
            )}
          </ThemeScope>
          {view && <Roster view={view} busy={busy} act={act} navigate={navigate} />}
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
          hidden={page !== 'settings'}
        >
          <GlobalSettingsSurface />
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
              renderAssets={(owner) => <RoleAssets owner={owner} notify={notify} identify={identify} />}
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
        <section
          className="page platform-enter @container mx-auto min-w-0 max-w-[1180px]"
          id="page-plugins"
          hidden={page !== 'plugins'}
        >
          <div className="platform-surface page-toolbar min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground flex flex-wrap items-center justify-between gap-(--control-gap) px-(--panel-padding) py-2.5">
            <span className="page-toolbar-summary flex-auto text-[13px] text-muted-foreground tabular-nums">
              {plugins
                ? t(($) => $['core-plugin-ui-count'], { enabled: enabledPluginCount, total: installedPluginCount })
                : pluginError || <Skeleton label={t(($) => $['core-plugin-ui-loading'])} />}
            </span>
            <RecordViewToggle value={pluginView} onChange={setPluginView} controls="plugin-items" />
          </div>
          <div id="plugin-items" className="record-collection plugin-list" data-view={pluginView}>
            {page === 'plugins' && !plugins && !pluginError && (
              <PageSkeleton layout={pluginView === 'list' ? 'records' : 'cards'} label={pageNames.plugins} />
            )}
            {plugins?.items.map((p: any) => (
              <article
                key={p.id}
                className="platform-record plugin-row grid grid-cols-[minmax(0,1fr)_minmax(0,min(40%,340px))] items-center gap-x-(--panel-gap) gap-y-(--control-gap) p-(--panel-padding)"
                data-plugin-id={p.id}
              >
                <div className="platform-record-copy min-w-0">
                  <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-(--control-gap)">
                    <h2>{p.name}</h2>
                    <Badge variant={p.error ? 'destructive' : p.enabled ? 'success' : 'outline'}>
                      {p.status === 'stop-failed'
                        ? t(($) => $['core-plugin-ui-stop-failed'])
                        : p.status === 'failed'
                          ? t(($) => $['core-plugin-ui-start-failed'])
                          : p.enabled
                            ? t(($) => $['core-common-enabled'])
                            : t(($) => $['core-common-disabled'])}
                    </Badge>
                  </div>
                  <p>{p.description}</p>
                  <p className="plugin-version">
                    {t(($) => $['core-plugin-ui-version'], { version: p.version, api: p.apiVersion })}
                  </p>
                  {p.dependencies?.length > 0 && (
                    <p className="small muted text-[12px]">
                      {t(($) => $['core-plugin-ui-dependencies'], {
                        names: p.dependencies.map((d: any) => d.name).join('、'),
                      })}
                    </p>
                  )}
                  {p.inUse && <p className="small muted text-[12px]">{t(($) => $['core-plugin-ui-in-use'])}</p>}
                  {p.error && (
                    <p className="error" role="status">
                      {p.error}
                    </p>
                  )}
                </div>
                <div className="platform-record-actions flex min-w-0 flex-wrap justify-end gap-(--control-gap)">
                  <Button
                    size="sm"
                    variant={p.enabled ? 'outline' : 'default'}
                    disabled={busy}
                    onClick={() =>
                      act(async () => {
                        const r = await settings('plugin-toggle', {
                          id: p.id,
                          enabled: p.status === 'stop-failed' ? false : !p.enabled,
                          revision: plugins.revision,
                        });
                        setPlugins(await settings('plugins'));
                        notify(
                          r.restarting
                            ? t(($) => $['core-plugin-ui-restarted'])
                            : t(p.enabled ? ($) => $['core-plugin-ui-disabled'] : ($) => $['core-plugin-ui-enabled'], {
                                name: p.name,
                              }),
                        );
                      })
                    }
                  >
                    {p.status === 'stop-failed'
                      ? t(($) => $['core-plugin-ui-retry-disable'])
                      : p.enabled
                        ? t(($) => $['core-plugin-ui-disable'])
                        : t(($) => $['core-plugin-ui-enable'])}
                  </Button>
                  {p.enabled && p.status === 'failed' && (
                    <Button
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        act(async () => {
                          await settings('plugin-toggle', { id: p.id, enabled: true, revision: plugins.revision });
                          setPlugins(await settings('plugins'));
                        })
                      }
                    >
                      {t(($) => $['core-plugin-ui-retry-enable'])}
                    </Button>
                  )}
                </div>
              </article>
            ))}
            {plugins && !plugins.items.length && (
              <p className="plugin-empty p-(--panel-padding) text-muted-foreground">
                {t(($) => $['core-plugin-ui-empty'])}
              </p>
            )}
          </div>
        </section>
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
      <Dialog
        open={previewOpen || !!importStatus}
        onOpenChange={(open) => {
          if (!open) cancelPreview();
        }}
      >
        <ImportDialogContent
          id="preview-dialog"
          loading={importStatus}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <DialogHeader>
            <Badge variant="secondary">{t(($) => $['core-import-dialog-preview'])}</Badge>
            <DialogTitle id="preview-title">
              {preview?.info
                ? localizedRoleName(preview.info, i18n.language)
                : t(($) => $['core-import-dialog-inspect'])}
            </DialogTitle>
            <DialogDescription id="preview-details">
              {preview &&
                (preview.info.packageType === 'extension'
                  ? t(($) => $['core-import-dialog-extension'], { id: preview.info.targetCharacterId })
                  : t(($) => $['core-import-dialog-character'])) +
                  ' · ' +
                  preview?.info.packageVersion}
              <br />
              {t(($) => $['core-import-dialog-files'], { count: preview?.files || 0 })} ·{' '}
              {((preview?.bytes || 0) / 1024 / 1024).toFixed(1)} MB
            </DialogDescription>
          </DialogHeader>
          <div className="dialog-note leading-[1.8] p-[14px] text-[12px] bg-(--surface-subtle) rounded-[6px] text-muted-foreground">
            {t(($) => $['core-import-dialog-note'])}
          </div>
          <DialogFooter>
            <Button id="cancel-import" variant="outline" disabled={busy} onClick={cancelPreview}>
              {t(($) => $['core-common-cancel'])}
            </Button>
            <Button
              id="install"
              disabled={busy}
              onClick={() =>
                act(async () => {
                  if (!preview) return;
                  await withImportLoading(
                    t(($) => $['core-import-dialog-installing']),
                    async () => {
                      await command('install', { token: preview.token });
                      setPreviewOpen(false);
                      setRevision((r) => r + 1);
                      await refresh();
                      await navigate('library');
                      notify(t(($) => $['core-import-dialog-installed']));
                    },
                  );
                })
              }
            >
              {t(($) => $['core-import-dialog-install'])}
            </Button>
          </DialogFooter>
        </ImportDialogContent>
      </Dialog>
    </PlatformWindow>
  );
}

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Box,
  Compass,
  Eye,
  GitCompareArrows,
  Info,
  Layers,
  LayoutGrid,
  Minus,
  MoreHorizontal,
  PanelLeft,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Tag,
  Users,
  X,
} from 'lucide-react';
import { graphText, useGraphText } from '../shared/graph-text';
import { Badge } from '../shared/ui/badge';
import { Action, Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { SearchInput } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { SegmentedControl } from '../shared/ui/segmented-control';
import { Separator } from '../shared/ui/separator';
import { PageSkeleton } from '../shared/ui/skeleton';
import { NativeSwitch } from '../shared/ui/switch';
import { cn } from '../shared/ui/utils';
import { GraphInspectorPanel } from './graph-details';
import { GraphDirectory, GraphHighlight, GraphTooltip } from './graph-directory';
import { GraphModals } from './graph-editors';
import { GRAPH_CATEGORIES, graphStore, type GraphCategoryKey } from './graph-state';
import { createGraphController, type GraphController } from './scripts/relationship-graph';

export type GraphRoute = { session: string; target?: { groupId: string; nodeId: string } };

let vendorLoad: Promise<Window['RelationshipGraphVendor']> | undefined;
function loadVendor() {
  if (window.RelationshipGraphVendor) return Promise.resolve(window.RelationshipGraphVendor);
  const platformScript = document.querySelector<HTMLScriptElement>('script[src$="/platform-ui.js"]')!;
  vendorLoad ??= new Promise<Window['RelationshipGraphVendor']>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = new URL('../relationship-graph/relationship-graph.js', platformScript.src).href;
    script.onload = () => resolve(window.RelationshipGraphVendor);
    script.onerror = () => {
      script.remove();
      vendorLoad = undefined;
      reject(new Error(graphText(($) => $['graph-relationship-graph-component-failed-to-load'])));
    };
    document.head.append(script);
  });
  return vendorLoad;
}

declare global {
  interface Window {
    RelationGraph?: GraphController;
  }
}

export default function RelationshipGraph({ route }: { route: GraphRoute }) {
  const text = useGraphText();
  const rootRef = useRef<HTMLElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const controllerRef = useRef<GraphController | null>(null);
  const infoPopoverRef = useRef<HTMLDivElement>(null);
  const moreMenuRef = useRef<HTMLDivElement>(null);

  const workbench = graphStore.workbench.useSnapshot();
  const directory = graphStore.directory.useSnapshot();

  const [directoryOpen, setDirectoryOpen] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    let active = true;
    let controller: GraphController | undefined;
    void loadVendor()
      .catch(() => undefined)
      .then((vendor) => {
        if (!active || !rootRef.current) return;
        controller = createGraphController(rootRef.current, { session: route.session, target: route.target }, vendor);
        controllerRef.current = controller;
        window.RelationGraph = controller;
      });
    return () => {
      active = false;
      if (controllerRef.current === controller) controllerRef.current = null;
      if (window.RelationGraph === controller) delete window.RelationGraph;
      void controller?.dispose();
    };
  }, [route]);

  // Close lightweight floating popovers on outside click
  useEffect(() => {
    if (!infoOpen && !moreOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (infoOpen && !infoPopoverRef.current?.contains(target)) setInfoOpen(false);
      if (moreOpen && !moreMenuRef.current?.contains(target)) setMoreOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [infoOpen, moreOpen]);

  // Ergonomic keyboard shortcuts: / search, Esc back/close, +/-/0 zoom & fit
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable =
        !!target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      const modalOpen =
        !!graphStore.profileEditor.read() ||
        !!graphStore.relationEditor.read() ||
        graphStore.reviewModal.read().open ||
        !!graphStore.choiceModal.read();

      if (modalOpen) return;

      if (event.key === '/' && !inEditable && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }

      if (event.key === 'Escape') {
        if (infoOpen) {
          setInfoOpen(false);
          return;
        }
        if (moreOpen) {
          setMoreOpen(false);
          return;
        }
        if (inEditable && target === searchRef.current && workbench.search) {
          controllerRef.current?.setSearch('');
          return;
        }
        if (graphStore.evidence.read()) {
          controllerRef.current?.closeEvidence();
          return;
        }
        if (graphStore.inspector.read()) {
          controllerRef.current?.clearSelection();
          return;
        }
      }

      if (inEditable || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        controllerRef.current?.zoomIn();
      } else if (event.key === '-') {
        event.preventDefault();
        controllerRef.current?.zoomOut();
      } else if (event.key === '0') {
        event.preventDefault();
        controllerRef.current?.resetCamera();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [infoOpen, moreOpen, workbench.search]);

  const handleCategoryClick = useCallback(
    (category: GraphCategoryKey) => {
      const next = workbench.relationFilter === category ? 'all' : category;
      controllerRef.current?.setRelationFilter(next);
    },
    [workbench.relationFilter],
  );

  const categoryMeta = (key: GraphCategoryKey) => GRAPH_CATEGORIES.find((c) => c.key === key);

  return (
    <section
      id="page-graph"
      aria-busy={workbench.busy ? 'true' : 'false'}
      className="relationship-graph flex flex-col gap-control [container-type:inline-size]"
      ref={rootRef}
    >
      <PageSkeleton layout="graph" label={text(($) => $['graph-loading'])} />

      {/* Unified Single-Row Top Command Bar */}
      <div
        data-slot="card"
        className="flex shrink-0 flex-wrap items-center justify-between gap-control rounded-panel border border-border bg-card px-row py-compact shadow-raised"
      >
        {/* Left: Directory Toggle + Category Picker + Quick Search + Coverage Info */}
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-control">
          <IconTooltipButton
            type="button"
            variant={directoryOpen ? 'secondary' : 'ghost'}
            size="icon-compact"
            aria-pressed={directoryOpen}
            tooltip={text(($) => $['graph-toggle-directory'])}
            ariaLabel={text(($) => $['graph-toggle-directory'])}
            onClick={() => setDirectoryOpen((prev) => !prev)}
          >
            <PanelLeft className="size-4" aria-hidden="true" />
          </IconTooltipButton>

          <NativeSelect
            id="group"
            aria-label={text(($) => $['graph-work-category'])}
            value={workbench.groupId}
            disabled={workbench.groups.length === 0}
            className="h-action max-w-[200px] text-caption font-medium"
            onChange={(event) => controllerRef.current?.setGroup(event.currentTarget.value)}
          >
            {workbench.groups.length === 0 ? (
              <option value="">{text(($) => $['graph-loading-categories'])}</option>
            ) : (
              workbench.groups.map((group) => (
                <option key={group.id} value={group.id}>
                  {group.name}
                </option>
              ))
            )}
          </NativeSelect>

          {workbench.groupName && (
            <span className="text-caption text-muted-foreground">{text(($) => $['graph-scope-note'])}</span>
          )}
          <SearchInput
            wrapperClassName="min-w-[160px] flex-1 max-w-[240px]"
            ref={searchRef}
            id="search"
            type="search"
            value={workbench.search}
            aria-label={text(($) => $['graph-find-a-person'])}
            placeholder={text(($) => $['graph-name-or-identity'])}
            className="h-action pe-7 text-caption [&::-webkit-search-cancel-button]:hidden"
            onChange={(event) => {
              controllerRef.current?.setSearch(event.currentTarget.value);
              if (!directoryOpen && event.currentTarget.value.trim()) setDirectoryOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && directory.people.length > 0) {
                event.preventDefault();
                controllerRef.current?.selectPerson(directory.people[0].id, true);
              }
            }}
          >
            {workbench.search ? (
              <IconTooltipButton
                type="button"
                variant="ghost"
                size="icon-xs"
                className="absolute right-1 size-5 text-muted-foreground hover:text-foreground"
                tooltip={text(($) => $['graph-clear-search'])}
                ariaLabel={text(($) => $['graph-clear-search'])}
                onClick={() => {
                  controllerRef.current?.setSearch('');
                  searchRef.current?.focus();
                }}
              >
                <X className="size-3" aria-hidden="true" />
              </IconTooltipButton>
            ) : (
              <kbd
                aria-hidden="true"
                className="pointer-events-none absolute right-2 hidden rounded border border-border bg-secondary px-tight py-0 text-detail font-medium text-muted-foreground sm:inline-block"
              >
                /
              </kbd>
            )}
          </SearchInput>

          {/* Coverage & Status Popover */}
          {workbench.coverage || workbench.statusText ? (
            <div ref={infoPopoverRef} className="relative">
              <IconTooltipButton
                type="button"
                variant={infoOpen ? 'secondary' : 'ghost'}
                size="icon-compact"
                aria-expanded={infoOpen}
                tooltip={text(($) => $['graph-coverage-info'])}
                ariaLabel={text(($) => $['graph-coverage-info'])}
                onClick={() => setInfoOpen((prev) => !prev)}
              >
                <Info className="size-4 text-muted-foreground" aria-hidden="true" />
              </IconTooltipButton>
              {infoOpen ? (
                <div
                  role="dialog"
                  aria-label={text(($) => $['graph-coverage-info'])}
                  className="absolute top-[calc(100%+6px)] left-0 z-30 flex w-[min(340px,85vw)] flex-col gap-control rounded-panel border border-border bg-popover p-3.5 text-caption leading-relaxed text-popover-foreground shadow-floating"
                >
                  <p className="m-0 font-semibold text-foreground">{text(($) => $['graph-coverage-info'])}</p>
                  {workbench.statusText ? (
                    <p id="status" role="status" aria-live="polite" className="m-0 text-foreground">
                      {workbench.statusText}
                    </p>
                  ) : null}
                  {workbench.coverage && workbench.coverage !== workbench.statusText ? (
                    <p className="m-0 border-t border-border pt-control text-micro text-muted-foreground">
                      {workbench.coverage}
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {/* Right: Review Badge + Save Retry (error only) + Spoiler Switch + Edit Relation + Refresh */}
        <div className="flex flex-wrap items-center gap-control">
          {workbench.reviewCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              id="review-profiles"
              className="border-warning/60 bg-warning-soft text-warning hover:bg-warning-soft/80"
              onClick={() => controllerRef.current?.openReviewDialog()}
            >
              <AlertTriangle data-icon="inline-start" className="size-3.5" aria-hidden="true" />
              <span>{text(($) => $['graph-edits-awaiting-review'], { count: workbench.reviewCount })}</span>
            </Button>
          ) : null}

          {workbench.viewSaveError ? (
            <Button
              type="button"
              variant="outline"
              size="compact"
              id="save-view"
              className="border-destructive/60 bg-destructive-soft text-destructive hover:bg-destructive-soft/80"
              onClick={() => controllerRef.current?.retrySaveView()}
            >
              <Save data-icon="inline-start" className="size-3.5" aria-hidden="true" />
              <span>{text(($) => $['graph-retry-save-view'])}</span>
            </Button>
          ) : null}

          <Label className="inline-flex h-action cursor-pointer items-center gap-control rounded-control border border-border bg-surface-subtle px-row text-caption font-medium text-foreground">
            <Eye className="size-3.5 text-muted-foreground" aria-hidden="true" />
            <span>{text(($) => $['graph-show-spoilers'])}</span>
            <NativeSwitch
              id="spoilers"
              checked={workbench.spoilers}
              onChange={(event) => controllerRef.current?.setSpoilers(event.currentTarget.checked)}
            />
          </Label>

          <Button
            type="button"
            variant="outline"
            size="compact"
            id="edit-relation"
            disabled={!workbench.relationEditable}
            onClick={() => controllerRef.current?.openRelationEditor()}
          >
            <GitCompareArrows data-icon="inline-start" className="size-3.5" aria-hidden="true" />
            <span>{text(($) => $['graph-edit-relationships'])}</span>
          </Button>

          <IconTooltipButton
            type="button"
            variant="ghost"
            size="icon-compact"
            id="reload"
            tooltip={text(($) => $['graph-refresh-data'])}
            ariaLabel={text(($) => $['graph-refresh-data'])}
            onClick={() => controllerRef.current?.reload()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
          </IconTooltipButton>
        </div>
      </div>

      {/* Main Canvas-First Workbench */}
      <div
        data-slot="card"
        data-directory-open={directoryOpen ? 'true' : 'false'}
        className="graph-workspace rounded-panel border border-border bg-card shadow-raised"
      >
        {/* Left Collapsible Directory Rail */}
        <aside
          className="graph-directory-pane library"
          aria-label={text(($) => $['graph-categories-and-people'])}
          aria-hidden={!directoryOpen}
        >
          <div className="flex shrink-0 items-center justify-between gap-control px-field pt-field pb-control text-caption font-medium text-muted-foreground">
            <span>{text(($) => $['graph-people-in-the-archive'])}</span>
            <Badge variant="secondary" className="px-compact py-0 text-detail tabular-nums">
              <span id="list-count">{directory.people.length}</span>
            </Badge>
          </div>

          <GraphDirectory onSelect={(id) => controllerRef.current?.selectPerson(id, true)} />
        </aside>

        {/* Center Column: Thin Non-Wrapping Filter Strip + Full-Bleed Interactive Stage */}
        <div className="graph-center-column">
          {workbench.availableCategories.length > 0 ? (
            <div
              role="group"
              aria-label={text(($) => $['graph-relationship-category'])}
              className="graph-filter-strip flex h-9 shrink-0 items-center gap-tight overflow-x-auto border-b border-border bg-card px-field"
            >
              <Action
                type="button"
                aria-pressed={workbench.relationFilter === 'all'}
                onClick={() => controllerRef.current?.setRelationFilter('all')}
                className={cn(
                  'inline-flex h-6 shrink-0 items-center rounded-full px-row text-micro whitespace-nowrap transition-colors',
                  workbench.relationFilter === 'all'
                    ? 'bg-selection font-medium text-primary'
                    : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                )}
              >
                {text(($) => $['graph-filter-all-short'])}
              </Action>
              {workbench.availableCategories.map(({ key, count }) => {
                const meta = categoryMeta(key);
                if (!meta) return null;
                const pressed = workbench.relationFilter === key;
                return (
                  <Action
                    key={key}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => handleCategoryClick(key)}
                    className={cn(
                      'inline-flex h-6 shrink-0 items-center gap-compact rounded-full px-row text-micro whitespace-nowrap transition-colors',
                      pressed
                        ? 'bg-selection font-medium text-primary'
                        : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                    )}
                  >
                    <span className={cn(meta.dotClass, 'size-2 shrink-0 rounded-full')} aria-hidden="true" />
                    <span>{text(meta.shortLabel)}</span>
                    <span className="text-detail opacity-70 tabular-nums">{count}</span>
                  </Action>
                );
              })}
            </div>
          ) : null}

          <section
            id="stage"
            className="graph-stage-pane stage"
            aria-label={text(($) => $['graph-character-relationship-graph'])}
          >
            <div
              id="graph2d"
              className="graph-layer"
              style={{ position: 'absolute', inset: 0 }}
              role="img"
              aria-label={text(($) => $['graph-2d-overview-of-people-use-the-directory-buttons-to-view-details'])}
            />
            <div
              id="graph3d"
              className="graph-layer"
              style={{ position: 'absolute', inset: 0 }}
              role="img"
              aria-label={text(
                ($) => $['graph-3d-neighborhood-of-relationships-use-the-directory-buttons-to-view-details'],
              )}
              hidden
            />

            <GraphHighlight />
            <GraphTooltip />

            {/* Top Corner Floating Overlay: Context Breadcrumb (Left) | 2D/3D Switcher (Right) */}
            <div className="pointer-events-none absolute top-3 right-3 left-3 z-10 flex items-center justify-between gap-control">
              {/* Left Context Pill */}
              <div className="graph-floating-pill pointer-events-auto flex min-w-0 max-w-[68%] items-center gap-control rounded-full px-field py-tight text-caption">
                {workbench.selectedEdgeId ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      id="back"
                      className="-ml-1.5 h-6 shrink-0 rounded-full px-control text-caption text-muted-foreground hover:text-foreground"
                      onClick={() => controllerRef.current?.clearSelection()}
                    >
                      <ArrowLeft data-icon="inline-start" className="size-3" aria-hidden="true" />
                      <span>{text(($) => $['graph-overview-short'])}</span>
                    </Button>
                    <span className="text-border" aria-hidden="true">
                      /
                    </span>
                    <span className="truncate font-semibold text-foreground">{workbench.selectedEdgeTitle}</span>
                  </>
                ) : workbench.selectedId ? (
                  <>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      id="back"
                      className="-ml-1.5 h-6 shrink-0 rounded-full px-control text-caption text-muted-foreground hover:text-foreground"
                      onClick={() => controllerRef.current?.clearSelection()}
                    >
                      <ArrowLeft data-icon="inline-start" className="size-3" aria-hidden="true" />
                      <span>{text(($) => $['graph-overview-short'])}</span>
                    </Button>
                    <span className="text-border" aria-hidden="true">
                      /
                    </span>
                    <span className="truncate font-semibold text-foreground">{workbench.selectedName}</span>
                  </>
                ) : (
                  <span className="truncate font-semibold text-foreground">
                    {workbench.groupName || text(($) => $['graph-people-overview'])}
                  </span>
                )}
                <span className="hidden shrink-0 text-micro text-muted-foreground tabular-nums md:inline">
                  {text(($) => $['graph-nodes-edges'], {
                    nodes: workbench.nodeCount,
                    links: workbench.edgeCount,
                  })}
                </span>
              </div>

              {/* Right 2D / 3D Mode Switcher */}
              <div className="pointer-events-auto shrink-0">
                <SegmentedControl
                  value={workbench.viewMode}
                  role="group"
                  aria-label={text(($) => $['graph-view-mode'])}
                  className="graph-mode-switch"
                >
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    aria-pressed={workbench.viewMode === '2d'}
                    className="h-6 px-row text-micro"
                    onClick={() => controllerRef.current?.setViewMode('2d')}
                  >
                    <Layers data-icon="inline-start" className="size-3" aria-hidden="true" />
                    <span>{text(($) => $['graph-view-2d'])}</span>
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    id="flat"
                    disabled={!workbench.canUse3d || workbench.nodeCount === 0}
                    aria-pressed={workbench.viewMode === '3d'}
                    title={
                      !workbench.canUse3d
                        ? text(($) => $['graph-3d-unavailable'])
                        : workbench.selectedId
                          ? text(($) => $['graph-view-3d'])
                          : text(($) => $['graph-select-person-for-3d'])
                    }
                    className="h-6 px-row text-micro"
                    onClick={() => controllerRef.current?.setViewMode('3d')}
                  >
                    <Box data-icon="inline-start" className="size-3" aria-hidden="true" />
                    <span>{text(($) => $['graph-view-3d'])}</span>
                  </Button>
                </SegmentedControl>
              </div>
            </div>

            {/* Empty Category Canvas State */}
            {!workbench.busy && workbench.nodeCount === 0 && !workbench.engineError ? (
              <div className="pointer-events-none absolute inset-0 z-[5] flex items-center justify-center p-wide">
                <div className="flex max-w-[340px] flex-col items-center gap-row rounded-panel border border-dashed border-border bg-card/85 px-wide py-section text-center backdrop-blur-xs">
                  <div className="flex size-10 items-center justify-center rounded-full bg-secondary text-muted-foreground">
                    <Users className="size-4" aria-hidden="true" />
                  </div>
                  <p className="m-0 text-body font-medium text-foreground">
                    {text(($) => $['graph-no-people-in-this-category'])}
                  </p>
                  {workbench.coverage ? (
                    <p className="m-0 text-caption leading-relaxed text-muted-foreground">{workbench.coverage}</p>
                  ) : null}
                </div>
              </div>
            ) : null}

            {/* Fallback Engine Error Banner */}
            {workbench.engineError ? (
              <div
                id="engine-error"
                className="pointer-events-auto absolute top-14 right-4 left-4 z-10 rounded-panel border border-destructive bg-destructive-soft px-3.5 py-row text-caption leading-relaxed text-destructive shadow-raised"
                role="alert"
              >
                {workbench.engineError}
              </div>
            ) : null}

            {/* Bottom Floating Controls: Node Legend (Left) + Canvas Controls Dock (Right) */}
            <div className="pointer-events-none absolute right-3 bottom-3 left-3 z-10 flex flex-wrap items-end justify-between gap-control">
              {/* Minimal Node Legend Pill */}
              <div className="graph-floating-pill pointer-events-auto flex flex-wrap items-center gap-field rounded-full px-field py-tight text-micro text-muted-foreground">
                <span className="flex items-center gap-compact">
                  <i className="graph-node-installed size-2 rounded-full" aria-hidden="true" />
                  <span>{text(($) => $['graph-role-installed'])}</span>
                </span>
                <span className="flex items-center gap-compact">
                  <i className="graph-node-person size-2 rounded-full" aria-hidden="true" />
                  <span>{text(($) => $['graph-archived-person'])}</span>
                </span>
                {workbench.viewMode === '3d' ? (
                  <span className="flex items-center gap-compact">
                    <i className="graph-node-background size-2 rounded-full" aria-hidden="true" />
                    <span>{text(($) => $['graph-background-information'])}</span>
                  </span>
                ) : null}
              </div>

              {/* Right Floating Canvas Control Dock */}
              <div className="graph-floating-pill pointer-events-auto flex items-center gap-0.5 rounded-panel p-tight">
                <IconTooltipButton
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={workbench.nodeCount === 0}
                  tooltip={text(($) => $['graph-zoom-in'])}
                  ariaLabel={text(($) => $['graph-zoom-in'])}
                  onClick={() => controllerRef.current?.zoomIn()}
                >
                  <Plus aria-hidden="true" />
                </IconTooltipButton>
                <IconTooltipButton
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  disabled={workbench.nodeCount === 0}
                  tooltip={text(($) => $['graph-zoom-out'])}
                  ariaLabel={text(($) => $['graph-zoom-out'])}
                  onClick={() => controllerRef.current?.zoomOut()}
                >
                  <Minus aria-hidden="true" />
                </IconTooltipButton>
                <IconTooltipButton
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  id="reset"
                  disabled={workbench.nodeCount === 0}
                  tooltip={text(($) => $['graph-fit-view'])}
                  ariaLabel={text(($) => $['graph-fit-view'])}
                  onClick={() => controllerRef.current?.resetCamera()}
                >
                  <Compass aria-hidden="true" />
                </IconTooltipButton>

                <Separator orientation="vertical" className="mx-tight h-4" />

                <Button
                  type="button"
                  variant={workbench.edgeLabels ? 'secondary' : 'ghost'}
                  size="xs"
                  id="edge-labels"
                  disabled={workbench.viewMode === '3d' || workbench.nodeCount === 0}
                  aria-pressed={workbench.edgeLabels}
                  className={cn(
                    'h-6 px-control text-micro',
                    workbench.edgeLabels && 'bg-selection text-primary hover:bg-selection',
                  )}
                  onClick={() => controllerRef.current?.setEdgeLabels(!workbench.edgeLabels)}
                >
                  <Tag data-icon="inline-start" className="size-3" aria-hidden="true" />
                  <span className="hidden sm:inline">{text(($) => $['graph-relationship-labels'])}</span>
                </Button>

                {workbench.layoutRunning ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="xs"
                    id="cancel-layout"
                    className="h-6 px-control text-micro"
                    onClick={() => controllerRef.current?.cancelLayout()}
                  >
                    <X data-icon="inline-start" className="size-3" aria-hidden="true" />
                    <span>{text(($) => $['graph-cancel-layout'])}</span>
                  </Button>
                ) : (
                  <IconTooltipButton
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    id="relayout"
                    disabled={workbench.viewMode === '3d' || workbench.nodeCount === 0}
                    tooltip={text(($) => $['graph-rearrange-layout'])}
                    ariaLabel={text(($) => $['graph-rearrange-layout'])}
                    onClick={() => controllerRef.current?.relayout()}
                  >
                    <LayoutGrid aria-hidden="true" />
                  </IconTooltipButton>
                )}

                {/* Overflow Menu: Reset Category View / Manual Save */}
                <div ref={moreMenuRef} className="relative">
                  <IconTooltipButton
                    type="button"
                    variant={moreOpen ? 'secondary' : 'ghost'}
                    size="icon-xs"
                    aria-expanded={moreOpen}
                    tooltip={text(($) => $['graph-more-actions'])}
                    ariaLabel={text(($) => $['graph-more-actions'])}
                    onClick={() => setMoreOpen((prev) => !prev)}
                  >
                    <MoreHorizontal aria-hidden="true" />
                  </IconTooltipButton>
                  {moreOpen ? (
                    <div
                      role="menu"
                      className="absolute right-0 bottom-[calc(100%+6px)] z-30 flex min-w-[168px] flex-col gap-0.5 rounded-panel border border-border bg-popover p-tight shadow-floating"
                    >
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        role="menuitem"
                        id="reset-view"
                        className="h-8 w-full justify-start px-row text-caption font-normal"
                        onClick={() => {
                          setMoreOpen(false);
                          controllerRef.current?.resetView();
                        }}
                      >
                        <RotateCcw
                          data-icon="inline-start"
                          className="size-3.5 text-muted-foreground"
                          aria-hidden="true"
                        />
                        <span>{text(($) => $['graph-reset-category-view'])}</span>
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        role="menuitem"
                        className="h-8 w-full justify-start px-row text-caption font-normal"
                        onClick={() => {
                          setMoreOpen(false);
                          controllerRef.current?.retrySaveView();
                        }}
                      >
                        <Save data-icon="inline-start" className="size-3.5 text-muted-foreground" aria-hidden="true" />
                        <span>{text(($) => $['graph-save-view-retry'])}</span>
                      </Button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>
          </section>
        </div>

        {/* Right Context-Driven Inspector Drawer (auto-hidden when nothing selected) */}
        <GraphInspectorPanel
          onClose={() => controllerRef.current?.clearSelection()}
          onCloseEvidence={() => controllerRef.current?.closeEvidence()}
          onClearFilter={() => controllerRef.current?.setRelationFilter('all')}
          onEnableSpoilers={() => controllerRef.current?.setSpoilers(true)}
        />
      </div>

      {/* Unified Platform Dialog Modals */}
      <GraphModals
        onChangePair={(a, b) => controllerRef.current?.changeRelationPair(a, b)}
        onSwapPair={() => controllerRef.current?.swapRelationPair()}
        onSaveDraft={() => controllerRef.current?.saveDraft()}
        onCancelDraft={() => controllerRef.current?.cancelDraft()}
        onRestoreOriginal={() => controllerRef.current?.restoreDraftOriginal()}
        onCloseReview={() => controllerRef.current?.closeReviewDialog()}
        onResolveChoice={(answer) => controllerRef.current?.resolveChoice(answer)}
      />
    </section>
  );
}

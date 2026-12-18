import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { PageSkeleton } from '../shared/ui/skeleton';
import {
  AlertTriangle,
  ArrowLeft,
  Compass,
  Eye,
  Filter,
  GitCompareArrows,
  LayoutGrid,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { graphText, useGraphText, type GraphSelector } from '../shared/graph-text';
import { Badge } from '../shared/ui/badge';
import { Action, Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Separator } from '../shared/ui/separator';
import { cn } from '../shared/ui/utils';
import { WindowOptions } from '../shared/window-options';
import { GraphDetailContent, GraphEvidenceContent } from './graph-details';
import { GraphDirectory, GraphHighlight, GraphTooltip } from './graph-directory';
import { GraphProfileFields, GraphRelationFields, GraphReview } from './graph-editors';
import { createGraphController } from './scripts/relationship-graph';

export type GraphRoute = { session: string; target?: { groupId: string; nodeId: string } };

type RelationCategoryKey = 'family' | 'work' | 'story' | 'social';

const RELATION_LEGEND: ReadonlyArray<{
  value: RelationCategoryKey;
  dotClass: string;
  label: GraphSelector;
}> = [
  { value: 'family', dotClass: 'key-family', label: ($) => $['graph-family'] },
  { value: 'work', dotClass: 'key-work', label: ($) => $['graph-work'] },
  { value: 'story', dotClass: 'key-story', label: ($) => $['graph-story'] },
  { value: 'social', dotClass: 'key-social', label: ($) => $['graph-old-acquaintances'] },
];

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
    RelationGraph?: ReturnType<typeof createGraphController>;
  }
}

export default function RelationshipGraph({ route }: { route: GraphRoute }) {
  const __graphText = useGraphText();
  const root = useRef<HTMLElement>(null);
  const filterSelectRef = useRef<HTMLSelectElement>(null);
  const [activeFilter, setActiveFilter] = useState('all');

  useEffect(() => {
    let active = true;
    let controller: ReturnType<typeof createGraphController> | undefined;
    void loadVendor()
      .catch(() => undefined)
      .then((vendor) => {
        if (!active || !root.current) return;
        controller = createGraphController(root.current, { session: route.session, target: route.target }, vendor);
        window.RelationGraph = controller;
      });
    return () => {
      active = false;
      if (window.RelationGraph === controller) delete window.RelationGraph;
      void controller?.dispose();
    };
  }, [route]);

  const handleFilterChange = useCallback((event: ChangeEvent<HTMLSelectElement>) => {
    setActiveFilter(event.currentTarget.value);
  }, []);

  const handleLegendToggle = useCallback((category: RelationCategoryKey) => {
    const select = filterSelectRef.current;
    if (!select) return;
    const next = select.value === category ? 'all' : category;
    select.value = next;
    setActiveFilter(next);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  }, []);

  return (
    <section
      id="page-graph"
      aria-busy="true"
      className="relationship-graph flex flex-col gap-3 [container-type:inline-size]"
      ref={root}
    >
      <PageSkeleton layout="graph" label={__graphText(($) => $['graph-loading'])} />
      {/* Top command bar: concise curation & data actions */}
      <div className="graph-actions flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
          <span className="inline-block size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          <span id="status" role="status" aria-live="polite" className="truncate" />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            id="review-profiles"
            className="border-(--warning) bg-(--warning-soft) text-(--warning)"
            hidden
          >
            {__graphText(($) => $['graph-review-edits-label'])}
          </Button>
          <Button variant="outline" size="sm" id="edit-relation">
            <GitCompareArrows data-icon="inline-start" />
            {__graphText(($) => $['graph-edit-relationships'])}
          </Button>
          <Button variant="ghost" size="sm" id="reload">
            <RefreshCw data-icon="inline-start" />
            {__graphText(($) => $['graph-refresh-data'])}
          </Button>
        </div>
      </div>

      {/* Main 3-pane ergonomic workbench: Directory -> Interactive Stage -> Inspector */}
      <div className="graph-workspace m-0 grid min-h-0 h-[max(600px,calc(100dvh_-_var(--workspace-header-height,_64px)_-_104px))] grid-cols-[204px_minmax(0,1fr)_296px] grid-rows-[minmax(0,1fr)] overflow-hidden rounded-lg border border-border bg-card shadow-(--shadow-control)">
        {/* Stage 1: Orient & Scope (Left Directory Rail) */}
        <aside
          className="library flex min-h-0 flex-col border-r border-border bg-(--surface-subtle)"
          aria-label={__graphText(($) => $['graph-categories-and-people'])}
        >
          <div className="library-controls flex flex-col gap-3 border-b border-border bg-card p-3.5">
            <div className="flex flex-col gap-1.5">
              <Label className="search-label text-[11px] font-medium text-muted-foreground" htmlFor="group">
                {__graphText(($) => $['graph-work-category'])}
              </Label>
              <NativeSelect id="group" className="h-8 w-full text-xs">
                <WindowOptions id="group" />
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label className="search-label text-[11px] font-medium text-muted-foreground" htmlFor="search">
                {__graphText(($) => $['graph-find-a-person'])}
              </Label>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="search"
                  type="search"
                  className="h-8 pl-8 text-xs"
                  placeholder={__graphText(($) => $['graph-name-or-identity'])}
                />
              </div>
            </div>
          </div>

          <div className="list-caption flex items-center justify-between px-3.5 pt-3 pb-1.5 text-[11px] font-medium text-muted-foreground">
            <span>{__graphText(($) => $['graph-people-in-the-archive'])}</span>
            <Badge variant="secondary" className="px-1.5 py-0 text-[10px] tabular-nums">
              <span id="list-count">0</span>
            </Badge>
          </div>

          <GraphDirectory />

          <div className="library-footer border-t border-border bg-card/70 px-3.5 py-2.5">
            <p className="library-note m-0 text-[11px] leading-relaxed text-muted-foreground" id="coverage" />
          </div>
        </aside>

        {/* Stage 2: Explore & Filter (Center Spatial Canvas) */}
        <section
          className="map-column flex min-w-0 flex-col bg-card"
          aria-label={__graphText(($) => $['graph-character-relationship-graph'])}
        >
          {/* Context header: navigation breadcrumb + view mode controls */}
          <div className="mapbar flex min-h-[58px] flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <Button variant="outline" size="xs" id="back" hidden>
                <ArrowLeft data-icon="inline-start" />
                {__graphText(($) => $['graph-back-to-overview'])}
              </Button>
              <div className="min-w-0">
                <span
                  className="eyebrow block text-[10px] font-medium tracking-[1.2px] text-muted-foreground uppercase"
                  id="view-kind"
                >
                  CLASSIFICATION OVERVIEW
                </span>
                <h2 id="view-title" className="truncate text-[15px] leading-snug font-semibold text-foreground" />
              </div>
            </div>
            <div className="map-actions flex flex-wrap items-center gap-1.5">
              <Button variant="secondary" size="xs" id="flat" hidden>
                {__graphText(($) => $['graph-2d-view'])}
              </Button>
              <Button variant="outline" size="xs" id="reset">
                <Compass data-icon="inline-start" />
                {__graphText(($) => $['graph-reset-camera'])}
              </Button>
            </div>
          </div>

          {/* Interactive relation filter strip */}
          <div className="relation-toolbar flex flex-wrap items-center justify-between gap-2 border-b border-border bg-(--surface-subtle) px-4 py-2 text-xs">
            <div className="flex items-center gap-2">
              <Filter className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Label htmlFor="relation-filter" className="text-[11px] font-medium text-muted-foreground">
                {__graphText(($) => $['graph-relationship-category'])}
              </Label>
              <NativeSelect
                ref={filterSelectRef}
                id="relation-filter"
                className="h-7 px-2 text-xs"
                onChange={handleFilterChange}
              >
                <option value="all">{__graphText(($) => $['graph-all-relationships'])}</option>
                <option value="family">{__graphText(($) => $['graph-family'])}</option>
                <option value="work">{__graphText(($) => $['graph-work'])}</option>
                <option value="story">{__graphText(($) => $['graph-story'])}</option>
                <option value="social">{__graphText(($) => $['graph-hometown-old-acquaintances'])}</option>
                <option value="local">{__graphText(($) => $['graph-local-edits'])}</option>
                <option value="other">{__graphText(($) => $['graph-other'])}</option>
              </NativeSelect>
            </div>
            <div className="relation-key flex flex-wrap items-center gap-1">
              {RELATION_LEGEND.map((item) => {
                const pressed = activeFilter === item.value;
                return (
                  <Action
                    key={item.value}
                    type="button"
                    aria-pressed={pressed}
                    onClick={() => handleLegendToggle(item.value)}
                    className={cn(
                      'inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] transition-colors',
                      pressed
                        ? 'border-primary/40 bg-(--selection) font-medium text-primary'
                        : 'border-transparent bg-transparent text-muted-foreground hover:border-border hover:bg-card hover:text-foreground',
                    )}
                  >
                    <i className={cn(item.dotClass, 'inline-block h-[3px] w-3 rounded-full')} aria-hidden="true" />
                    <span>{__graphText(item.label)}</span>
                  </Action>
                );
              })}
            </div>
          </div>

          {/* Interactive 2D / 3D Graph Stage */}
          <div id="stage" className="stage relative h-auto min-h-[300px] flex-1 overflow-hidden">
            <div
              id="graph2d"
              className="graph-layer absolute inset-0"
              role="img"
              aria-label={__graphText(
                ($) => $['graph-2d-overview-of-people-use-the-directory-buttons-to-view-details'],
              )}
            />
            <div
              id="graph3d"
              className="graph-layer absolute inset-0"
              role="img"
              aria-label={__graphText(
                ($) => $['graph-3d-neighborhood-of-relationships-use-the-directory-buttons-to-view-details'],
              )}
              hidden
            />
            <GraphHighlight />

            {/* Floating node/edge telemetry badge */}
            <div className="map-badge pointer-events-none absolute top-3 left-3.5 flex items-center gap-2 rounded-full border border-border bg-card/90 px-3 py-1 text-[11px] font-medium text-foreground shadow-(--shadow-control) backdrop-blur-xs">
              <span className="dot size-1.5 rounded-full bg-primary" aria-hidden="true" />
              <span id="map-count" className="tabular-nums">
                {__graphText(($) => $['graph-0-nodes'])}
              </span>
            </div>

            <GraphTooltip />

            {/* Fallback engine alert */}
            <div
              id="engine-error"
              className="engine-error pointer-events-none absolute top-14 right-6 left-6 z-[3] rounded-lg border border-destructive bg-(--destructive-soft) p-4 text-xs leading-relaxed text-destructive shadow-(--shadow-control)"
              role="alert"
              hidden
            />

            {/* Bottom floating HUD: interaction hint + node type legend */}
            <div className="pointer-events-none absolute right-3 bottom-3 left-3 flex flex-col items-center gap-1.5">
              <div
                className="map-hint rounded-full border border-border/80 bg-card/85 px-3 py-1 text-center text-[11px] text-muted-foreground shadow-(--shadow-control) backdrop-blur-xs"
                id="hint"
              >
                {__graphText(($) => $['graph-select-a-person-to-view-nearby-relationships-in-3d'])}
              </div>
              <div className="legend flex flex-wrap justify-center gap-3 rounded-full border border-border/80 bg-card/85 px-3.5 py-1 text-[11px] text-foreground shadow-(--shadow-control) backdrop-blur-xs">
                <span className="flex items-center gap-1.5">
                  <i className="port size-2 rounded-full" aria-hidden="true" />
                  {__graphText(($) => $['graph-role-installed'])}
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="archive size-2 rounded-full" aria-hidden="true" />
                  {__graphText(($) => $['graph-archived-person'])}
                </span>
                <span className="flex items-center gap-1.5">
                  <i className="background size-2 rounded-full" aria-hidden="true" />
                  {__graphText(($) => $['graph-background-experiences-world'])}
                </span>
              </div>
            </div>
          </div>

          {/* Ergonomic Footer Dock: Display toggles left | Layout & View tools right */}
          <div className="map-footer flex min-h-[46px] flex-wrap items-center justify-between gap-2 border-t border-border bg-(--surface-subtle) px-3.5 py-2 text-xs text-muted-foreground">
            <div className="flex flex-wrap items-center gap-2">
              <Label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent">
                <Input id="spoilers" type="checkbox" className="size-3.5" />
                <Eye className="size-3 text-muted-foreground" aria-hidden="true" />
                <span>{__graphText(($) => $['graph-show-spoilers'])}</span>
              </Label>
              <Label className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-foreground transition-colors hover:bg-accent">
                <Input id="edge-labels" type="checkbox" className="size-3.5" />
                <Tag className="size-3 text-muted-foreground" aria-hidden="true" />
                <span>{__graphText(($) => $['graph-relationship-labels'])}</span>
              </Label>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Button variant="ghost" size="xs" id="relayout">
                <LayoutGrid data-icon="inline-start" />
                {__graphText(($) => $['graph-rearrange-layout'])}
              </Button>
              <Button variant="destructive" size="xs" id="cancel-layout" hidden>
                <X data-icon="inline-start" />
                {__graphText(($) => $['graph-cancel-layout'])}
              </Button>
              <Separator orientation="vertical" className="mx-0.5 h-4" />
              <Button variant="ghost" size="xs" id="reset-view">
                <RotateCcw data-icon="inline-start" />
                {__graphText(($) => $['graph-reset-category-view'])}
              </Button>
              <Button variant="outline" size="xs" id="save-view">
                <Save data-icon="inline-start" />
                {__graphText(($) => $['graph-save-view-retry'])}
              </Button>
            </div>
          </div>
        </section>

        {/* Stage 3: Inspect & Trace (Right Inspector Rail) */}
        <ScrollArea
          className="details min-h-0 min-w-0 border-l border-border bg-card"
          viewport={{
            role: 'region',
            'aria-label': __graphText(($) => $['graph-people-relationships-and-source-details']),
            className: 'overscroll-contain',
          }}
        >
          <aside className="graph-details-content flex flex-col gap-5 px-5 py-5">
            <GraphDetailContent />
            <section
              id="evidence"
              className="detail-section flex flex-col gap-2.5 rounded-lg border border-border bg-(--surface-subtle) p-4"
              hidden
            >
              <h2 className="flex items-center gap-1.5 text-xs font-semibold tracking-wide text-foreground uppercase">
                <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
                <span>{__graphText(($) => $['graph-sources'])}</span>
              </h2>
              <GraphEvidenceContent />
            </section>
          </aside>
        </ScrollArea>
      </div>

      {/* Stage 4: Curate & Edit Modals */}
      <dialog id="relation-editor" aria-labelledby="relation-title">
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <form id="relation-form" className="flex flex-col gap-4">
            <header className="editor-header flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="flex flex-col gap-1">
                <span className="eyebrow text-[10px] font-medium tracking-[1.4px] text-muted-foreground uppercase">
                  RELATIONSHIP EDITOR
                </span>
                <h2 id="relation-title" className="text-lg font-semibold text-foreground">
                  {__graphText(($) => $['graph-edit-relationship'])}
                </h2>
              </div>
              <Button variant="ghost" size="sm" type="button" id="relation-cancel">
                <X data-icon="inline-start" />
                {__graphText(($) => $['graph-cancel'])}
              </Button>
            </header>

            <p className="editor-note rounded-md border border-border bg-(--surface-subtle) px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
              {__graphText(
                ($) =>
                  $[
                    'graph-enter-each-person-s-attitude-separately-an-empty-field-does-not-imply-neutrality-save-or-cancel-field-changes-before-choosing-different-people-original-material-and-sources-remain-available-for-comparison'
                  ],
              )}
            </p>

            <div className="relation-pickers grid grid-cols-2 gap-3 rounded-lg border border-border bg-card p-3.5 text-xs">
              <Label className="flex flex-col gap-1.5 font-medium text-foreground">
                <span>{__graphText(($) => $['graph-person-a'])}</span>
                <NativeSelect id="relation-a" className="w-full">
                  <WindowOptions id="relation-a" />
                </NativeSelect>
              </Label>
              <Label className="flex flex-col gap-1.5 font-medium text-foreground">
                <span>{__graphText(($) => $['graph-person-b'])}</span>
                <NativeSelect id="relation-b" className="w-full">
                  <WindowOptions id="relation-b" />
                </NativeSelect>
              </Label>
            </div>

            <GraphRelationFields />

            <p
              id="relation-error"
              className="rounded-md border border-destructive bg-(--destructive-soft) px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-destructive"
              role="alert"
              hidden
            />

            <footer className="editor-actions sticky bottom-[-24px] z-[1] mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background pt-4 pb-[18px]">
              <span id="relation-dirty" className="mr-auto text-xs font-medium text-muted-foreground">
                {__graphText(($) => $['graph-no-changes'])}
              </span>
              <Button variant="outline" size="sm" type="button" id="relation-original">
                <RotateCcw data-icon="inline-start" />
                {__graphText(($) => $['graph-restore-original-remove-local-addition'])}
              </Button>
              <Button variant="default" size="sm" type="submit" id="relation-save">
                <Save data-icon="inline-start" />
                {__graphText(($) => $['graph-save-relationship'])}
              </Button>
            </footer>
          </form>
        </ScrollArea>
      </dialog>

      <dialog id="profile-editor" aria-labelledby="editor-title">
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <form id="profile-form" className="flex flex-col gap-4">
            <header className="editor-header flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="flex flex-col gap-1">
                <span className="eyebrow text-[10px] font-medium tracking-[1.4px] text-muted-foreground uppercase">
                  LOCAL CHARACTER PROFILE
                </span>
                <h2 id="editor-title" className="text-lg font-semibold text-foreground">
                  {__graphText(($) => $['graph-edit-character-information'])}
                </h2>
              </div>
              <Button variant="ghost" size="sm" id="editor-cancel" type="button">
                <X data-icon="inline-start" />
                {__graphText(($) => $['graph-cancel'])}
              </Button>
            </header>

            <p className="editor-note rounded-md border border-border bg-(--surface-subtle) px-3.5 py-2.5 text-xs leading-relaxed text-muted-foreground">
              {__graphText(
                ($) =>
                  $[
                    'graph-local-edits-are-used-only-in-the-relationship-graph-the-character-pack-s-original-text-remains-available-for-comparison-change-ai-dialogue-settings-in-character-settings'
                  ],
              )}
            </p>

            <GraphProfileFields />

            <p
              id="editor-error"
              className="rounded-md border border-destructive bg-(--destructive-soft) px-3.5 py-2.5 text-xs leading-relaxed whitespace-pre-wrap text-destructive"
              role="alert"
              hidden
            />

            <footer className="editor-actions sticky bottom-[-24px] z-[1] mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background pt-4 pb-[18px]">
              <span id="editor-dirty" className="mr-auto text-xs font-medium text-muted-foreground" role="status">
                {__graphText(($) => $['graph-no-changes'])}
              </span>
              <Button variant="outline" size="sm" type="button" id="editor-original">
                <RotateCcw data-icon="inline-start" />
                {__graphText(($) => $['graph-restore-pack-data'])}
              </Button>
              <Button variant="default" size="sm" type="submit" id="editor-save">
                <Save data-icon="inline-start" />
                {__graphText(($) => $['graph-save-information'])}
              </Button>
            </footer>
          </form>
        </ScrollArea>
      </dialog>

      <dialog id="profile-review" aria-labelledby="review-title">
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <div className="flex flex-col gap-4">
            <header className="editor-header flex items-start justify-between gap-4 border-b border-border pb-4">
              <div className="flex flex-col gap-1">
                <span className="eyebrow text-[10px] font-medium tracking-[1.4px] text-muted-foreground uppercase">
                  LOCAL REVISION REVIEW
                </span>
                <h2 id="review-title" className="text-lg font-semibold text-foreground">
                  {__graphText(($) => $['graph-local-edits-awaiting-review'])}
                </h2>
              </div>
              <Button variant="ghost" size="sm" id="review-close">
                <X data-icon="inline-start" />
                {__graphText(($) => $['graph-close'])}
              </Button>
            </header>

            <p className="editor-note rounded-md border border-(--warning) bg-(--warning-soft) px-3.5 py-2.5 text-xs leading-relaxed text-(--warning)">
              {__graphText(
                ($) =>
                  $[
                    'graph-when-an-identity-or-original-text-changes-old-revisions-remain-on-this-device-the-following-edits-have-not-been-applied-to-the-current-data-and-can-be-copied-clearing-removes-only-the-selected-person-s-or-pair-s-local-edits'
                  ],
              )}
            </p>

            <GraphReview />
          </div>
        </ScrollArea>
      </dialog>

      <dialog id="draft-choice" aria-labelledby="choice-title">
        <ScrollArea
          className="max-h-[calc(90dvh-2px)]"
          viewport={{ tabIndex: undefined, className: 'overscroll-contain p-6' }}
        >
          <div className="flex flex-col gap-4">
            <div className="flex items-start gap-3">
              <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-(--warning-soft) text-(--warning)">
                <AlertTriangle className="size-4" aria-hidden="true" />
              </div>
              <div className="flex min-w-0 flex-col gap-1.5">
                <h2 id="choice-title" className="text-base font-semibold text-foreground" />
                <p id="choice-text" className="text-xs leading-relaxed text-muted-foreground" />
              </div>
            </div>
            <div className="editor-actions sticky bottom-[-24px] z-[1] mt-1 flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background pt-4 pb-[18px]">
              <Button variant="ghost" size="sm" id="choice-cancel">
                {__graphText(($) => $['graph-continue-editing'])}
              </Button>
              <Button variant="outline" size="sm" id="choice-discard">
                {__graphText(($) => $['graph-discard-changes'])}
              </Button>
              <Button variant="default" size="sm" id="choice-save">
                <Save data-icon="inline-start" />
                {__graphText(($) => $['graph-save-and-continue'])}
              </Button>
            </div>
          </div>
        </ScrollArea>
      </dialog>
    </section>
  );
}

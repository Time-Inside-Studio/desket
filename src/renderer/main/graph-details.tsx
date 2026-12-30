import { memo, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Eye,
  FileText,
  GitCompareArrows,
  Layers,
  Pencil,
  Plus,
  Quote,
  Sparkles,
  X,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { localizedGraphName } from '../shared/graph-display.mts';
import { useGraphText } from '../shared/graph-text';
import { Badge } from '../shared/ui/badge';
import { Action, Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { Collapsible } from '../shared/ui/collapsible';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Skeleton } from '../shared/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../shared/ui/tabs';
import { cn } from '../shared/ui/utils';
import {
  graphStore,
  type GraphCanon,
  type GraphCitation,
  type GraphClaim,
  type GraphRelatedItem,
  type GraphSection,
  type GraphSourceRef,
} from './graph-state';

const sourceMetaClass = 'source text-micro leading-relaxed text-muted-foreground';
const noticeClass =
  'relationship-notice rounded-control border border-warning/35 bg-warning-soft px-field py-control text-caption leading-relaxed text-foreground';
const conditionClass =
  'condition rounded-control border border-border bg-surface-subtle px-row py-compact text-micro leading-relaxed text-muted-foreground';
const localLabelClass =
  'local-label inline-flex w-fit items-center gap-tight rounded-full bg-selection px-row py-0.5 text-micro font-medium text-primary';
const sourceButtonClass =
  'source-button h-auto min-h-7 max-w-full justify-start whitespace-normal border-border bg-card px-row py-tight text-left text-micro font-normal text-foreground [overflow-wrap:anywhere] hover:bg-accent';

function lineStyle(name?: string) {
  if (name === 'source') return sourceMetaClass;
  if (name === 'relationship-notice') return noticeClass;
  if (name === 'condition') return conditionClass;
  if (name === 'local-label') return localLabelClass;
  return name;
}

const Sources = memo(function Sources({ sources }: { sources: GraphSourceRef[] }) {
  if (sources.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-compact pt-tight">
      {sources.map((source) => (
        <Button
          key={source.id}
          variant="outline"
          size="xs"
          type="button"
          className={sourceButtonClass}
          onClick={source.show}
        >
          <FileText data-icon="inline-start" />
          <span>{source.label}</span>
        </Button>
      ))}
    </div>
  );
});

const ClaimContent = memo(function ClaimContent({ claim }: { claim: GraphClaim }) {
  const text = useGraphText();
  const leadingContext = claim.context?.filter((line) => line.className !== 'condition') ?? [];
  const conditionContext = claim.context?.filter((line) => line.className === 'condition') ?? [];

  return (
    <div className="flex flex-col gap-control">
      {claim.title ? <strong className="text-body font-semibold text-foreground">{claim.title}</strong> : null}
      {leadingContext.map((line, index) => (
        <p key={index} className={cn('m-0', lineStyle(line.className))}>
          {line.text}
        </p>
      ))}
      <p className="m-0 text-body leading-relaxed whitespace-pre-wrap text-foreground select-text">{claim.text}</p>
      {conditionContext.map((line, index) => (
        <p key={index} className={cn('m-0 select-text', conditionClass)}>
          {line.text}
        </p>
      ))}
      <Sources sources={claim.sources} />
      {claim.original ? (
        <Collapsible
          className="original-claim mt-tight rounded-control border border-border bg-card px-row py-tight text-caption"
          label={
            <span className="text-caption font-medium text-primary">
              {text(($) => $['graph-view-original-pack-text-and-sources'])}
            </span>
          }
        >
          <div className="border-t border-border pt-control">
            <ClaimContent claim={claim.original} />
          </div>
        </Collapsible>
      ) : null}
    </div>
  );
});

const ClaimSections = memo(function ClaimSections({
  sections,
  relation,
}: {
  sections: GraphSection[];
  relation?: boolean;
}) {
  const text = useGraphText();
  if (sections.length === 0) return null;
  return (
    <div className="flex flex-col gap-panel">
      {sections.map((section, index) => (
        <section key={index} className="detail-section flex flex-col gap-control">
          <h3 className="m-0 text-caption font-semibold text-muted-foreground">
            {typeof section.heading === 'function' ? text(section.heading) : section.heading}
          </h3>
          <div className="flex flex-col gap-control">
            {section.claims.map((claim) => (
              <div
                key={claim.id}
                className={cn(
                  'rounded-panel border border-border bg-surface-subtle/80 p-field',
                  relation ? undefined : 'claim',
                )}
              >
                <ClaimContent claim={claim} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
});

const CanonIndex = memo(function CanonIndex({
  canon,
  onEnableSpoilers,
}: {
  canon: GraphCanon;
  onEnableSpoilers: () => void;
}) {
  const text = useGraphText();
  const [rows, setRows] = useState<GraphCitation[]>([]);
  const [offset, setOffset] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);

  async function readMore() {
    if (busy || offset === null) return;
    setBusy(true);
    try {
      const page = await canon.fetch(offset);
      if (!page) return;
      setRows((prior) => [...prior, ...page.items]);
      setOffset(page.next);
    } catch (error) {
      canon.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (!canon.enabled) {
    return (
      <div className="flex flex-col items-start gap-field rounded-panel border border-dashed border-border bg-surface-subtle p-panel">
        <div className="flex items-start gap-control text-caption leading-relaxed text-muted-foreground">
          <Quote className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="m-0">
            {text(($) => $['graph-background-and-original-quotations-are-hidden-by-spoiler-settings'])}
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={onEnableSpoilers}>
          <Eye data-icon="inline-start" />
          {text(($) => $['graph-enable-spoilers-now'])}
        </Button>
      </div>
    );
  }

  return (
    <section className="detail-section flex flex-col gap-row">
      <p className={cn('m-0', conditionClass)}>
        {text(
          ($) =>
            $[
              'graph-the-following-quotations-are-indexed-under-the-original-speaker-label-dynamic-conditions-and-speaker-attribution-still-require-review'
            ],
        )}
      </p>
      {rows.length > 0 ? (
        <div className="flex flex-col gap-control">
          {rows.map((item) => (
            <Collapsible
              key={item.id}
              className="claim rounded-panel border border-border bg-surface-subtle/80 px-row py-tight text-caption"
              label={<span className="text-caption font-medium text-foreground">{`${item.id} / ${item.actor}`}</span>}
            >
              <div className="flex flex-col gap-control border-t border-border pt-control">
                <p className="m-0 text-body leading-relaxed whitespace-pre-wrap text-foreground select-text">
                  {item.text}
                </p>
                {item.ja ? <p className={cn('m-0 select-text', sourceMetaClass)}>{item.ja}</p> : null}
                <p className={cn('m-0', conditionClass)}>
                  {text(($) => $['graph-csv-rows-condition-status'], {
                    rows: item.csvRows.join('、'),
                    status: text(
                      item.conditionStatus === 'local-guards-only'
                        ? ($) => $['graph-only-local-guards-have-been-parsed-calls-and-reachability-await-review']
                        : ($) => $['graph-dynamic-message-references-have-not-yet-been-reconstructed'],
                    ),
                  })}
                </p>
                {item.locations.map((location, index) => (
                  <pre
                    key={index}
                    className="m-0 overflow-x-auto rounded-control border border-border bg-card p-control text-micro whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere] select-text"
                  >
                    {JSON.stringify(location, null, 2)}
                  </pre>
                ))}
              </div>
            </Collapsible>
          ))}
        </div>
      ) : null}
      {offset !== null ? (
        <Button
          variant="outline"
          size="sm"
          type="button"
          className="w-full"
          disabled={busy}
          onClick={() => void readMore()}
        >
          <BookOpen data-icon="inline-start" />
          {rows.length > 0
            ? text(($) => $['graph-load-next-20'])
            : text(($) => $['graph-load-original-quotations-and-conditions'])}
        </Button>
      ) : null}
    </section>
  );
});

const RelatedCard = memo(function RelatedCard({ item, language }: { item: GraphRelatedItem; language: string }) {
  const text = useGraphText();
  const displayName = localizedGraphName(item, language);
  return (
    <div className="group flex items-stretch gap-tight rounded-panel border border-border bg-surface-subtle/75 p-compact transition-colors hover:border-input hover:bg-surface-subtle">
      <Action
        type="button"
        data-relation={item.edge}
        onClick={item.details}
        className="flex min-w-0 flex-1 items-start gap-row rounded-control px-control py-compact text-left transition-colors hover:bg-card/80"
      >
        <img
          src={item.avatar}
          alt=""
          className={cn(
            'mt-0.5 size-8 shrink-0 rounded-full object-cover ring-1',
            item.installed ? 'ring-primary/45' : 'ring-border',
          )}
        />
        <div className="flex min-w-0 flex-1 flex-col gap-tight">
          <div className="flex items-center gap-compact">
            <span className="truncate text-body font-medium text-foreground">{displayName}</span>
            <Badge variant="secondary" className="max-w-[130px] shrink-0 gap-tight px-compact py-0 text-detail">
              <span
                className={cn(`graph-cat-${item.primaryCategory}`, 'size-1.5 shrink-0 rounded-full')}
                aria-hidden="true"
              />
              <span className="truncate">{item.label}</span>
            </Badge>
          </div>
          {item.snippet ? (
            <p className="m-0 line-clamp-2 text-micro leading-snug text-muted-foreground">{item.snippet}</p>
          ) : null}
        </div>
      </Action>
      <IconTooltipButton
        type="button"
        variant="ghost"
        size="icon-sm"
        className="relation-button self-center text-muted-foreground hover:text-foreground"
        data-related={item.id}
        tooltip={text(($) => $['graph-focus-person'])}
        ariaLabel={`${text(($) => $['graph-focus-person'])}: ${displayName}`}
        onClick={item.choose}
      >
        <ArrowRight className="size-3.5" aria-hidden="true" />
      </IconTooltipButton>
    </div>
  );
});

const EvidenceSubView = memo(function EvidenceSubView({
  onBack,
  onClose,
}: {
  onBack: () => void;
  onClose: () => void;
}) {
  const text = useGraphText();
  const item = graphStore.evidence.useSnapshot();
  if (!item) return null;

  return (
    <aside id="evidence" className="graph-inspector-pane" aria-label={text(($) => $['graph-sources'])}>
      <header className="flex shrink-0 items-center justify-between gap-control border-b border-border px-3.5 py-row">
        <Button type="button" variant="ghost" size="xs" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          {text(($) => $['graph-back-to-details'])}
        </Button>
        <span className="flex items-center gap-compact text-caption font-medium text-muted-foreground">
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          {text(($) => $['graph-sources'])}
        </span>
        <IconTooltipButton
          type="button"
          variant="ghost"
          size="icon-xs"
          tooltip={text(($) => $['graph-close-inspector'])}
          ariaLabel={text(($) => $['graph-close-inspector'])}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </IconTooltipButton>
      </header>

      <ScrollArea
        className="min-h-0 flex-1"
        viewport={{ role: 'region', 'aria-label': text(($) => $['graph-sources']), className: 'overscroll-contain' }}
      >
        <div id="evidence-content" className="flex flex-col gap-field p-panel text-body leading-relaxed select-text">
          {item.loading ? (
            <Skeleton label={text(($) => $['graph-loading-local-source'])} />
          ) : item.error ? (
            <div className="flex items-start gap-control rounded-panel border border-destructive bg-destructive-soft p-field text-caption text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p className="m-0">{item.error}</p>
            </div>
          ) : item.title ? (
            <>
              <p className={cn('m-0 font-medium', sourceMetaClass)}>{item.title}</p>
              <div className="rounded-panel border border-border bg-surface-subtle p-3.5">
                <p className="m-0 whitespace-pre-wrap text-foreground">
                  {item.actor ? <strong className="font-semibold">{`${item.actor}：`}</strong> : null}
                  {item.text}
                </p>
                {item.ja ? (
                  <p
                    className={cn(
                      'mt-control mb-0 whitespace-pre-wrap border-t border-border pt-control',
                      sourceMetaClass,
                    )}
                  >
                    {item.ja}
                  </p>
                ) : null}
              </div>
              {item.locations ? (
                <div className="flex flex-col gap-control">
                  <p className={cn('m-0', conditionClass)}>
                    {text(
                      ($) =>
                        $[
                          'graph-event-locations-indicate-local-references-only-complete-call-conditions-reachability-and-asynchronous-state-still-need-review'
                        ],
                    )}
                  </p>
                  {item.locations.map((location, index) => (
                    <pre
                      key={index}
                      className="m-0 overflow-x-auto rounded-control border border-border bg-surface-subtle p-row text-micro whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]"
                    >
                      {JSON.stringify(location, null, 2)}
                    </pre>
                  ))}
                </div>
              ) : null}
            </>
          ) : null}
        </div>
      </ScrollArea>
    </aside>
  );
});

export const GraphInspectorPanel = memo(function GraphInspectorPanel({
  onClose,
  onCloseEvidence,
  onClearFilter,
  onEnableSpoilers,
}: {
  onClose: () => void;
  onCloseEvidence: () => void;
  onClearFilter: () => void;
  onEnableSpoilers: () => void;
}) {
  const text = useGraphText();
  const { i18n } = useTranslation();
  const current = graphStore.inspector.useSnapshot();
  const evidence = graphStore.evidence.useSnapshot();
  const viewportRef = useRef<HTMLDivElement>(null);

  const currentKey =
    current?.type === 'person'
      ? `person:${current.id}`
      : current?.type === 'relation'
        ? `relation:${current.edgeId}`
        : current?.type === 'background'
          ? `bg:${current.title}`
          : current?.type || '';

  useEffect(() => {
    if (viewportRef.current) viewportRef.current.scrollTop = 0;
  }, [currentKey]);

  if (!current) return null;
  if (evidence) return <EvidenceSubView onBack={onCloseEvidence} onClose={onClose} />;

  const headerTitle =
    current.type === 'person'
      ? text(($) => $['graph-tab-profile'])
      : current.type === 'relation'
        ? text(($) => $['graph-relationships'])
        : current.type === 'background'
          ? text(($) => $['graph-background-information'])
          : '';

  const defaultPersonTab =
    current.type === 'person' &&
    current.related.length === 0 &&
    current.hiddenByFilterCount === 0 &&
    !current.hiddenBySpoiler &&
    current.sections.length > 0
      ? 'profile'
      : 'relations';

  return (
    <aside
      className="graph-inspector-pane details"
      aria-label={text(($) => $['graph-people-relationships-and-source-details'])}
    >
      <header className="flex shrink-0 items-center justify-between gap-control border-b border-border px-3.5 py-control">
        <div className="flex min-w-0 items-center gap-compact">
          {current.type === 'relation' && current.backPerson ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="-ml-1.5 h-6 max-w-[180px] px-control text-caption text-muted-foreground hover:text-foreground"
              onClick={current.backPerson.show}
            >
              <ArrowLeft data-icon="inline-start" className="size-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{current.backPerson.name}</span>
            </Button>
          ) : (
            <span className="truncate text-caption font-semibold text-muted-foreground">{headerTitle}</span>
          )}
        </div>
        <IconTooltipButton
          type="button"
          variant="ghost"
          size="icon-xs"
          tooltip={text(($) => $['graph-close-inspector'])}
          ariaLabel={text(($) => $['graph-close-inspector'])}
          onClick={onClose}
        >
          <X aria-hidden="true" />
        </IconTooltipButton>
      </header>

      <ScrollArea
        className="min-h-0 flex-1"
        viewport={{
          ref: viewportRef,
          role: 'region',
          'aria-label': text(($) => $['graph-people-relationships-and-source-details']),
          className: 'overscroll-contain',
        }}
      >
        <div id="detail-content" className="graph-details-content flex flex-col gap-panel p-panel">
          {current.type === 'error' ? (
            <div className="flex items-start gap-row rounded-panel border border-destructive bg-destructive-soft p-3.5 text-caption leading-relaxed text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p className="m-0">{current.message}</p>
            </div>
          ) : null}

          {current.type === 'background' ? (
            <div className="flex flex-col gap-field">
              <div className="flex items-center gap-control">
                <Layers className="size-4 shrink-0 text-primary" aria-hidden="true" />
                <h2 className="m-0 text-heading font-semibold text-foreground">{current.title}</h2>
              </div>
              <div className="rounded-panel border border-border bg-surface-subtle/80 p-3.5">
                <ClaimContent claim={current.claim} />
              </div>
            </div>
          ) : null}

          {current.type === 'relation' ? (
            <>
              {/* Connected People Visual Header */}
              <div className="flex flex-col gap-field rounded-panel border border-border bg-surface-subtle/75 p-3.5">
                <div className="flex items-center justify-between gap-control">
                  <Action
                    type="button"
                    onClick={current.personA.show}
                    className="flex min-w-0 flex-1 flex-col items-center gap-compact rounded-control p-compact text-center transition-colors hover:bg-card"
                  >
                    <img
                      src={current.personA.avatar}
                      alt=""
                      className={cn(
                        'size-11 rounded-full object-cover ring-2',
                        current.personA.installed ? 'ring-primary/50' : 'ring-border',
                      )}
                    />
                    <span className="max-w-full truncate text-caption font-medium text-foreground">
                      {current.personA.name}
                    </span>
                  </Action>

                  <div className="flex shrink-0 flex-col items-center gap-tight px-tight">
                    <Badge variant="default" className="max-w-[116px] gap-tight text-micro">
                      <span
                        className={cn(`graph-cat-${current.summary.primaryCategory}`, 'size-1.5 shrink-0 rounded-full')}
                        aria-hidden="true"
                      />
                      <span className="truncate">{current.summary.label}</span>
                    </Badge>
                    <span className="text-micro text-muted-foreground">{current.summary.category}</span>
                  </div>

                  <Action
                    type="button"
                    onClick={current.personB.show}
                    className="flex min-w-0 flex-1 flex-col items-center gap-compact rounded-control p-compact text-center transition-colors hover:bg-card"
                  >
                    <img
                      src={current.personB.avatar}
                      alt=""
                      className={cn(
                        'size-11 rounded-full object-cover ring-2',
                        current.personB.installed ? 'ring-primary/50' : 'ring-border',
                      )}
                    />
                    <span className="max-w-full truncate text-caption font-medium text-foreground">
                      {current.personB.name}
                    </span>
                  </Action>
                </div>

                {current.summary.edited ? (
                  <Badge variant="secondary" className="self-center text-detail">
                    {text(($) => $['graph-local-relationship-edit'])}
                  </Badge>
                ) : null}

                {current.summary.note ? (
                  <p className="m-0 border-t border-border pt-row text-caption whitespace-pre-wrap text-muted-foreground select-text">
                    {current.summary.note}
                  </p>
                ) : null}
              </div>

              {/* Bidirectional Attitude Cards */}
              <div className="flex flex-col gap-control">
                {current.attitudes.map((entry) => (
                  <div
                    key={entry.fromId}
                    className="flex flex-col gap-tight rounded-panel border border-border bg-card p-field shadow-(--shadow-message)"
                  >
                    <span className="text-micro font-medium text-muted-foreground">
                      {text(($) => $['graph-attitude-direction'], { from: entry.fromName, to: entry.toName })}
                    </span>
                    <p
                      className={cn(
                        'm-0 text-body leading-relaxed whitespace-pre-wrap select-text',
                        entry.text ? 'text-foreground' : 'text-muted-foreground italic',
                      )}
                    >
                      {entry.text || text(($) => $['graph-not-provided'])}
                    </p>
                  </div>
                ))}
              </div>

              {current.edit ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  id="edit-pair"
                  className="edit-profile w-full"
                  onClick={current.edit}
                >
                  <GitCompareArrows data-icon="inline-start" />
                  {text(($) => $['graph-edit-relationship'])}
                </Button>
              ) : null}

              {current.hidden ? (
                <div className="flex flex-col items-start gap-control rounded-control border border-border bg-surface-subtle p-field">
                  <p className="m-0 text-caption leading-relaxed text-muted-foreground">
                    {text(
                      ($) => $['graph-hidden-local-relationships-can-be-viewed-and-edited-when-spoilers-are-enabled'],
                    )}
                  </p>
                  <Button type="button" variant="outline" size="xs" onClick={onEnableSpoilers}>
                    <Eye data-icon="inline-start" />
                    {text(($) => $['graph-enable-spoilers-now'])}
                  </Button>
                </div>
              ) : null}

              <ClaimSections sections={current.sections} relation />
            </>
          ) : null}

          {current.type === 'person' ? (
            <>
              {/* Compact Person Hero */}
              <div className="flex flex-col gap-field">
                <div className="flex items-start gap-field">
                  <img
                    className={cn(
                      'detail-avatar block size-12 shrink-0 rounded-full object-cover ring-2',
                      current.installed ? 'ring-primary/50' : 'ring-border',
                    )}
                    src={current.avatar}
                    alt={localizedGraphName(current, i18n.language)}
                  />
                  <div className="flex min-w-0 flex-1 flex-col gap-tight">
                    <h2 className="m-0 text-heading leading-snug font-semibold text-foreground [overflow-wrap:anywhere]">
                      {localizedGraphName(current, i18n.language)}
                    </h2>
                    {current.role ? (
                      <p className="role m-0 text-caption leading-relaxed text-muted-foreground select-text">
                        {current.role}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-compact">
                  <Badge variant={current.installed ? 'success' : 'secondary'} className="pill text-micro">
                    {current.labelKey ? text(current.labelKey, current.labelValues) : current.label}
                  </Badge>
                  {current.userEdited ? (
                    <Badge variant="default" className="text-micro">
                      {text(($) => $['graph-local-edits'])}
                    </Badge>
                  ) : null}
                </div>

                {current.edit || current.addRelation ? (
                  <div className="flex flex-wrap items-center gap-control">
                    {current.edit ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="compact"
                        id="edit-profile"
                        className="edit-profile flex-1"
                        onClick={current.edit}
                      >
                        <Pencil data-icon="inline-start" />
                        {text(($) => $['graph-edit-information'])}
                      </Button>
                    ) : null}
                    {current.addRelation ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="compact"
                        className="flex-1"
                        onClick={current.addRelation}
                      >
                        <Plus data-icon="inline-start" />
                        {text(($) => $['graph-add-relationship'])}
                      </Button>
                    ) : null}
                  </div>
                ) : null}
              </div>

              {/* Tabbed Inspector Content */}
              <Tabs
                key={`${current.id}:${defaultPersonTab}`}
                defaultValue={defaultPersonTab}
                className="flex flex-col gap-field"
              >
                <TabsList className="w-full">
                  <TabsTrigger value="relations" className="text-caption">
                    <span>{text(($) => $['graph-tab-relations'])}</span>
                    <span className="text-micro text-muted-foreground tabular-nums">{current.related.length}</span>
                  </TabsTrigger>
                  <TabsTrigger value="profile" className="text-caption">
                    {text(($) => $['graph-tab-profile'])}
                  </TabsTrigger>
                  {current.canon ? (
                    <TabsTrigger value="citations" className="text-caption">
                      <span>{text(($) => $['graph-tab-citations'])}</span>
                      <span className="text-micro text-muted-foreground tabular-nums">{current.canon.count}</span>
                    </TabsTrigger>
                  ) : null}
                </TabsList>

                <TabsContent value="relations" className="flex flex-col gap-row">
                  {current.hiddenByFilterCount > 0 ? (
                    <div className="flex items-center justify-between gap-control rounded-control border border-warning/35 bg-warning-soft px-field py-control text-caption text-foreground">
                      <span className="leading-snug">
                        {text(
                          ($) =>
                            $['graph-the-current-filter-hides-relationships-choose-all-relationships-to-view-them'],
                          {
                            count: current.hiddenByFilterCount,
                          },
                        )}
                      </span>
                      <Button type="button" variant="outline" size="xs" onClick={onClearFilter}>
                        {text(($) => $['graph-show-all-relationships'])}
                      </Button>
                    </div>
                  ) : null}

                  {current.hiddenBySpoiler ? (
                    <div className="flex items-center justify-between gap-control rounded-control border border-warning/35 bg-warning-soft px-field py-control text-caption text-foreground">
                      <span className="leading-snug">
                        {text(
                          ($) => $['graph-some-relationship-information-for-this-person-is-hidden-by-spoiler-settings'],
                        )}
                      </span>
                      <Button type="button" variant="outline" size="xs" onClick={onEnableSpoilers}>
                        <Eye data-icon="inline-start" />
                        {text(($) => $['graph-enable-spoilers-now'])}
                      </Button>
                    </div>
                  ) : null}

                  {current.notices.map((line, index) => (
                    <p key={index} className={cn('m-0', lineStyle(line.className))}>
                      {line.text}
                    </p>
                  ))}

                  {current.related.length > 0 ? (
                    <div className="flex flex-col gap-control">
                      {current.related.map((item) => (
                        <RelatedCard key={item.edge} item={item} language={i18n.language} />
                      ))}
                    </div>
                  ) : current.notices.length === 0 && current.hiddenByFilterCount === 0 && !current.hiddenBySpoiler ? (
                    <p className="m-0 rounded-panel border border-dashed border-border bg-surface-subtle px-field py-section text-center text-caption text-muted-foreground">
                      {text(($) => $['graph-no-relations-yet'])}
                    </p>
                  ) : null}
                </TabsContent>

                <TabsContent value="profile" className="flex flex-col gap-3.5">
                  {current.sections.length > 0 ? (
                    <ClaimSections sections={current.sections} />
                  ) : (
                    <p className="m-0 rounded-panel border border-dashed border-border bg-surface-subtle px-field py-section text-center text-caption text-muted-foreground">
                      {text(($) => $['graph-no-profile-yet'])}
                    </p>
                  )}

                  {current.original ? (
                    <Collapsible
                      className="original-claim rounded-panel border border-border bg-surface-subtle px-field py-compact text-caption"
                      label={
                        <span className="text-caption font-medium text-primary">
                          {text(($) => $['graph-all-pack-data-including-hidden-entries'])}
                        </span>
                      }
                    >
                      <div className="flex flex-col gap-row border-t border-border pt-row">
                        <p className="m-0 text-caption font-medium text-muted-foreground">{current.original.heading}</p>
                        {current.original.claims.map((claim) => (
                          <div key={claim.id} className="claim rounded-control border border-border bg-card p-field">
                            <ClaimContent claim={claim} />
                          </div>
                        ))}
                      </div>
                    </Collapsible>
                  ) : null}

                  {current.metaLines.length > 0 ? (
                    <Collapsible
                      className="rounded-panel border border-border bg-surface-subtle/60 px-field py-compact text-caption"
                      label={
                        <span className="text-caption font-medium text-muted-foreground">
                          {text(($) => $['graph-archive-metadata'])}
                        </span>
                      }
                    >
                      <div className="flex flex-col gap-control border-t border-border pt-control">
                        {current.metaLines.map((line, index) => (
                          <p key={index} className={cn('m-0', lineStyle(line.className))}>
                            {line.text}
                          </p>
                        ))}
                      </div>
                    </Collapsible>
                  ) : null}
                </TabsContent>

                {current.canon ? (
                  <TabsContent value="citations">
                    <CanonIndex canon={current.canon} onEnableSpoilers={onEnableSpoilers} />
                  </TabsContent>
                ) : null}
              </Tabs>
            </>
          ) : null}
        </div>
      </ScrollArea>
    </aside>
  );
});

import { memo, useState } from 'react';
import { Skeleton } from '../shared/ui/skeleton';
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  ChevronRight,
  FileText,
  GitCompareArrows,
  Info,
  Layers,
  Pencil,
  Quote,
  UserRound,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { localizedGraphName } from '../shared/graph-display.mts';
import { useGraphText, type GraphSelector } from '../shared/graph-text';
import { Badge } from '../shared/ui/badge';
import { Button } from '../shared/ui/button';
import { Separator } from '../shared/ui/separator';
import { cn } from '../shared/ui/utils';
import { createWindowView } from '../shared/window-view';

type Source = { id: string; label: string; show: () => void };
type TextLine = { text: string; className?: string };
type Claim = { id: string; title?: string; text: string; context?: TextLine[]; sources: Source[]; original?: Claim };
type Section = { heading: string | GraphSelector; localizedHeading?: boolean; claims: Claim[] };
type Summary = { title: string; label: string; category: string; lines: string[]; note?: string; edited?: boolean };
type Related = {
  id: string;
  name: string;
  localizedNames?: Record<string, string>;
  userNameOverride?: boolean;
  label: string;
  edge: string;
  choose: () => void;
  details: () => void;
};
type Person = { id: string; name: string; show: () => void };
type Citation = {
  id: string;
  actor: string;
  text: string;
  ja?: string;
  csvRows: number[];
  conditionStatus: string;
  locations: unknown[];
};
type Canon = {
  count: number;
  enabled: boolean;
  fetch: (offset: number) => Promise<{ items: Citation[]; next: number | null }>;
  error: (message: string) => void;
};
type Detail =
  | { type: 'empty'; coverage?: string }
  | { type: 'error'; message: string }
  | { type: 'background'; title: string; claim: Claim }
  | {
      type: 'relation';
      summary: Summary;
      hidden: boolean;
      edit?: () => void;
      sections: Section[];
      people: Person[];
    }
  | {
      type: 'person';
      id: string;
      name: string;
      localizedNames?: Record<string, string>;
      userNameOverride?: boolean;
      avatar: string;
      role: string;
      label: string;
      labelKey?: GraphSelector;
      labelValues?: Record<string, string>;
      edit?: () => void;
      lines: TextLine[];
      sections: Section[];
      original?: { heading: string; claims: Claim[] };
      related: Related[];
      canon?: Canon;
    };
type Evidence = { title?: string; actor?: string; text?: string; ja?: string; locations?: unknown[]; error?: string };

const detail = createWindowView<Detail | null>(null);
const evidence = createWindowView<Evidence | null>(null);

const sourceMetaClass = 'source text-[11px] leading-relaxed text-muted-foreground';
const noticeClass =
  'relationship-notice rounded-md border border-(--warning)/35 bg-(--warning-soft) px-3 py-2 text-xs leading-relaxed text-foreground';
const conditionClass =
  'condition rounded-md border border-border bg-(--surface-subtle) px-2.5 py-1.5 text-[11px] leading-relaxed text-muted-foreground';
const localLabelClass =
  'local-label inline-flex w-fit items-center gap-1 rounded-full bg-(--selection) px-2.5 py-0.5 text-[11px] font-medium text-primary';
const sourceButtonClass =
  'source-button h-auto min-h-7 max-w-full justify-start whitespace-normal border-border bg-card px-2.5 py-1 text-left text-[11px] font-normal text-foreground [overflow-wrap:anywhere] hover:bg-accent';

function lineStyle(name?: string) {
  if (name === 'source') return sourceMetaClass;
  if (name === 'relationship-notice') return noticeClass;
  if (name === 'condition') return conditionClass;
  if (name === 'local-label') return localLabelClass;
  return name;
}

const EmptyIllustration = (
  <div className="empty-illustration relative h-24 w-full overflow-hidden rounded-lg border border-dashed border-border bg-(--surface-subtle)" aria-hidden="true">
    <span />
    <span />
    <span />
    <span />
  </div>
);

const Sources = memo(function Sources({ sources }: { sources: Source[] }) {
  if (sources.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5 pt-1">
      {sources.map((source) => (
        <Button key={source.id} variant="outline" size="xs" type="button" className={sourceButtonClass} onClick={source.show}>
          <FileText data-icon="inline-start" />
          <span>{source.label}</span>
        </Button>
      ))}
    </div>
  );
});

const ClaimContent = memo(function ClaimContent({ claim }: { claim: Claim }) {
  const __graphText = useGraphText();
  const leadingContext = claim.context?.filter((line) => line.className !== 'condition') ?? [];
  const conditionContext = claim.context?.filter((line) => line.className === 'condition') ?? [];

  return (
    <div className="flex flex-col gap-2">
      {claim.title ? <strong className="text-xs font-semibold text-foreground">{claim.title}</strong> : null}
      {leadingContext.map((line, index) => (
        <p key={index} className={cn('m-0', lineStyle(line.className))}>
          {line.text}
        </p>
      ))}
      <p className="m-0 text-xs leading-relaxed whitespace-pre-wrap text-foreground select-text">{claim.text}</p>
      {conditionContext.map((line, index) => (
        <p key={index} className={cn('m-0 select-text', conditionClass)}>
          {line.text}
        </p>
      ))}
      <Sources sources={claim.sources} />
      {claim.original ? (
        <details className="original-claim mt-1 rounded-md border border-border bg-(--surface-subtle) px-3 py-2 text-xs">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-primary">
            <ChevronRight className="size-3.5 shrink-0 transition-transform" aria-hidden="true" />
            <span>{__graphText(($) => $['graph-view-original-pack-text-and-sources'])}</span>
          </summary>
          <div className="mt-2.5 border-t border-border pt-2.5">
            <ClaimContent claim={claim.original} />
          </div>
        </details>
      ) : null}
    </div>
  );
});

const ClaimSections = memo(function ClaimSections({
  sections,
  relation,
}: {
  sections: Section[];
  relation?: boolean;
}) {
  const text = useGraphText();
  if (sections.length === 0) return null;
  return (
    <>
      {sections.map((section, index) => (
        <section key={index} className="detail-section flex flex-col gap-2.5">
          <h3 className="m-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
            {typeof section.heading === 'function' ? text(section.heading) : section.heading}
          </h3>
          <div className="flex flex-col gap-2.5">
            {section.claims.map((claim) => (
              <div
                key={claim.id}
                className={cn(
                  'rounded-lg border border-border bg-(--surface-subtle)/70 p-3',
                  relation ? undefined : 'claim',
                )}
              >
                <ClaimContent claim={claim} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </>
  );
});

const CanonIndex = memo(function CanonIndex({ canon }: { canon: Canon }) {
  const __graphText = useGraphText();
  const [rows, setRows] = useState<Citation[]>([]);
  const [offset, setOffset] = useState<number | null>(0);
  const [busy, setBusy] = useState(false);

  async function read() {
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

  return (
    <section className="detail-section flex flex-col gap-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
          <Quote className="size-3.5" aria-hidden="true" />
          <span>{__graphText(($) => $['graph-source-quotation-index-entries'], { count: canon.count })}</span>
        </h3>
      </div>
      <p className={cn('m-0', conditionClass)}>
        {__graphText(
          ($) =>
            $[
              'graph-the-following-quotations-are-indexed-under-the-original-speaker-label-dynamic-conditions-and-speaker-attribution-still-require-review'
            ],
        )}
      </p>
      {rows.length > 0 ? (
        <div className="flex flex-col gap-2">
          {rows.map((item) => (
            <details
              className="claim rounded-lg border border-border bg-(--surface-subtle)/70 px-3 py-2 text-xs"
              key={item.id}
            >
              <summary className="cursor-pointer font-medium text-foreground">{`${item.id} · ${item.actor}`}</summary>
              <div className="mt-2 flex flex-col gap-2 border-t border-border pt-2">
                <p className="m-0 leading-relaxed whitespace-pre-wrap text-foreground select-text">{item.text}</p>
                {item.ja ? <p className={cn('m-0 select-text', sourceMetaClass)}>{item.ja}</p> : null}
                <p className={cn('m-0', conditionClass)}>
                  {__graphText(($) => $['graph-csv-rows-condition-status'], {
                    rows: item.csvRows.join('、'),
                    status: __graphText(
                      item.conditionStatus === 'local-guards-only'
                        ? ($) => $['graph-only-local-guards-have-been-parsed-calls-and-reachability-await-review']
                        : ($) => $['graph-dynamic-message-references-have-not-yet-been-reconstructed'],
                    ),
                  })}
                </p>
                {item.locations.map((location, index) => (
                  <pre
                    key={index}
                    className="m-0 overflow-x-auto rounded-md border border-border bg-card p-2 text-[11px] whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere] select-text"
                  >
                    {JSON.stringify(location, null, 2)}
                  </pre>
                ))}
              </div>
            </details>
          ))}
        </div>
      ) : null}
      {offset !== null ? (
        <Button
          variant="outline"
          size="sm"
          type="button"
          className="w-full"
          disabled={busy || !canon.enabled}
          onClick={() => void read()}
        >
          <BookOpen data-icon="inline-start" />
          {!canon.enabled
            ? __graphText(($) => $['graph-enable-spoilers-to-read'])
            : rows.length > 0
              ? __graphText(($) => $['graph-load-next-20'])
              : __graphText(($) => $['graph-load-original-quotations-and-conditions'])}
        </Button>
      ) : null}
    </section>
  );
});

const RelatedRow = memo(function RelatedRow({ item, language }: { item: Related; language: string }) {
  const __graphText = useGraphText();
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-(--surface-subtle)/60 p-2.5 transition-colors hover:border-input">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="relation-button h-auto w-full justify-between gap-2 px-1.5 py-1 text-left text-xs font-medium text-foreground hover:bg-accent"
        data-related={item.id}
        onClick={item.choose}
      >
        <span className="truncate">{localizedGraphName(item, language)}</span>
        <span className="flex shrink-0 items-center gap-1 text-[11px] font-normal text-muted-foreground">
          <small className="max-w-[110px] truncate">{item.label}</small>
          <ArrowRight className="size-3" aria-hidden="true" />
        </span>
      </Button>
      <Button
        type="button"
        variant="outline"
        size="xs"
        className={cn(sourceButtonClass, 'w-full')}
        data-relation={item.edge}
        onClick={item.details}
      >
        <BookOpen data-icon="inline-start" />
        {__graphText(($) => $['graph-relationship-details-and-sources'])}
      </Button>
    </div>
  );
});

export const GraphDetailContent = memo(function GraphDetailContent() {
  const __graphText = useGraphText();
  const { i18n } = useTranslation();
  const current = detail.useSnapshot();

  return (
    <div
      id="detail-content"
      className={cn('flex flex-col gap-4', current?.type === 'empty' ? 'empty-detail' : undefined)}
    >
      {current?.type === 'error' ? (
        <div className="flex items-start gap-2.5 rounded-lg border border-destructive bg-(--destructive-soft) p-3.5 text-xs leading-relaxed text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <p className="m-0">{current.message}</p>
        </div>
      ) : null}

      {current?.type === 'background' ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="eyebrow text-[10px] font-medium tracking-[1.4px] text-muted-foreground uppercase">
              <Layers className="mr-1 inline size-3 align-[-2px]" aria-hidden="true" />
              BACKGROUND
            </span>
            <h2 className="m-0 text-lg font-semibold text-foreground">{current.title}</h2>
          </div>
          <div className="rounded-lg border border-border bg-(--surface-subtle)/70 p-3.5">
            <ClaimContent claim={current.claim} />
          </div>
        </div>
      ) : null}

      {current?.type === 'empty' ? (
        <div className="flex flex-col gap-4">
          {EmptyIllustration}
          <div className="flex flex-col gap-1.5">
            <span className="eyebrow text-[10px] font-medium tracking-[1.4px] text-muted-foreground uppercase">
              FOLLOW THE CONNECTIONS
            </span>
            <h2 className="m-0 text-lg leading-snug font-semibold text-foreground">
              {__graphText(($) => $['graph-every-person-is-a-starting-point'])}
            </h2>
          </div>
          <p className="m-0 text-xs leading-relaxed text-muted-foreground">
            {__graphText(
              ($) =>
                $[
                  'graph-browse-the-category-overview-then-select-a-person-to-enter-the-3d-relationship-graph-connections-between-related-people-remain-visible'
                ],
            )}
          </p>
          <div className="flex items-start gap-2 rounded-lg border border-border bg-(--surface-subtle) p-3 text-xs leading-relaxed text-muted-foreground">
            <Info className="mt-0.5 size-3.5 shrink-0 text-primary" aria-hidden="true" />
            <p className="m-0">{current.coverage || <Skeleton label={__graphText(($) => $['graph-loading-archived-information'])} />}</p>
          </div>
          <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">
            {__graphText(
              ($) =>
                $[
                  'graph-people-in-the-graph-are-not-necessarily-installed-as-runnable-companions-missing-relationships-are-not-inferred'
                ],
            )}
          </p>
        </div>
      ) : null}

      {current?.type === 'relation' ? (
        <>
          <div className="flex flex-col gap-1">
            <span className="eyebrow text-[10px] font-medium tracking-[1.4px] text-muted-foreground uppercase">
              {__graphText(($) => $['graph-relation-connections'])}
            </span>
            <h2 className="m-0 text-lg leading-snug font-semibold text-foreground">{current.summary.title}</h2>
          </div>

          <div className="relation-summary flex flex-col gap-2 rounded-lg border border-border bg-(--surface-subtle) p-3.5 text-xs leading-relaxed [overflow-wrap:anywhere] select-text">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="default" className="text-[11px]">
                {current.summary.label}
              </Badge>
              <small className="text-[11px] text-muted-foreground">{current.summary.category}</small>
              {current.summary.edited ? (
                <Badge variant="secondary" className="text-[10px]">
                  {__graphText(($) => $['graph-local-relationship-edit'])}
                </Badge>
              ) : null}
            </div>
            {current.summary.lines.length > 0 ? (
              <div className="flex flex-col gap-1.5 border-t border-border pt-2">
                {current.summary.lines.map((line, index) => (
                  <p key={index} className="m-0 text-xs leading-relaxed whitespace-pre-wrap text-foreground">
                    {line}
                  </p>
                ))}
              </div>
            ) : null}
            {current.summary.note ? (
              <p className="m-0 border-t border-border pt-2 text-[11px] whitespace-pre-wrap text-muted-foreground">
                {current.summary.note}
              </p>
            ) : null}
          </div>

          {current.edit ? (
            <Button type="button" variant="outline" size="sm" id="edit-pair" className="edit-profile w-full" onClick={current.edit}>
              <GitCompareArrows data-icon="inline-start" />
              {__graphText(($) => $['graph-edit-relationship'])}
            </Button>
          ) : null}

          {current.hidden ? (
            <p className={cn('m-0', conditionClass)}>
              {__graphText(
                ($) => $['graph-hidden-local-relationships-can-be-viewed-and-edited-when-spoilers-are-enabled'],
              )}
            </p>
          ) : null}

          <ClaimSections sections={current.sections} relation />

          {current.people.length > 0 ? (
            <section className="detail-section flex flex-col gap-2">
              <Separator />
              <div className="flex flex-col gap-1.5 pt-1">
                {current.people.map((person) => (
                  <Button
                    key={person.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    className="relation-button w-full justify-between text-xs"
                    onClick={person.show}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <UserRound className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      <span className="truncate">{person.name}</span>
                    </span>
                    <ArrowRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </Button>
                ))}
              </div>
            </section>
          ) : null}
        </>
      ) : null}

      {current?.type === 'person' ? (
        <>
          {/* Person Identity Hero */}
          <div className="flex flex-col gap-3">
            <span className="eyebrow text-[10px] font-medium tracking-[1.4px] text-muted-foreground uppercase">
              {__graphText(($) => $['graph-character-profile'])}
            </span>
            <div className="flex items-start gap-3.5">
              <img
                className="detail-avatar block size-14 shrink-0 rounded-full object-cover ring-2 ring-border"
                src={current.avatar}
                alt={localizedGraphName(current, i18n.language)}
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <h2 className="m-0 text-xl leading-tight font-semibold text-foreground [overflow-wrap:anywhere]">
                  {localizedGraphName(current, i18n.language)}
                </h2>
                <p className="role m-0 text-xs leading-relaxed text-muted-foreground select-text">{current.role}</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={current.labelValues?.version ? 'success' : 'secondary'} className="pill text-[11px]">
                {current.labelKey ? __graphText(current.labelKey, current.labelValues) : current.label}
              </Badge>
            </div>
            {current.edit ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                id="edit-profile"
                className="edit-profile w-full"
                onClick={current.edit}
              >
                <Pencil data-icon="inline-start" />
                {__graphText(($) => $['graph-edit-information'])}
              </Button>
            ) : null}
          </div>

          {current.lines.length > 0 ? (
            <div className="flex flex-col gap-2">
              {current.lines.map((line, index) => (
                <p key={index} className={cn('m-0', lineStyle(line.className))}>
                  {line.text}
                </p>
              ))}
            </div>
          ) : null}

          <ClaimSections sections={current.sections} />

          {/* Must remain a direct child of #detail-content for profile-edit verification */}
          {current.original ? (
            <details className="original-claim rounded-lg border border-border bg-(--surface-subtle) p-3 text-xs">
              <summary className="flex cursor-pointer list-none items-center gap-1.5 font-medium text-primary">
                <ChevronRight className="size-3.5 shrink-0 transition-transform" aria-hidden="true" />
                <span>{__graphText(($) => $['graph-all-pack-data-including-hidden-entries'])}</span>
              </summary>
              <div className="mt-2.5 flex flex-col gap-2.5 border-t border-border pt-2.5">
                <p className="m-0 text-xs font-medium text-muted-foreground">{current.original.heading}</p>
                {current.original.claims.map((claim) => (
                  <div key={claim.id} className="claim rounded-md border border-border bg-card p-3">
                    <ClaimContent claim={claim} />
                  </div>
                ))}
              </div>
            </details>
          ) : null}

          <section className="detail-section flex flex-col gap-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
                {__graphText(($) => $['graph-relationships'])}
              </h3>
              <Badge variant="secondary" className="px-1.5 py-0 text-[10px] tabular-nums">
                {current.related.length}
              </Badge>
            </div>
            <div className="flex flex-col gap-2">
              {current.related.map((item) => (
                <RelatedRow key={item.edge} item={item} language={i18n.language} />
              ))}
            </div>
          </section>

          {current.canon ? (
            <div key={current.id} className="contents">
              <CanonIndex canon={current.canon} />
            </div>
          ) : null}
        </>
      ) : null}
    </div>
  );
});

export const GraphEvidenceContent = memo(function GraphEvidenceContent() {
  const __graphText = useGraphText();
  const item = evidence.useSnapshot();
  return (
    <div id="evidence-content" className="flex flex-col gap-2 text-xs leading-relaxed select-text">
      {item?.error ? (
        <p className="m-0 text-destructive">{item.error}</p>
      ) : item?.title ? (
        <>
          <p className={cn('m-0 font-medium', sourceMetaClass)}>{item.title}</p>
          <p className="m-0 whitespace-pre-wrap text-foreground">{`${item.actor ? `${item.actor}：` : ''}${item.text}`}</p>
          {item.ja ? <p className={cn('m-0 whitespace-pre-wrap', sourceMetaClass)}>{item.ja}</p> : null}
          {item.locations ? (
            <>
              <p className={cn('m-0', conditionClass)}>
                {__graphText(
                  ($) =>
                    $[
                      'graph-event-locations-indicate-local-references-only-complete-call-conditions-reachability-and-asynchronous-state-still-need-review'
                    ],
                )}
              </p>
              {item.locations.map((location, index) => (
                <pre
                  key={index}
                  className="m-0 overflow-x-auto rounded-md border border-border bg-card p-2 text-[11px] whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]"
                >
                  {JSON.stringify(location, null, 2)}
                </pre>
              ))}
            </>
          ) : null}
        </>
      ) : (
        <Skeleton label={__graphText(($) => $['graph-loading-local-source'])} />
      )}
    </div>
  );
});

export const graphDetailsView = {
  detail: detail.publish,
  evidence: evidence.publish,
  reset() {
    detail.publish(null);
    evidence.publish(null);
  },
};

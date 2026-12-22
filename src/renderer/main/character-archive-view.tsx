import { cn } from '../shared/ui/utils';
import { Toolbar, EmptyState } from '../shared/ui/page-layout';
import { translateArchiveError, useArchiveTranslation, type ArchiveSelector } from '../shared/archive-text';
import { PageSkeleton, Skeleton } from '../shared/ui/skeleton';
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, UserRound } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import { Action, Button } from '../shared/ui/button';
import { ScrollArea } from '../shared/ui/scroll-area';
import { WindowSelect } from '../shared/ui/window-select';
import { SegmentedControl } from '../shared/ui/segmented-control';

type SelectAction = () => void;
type Related = { id: string; label: string; show: SelectAction; guidance?: boolean };
type Entry = {
  id: string;
  title: string;
  text: string;
  condition?: string;
  category?: string;
  relation?: { id: string; role: string };
  select: SelectAction;
};
type Content = {
  rows: Entry[];
  empty?: string;
  categoryLabel?: string;
  relationshipMap?: { name: string; center?: Entry };
  failed?: SelectAction;
};
type Evidence = { actor?: string; zhHans?: string; ja?: string; zhHant?: string; en?: string };
type Detail = {
  item: Entry;
  origin: string;
  context?: { premise: string; review?: { instruction: string; reviewNote: string }; facts: Related[] };
  related: Related[];
  topics: Related[];
  notes: string[];
  source?: { path: string; external?: boolean; act: (kind: string) => Promise<void> };
  evidence: { ids: string[]; read: (id: string) => Promise<{ row?: Evidence; error?: string }> };
  document?: { text?: string; error?: string; errorSelector?: ArchiveSelector };
  close: SelectAction;
};
type Navigation = {
  mode: string;
  category: string;
  categories: [string, string][];
  select: (category: string) => void;
  switchMode: (mode: string) => void;
  reload: SelectAction;
  openGraph?: SelectAction;
  warnings: string;
};
export const archiveView = {
  content: createWindowView<Content | null>(null),
  detail: createWindowView<Detail | null>(null),
  nav: createWindowView<Navigation | null>(null),
};

export function ArchiveNavigation() {
  const { t } = useArchiveTranslation();
  const data = archiveView.nav.useSnapshot();
  return (
    <>
      {data && (
        <Toolbar className="ba-actions">
          <WindowSelect
            id="ba-view"
            aria-label={t(($) => $['archive-view-label'])}
            value={data.mode}
            onChange={(event) => data.switchMode(event.currentTarget.value)}
          >
            <option value="effective">{t(($) => $['archive-view-effective'])}</option>
            <option value="original">{t(($) => $['archive-view-original'])}</option>
          </WindowSelect>
          <Button type="button" size="compact" variant="ghost" onClick={data.reload}>
            {t(($) => $['archive-reload'])}
          </Button>
          {data.openGraph && (
            <Button type="button" size="compact" variant="ghost" onClick={data.openGraph}>
              {t(($) => $['archive-open-relationship-graph'])}
            </Button>
          )}
        </Toolbar>
      )}
      {data && (
        <p id="ba-warnings" className="col-span-full text-caption text-warning empty:hidden">
          {data.warnings}
        </p>
      )}
      <SegmentedControl
        as="nav"
        id="ba-nav"
        className="col-span-full basis-full"
        value={data?.category}
        hidden={!data}
        aria-label={t(($) => $['archive-categories-label'])}
      >
        {data?.categories.map(([id, title]) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant="ghost"
            data-category={id}
            aria-pressed={id === data.category}
            onClick={() => data.select(id)}
          >
            {title}
          </Button>
        ))}
      </SegmentedControl>
    </>
  );
}

function ArchiveEntry({
  item,
  selected,
  close,
  supportingText,
  category,
  person,
}: {
  item: Entry;
  selected: boolean;
  close?: SelectAction;
  supportingText?: string;
  category?: string;
  person?: string;
}) {
  return (
    <Action
      type="button"
      className={cn(
        'ba-card grid h-auto w-full min-w-0 items-center gap-row border bg-transparent px-panel py-row text-start whitespace-normal text-foreground',
        person && 'ba-relation-node',
      )}
      data-entry={item.id}
      data-person={person}
      aria-expanded={selected}
      aria-controls="ba-detail"
      onClick={selected && close ? close : item.select}
    >
      <span className="ba-card-copy grid min-w-0 gap-tight">
        <span className="ba-card-title text-reading">{item.title}</span>
        {supportingText && supportingText !== item.title && (
          <span className="ba-card-summary overflow-hidden whitespace-pre-line text-muted-foreground text-caption line-clamp-2">
            {supportingText}
          </span>
        )}
        {item.condition && (
          <span className="ba-card-condition text-muted-foreground text-micro">{item.condition}</span>
        )}
        {category && (
          <span className="ba-card-category text-muted-foreground text-micro">{category}</span>
        )}
      </span>
      <ChevronRight className="ba-card-arrow size-4 text-muted-foreground" aria-hidden="true" />
    </Action>
  );
}

export function ArchiveContent() {
  const { t } = useArchiveTranslation();
  const data = archiveView.content.useSnapshot();
  const category = archiveView.nav.useSnapshot()?.category;
  const detail = archiveView.detail.useSnapshot();
  const selected = detail?.item.id;
  return (
    <div key={category} id="ba-content" className="platform-enter">
      {data && (
        <>
          {data.empty && <EmptyState className="ba-empty">{data.empty}</EmptyState>}
          {data.failed && (
            <Button variant="ghost" type="button" onClick={data.failed}>
              {t(($) => $['archive-reload'])}
            </Button>
          )}
          {data.relationshipMap ? (
            <section
              className="ba-relation-map p-field rounded-panel bg-card border border-border"
              aria-label={t(($) => $['archive-relationship-map-label'], { name: data.relationshipMap.name })}
            >
              <div className="ba-relation-root flex items-center gap-control min-w-0 text-reading">
                <span className="ba-relation-root-icon grid place-items-center size-action flex-none rounded-control bg-selection text-primary">
                  <UserRound aria-hidden="true" />
                </span>
                {data.relationshipMap.center ? (
                  <Action
                    type="button"
                    className="ba-relation-subject flex items-center gap-tight [overflow-wrap:anywhere] rounded-control min-w-0 px-control py-tight"
                    data-entry={data.relationshipMap.center.id}
                    aria-expanded={selected === data.relationshipMap.center.id}
                    aria-controls="ba-detail"
                    onClick={
                      selected === data.relationshipMap.center.id ? detail.close : data.relationshipMap.center.select
                    }
                  >
                    {data.relationshipMap.name}
                    <ChevronRight aria-hidden="true" />
                  </Action>
                ) : (
                  <span>{data.relationshipMap.name}</span>
                )}
              </div>
              <ul className="ba-relation-branches grid pt-compact list-none">
                {data.rows.map((item) => (
                  <li key={item.id} data-selected={selected === item.id}>
                    <ArchiveEntry
                      item={item}
                      selected={selected === item.id}
                      close={detail?.close}
                      supportingText={item.relation?.role}
                      person={item.relation?.id}
                    />
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <div className="ba-cards grid rounded-panel bg-card border border-border">
              {data.rows.map((item) => (
                <Fragment key={item.id}>
                  <ArchiveEntry
                    item={item}
                    selected={selected === item.id}
                    close={detail?.close}
                    supportingText={item.text}
                    category={item.category === data.categoryLabel ? undefined : item.category}
                  />
                </Fragment>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ArchiveEvidence({ id, read }: { id: string; read: Detail['evidence']['read'] }) {
  const { t } = useArchiveTranslation();
  const [row, setRow] = useState<Evidence | null>(null);
  const [pending, setPending] = useState(false);
  const [status, setStatus] = useState<{ type: 'loading' | 'error'; message?: string } | null>(null);
  async function load() {
    if (row || pending) return;
    setPending(true);
    setStatus({ type: 'loading' });
    try {
      const result = await read(id);
      if (result.error) throw Error(result.error);
      setRow(result.row);
      setStatus(null);
    } catch (error) {
      setStatus({ type: 'error', message: (error as Error).message || undefined });
    } finally {
      setPending(false);
    }
  }
  return (
    <details
      className="ba-evidence py-control text-micro border-t border-border"
      onToggle={(event) => {
        if (event.currentTarget.open) void load();
      }}
    >
      <summary>{id}</summary>
      <div>
        {row ? (
          <>
            <p>
              {t(($) => $['archive-evidence-speaker'], {
                name: row.actor || t(($) => $['archive-evidence-unrecorded']),
              })}
            </p>
            {Object.entries({
              zhHans: t(($) => $['archive-evidence-simplified-chinese']),
              ja: t(($) => $['archive-evidence-japanese']),
              zhHant: t(($) => $['archive-evidence-traditional-chinese']),
              en: t(($) => $['archive-evidence-english']),
            }).map(
              ([key, label]) =>
                row[key] && (
                  <div key={key}>
                    <h4>{label}</h4>
                    <p className="select-text">{row[key]}</p>
                  </div>
                ),
            )}
          </>
        ) : status?.type === 'loading' ? (
          <Skeleton label={t(($) => $['archive-evidence-loading'])} />
        ) : status?.message ? (
          translateArchiveError(status.message)
        ) : status?.type === 'error' ? (
          t(($) => $['archive-evidence-read-failed'])
        ) : (
          ''
        )}
      </div>
    </details>
  );
}

function ArchiveFileAction({
  label,
  external,
  action,
}: {
  label: string;
  external?: boolean;
  action: () => Promise<void>;
}) {
  const { t } = useArchiveTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="outline"
      disabled={!external || busy}
      title={external ? t(($) => $['archive-source-action-label']) : t(($) => $['archive-read-inside-page'])}
      onClick={async () => {
        setBusy(true);
        try {
          await action();
        } finally {
          setBusy(false);
        }
      }}
    >
      {label}
    </Button>
  );
}

function ArchiveDocument({ text, error, errorSelector }: NonNullable<Detail['document']>) {
  const { t } = useArchiveTranslation();
  return (
    <div className="ba-document select-text mt-panel border-t border-border">
      {(errorSelector ? t(errorSelector) : error ? translateArchiveError(error) : '') ||
        (text === undefined ? (
          <PageSkeleton layout="article" label={t(($) => $['archive-loading-document'])} />
        ) : (
          text.split(/\r?\n/).map((line, index) => {
            if (!line.trim()) return null;
            const heading = /^(#{1,6})\s+(.+)$/.exec(line);
            const Tag = heading ? (['h2', 'h3', 'h4'] as const)[Math.min(heading[1].length - 1, 2)] : 'p';
            return (
              <Tag key={index} className={/^[-*]\s/.test(line) ? 'ba-doc-bullet' : undefined}>
                {heading ? heading[2] : line}
              </Tag>
            );
          })
        ))}
    </div>
  );
}

export function ArchiveDetail() {
  const { t } = useArchiveTranslation();
  const active = archiveView.detail.useSnapshot();
  const last = useRef(active);
  useLayoutEffect(() => {
    if (active) last.current = active;
  }, [active]);
  const data = active ?? last.current;
  return (
    <div
      id="ba-detail"
      className="ba-detail flex scroll-mt-panel flex-col rounded-panel border border-border bg-card p-inset text-card-foreground"
      tabIndex={-1}
      hidden={!active}
      data-open={!!active}
      inert={!active}
      aria-labelledby="ba-detail-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && data) {
          event.stopPropagation();
          data.close();
        }
      }}
    >
      {data && (
        <Fragment>
          <div className="ba-detail-heading shrink-0 flex items-start justify-between gap-x-panel gap-y-control pb-row mb-field flex-wrap border-b border-border">
            <div>
              <small>{data.origin}</small>
              <h2 id="ba-detail-title">{data.item.title}</h2>
            </div>
            <Button type="button" size="sm" variant="ghost" className="ba-close flex-none" onClick={data.close}>
              {t(($) => $['archive-detail-close'])}
            </Button>
          </div>
          <ScrollArea
            key={data.item.id}
            viewport={{
              role: 'region',
              'aria-labelledby': 'ba-detail-title',
              className: 'overscroll-contain px-tight',
            }}
          >
            {data.context && (
              <>
                <h3>{t(($) => $['archive-detail-companion-settings'])}</h3>
                <p className="select-text">{data.context.premise}</p>
                {data.context.review && (
                  <>
                    <h3>{t(($) => $['archive-detail-review-progress'])}</h3>
                    <p className="select-text">{data.context.review.instruction}</p>
                    <p className="ba-condition select-text pl-row border-l-2 text-foreground">
                      {data.context.review.reviewNote}
                    </p>
                  </>
                )}
                {data.context.facts.map((row) => (
                  <Button
                    key={row.id}
                    type="button"
                    variant="ghost"
                    className="ba-related ba-player-guidance"
                    onClick={row.show}
                  >
                    {row.label}
                  </Button>
                ))}
                <h3>{t(($) => $['archive-detail-historical-description'])}</h3>
              </>
            )}
            <p className="ba-full-text select-text whitespace-pre-wrap">{data.item.text}</p>
            {data.evidence.ids.length > 0 && (
              <p className="ba-path select-text break-all text-detail text-muted-foreground">
                {t(($) => $['archive-entry-id'], { id: data.item.id })}
              </p>
            )}
            {data.item.condition && (
              <p className="ba-condition select-text pl-row border-l-2 text-foreground">{data.item.condition}</p>
            )}
            {data.notes.map((note) => (
              <p className="mt-compact mb-field text-caption text-muted-foreground" key={note}>
                {note}
              </p>
            ))}
            {data.related.length > 0 && <h3>{t(($) => $['archive-detail-related-facts'])}</h3>}
            {[...data.related, ...data.topics].map((item) => (
              <Button key={item.id} type="button" variant="ghost" className="ba-related" onClick={item.show}>
                {item.label}
              </Button>
            ))}
            {data.evidence.ids.length > 0 && <h3>{t(($) => $['archive-detail-evidence-sources'])}</h3>}
            {data.evidence.ids.map((id) => (
              <div key={id} className="contents">
                <ArchiveEvidence id={id} read={data.evidence.read} />
              </div>
            ))}
            {data.source && (
              <>
                <p className="ba-path select-text break-all text-detail text-muted-foreground">{data.source.path}</p>
                <Toolbar className="ba-actions">
                  <ArchiveFileAction
                    label={t(($) => $['archive-detail-open-source'])}
                    external={data.source.external}
                    action={() => data.source.act('open')}
                  />
                  <ArchiveFileAction
                    label={t(($) => $['archive-detail-reveal-source'])}
                    external={data.source.external}
                    action={() => data.source.act('reveal')}
                  />
                </Toolbar>
              </>
            )}
            {data.document && <ArchiveDocument {...data.document} />}
          </ScrollArea>
        </Fragment>
      )}
    </div>
  );
}

export const archivePresentation = {
  content: archiveView.content.publish,
  detail: archiveView.detail.publish,
  focusDetail: archiveView.detail.publishSync,
  nav: archiveView.nav.publish,
};

declare global {
  interface Window {
    renderCharacterArchive: typeof archivePresentation;
  }
}

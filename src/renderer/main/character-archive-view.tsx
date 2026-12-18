import { translateArchiveError, useArchiveTranslation, type ArchiveSelector } from '../shared/archive-text';
import { PageSkeleton, Skeleton } from '../shared/ui/skeleton';
import { Fragment, useLayoutEffect, useRef, useState } from 'react';
import { ChevronRight, UserRound } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import { Action, Button } from '../shared/ui/button';
import { ScrollArea } from '../shared/ui/scroll-area';
import { NativeSelect } from '../shared/ui/native-select';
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
  openGraph: SelectAction;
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
        <div className="ba-actions flex gap-[6px] flex-wrap">
          <NativeSelect
            id="ba-view"
            aria-label={t(($) => $['archive-view-label'])}
            value={data.mode}
            onChange={(event) => data.switchMode(event.currentTarget.value)}
          >
            <option value="effective">{t(($) => $['archive-view-effective'])}</option>
            <option value="original">{t(($) => $['archive-view-original'])}</option>
          </NativeSelect>
          <Button type="button" variant="ghost" onClick={data.reload}>
            {t(($) => $['archive-reload'])}
          </Button>
          <Button type="button" variant="ghost" onClick={data.openGraph}>
            {t(($) => $['archive-open-relationship-graph'])}
          </Button>
        </div>
      )}
      {data && (
        <p
          id="ba-warnings"
          className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground col-span-full empty:hidden"
        >
          {data.warnings}
        </p>
      )}
      <SegmentedControl
        as="nav"
        id="ba-nav"
        className="col-span-full"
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
      className={
        person
          ? 'ba-card ba-relation-node grid grid-cols-[minmax(0,_1fr)_auto] items-center gap-[10px] w-full h-auto text-start [overflow-wrap:anywhere] min-w-0 p-[10px_14px] border bg-transparent text-foreground whitespace-normal cursor-pointer'
          : 'ba-card grid grid-cols-[minmax(0,_1fr)_auto] items-center gap-[10px] w-full h-auto text-start [overflow-wrap:anywhere] min-w-0 p-[10px_14px] border bg-transparent text-foreground whitespace-normal cursor-pointer'
      }
      data-entry={item.id}
      data-person={person}
      aria-expanded={selected}
      aria-controls="ba-detail"
      onClick={selected && close ? close : item.select}
    >
      <span className="ba-card-copy grid min-w-0 gap-[3px]">
        <span className="ba-card-title font-[650] leading-[1.45] text-[14px]">{item.title}</span>
        {supportingText && supportingText !== item.title && (
          <span className="ba-card-summary overflow-hidden leading-[1.6] whitespace-pre-line text-muted-foreground text-[12px] line-clamp-2">
            {supportingText}
          </span>
        )}
        {item.condition && (
          <span className="ba-card-condition text-muted-foreground text-[11px] leading-[1.45]">{item.condition}</span>
        )}
        {category && (
          <span className="ba-card-category text-muted-foreground text-[11px] leading-[1.45]">{category}</span>
        )}
      </span>
      <ChevronRight className="ba-card-arrow size-[16px] text-muted-foreground" aria-hidden="true" />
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
          {data.empty && <p className="ba-empty p-[25px] text-muted-foreground">{data.empty}</p>}
          {data.failed && (
            <Button variant="ghost" type="button" onClick={data.failed}>
              {t(($) => $['archive-reload'])}
            </Button>
          )}
          {data.relationshipMap ? (
            <section
              className="ba-relation-map p-[12px] rounded-(--radius) bg-card border border-border"
              aria-label={t(($) => $['archive-relationship-map-label'], { name: data.relationshipMap.name })}
            >
              <div className="ba-relation-root flex items-center gap-[8px] min-w-0 font-[600] text-[14px]">
                <span className="ba-relation-root-icon grid place-items-center w-[32px] h-[32px] flex-none rounded-[8px] bg-(--selection) text-primary">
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
              <ul className="ba-relation-branches grid p-[6px_0_0] m-[0_0_0_15px] list-none">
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
            <div className="ba-cards grid rounded-(--radius) bg-card border border-border">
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
      className="ba-evidence p-[8px_0] text-[11px] border-t border-border"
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
      variant="ghost"
      className="secondary"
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
    <div className="ba-document select-text mt-[17px] border-t border-border">
      {(errorSelector ? t(errorSelector) : error ? translateArchiveError(error) : '') ||
        (text === undefined
          ? <PageSkeleton layout="article" label={t(($) => $['archive-loading-document'])} />
          : text.split(/\r?\n/).map((line, index) => {
              if (!line.trim()) return null;
              const heading = /^(#{1,6})\s+(.+)$/.exec(line);
              const Tag = heading ? (['h2', 'h3', 'h4'] as const)[Math.min(heading[1].length - 1, 2)] : 'p';
              return (
                <Tag key={index} className={/^[-*]\s/.test(line) ? 'ba-doc-bullet' : undefined}>
                  {heading ? heading[2] : line}
                </Tag>
              );
            }))}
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
      className="ba-detail flex flex-col max-h-[75dvh] border border-border bg-card p-[17px] scroll-mt-[95px] [overflow-wrap:anywhere]"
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
          <div className="ba-detail-heading shrink-0 flex items-start justify-between gap-[8px_14px] pb-[10px] mb-[12px] flex-wrap border-b border-border">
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
            viewport={{ role: 'region', 'aria-labelledby': 'ba-detail-title', className: 'overscroll-contain px-1' }}
          >
            {data.context && (
              <>
                <h3>{t(($) => $['archive-detail-companion-settings'])}</h3>
                <p className="select-text">{data.context.premise}</p>
                {data.context.review && (
                  <>
                    <h3>{t(($) => $['archive-detail-review-progress'])}</h3>
                    <p className="select-text">{data.context.review.instruction}</p>
                    <p className="ba-condition select-text pl-[10px] border-l-[2px] text-foreground">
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
              <p className="ba-path select-text break-all text-[10px]! text-muted-foreground">
                {t(($) => $['archive-entry-id'], { id: data.item.id })}
              </p>
            )}
            {data.item.condition && (
              <p className="ba-condition select-text pl-[10px] border-l-[2px] text-foreground">{data.item.condition}</p>
            )}
            {data.notes.map((note) => (
              <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground" key={note}>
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
                <p className="ba-path select-text break-all text-[10px]! text-muted-foreground">{data.source.path}</p>
                <div className="ba-actions flex gap-[6px] flex-wrap">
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
                </div>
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

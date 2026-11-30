import { useGraphText, type GraphSelector } from '../shared/graph-text';
import { useState } from 'react';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { localizedGraphName } from '../shared/graph-display.mts';
import { useTranslation } from 'react-i18next';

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
const sourceStyle = 'source mt-5 border-t border-border pt-3 text-[10px] leading-[1.8] text-muted-foreground';
const noticeStyle =
  'relationship-notice border-l-[3px] border-border bg-(--warning-soft) p-[10px] text-[12px] leading-[1.8]';
const sourceButtonStyle =
  'source-button mt-[6px] mr-1 inline-block max-w-full border-border bg-card px-[7px] py-[5px] text-left text-[11px] text-foreground [overflow-wrap:anywhere]';
const relationButtonStyle =
  'relation-button flex w-full items-center justify-between rounded-(--radius) border-0 border-b border-border bg-transparent px-0 py-[9px] text-left text-[12px]';
const lineStyle = (name?: string) =>
  name === 'source'
    ? sourceStyle
    : name === 'relationship-notice'
      ? noticeStyle
      : name === 'condition'
        ? 'condition mt-2! text-[11px]! text-foreground'
        : name;

function Sources({ sources }: { sources: Source[] }) {
  return sources.map((source) => (
    <Button key={source.id} variant="ghost" type="button" className={sourceButtonStyle} onClick={source.show}>
      {source.label}
    </Button>
  ));
}

function ClaimContent({ claim }: { claim: Claim }) {
  const __graphText = useGraphText();
  return (
    <>
      {claim.title && <strong>{claim.title}</strong>}
      {claim.context
        ?.filter((line) => line.className !== 'condition')
        .map((line, index) => (
          <p key={index} className={lineStyle(line.className)}>
            {line.text}
          </p>
        ))}
      <p className="select-text">{claim.text}</p>
      {claim.context
        ?.filter((line) => line.className === 'condition')
        .map((line, index) => (
          <p key={index} className="condition select-text mt-2! text-[11px]! text-foreground">
            {line.text}
          </p>
        ))}
      <Sources sources={claim.sources} />
      {claim.original && (
        <details className="original-claim my-4 text-[12px]">
          <summary>{__graphText(($) => $['graph-view-original-pack-text-and-sources'])}</summary>
          <ClaimContent claim={claim.original} />
        </details>
      )}
    </>
  );
}

function ClaimSections({ sections, relation }: { sections: Section[]; relation?: boolean }) {
  const text = useGraphText();
  return sections.map((section, index) => (
    <section key={index} className="detail-section mt-6">
      <h3>{typeof section.heading === 'function' ? text(section.heading) : section.heading}</h3>
      {section.claims.map((claim) => (
        <div key={claim.id} className={relation ? undefined : 'claim mt-3 mb-[18px]'}>
          <ClaimContent claim={claim} />
        </div>
      ))}
    </section>
  ));
}

function CanonIndex({ canon }: { canon: Canon }) {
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
      setRows((prior: Citation[]) => [...prior, ...page.items]);
      setOffset(page.next);
    } catch (error) {
      canon.error((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="detail-section mt-6">
      <h3>{__graphText(($) => $['graph-source-quotation-index-entries'], { count: canon.count })}</h3>
      <p className="condition mt-2! text-[11px]! text-foreground">
        {__graphText(
          ($) =>
            $[
              'graph-the-following-quotations-are-indexed-under-the-original-speaker-label-dynamic-conditions-and-speaker-attribution-still-require-review'
            ],
        )}
      </p>
      <div>
        {rows.map((item: Citation) => (
          <details className="claim mt-3 mb-[18px]" key={item.id}>
            <summary>{`${item.id} · ${item.actor}`}</summary>
            <p className="select-text">{item.text}</p>
            <p className={`${sourceStyle} select-text`}>{item.ja}</p>
            <p className="condition mt-2! text-[11px]! text-foreground">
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
              <pre key={index} className={`${sourceStyle} select-text`}>
                {JSON.stringify(location, null, 2)}
              </pre>
            ))}
          </details>
        ))}
      </div>
      {offset !== null && (
        <Button variant="ghost" type="button" disabled={busy || !canon.enabled} onClick={() => void read()}>
          {!canon.enabled
            ? __graphText(($) => $['graph-enable-spoilers-to-read'])
            : rows.length
              ? __graphText(($) => $['graph-load-next-20'])
              : __graphText(($) => $['graph-load-original-quotations-and-conditions'])}
        </Button>
      )}
    </section>
  );
}

export function GraphDetailContent() {
  const __graphText = useGraphText();
  const { i18n } = useTranslation();
  const current = detail.useSnapshot();
  return (
    <div id="detail-content" className={current?.type === 'empty' ? 'empty-detail' : undefined}>
      {current?.type === 'error' && <p>{current.message}</p>}
      {current?.type === 'background' && (
        <>
          <h2>{current.title}</h2>
          <ClaimContent claim={current.claim} />
        </>
      )}
      {current?.type === 'empty' && (
        <>
          <span className="eyebrow m-0 mb-[5px] text-[10px] tracking-[1.6px] text-muted-foreground uppercase">
            {'FOLLOW THE CONNECTIONS'}
          </span>
          <h2>{__graphText(($) => $['graph-every-person-is-a-starting-point'])}</h2>
          <p>
            {__graphText(
              ($) =>
                $[
                  'graph-browse-the-category-overview-then-select-a-person-to-enter-the-3d-relationship-graph-connections-between-related-people-remain-visible'
                ],
            )}
          </p>
          <p>{current.coverage || __graphText(($) => $['graph-loading-archived-information'])}</p>
          <p>
            {__graphText(
              ($) =>
                $[
                  'graph-people-in-the-graph-are-not-necessarily-installed-as-runnable-companions-missing-relationships-are-not-inferred'
                ],
            )}
          </p>
        </>
      )}
      {current?.type === 'relation' && (
        <>
          <div className="relation-summary select-text max-h-[320px] max-w-[380px] overflow-hidden text-[12px] leading-[1.7] [overflow-wrap:anywhere]">
            <strong>{current.summary.title}</strong>
            <p>{current.summary.label}</p>
            <small>{current.summary.category}</small>
            {current.summary.lines.map((line, index) => (
              <p key={index}>{line}</p>
            ))}
            {current.summary.note && <p>{current.summary.note}</p>}
            {current.summary.edited && <small>{__graphText(($) => $['graph-local-relationship-edit'])}</small>}
          </div>
          {current.edit && (
            <Button
              type="button"
              variant="ghost"
              id="edit-pair"
              className="edit-profile mt-[14px] block w-full border-border bg-card"
              onClick={current.edit}
            >
              {__graphText(($) => $['graph-edit-relationship'])}
            </Button>
          )}
          {current.hidden && (
            <p className="condition mt-2! text-[11px]! text-foreground">
              {__graphText(
                ($) => $['graph-hidden-local-relationships-can-be-viewed-and-edited-when-spoilers-are-enabled'],
              )}
            </p>
          )}
          <span className="eyebrow m-0 mb-[5px] text-[10px] tracking-[1.6px] text-muted-foreground uppercase">
            {__graphText(($) => $['graph-relation-connections'])}
          </span>
          <h2>{current.summary.title}</h2>
          <ClaimSections sections={current.sections} relation />
          {current.people.map((person) => (
            <Button key={person.id} type="button" variant="ghost" className={relationButtonStyle} onClick={person.show}>
              {person.name}
            </Button>
          ))}
        </>
      )}
      {current?.type === 'person' && (
        <>
          <span className="eyebrow m-0 mb-[5px] text-[10px] tracking-[1.6px] text-muted-foreground uppercase">
            {__graphText(($) => $['graph-character-profile'])}
          </span>
          <img
            className="detail-avatar mt-[18px] mb-3 block size-[66px] rounded-full"
            src={current.avatar}
            alt={localizedGraphName(current, i18n.language)}
          />
          <h2>{localizedGraphName(current, i18n.language)}</h2>
          <p className="role select-text m-0 mb-4 text-[12px] text-muted-foreground">{current.role}</p>
          <span className="pill inline-block rounded-[4px] bg-card px-2 py-1 text-[10px] text-foreground">
            {current.labelKey ? __graphText(current.labelKey, current.labelValues) : current.label}
          </span>
          {current.edit && (
            <Button
              type="button"
              variant="ghost"
              id="edit-profile"
              className="edit-profile mt-[14px] block w-full border-border bg-card"
              onClick={current.edit}
            >
              {__graphText(($) => $['graph-edit-information'])}
            </Button>
          )}
          {current.lines.map((line, index) => (
            <p key={index} className={lineStyle(line.className)}>
              {line.text}
            </p>
          ))}
          <ClaimSections sections={current.sections} />
          {current.original && (
            <details className="original-claim my-4 text-[12px]">
              <summary>{__graphText(($) => $['graph-all-pack-data-including-hidden-entries'])}</summary>
              <p>{current.original.heading}</p>
              {current.original.claims.map((claim) => (
                <div key={claim.id} className="claim mt-3 mb-[18px]">
                  <ClaimContent claim={claim} />
                </div>
              ))}
            </details>
          )}
          <section className="detail-section mt-6">
            <h3>{__graphText(($) => $['graph-relationships'])}</h3>
            {current.related.map((item) => (
              <div key={item.edge} className="contents">
                <Button
                  type="button"
                  variant="ghost"
                  className={relationButtonStyle}
                  data-related={item.id}
                  onClick={item.choose}
                >
                  <span>{localizedGraphName(item, i18n.language)}</span>
                  <small>{item.label + ' →'}</small>
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className={sourceButtonStyle}
                  data-relation={item.edge}
                  onClick={item.details}
                >
                  {__graphText(($) => $['graph-relationship-details-and-sources'])}
                </Button>
              </div>
            ))}
          </section>
          {current.canon && (
            <div key={current.id} className="contents">
              <CanonIndex canon={current.canon} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function GraphEvidenceContent() {
  const __graphText = useGraphText();
  const item = evidence.useSnapshot();
  return (
    <div id="evidence-content" className="select-text">
      {item?.error ||
        (item?.title ? (
          <>
            <p className={sourceStyle}>{item.title}</p>
            <p>{`${item.actor ? `${item.actor}：` : ''}${item.text}`}</p>
            {item.ja && <p className={sourceStyle}>{item.ja}</p>}
            {item.locations && (
              <>
                <p className="condition mt-2! text-[11px]! text-foreground">
                  {__graphText(
                    ($) =>
                      $[
                        'graph-event-locations-indicate-local-references-only-complete-call-conditions-reachability-and-asynchronous-state-still-need-review'
                      ],
                  )}
                </p>
                {item.locations.map((location, index) => (
                  <pre key={index} className={sourceStyle}>
                    {JSON.stringify(location, null, 2)}
                  </pre>
                ))}
              </>
            )}
          </>
        ) : (
          __graphText(($) => $['graph-loading-local-source'])
        ))}
    </div>
  );
}

export const graphDetailsView = {
  detail: detail.publish,
  evidence: evidence.publish,
  reset() {
    detail.publish(null);
    evidence.publish(null);
  },
};

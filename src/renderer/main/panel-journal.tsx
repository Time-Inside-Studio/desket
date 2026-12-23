import { EmptyState } from '../shared/ui/page-layout';
import { Fragment } from 'react';
import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCompanionText } from '../shared/companion-text';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Badge } from '../shared/ui/badge';
import { IconTooltipButton } from '../shared/ui/tooltip';

export type JournalViewMode = 'chat' | 'table';

type JournalRow = {
  id: string;
  role: string;
  text: string;
  time: number | null;
  kind: 'chat' | 'interaction' | 'event';
  context?: { channel?: string };
};
type Journal = { rows: JournalRow[]; name: string; copy: (text: string) => void };
export const journalView = createWindowView<Journal | null>(null);
export const recentEvents = createWindowView<{ time: number; text: string }[]>([]);

const kinds = {
  chat: ($) => $['companion-chat'],
  interaction: ($) => $['companion-interactions'],
  event: ($) => $['companion-relationship-events'],
};

function CopyEntry({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <IconTooltipButton
      variant="ghost"
      size="icon-xs"
      type="button"
      className="copy-entry shrink-0 text-muted-foreground hover:text-foreground"
      tooltip={label}
      ariaLabel={label}
      onClick={onClick}
    >
      <Copy className="size-3" />
    </IconTooltipButton>
  );
}

export function PanelJournal({ view = 'chat' }: { view?: JournalViewMode }) {
  const __companionText = useCompanionText();
  const { i18n } = useTranslation();
  const journal = journalView.useSnapshot();
  const entries = journal?.rows.map((row) => ({
    row,
    day:
      row.time === null
        ? __companionText(($) => $['companion-older-entry-time-not-recorded'])
        : new Date(row.time).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' }),
    shortTime:
      row.time === null
        ? __companionText(($) => $['companion-older-records'])
        : new Date(row.time).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' }),
    fullTime:
      row.time === null
        ? '—'
        : new Date(row.time).toLocaleString(i18n.language, {
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
          }),
    speaker:
      row.role === 'user'
        ? __companionText(($) => $['companion-you'])
        : row.role === 'event'
          ? __companionText(($) => $['companion-shared-memories'])
          : journal.name,
    kindLabel: `${row.context?.channel === 'qq' ? 'QQ / ' : ''}${__companionText(kinds[row.kind])}`,
  }));

  return (
    <ScrollArea
      className="journal-scroll flex-1"
      viewport={{
        id: 'messages',
        role: 'log',
        'aria-label': __companionText(($) => $['companion-complete-local-journal']),
        'aria-live': 'off',
        className: 'overscroll-contain py-field pr-field pl-tight [scrollbar-gutter:stable]',
      }}
    >
      {!entries?.length ? (
        <EmptyState className="journal-empty text-body leading-relaxed">
          {journal
            ? __companionText(($) => $['companion-this-page-is-empty-visit-the-desktop-to-chat-with'], {
                name: journal.name,
              })
            : __companionText(($) => $['companion-opening-notes'])}
        </EmptyState>
      ) : view === 'table' ? (
        <div className="journal-table-wrap overflow-x-auto rounded-panel border border-border bg-card shadow-raised">
          <table className="journal-table w-full border-collapse text-left text-body">
            <thead>
              <tr className="border-b border-border bg-surface-subtle text-micro font-medium text-muted-foreground">
                <th className="journal-time-column px-field py-control font-medium">时间</th>
                <th className="journal-speaker-column px-field py-control font-medium">角色</th>
                <th className="journal-kind-column px-field py-control font-medium">类型</th>
                <th className="px-field py-control font-medium">内容</th>
                <th className="journal-action-column px-control py-control text-right font-medium" aria-label="操作" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {entries.map(({ row, fullTime, speaker, kindLabel }) => (
                <tr
                  key={row.id}
                  data-id={row.id}
                  className={`journal-entry journal-table-row ${row.role} transition-colors hover:bg-secondary/50`}
                >
                  <td className="px-field py-control align-top text-caption whitespace-nowrap text-muted-foreground tabular-nums">
                    {fullTime}
                  </td>
                  <td className="px-field py-control align-top text-caption font-medium whitespace-nowrap text-foreground">
                    {speaker}
                  </td>
                  <td className="px-field py-control align-top whitespace-nowrap">
                    <Badge variant={row.role === 'user' ? 'secondary' : 'outline'} className="text-micro font-normal">
                      {kindLabel}
                    </Badge>
                  </td>
                  <td className="journal-table-content px-field py-control align-top whitespace-pre-wrap text-foreground select-text">
                    {row.text}
                  </td>
                  <td className="px-control py-compact align-top text-right">
                    <CopyEntry
                      label={__companionText(($) => $['companion-copy-full-text'])}
                      onClick={() => journal.copy(row.text)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="journal-chat-stream flex flex-col gap-control">
          {entries.map(({ row, day, shortTime, kindLabel }, index) => (
            <Fragment key={row.id}>
              {entries[index - 1]?.day !== day && (
                <div className="journal-day-divider sticky top-0 my-tight flex items-center justify-center py-tight">
                  <span className="rounded-full border border-border bg-card/90 px-row py-tight text-micro font-medium text-muted-foreground backdrop-blur-sm">
                    {day}
                  </span>
                </div>
              )}
              {row.role === 'event' ? (
                <article
                  className="journal-entry event journal-event mx-auto my-tight flex items-center gap-control rounded-full border border-border/80 bg-surface-subtle px-field py-tight text-caption text-muted-foreground"
                  data-id={row.id}
                >
                  <span className="select-text">{row.text}</span>
                  <time className="shrink-0 text-micro tabular-nums opacity-75">{shortTime}</time>
                </article>
              ) : (
                <div className={`journal-chat-row flex items-end gap-compact ${row.role}`}>
                  {row.role === 'user' && (
                    <CopyEntry
                      label={__companionText(($) => $['companion-copy-full-text'])}
                      onClick={() => journal.copy(row.text)}
                    />
                  )}
                  <article
                    className={`journal-entry journal-chat-bubble w-fit rounded-bubble border border-border bg-card px-field py-control shadow-bubble ${row.role}`}
                    data-id={row.id}
                  >
                    <p className="journal-bubble-content whitespace-pre-wrap text-reading text-foreground select-text">
                      {row.text}
                    </p>
                    <div className="journal-bubble-meta mt-tight flex items-center justify-end gap-compact text-micro text-muted-foreground">
                      {row.kind !== 'chat' || row.context?.channel === 'qq' ? <span>{kindLabel}</span> : null}
                      <time className="tabular-nums">{shortTime}</time>
                    </div>
                  </article>
                  {row.role !== 'user' && (
                    <CopyEntry
                      label={__companionText(($) => $['companion-copy-full-text'])}
                      onClick={() => journal.copy(row.text)}
                    />
                  )}
                </div>
              )}
            </Fragment>
          ))}
        </div>
      )}
    </ScrollArea>
  );
}

export function RecentEvents() {
  const entries = recentEvents.useSnapshot();
  const { i18n } = useTranslation();
  const text = useCompanionText();
  return (
    <div
      id="bond-events"
      className="journal my-control rounded-panel border border-border bg-card text-body text-card-foreground shadow-raised"
    >
      {!entries.length && (
        <EmptyState className="border-0 bg-surface-subtle p-field text-caption">
          {text(($) => $['companion-there-are-no-shared-moments-yet-take-your-time-together'])}
        </EmptyState>
      )}
      {entries.map((event, index) => (
        <p
          key={`${event.time}:${index}`}
        >{`${new Date(event.time).toLocaleDateString(i18n.language)} / ${event.text}`}</p>
      ))}
    </div>
  );
}

declare global {
  interface Window {
    renderPanelJournal: typeof journalView.publishSync;
    renderRecentEvents: typeof recentEvents.publish;
  }
}

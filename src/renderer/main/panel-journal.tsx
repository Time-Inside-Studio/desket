import { Fragment } from 'react';
import { Copy } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCompanionText } from '../shared/companion-text';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Badge } from '../shared/ui/badge';
import { Button } from '../shared/ui/button';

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
    kindLabel: `${row.context?.channel === 'qq' ? 'QQ · ' : ''}${__companionText(kinds[row.kind])}`,
  }));

  return (
    <ScrollArea
      className="min-h-[100px] flex-1"
      viewport={{
        id: 'messages',
        role: 'log',
        'aria-label': __companionText(($) => $['companion-complete-local-journal']),
        'aria-live': 'off',
        className: 'overscroll-contain py-3 pr-3 pl-0.5 [scrollbar-gutter:stable]',
      }}
    >
      {!entries?.length ? (
        <p className="journal-empty p-[60px_20px] text-center leading-[1.8] text-[13px] text-muted-foreground">
          {journal
            ? __companionText(($) => $['companion-this-page-is-empty-visit-the-desktop-to-chat-with'], {
                name: journal.name,
              })
            : __companionText(($) => $['companion-opening-notes'])}
        </p>
      ) : view === 'table' ? (
        <div className="journal-table-wrap overflow-x-auto rounded-(--radius) border border-border bg-card shadow-(--shadow-control)">
          <table className="journal-table w-full border-collapse text-left text-[12.5px]">
            <thead>
              <tr className="border-b border-border bg-(--surface-subtle) text-[11px] font-medium text-muted-foreground">
                <th className="w-[104px] px-3 py-2 font-medium">时间</th>
                <th className="w-[88px] px-3 py-2 font-medium">角色</th>
                <th className="w-[92px] px-3 py-2 font-medium">类型</th>
                <th className="px-3 py-2 font-medium">内容</th>
                <th className="w-[44px] px-2 py-2 text-right font-medium" aria-label="操作" />
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {entries.map(({ row, fullTime, speaker, kindLabel }) => (
                <tr
                  key={row.id}
                  data-id={row.id}
                  className={`journal-entry journal-table-row ${row.role} transition-colors hover:bg-secondary/50`}
                >
                  <td className="px-3 py-2 align-top text-[11.5px] whitespace-nowrap text-muted-foreground tabular-nums">
                    {fullTime}
                  </td>
                  <td className="px-3 py-2 align-top text-[12px] font-medium whitespace-nowrap text-foreground">
                    {speaker}
                  </td>
                  <td className="px-3 py-2 align-top whitespace-nowrap">
                    <Badge
                      variant={row.role === 'user' ? 'secondary' : 'outline'}
                      className="text-[10.5px] font-normal"
                    >
                      {kindLabel}
                    </Badge>
                  </td>
                  <td className="px-3 py-2 align-top leading-[1.6] whitespace-pre-wrap text-foreground [overflow-wrap:anywhere] select-text">
                    {row.text}
                  </td>
                  <td className="px-2 py-1.5 align-top text-right">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      type="button"
                      className="copy-entry text-muted-foreground hover:text-foreground"
                      title={__companionText(($) => $['companion-copy-full-text'])}
                      aria-label={__companionText(($) => $['companion-copy-full-text'])}
                      onClick={() => journal.copy(row.text)}
                    >
                      <Copy className="size-3" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="journal-chat-stream flex flex-col gap-2">
          {entries.map(({ row, day, shortTime, kindLabel }, index) => (
            <Fragment key={row.id}>
              {entries[index - 1]?.day !== day && (
                <div className="journal-day-divider sticky top-0 z-[1] my-1 flex items-center justify-center py-1">
                  <span className="rounded-full border border-border bg-card/90 px-2.5 py-0.5 text-[11px] font-medium text-muted-foreground backdrop-blur-sm">
                    {day}
                  </span>
                </div>
              )}
              {row.role === 'event' ? (
                <article
                  className="journal-entry event mx-auto my-0.5 flex max-w-[85%] items-center gap-2 rounded-full border border-border/80 bg-(--surface-subtle) px-3.5 py-1 text-[12px] text-muted-foreground"
                  data-id={row.id}
                >
                  <span className="select-text">{row.text}</span>
                  <time className="shrink-0 text-[10.5px] tabular-nums opacity-75">{shortTime}</time>
                </article>
              ) : (
                <div className={`journal-chat-row flex items-end gap-1.5 ${row.role}`}>
                  {row.role === 'user' && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      type="button"
                      className="copy-entry shrink-0 text-muted-foreground hover:text-foreground"
                      title={__companionText(($) => $['companion-copy-full-text'])}
                      aria-label={__companionText(($) => $['companion-copy-full-text'])}
                      onClick={() => journal.copy(row.text)}
                    >
                      <Copy className="size-3" />
                    </Button>
                  )}
                  <article className={`journal-entry journal-chat-bubble ${row.role}`} data-id={row.id}>
                    <p className="m-0 whitespace-pre-wrap text-[13.5px] leading-[1.68] text-foreground [overflow-wrap:anywhere] select-text">
                      {row.text}
                    </p>
                    <div className="journal-bubble-meta mt-1 flex items-center justify-end gap-1.5 text-[10.5px] text-muted-foreground">
                      {row.kind !== 'chat' || row.context?.channel === 'qq' ? <span>{kindLabel}</span> : null}
                      <time className="tabular-nums">{shortTime}</time>
                    </div>
                  </article>
                  {row.role !== 'user' && (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      type="button"
                      className="copy-entry shrink-0 text-muted-foreground hover:text-foreground"
                      title={__companionText(($) => $['companion-copy-full-text'])}
                      aria-label={__companionText(($) => $['companion-copy-full-text'])}
                      onClick={() => journal.copy(row.text)}
                    >
                      <Copy className="size-3" />
                    </Button>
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
      className="journal text-[12px] text-foreground m-[8px_0_10px]"
      data-empty-label={text(($) => $['companion-there-are-no-shared-moments-yet-take-your-time-together'])}
    >
      {entries.map((event, index) => (
        <p
          key={`${event.time}:${index}`}
        >{`${new Date(event.time).toLocaleDateString(i18n.language)} · ${event.text}`}</p>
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

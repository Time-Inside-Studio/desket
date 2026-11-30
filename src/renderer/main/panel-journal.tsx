import { useCompanionText } from '../shared/companion-text';
import { Fragment } from 'react';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { useTranslation } from 'react-i18next';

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

export function PanelJournal() {
  const __companionText = useCompanionText();
  const { i18n } = useTranslation();
  const journal = journalView.useSnapshot();
  const entries = journal?.rows.map((row) => ({
    row,
    day:
      row.time === null
        ? __companionText(($) => $['companion-older-entry-time-not-recorded'])
        : new Date(row.time).toLocaleDateString(i18n.language, { year: 'numeric', month: 'long', day: 'numeric' }),
  }));
  return (
    <ScrollArea
      className="min-h-[100px] flex-1"
      viewport={{
        id: 'messages',
        role: 'log',
        'aria-label': __companionText(($) => $['companion-complete-local-journal']),
        'aria-live': 'off',
        className: 'overscroll-contain p-[3px_13px_16px_2px] [scrollbar-gutter:stable]',
      }}
    >
      {entries?.map(({ row, day }, index) => (
        <Fragment key={row.id}>
          {entries[index - 1]?.day !== day && (
            <h2 className="journal-day sticky top-0 z-[1] bg-card p-[13px_0_8px] m-0 text-[11px] text-foreground tracking-[.5px]">
              {day}
            </h2>
          )}
          <article
            className={`journal-entry border-l-[2px] border-border p-[10px_16px_12px] m-[4px_0_12px] bg-card rounded-[0_3px_3px_0] ${row.role}`}
            data-id={row.id}
          >
            <div className="entry-meta flex items-center gap-[10px] text-[10px] text-muted-foreground">
              <strong>
                {row.role === 'user'
                  ? __companionText(($) => $['companion-you'])
                  : row.role === 'event'
                    ? __companionText(($) => $['companion-shared-memories'])
                    : journal.name}
              </strong>
              <time>
                {row.time === null
                  ? __companionText(($) => $['companion-older-records'])
                  : new Date(row.time).toLocaleTimeString(i18n.language, { hour: '2-digit', minute: '2-digit' })}
              </time>
              <span className="entry-kind text-foreground">{`${row.context?.channel === 'qq' ? 'QQ · ' : ''}${__companionText(kinds[row.kind])}`}</span>
              <Button
                variant="ghost"
                type="button"
                className="copy-entry min-h-[23px] ml-auto opacity-[.5] [font-size:10px] px-[5px] py-0 border-0 bg-transparent text-foreground"
                onClick={() => journal.copy(row.text)}
              >
                {__companionText(($) => $['companion-copy-full-text'])}
              </Button>
            </div>
            <p>{row.text}</p>
          </article>
        </Fragment>
      ))}
      {!entries?.length && (
        <p className="journal-empty p-[60px_20px] text-center leading-[1.8] text-[13px] text-muted-foreground">
          {journal
            ? __companionText(($) => $['companion-this-page-is-empty-visit-the-desktop-to-chat-with'], {
                name: journal.name,
              })
            : __companionText(($) => $['companion-opening-notes'])}
        </p>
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

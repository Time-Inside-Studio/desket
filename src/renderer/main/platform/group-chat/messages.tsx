import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { localizedSpeakerName } from '../../../shared/catalog-display.mts';
import { ScrollArea } from '../../../shared/ui/scroll-area';
import type { ChatLine, ChatParticipant } from './types';

export function ChatLines({
  lines,
  live,
  participants,
  log = false,
}: {
  lines?: ChatLine[];
  live?: ChatLine | null;
  participants?: ChatParticipant[];
  log?: boolean;
}) {
  const { t, i18n } = useTranslation(['group-chat', 'translation']);
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = container.current;
    if (log && list) list.scrollTop = list.scrollHeight;
  }, [log, lines?.length, live?.id]);
  const speaker = (line: ChatLine) =>
    localizedSpeakerName(
      line,
      participants,
      i18n.language,
      t(($) => $['core-chat-you'], { ns: 'translation' }),
    );
  return (
    <ScrollArea
      className="inline-chat-lines max-h-[220px] min-h-[58px] rounded-control border border-border bg-background [overflow-wrap:anywhere]"
      viewport={{
        ref: container,
        role: log ? 'log' : 'region',
        'aria-label': log ? t(($) => $['group-chat-current']) : t(($) => $['group-chat-history']),
        className: 'overscroll-contain px-row py-compact',
      }}
    >
      <ol className="list-none divide-y divide-border [&>li]:py-tight">
        {!lines?.length && !live && <li className="muted">{t(($) => $['group-chat-empty'])}</li>}
        {lines?.map((line) => (
          <li key={line.id} className="select-text">
            <strong>{speaker(line)}</strong> {line.text}
          </li>
        ))}
        {live && (
          <li key={live.id} data-live-id={live.id} className="select-text">
            <strong>{speaker(live)}</strong> {live.text}
          </li>
        )}
      </ol>
    </ScrollArea>
  );
}

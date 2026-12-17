import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookmarkPlus, MessageCircle } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { cn } from '../shared/ui/utils';

type Message = { id: string; role: 'user' | 'assistant'; text: string; channel?: string };
type PendingMessage = Message & { draft?: string; phase?: string };
type Messages = {
  rows: Message[];
  name: string;
  busy: boolean;
  pending?: PendingMessage;
  memoryOwner?: string;
  memoryEnabled?: boolean;
  remember?: (message: Message, owner?: string) => Promise<void>;
};

export const chatMessages = createWindowView<Messages>({ rows: [], name: '', busy: false });

function Remember({
  row,
  owner,
  disabled,
  remember,
}: {
  row: Message;
  owner?: string;
  disabled: boolean;
  remember: Messages['remember'];
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      className="entry-remember text-button h-6 shrink-0 gap-1 rounded-md px-2 text-[11px] font-normal text-muted-foreground hover:text-foreground"
      disabled={busy || disabled}
      onClick={async () => {
        setBusy(true);
        try {
          await remember(row, owner);
        } finally {
          setBusy(false);
        }
      }}
    >
      <BookmarkPlus className="size-3" />
      <span>{t(($) => $['core-chat-remember'])}</span>
    </Button>
  );
}

export function LongChatMessages() {
  const { t } = useTranslation();
  const { rows, name, busy, pending, memoryOwner, memoryEnabled, remember } = chatMessages.useSnapshot();
  const entries =
    busy && pending
      ? [
          ...rows,
          { ...pending, role: 'user' as const },
          { id: 'waiting', role: 'assistant' as const, text: pending.draft || '' },
        ]
      : rows;
  return (
    <ScrollArea
      className="min-h-0 flex-1"
      viewport={{
        id: 'conversation',
        role: 'log',
        'aria-live': 'polite',
        'aria-label': name ? t(($) => $['core-chat-conversation'], { name }) : t(($) => $['core-chat-title']),
        className: 'overscroll-contain px-(--panel-padding) pt-5',
      }}
    >
      <div className="long-chat-stream mx-auto flex w-full max-w-[760px] flex-col gap-3">
        {entries.map((row, index) => {
          const isPending = index >= rows.length;
          const isStreamingAssistant = isPending && row.role === 'assistant';
          const hasDraft = isStreamingAssistant && row.text.length > 0;
          const showRemember = row.role === 'user' && !isPending && !!remember;
          return (
            <div
              className={cn('entry-row flex min-w-0 items-end gap-1.5', row.role, row.role === 'user' ? 'justify-end' : 'justify-start')}
              key={`${isPending ? 'pending:' : ''}${row.id}`}
            >
              {showRemember && (
                <Remember row={row} owner={memoryOwner} disabled={memoryEnabled === false} remember={remember} />
              )}
              <article
                className={cn(
                  'entry m-0 w-fit max-w-[min(82%,620px)] rounded-[calc(var(--radius)+2px)] border border-border bg-card px-3.5 py-2.5 shadow-[0_1px_2px_rgb(20_22_30_/_4%)] transition-[border-color,background-color] duration-[var(--motion-control)] ease-[var(--motion-ease)]',
                  row.role,
                  isPending && 'pending',
                  isStreamingAssistant && 'streaming',
                )}
                data-id={row.id}
              >
                <div className="entry-body min-w-0">
                  {isStreamingAssistant && !hasDraft ? (
                    <p className="entry-text m-0 flex items-center gap-1" aria-label={t(($) => $['core-chat-waiting'])}>
                      <span className="typing-dots" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                    </p>
                  ) : (
                    <p className="entry-text m-0 whitespace-pre-wrap text-[14px] leading-[1.78] text-foreground [overflow-wrap:anywhere] select-text">
                      {row.text}
                      {isStreamingAssistant && <span className="streaming-caret" aria-hidden="true" />}
                    </p>
                  )}
                  {row.channel === 'qq' && (
                    <div className="entry-meta mt-1 flex items-center justify-end gap-2">
                      <small className="text-[10.5px] font-medium tracking-[0.02em] text-muted-foreground">QQ</small>
                    </div>
                  )}
                </div>
              </article>
            </div>
          );
        })}
        {!rows.length && !busy && (
          <div className="empty mx-auto mt-14 flex max-w-[320px] flex-col items-center gap-2.5 text-center text-muted-foreground">
            <span className="flex size-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-(--shadow-control)">
              <MessageCircle className="size-4" />
            </span>
            <p className="m-0 text-[13px] leading-[1.7]">{t(($) => $['core-chat-empty'])}</p>
          </div>
        )}
      </div>
    </ScrollArea>
  );
}

declare global {
  interface Window {
    renderLongChatMessages: typeof chatMessages.publishSync;
  }
}

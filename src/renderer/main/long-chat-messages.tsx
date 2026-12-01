import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookmarkPlus, MessageCircle } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';

type Message = { id: string; role: 'user' | 'assistant'; text: string; channel?: string };
type PendingMessage = Message & { draft?: string };
type Messages = {
  rows: Message[];
  name: string;
  busy: boolean;
  pending?: PendingMessage;
  memoryOwner?: string;
  memoryEnabled?: boolean;
  remember?: (message: Message, owner?: string) => Promise<void>;
};

export const chatMessages = createWindowView<Messages>({ rows: [], name: '示例角色', busy: false });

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
      className="entry-remember text-button h-5 gap-1 px-1.5 text-[11px] font-normal text-muted-foreground hover:text-foreground"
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
          { id: 'waiting', role: 'assistant' as const, text: pending.draft || '……' },
        ]
      : rows;
  return (
    <ScrollArea
      className="min-h-0 flex-1"
      viewport={{
        id: 'conversation',
        role: 'log',
        'aria-live': 'polite',
        'aria-label': t(($) => $['core-chat-conversation'], { name }),
        className: 'overscroll-contain px-(--panel-padding) py-5',
      }}
    >
      <div className="long-chat-stream mx-auto flex w-full max-w-[760px] flex-col gap-3">
        {entries.map((row, index) => {
          const isPending = index >= rows.length;
          return (
            <article
              className={`entry ${row.role}${isPending ? ' pending' : ''}`}
              key={`${isPending ? 'pending:' : ''}${row.id}`}
              data-id={row.id}
            >
              <div className="entry-body min-w-0">
                <div className="entry-meta flex items-center justify-between gap-2">
                  <small className="text-[11px] font-medium tracking-[0.01em] text-muted-foreground">
                    {`${row.role === 'user' ? t(($) => $['core-chat-you']) : name}${row.channel === 'qq' ? ' · QQ' : ''}${isPending && row.role === 'assistant' ? ' · ' + t(($) => $['core-chat-generating-draft']) : ''}`}
                  </small>
                  {row.role === 'user' && remember && (
                    <Remember row={row} owner={memoryOwner} disabled={memoryEnabled === false} remember={remember} />
                  )}
                </div>
                <p className="entry-text mt-1 mb-0 whitespace-pre-wrap text-[14px] leading-[1.78] text-foreground [overflow-wrap:anywhere] select-text">
                  {row.text}
                </p>
              </div>
            </article>
          );
        })}
        {!rows.length && !busy && (
          <div className="empty mx-auto mt-14 flex max-w-[320px] flex-col items-center gap-2.5 text-center text-muted-foreground">
            <span className="flex size-10 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-(--shadow-control)">
              <MessageCircle className="size-4" />
            </span>
            <p className="m-0 text-[13px] leading-[1.7]">{'坐。有什么事，慢慢说。'}</p>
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

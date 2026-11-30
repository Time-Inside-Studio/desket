import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
      className="text-button"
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
      {t(($) => $['core-chat-remember'])}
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
      className="flex-1"
      viewport={{
        id: 'conversation',
        role: 'log',
        'aria-live': 'polite',
        'aria-label': t(($) => $['core-chat-conversation'], { name }),
        className: 'overscroll-contain px-(--panel-padding) py-4',
      }}
    >
      {entries.map((row, index) => {
        const pending = index >= rows.length;
        return (
          <article
            className={`entry ${row.role}${pending ? ' pending' : ''} m-0 mb-[19px] border-l-2 border-l-border py-[3px] pr-0 pl-[15px]`}
            key={`${pending ? 'pending:' : ''}${row.id}`}
            data-id={row.id}
          >
            <div className="entry-body">
              <small className="text-[11px] text-muted-foreground">{`${row.role === 'user' ? t(($) => $['core-chat-you']) : name}${row.channel === 'qq' ? ' · QQ' : ''}${pending && row.role === 'assistant' ? ' · ' + t(($) => $['core-chat-generating-draft']) : ''}`}</small>
              <p className="my-[5px] whitespace-pre-wrap text-[14px] leading-[1.9] [overflow-wrap:anywhere]">
                {row.text}
              </p>
              {row.role === 'user' && remember && (
                <Remember row={row} owner={memoryOwner} disabled={memoryEnabled === false} remember={remember} />
              )}
            </div>
          </article>
        );
      })}
      {!rows.length && !busy && (
        <p className="empty mt-[60px] text-center text-muted-foreground">{'坐。有什么事，慢慢说。'}</p>
      )}
    </ScrollArea>
  );
}

declare global {
  interface Window {
    renderLongChatMessages: typeof chatMessages.publishSync;
  }
}

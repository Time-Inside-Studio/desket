import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookmarkPlus, Check, Copy, MessageCircle } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { cn } from '../shared/ui/utils';

type Message = {
  storyKey?: string;
  storyLabel?: string;
  id: string;
  role: 'user' | 'assistant';
  text: string;
  speaker?: string;
  speakerId?: string;
  channel?: string;
  time?: number;
};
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

const TIME_GAP_MS = 5 * 60 * 1000;

function formatBubbleDivider(time: number, locale: string, yesterdayLabel: string) {
  const date = new Date(time);
  const now = new Date();
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return clock;
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return `${yesterdayLabel} ${clock}`;
  }
  const day = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' }).format(date);
  return `${day} ${clock}`;
}

function CopyButton({ text }: { text: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      title={copied ? t(($) => $['core-chat-copied']) : t(($) => $['core-chat-copy'])}
      aria-label={copied ? t(($) => $['core-chat-copied']) : t(($) => $['core-chat-copy'])}
      className="entry-action size-6 shrink-0 rounded-md text-muted-foreground hover:text-foreground"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
    </Button>
  );
}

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
      className="entry-remember entry-action text-button h-6 shrink-0 gap-1 rounded-md px-2 text-[11px] font-normal text-muted-foreground hover:text-foreground"
      disabled={busy || disabled}
      onClick={async () => {
        setBusy(true);
        try {
          await remember?.(row, owner);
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

function IncomingAvatar({
  src,
  label,
  visible,
}: {
  src?: string;
  label: string;
  visible: boolean;
}) {
  if (!visible) return <span className="w-8 shrink-0" aria-hidden="true" />;
  return (
    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border/60 bg-secondary text-xs font-semibold text-primary">
      {src ? <img src={src} alt="" className="size-full object-cover object-top" /> : Array.from(label)[0] || '?'}
    </span>
  );
}

export function LongChatMessages({
  messages,
  avatar,
  speakerAvatars,
  imMode = false,
}: {
  messages?: Messages;
  avatar?: string;
  speakerAvatars?: Record<string, string>;
  imMode?: boolean;
} = {}) {
  const { t, i18n } = useTranslation();
  const current = chatMessages.useSnapshot();
  const { rows, name, busy, pending, memoryOwner, memoryEnabled, remember } = messages ?? current;
  const yesterdayLabel = t(($) => $['core-chat-session-yesterday']);

  const entries: Message[] =
    busy && pending
      ? pending.role === 'assistant'
        ? [...rows, { id: pending.id || 'waiting', role: 'assistant' as const, text: pending.draft || '' }]
        : [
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
        className: cn('overscroll-contain', imMode ? 'px-5 pt-4' : 'px-inset pt-section'),
      }}
    >
      <div
        className={cn(
          'long-chat-stream mx-auto flex w-full flex-col',
          imMode ? 'max-w-[780px] gap-0.5' : 'max-w-[760px] gap-field',
        )}
      >
        {entries.map((row, index) => {
          const prev = index > 0 ? entries[index - 1] : undefined;
          const isPending = index >= rows.length;
          const isStreamingAssistant = isPending && row.role === 'assistant';
          const hasDraft = isStreamingAssistant && row.text.length > 0;
          const showRemember = row.role === 'user' && !row.storyKey && !isPending && !!remember;
          const showCopy = !isPending && row.text.trim().length > 0;

          const showTimeDivider =
            imMode &&
            typeof row.time === 'number' &&
            Number.isFinite(row.time) &&
            row.time > 0 &&
            (!prev?.time || row.time - prev.time >= TIME_GAP_MS);

          const sameCluster =
            imMode &&
            !showTimeDivider &&
            !!prev &&
            prev.role === row.role &&
            (prev.speaker || '') === (row.speaker || '') &&
            (prev.speakerId || '') === (row.speakerId || '');

          const resolvedAvatar =
            row.role === 'assistant'
              ? (row.speakerId && speakerAvatars?.[row.speakerId]) ||
                (row.speaker && speakerAvatars?.[row.speaker]) ||
                avatar
              : undefined;
          const speakerLabel = row.speaker || name;

          return (
            <Fragment key={`${isPending ? 'pending:' : ''}${row.id}`}>
              {!isPending && row.storyKey !== prev?.storyKey && (
                <div className="my-3 text-center text-xs text-muted-foreground">{row.storyLabel || t(($) => $['core-story-daily'])}</div>
              )}
              {showTimeDivider && row.time && (
                <div className="my-3 flex justify-center">
                  <time className="rounded-full bg-secondary/85 px-2.5 py-0.5 text-[11px] font-medium tabular-nums text-muted-foreground">
                    {formatBubbleDivider(row.time, i18n.language, yesterdayLabel)}
                  </time>
                </div>
              )}
              <div
                className={cn(
                  'entry-row flex min-w-0 gap-2',
                  row.role,
                  row.role === 'user' ? 'items-end justify-end' : 'items-start justify-start',
                  imMode && (index === 0 || showTimeDivider ? 'mt-0' : sameCluster ? 'mt-1' : 'mt-3'),
                )}
              >
                {imMode && row.role === 'assistant' && (
                  <IncomingAvatar src={resolvedAvatar} label={speakerLabel} visible={!sameCluster} />
                )}

                {row.role === 'user' && (showRemember || showCopy) && (
                  <div className="flex shrink-0 items-center gap-0.5 self-end pb-0.5">
                    {showRemember && (
                      <Remember row={row} owner={memoryOwner} disabled={memoryEnabled === false} remember={remember} />
                    )}
                    {showCopy && <CopyButton text={row.text} />}
                  </div>
                )}

                <div
                  className={cn(
                    'flex min-w-0 max-w-[min(80%,620px)] flex-col',
                    row.role === 'user' ? 'items-end' : 'items-start',
                  )}
                >
                  {row.speaker && !sameCluster && (
                    <div className="mb-1 px-1 text-[11.5px] font-medium text-muted-foreground">{row.speaker}</div>
                  )}
                  <div className="flex min-w-0 max-w-full items-end gap-1.5">
                    <article
                      className={cn(
                        'entry m-0 w-fit max-w-full border border-border bg-card shadow-bubble transition-[border-color,background-color] duration-(--motion-control) ease-(--motion-ease)',
                        imMode ? 'rounded-2xl px-3.5 py-2' : 'rounded-bubble px-field py-row',
                        row.role,
                        imMode && sameCluster && 'grouped',
                        isPending && 'pending',
                        isStreamingAssistant && 'streaming',
                      )}
                      data-id={row.id}
                    >
                      <div className="entry-body min-w-0">
                        {isStreamingAssistant && !hasDraft ? (
                          <p
                            className="entry-text m-0 flex items-center gap-1"
                            aria-label={t(($) => $['core-chat-waiting'])}
                          >
                            <span className="typing-dots" aria-hidden="true">
                              <i />
                              <i />
                              <i />
                            </span>
                          </p>
                        ) : (
                          <p className="entry-text m-0 whitespace-pre-wrap text-[14px] leading-[1.68] text-foreground [overflow-wrap:anywhere] select-text">
                            {row.text}
                            {isStreamingAssistant && <span className="streaming-caret" aria-hidden="true" />}
                          </p>
                        )}
                        {row.channel === 'qq' && (
                          <div className="entry-meta mt-1 flex items-center justify-end gap-2">
                            <small className="text-[10.5px] font-medium tracking-[0.02em] text-muted-foreground">
                              QQ
                            </small>
                          </div>
                        )}
                      </div>
                    </article>
                    {row.role === 'assistant' && showCopy && (
                      <div className="shrink-0 pb-0.5">
                        <CopyButton text={row.text} />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </Fragment>
          );
        })}
        {!rows.length && !busy && (
          <div className="empty mx-auto mt-16 flex max-w-[320px] flex-col items-center gap-2.5 text-center text-muted-foreground">
            {imMode && avatar ? (
              <span className="flex size-14 items-center justify-center overflow-hidden rounded-full border border-border bg-card shadow-raised">
                <img src={avatar} alt="" className="size-full object-cover object-top" />
              </span>
            ) : (
              <span className="flex size-11 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-raised">
                <MessageCircle className="size-5" />
              </span>
            )}
            <p className="m-0 text-body leading-[1.7]">{t(($) => $['core-chat-empty'])}</p>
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

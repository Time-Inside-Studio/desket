import { Fragment, type ReactElement, useState } from 'react';
import { ContextMenu } from 'radix-ui';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ArrowUp, BookmarkPlus, Check, Copy, FileJson, MessageCircle, Sigma } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { IconTooltipButton, Tooltip, TooltipContent, TooltipTrigger } from '../shared/ui/tooltip';
import { EmptyState } from '../shared/ui/page-layout';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '../shared/ui/dialog';
import { ChatAvatar } from './chat-controls';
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
  usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
};
type PendingMessage = Message & { draft?: string; phase?: string };
type Messages = {
  rows: Message[];
  name: string;
  busy: boolean;
  pending?: PendingMessage;
  memoryOwner?: string;
  memoryNotice?: { id: string; review: boolean; updated: boolean };
  undoMemory?: (id: string, owner?: string) => Promise<void>;
  memoryEnabled?: boolean;
  showChatDebugInfo?: boolean;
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
    <IconTooltipButton
      type="button"
      variant="ghost"
      size="icon-xs"
      tooltip={copied ? t(($) => $['core-chat-copied']) : t(($) => $['core-chat-copy'])}
      ariaLabel={copied ? t(($) => $['core-chat-copied']) : t(($) => $['core-chat-copy'])}
      className="entry-action text-muted-foreground hover:text-foreground"
      onClick={() => {
        void navigator.clipboard?.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
    >
      {copied ? <Check className="size-3 text-success" /> : <Copy className="size-3" />}
    </IconTooltipButton>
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
      className="entry-remember entry-action text-button text-micro font-normal text-muted-foreground hover:text-foreground"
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

const menuItem =
  'flex min-h-9 items-center gap-control rounded-control px-row py-compact text-body outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground';

function MessageMenu({ row, disabled, children }: { row: Message; disabled: boolean; children: ReactElement }) {
  const { t } = useTranslation();
  const [view, setView] = useState<'closed' | 'details' | 'copied' | 'failed'>('closed');
  if (disabled) return children;
  const raw = view === 'closed' ? '' : JSON.stringify(row, null, 2);
  return (
    <>
      <ContextMenu.Root modal={false}>
        <ContextMenu.Trigger
          asChild
          tabIndex={0}
          aria-haspopup="menu"
          className="focus-visible:ring-2 focus-visible:ring-ring"
        >
          {children}
        </ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content
            collisionPadding={8}
            className="z-50 min-w-40 rounded-panel border border-border bg-popover p-tight text-popover-foreground shadow-floating"
            onEscapeKeyDown={(event) => event.stopPropagation()}
          >
            <ContextMenu.Item className={menuItem} onSelect={() => void navigator.clipboard.writeText(row.text)}>
              <Copy className="size-4" aria-hidden="true" />
              {t(($) => $['core-chat-copy'])}
            </ContextMenu.Item>
            <ContextMenu.Item className={menuItem} onSelect={() => setView('details')}>
              <FileJson className="size-4" aria-hidden="true" />
              {t(($) => $['core-chat-debug-view'])}
            </ContextMenu.Item>
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
      {view !== 'closed' && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setView('closed');
          }}
        >
          <DialogContent
            className="sm:max-w-2xl"
            aria-describedby={undefined}
            onEscapeKeyDown={(event) => event.stopPropagation()}
          >
            <DialogHeader>
              <DialogTitle>{t(($) => $['core-chat-debug-title'])}</DialogTitle>
            </DialogHeader>
            <section className="min-w-0">
              <h3 className="mb-tight text-caption font-medium text-muted-foreground">
                {t(($) => $['core-chat-debug-formatted'])}
              </h3>
              <p className="m-0 whitespace-pre-wrap rounded-panel border border-border bg-card p-inset text-reading leading-[1.68] [overflow-wrap:anywhere] select-text">
                {row.text}
              </p>
            </section>
            <section className="min-w-0">
              <h3 className="mb-tight text-caption font-medium text-muted-foreground">
                {t(($) => $['core-chat-debug-raw'])}
              </h3>
              <pre className="m-0 max-h-[45vh] overflow-auto rounded-panel border border-border bg-card p-inset font-mono text-caption leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] select-text">
                {raw}
              </pre>
            </section>
            <DialogFooter>
              <Button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(raw);
                    setView((current) => (current === 'closed' ? current : 'copied'));
                  } catch {
                    setView((current) => (current === 'closed' ? current : 'failed'));
                  }
                }}
              >
                {view === 'copied'
                  ? t(($) => $['core-chat-copied'])
                  : view === 'failed'
                    ? t(($) => $['core-chat-copy-failed'])
                    : t(($) => $['core-chat-debug-copy'])}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

const fullTokens = new Intl.NumberFormat('en-US');
const compactTokens = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const compactTokenThreshold = 10_000;

function TokenUsage({ usage }: { usage: NonNullable<Message['usage']> }) {
  const { t } = useTranslation();
  const metrics = [
    [ArrowUp, usage.prompt_tokens],
    [ArrowDown, usage.completion_tokens],
    [Sigma, usage.total_tokens],
  ] as const;
  if (metrics.every(([, count]) => count == null)) return null;
  const exact = (count?: number) => (count == null ? '—' : fullTokens.format(count));
  const description = t(($) => $['core-chat-token-usage'], {
    input: exact(usage.prompt_tokens),
    output: exact(usage.completion_tokens),
    total: exact(usage.total_tokens),
  });
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div
          className="entry-meta mt-tight flex flex-wrap items-center gap-control px-tight text-micro tabular-nums text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring"
          tabIndex={0}
          role="img"
          aria-label={description}
        >
          {metrics.map(
            ([Icon, count], index) =>
              count != null && (
                <span key={index} className="inline-flex items-center gap-0.5">
                  <Icon className="size-3" aria-hidden="true" />
                  {count < compactTokenThreshold ? exact(count) : compactTokens.format(count).toLowerCase()}
                </span>
              ),
          )}
        </div>
      </TooltipTrigger>
      <TooltipContent>{description}</TooltipContent>
    </Tooltip>
  );
}

export function LongChatMessages({
  messages,
  avatar,
  speakerAvatars,
  imMode = false,
  sessionKey,
  quote,
}: {
  messages?: Messages;
  avatar?: string;
  speakerAvatars?: Record<string, string>;
  imMode?: boolean;
  sessionKey?: string;
  quote?: { label: string; select: (row: Message) => void };
} = {}) {
  const { t, i18n } = useTranslation();
  const current = chatMessages.useSnapshot();
  const {
    rows,
    name,
    busy,
    pending,
    memoryOwner,
    memoryEnabled,
    showChatDebugInfo,
    memoryNotice,
    undoMemory,
    remember,
  } = messages ?? current;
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
        className: cn('overscroll-contain', imMode ? 'px-section pt-panel' : 'px-inset pt-section'),
      }}
    >
      <div
        key={sessionKey || 'default'}
        className={cn(
          'long-chat-stream long-chat-stream-enter mx-auto flex w-full max-w-(--chat-content-width) flex-col',
          imMode ? 'gap-0.5' : 'gap-field',
        )}
      >
        {entries.map((row, index) => {
          const prev = index > 0 ? entries[index - 1] : undefined;
          const isPending = index >= rows.length;
          const isStreamingAssistant = isPending && row.role === 'assistant';
          const hasDraft = isStreamingAssistant && row.text.length > 0;
          const showRemember = row.role === 'user' && !row.storyKey && !isPending && !!remember;
          const showCopy = !isPending && row.text.trim().length > 0;
          const showUsage = !isPending && showChatDebugInfo && row.role === 'assistant';

          const quoteButton = quote && showCopy && (
            <Button
              type="button"
              size="xs"
              variant="ghost"
              className="entry-action text-micro text-muted-foreground"
              onClick={() => quote.select(row)}
            >
              {quote.label}
            </Button>
          );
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
                <div className="my-field text-center text-caption text-muted-foreground">
                  {row.storyLabel || t(($) => $['core-story-daily'])}
                </div>
              )}
              {showTimeDivider && row.time && (
                <div className="my-field flex justify-center">
                  <time className="rounded-full bg-secondary/85 px-row py-0.5 text-micro font-medium tabular-nums text-muted-foreground">
                    {formatBubbleDivider(row.time, i18n.language, yesterdayLabel)}
                  </time>
                </div>
              )}
              <div
                className={cn(
                  'entry-row flex min-w-0 gap-control',
                  isPending && 'entry-row-enter',
                  row.role,
                  row.role === 'user' ? 'items-end justify-end' : 'items-start justify-start',
                  imMode && (index === 0 || showTimeDivider ? 'mt-0' : sameCluster ? 'mt-tight' : 'mt-field'),
                )}
              >
                {imMode &&
                  row.role === 'assistant' &&
                  (sameCluster ? (
                    <span className="w-8 shrink-0" aria-hidden="true" />
                  ) : (
                    <ChatAvatar size="sm" name={speakerLabel} avatar={resolvedAvatar} />
                  ))}

                {row.role === 'user' && (showRemember || showCopy) && (
                  <div className="flex shrink-0 items-center gap-0.5 self-end pb-0.5">
                    {showRemember && (
                      <Remember row={row} owner={memoryOwner} disabled={memoryEnabled === false} remember={remember} />
                    )}
                    {quoteButton}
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
                    <div className="mb-tight px-tight text-caption font-medium text-muted-foreground">
                      {row.speaker}
                    </div>
                  )}
                  <div className="flex min-w-0 max-w-full items-end gap-compact">
                    <MessageMenu row={row} disabled={isPending}>
                      <article
                        className={cn(
                          'entry m-0 w-fit max-w-full border border-border bg-card shadow-bubble transition-[border-color,background-color] duration-(--motion-control) ease-(--motion-ease)',
                          'rounded-bubble px-field py-row',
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
                              className="entry-text m-0 flex items-center gap-tight"
                              aria-label={t(($) => $['core-chat-waiting'])}
                            >
                              <span className="typing-dots" aria-hidden="true">
                                <i />
                                <i />
                                <i />
                              </span>
                            </p>
                          ) : (
                            <p className="entry-text m-0 whitespace-pre-wrap text-reading leading-[1.68] text-foreground [overflow-wrap:anywhere] select-text">
                              {row.text}
                              {isStreamingAssistant && <span className="streaming-caret" aria-hidden="true" />}
                            </p>
                          )}
                          {row.channel === 'qq' && (
                            <div className="entry-meta mt-tight flex items-center justify-end gap-control">
                              <small className="text-micro font-medium tracking-[0.02em] text-muted-foreground">
                                QQ
                              </small>
                            </div>
                          )}
                        </div>
                      </article>
                    </MessageMenu>
                    {row.role === 'assistant' && showCopy && (
                      <div className="shrink-0 pb-0.5">
                        {quoteButton}
                        <CopyButton text={row.text} />
                      </div>
                    )}
                  </div>
                  {showUsage && row.usage && <TokenUsage usage={row.usage} />}
                </div>
              </div>
            </Fragment>
          );
        })}
        {memoryNotice && undoMemory && memoryEnabled && !busy && (
          <div
            className="long-chat-notice-enter flex items-center justify-center gap-control text-caption text-muted-foreground"
            role="status"
          >
            {memoryNotice.review
              ? t(($) => $['core-memory-review'])
              : memoryNotice.updated
                ? t(($) => $['core-memory-updated'])
                : t(($) => $['core-memory-added'])}
            <Button
              type="button"
              variant="ghost"
              size="compact"
              onClick={() => void undoMemory(memoryNotice.id, memoryOwner)}
            >
              {t(($) => $['core-memory-undo'])}
            </Button>
          </div>
        )}
        {!rows.length && !busy && (
          <EmptyState className="empty long-chat-empty-enter mx-auto mt-16 max-w-[320px] gap-row border-0 bg-transparent p-0">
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
          </EmptyState>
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

import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  History,
  Milestone,
  PanelLeft,
  Plus,
  RefreshCw,
  Send,
  Settings,
  Square,
  Trash2,
} from 'lucide-react';
import { localizedRoleName } from '../shared/i18n';
import { mountWindow } from '../shared/mount-window';
import { useWindowAppearance } from '../shared/window-appearance';
import { Badge } from '../shared/ui/badge';
import { createWindowView } from '../shared/window-view';
import { Action, Button } from '../shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../shared/ui/dialog';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Textarea } from '../shared/ui/textarea';
import { Tooltip, TooltipContent, TooltipTrigger } from '../shared/ui/tooltip';
import { cn } from '../shared/ui/utils';
import { ThemeScope } from './platform/theme';
import { ChatActionPanel, ChatActionToggle, useActionDrawer } from './chat-action-field';
import { ChatAvatar, LatestMessagesButton } from './chat-controls';
import { chatMessages, LongChatMessages } from './long-chat-messages';
import { chatWardrobePicker, ChatWardrobePicker } from './chat-wardrobe-picker';
import { ChatInbox, type DirectClient } from './chat-inbox';
import { ChatAssistSettings } from './panel/components/chat-assist-settings';
import { StoryTimeline, type StoryChoice } from './story-timeline';

type SessionItem = {
  memoryPolicy?: string;
  storyKey?: string;
  id: string;
  title: string;
  automaticTitle?: 'default' | number | null;
  updatedAt?: number;
  createdAt?: number;
  messageCount?: number;
};
type SessionSidebarModel = {
  contextMessages?: number;
  storyChoices?: StoryChoice[];
  storyError?: boolean;
  onStory?: (key: string | null) => void;
  activeSessionId: string;
  sessions: SessionItem[];
  onSwitch?: (id: string) => void;
  onCreate?: (temporary?: boolean) => void;
  onPolicy?: (memoryPolicy: string) => void;
  onDelete?: (id: string, forget: boolean) => void;
  onTitle?: (id: string) => void;
};
const longChatSessions = createWindowView<SessionSidebarModel>({ activeSessionId: '', sessions: [] });

const sessionGroups = ['today', 'yesterday', 'earlier'] as const;
type SessionGroup = (typeof sessionGroups)[number];
const sessionGroupLabels = {
  today: ($) => $['core-chat-session-today'],
  yesterday: ($) => $['core-chat-session-yesterday'],
  earlier: ($) => $['core-chat-session-earlier'],
} satisfies Record<SessionGroup, (catalog: Record<string, string>) => string>;

function sessionGroup(timestamp?: number): SessionGroup {
  if (!timestamp) return 'today';
  const date = new Date(timestamp);
  const now = new Date();
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return 'today';
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return 'yesterday';
  }
  return 'earlier';
}

function groupSessions(sessions: SessionItem[]) {
  const buckets = new Map<SessionGroup, SessionItem[]>();
  for (const item of sessions) {
    const group = sessionGroup(item.updatedAt || item.createdAt);
    const list = buckets.get(group);
    if (list) list.push(item);
    else buckets.set(group, [item]);
  }
  return sessionGroups.flatMap((group) => {
    const items = buckets.get(group);
    return items ? [{ group, items }] : [];
  });
}

type RolePack = {
  name: string;
  presentation?: {
    avatar?: string;
    localized?: Record<string, { name?: string }>;
  };
};
type LongChatApi = {
  characterAsset?: (file: string) => string;
};

const longChatTheme = createWindowView<unknown>(null);
const longChatPack = createWindowView<RolePack | null>(null);

function resolveAvatar(api: LongChatApi | undefined, file?: string): string | undefined {
  if (!file || !api?.characterAsset) return undefined;
  try {
    return api.characterAsset(file);
  } catch {
    return undefined;
  }
}

type ChatSuggestion = { text: string; send: () => void };
const chatSuggestions = createWindowView<ChatSuggestion[]>([]);

function ChatSuggestions() {
  const { t } = useTranslation();
  const suggestions = chatSuggestions.useSnapshot();
  return (
    <div
      id="chat-suggestions"
      role="group"
      className="flex flex-wrap gap-compact empty:hidden"
      aria-label={t(($) => $['core-chat-assist-suggest'])}
    >
      {suggestions.map(({ text, send }, index) => (
        <Button
          key={index}
          type="button"
          variant="outline"
          size="compact"
          className="h-auto max-w-full rounded-full px-field py-tight text-start whitespace-normal text-muted-foreground [overflow-wrap:anywhere]"
          onClick={send}
        >
          {text}
        </Button>
      ))}
    </div>
  );
}

function LongChat({ client }: { key?: string; client?: DirectClient }) {
  const { t, i18n } = useTranslation();
  const theme = longChatTheme.useSnapshot();
  const pack = longChatPack.useSnapshot();
  const sessionModel = longChatSessions.useSnapshot();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(true);
  const [forgetRelated, setForgetRelated] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  useEffect(() => {
    if (!sidebarOpen) {
      setConfirmDeleteId(null);
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.isComposing) {
        event.stopImmediatePropagation();
        if (confirmDeleteId) setConfirmDeleteId(null);
        else setSidebarOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sidebarOpen, confirmDeleteId]);
  const actionDrawer = useActionDrawer();
  const api: LongChatApi | undefined = Reflect.get(window, 'desket');
  const roleName = pack ? localizedRoleName(pack, i18n.language) : '';
  const avatar = client ? client.role.avatar : resolveAvatar(api, pack?.presentation?.avatar);
  const sidebarLabel = sidebarOpen ? t(($) => $['core-chat-session-hide']) : t(($) => $['core-chat-session-show']);
  const deleteLabel = t(($) => $['core-chat-session-delete']);
  const confirmDeleteLabel = t(($) => $['core-chat-session-confirm-delete']);
  const canDeleteSession = sessionModel.sessions.length > 1;
  const sessionTime = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' });
  const sessionDate = new Intl.DateTimeFormat(i18n.language, { month: 'numeric', day: 'numeric' });
  const sessionNumber = new Intl.NumberFormat(i18n.language);
  const activeSession = sessionModel.sessions.find((item) => item.id === sessionModel.activeSessionId);
  const storyKey = activeSession?.storyKey;
  const choices = sessionModel.storyChoices ?? [];
  const currentStory = choices.find((item) => item.key === storyKey);
  const storyUnavailable = !!sessionModel.storyError || (!!storyKey && !currentStory);
  const hasTimeline = choices.length > 0 || storyUnavailable;
  const storyTitle =
    currentStory?.label ||
    (storyUnavailable ? t(($) => $['core-story-unavailable']) : t(($) => $['core-story-timeline']));
  const activeSessionTitle = activeSession
    ? activeSession.automaticTitle === 'default'
      ? t(($) => $['core-chat-session-default'])
      : typeof activeSession.automaticTitle === 'number'
        ? t(($) => $['core-chat-session-numbered'], { number: sessionNumber.format(activeSession.automaticTitle) })
        : activeSession.title
    : '';
  const isOnline = client?.role.phase === 'running';

  return (
    <ThemeScope
      theme={theme}
      data-inbox={client ? 'true' : undefined}
      className="app-shell long-chat-shell flex h-dvh flex-col overflow-hidden bg-background text-foreground"
    >
      <header
        className={cn(
          'platform-window-bar long-chat-titlebar flex shrink-0 items-center justify-between gap-field border-b border-border/80',
          client ? 'bg-card/90 backdrop-blur-md' : 'bg-background/95',
        )}
      >
        <div className="long-chat-identity flex min-w-0 items-center gap-row">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-compact"
                id="session-sidebar-toggle"
                type="button"
                aria-label={sidebarLabel}
                aria-expanded={sidebarOpen}
                className="text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
                onClick={() => setSidebarOpen((open) => !open)}
              >
                <PanelLeft className="size-4" aria-hidden="true" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{sidebarLabel}</TooltipContent>
          </Tooltip>
          {client ? (
            <ChatAvatar size="sm" name={roleName} avatar={avatar} online={isOnline} />
          ) : (
            avatar && (
              <span className="long-chat-avatar relative block size-7 shrink-0 overflow-hidden rounded-full border border-border bg-secondary">
                <img src={avatar} alt="" />
              </span>
            )
          )}
          {client ? (
            <div className="flex min-w-0 flex-col">
              <div className="flex min-w-0 items-center gap-compact">
                <h1 className="m-0 truncate text-reading leading-tight font-semibold tracking-[-0.01em] text-foreground">
                  {roleName || t(($) => $['core-chat-title'])}
                </h1>
                {isOnline && (
                  <Badge variant="success" className="hidden px-compact text-detail leading-none sm:inline-flex">
                    {t(($) => $['core-chat-online'])}
                  </Badge>
                )}
              </div>
              {activeSessionTitle && (
                <span className="truncate text-caption leading-tight text-muted-foreground">{activeSessionTitle}</span>
              )}
            </div>
          ) : (
            <div className="flex min-w-0 items-baseline gap-control">
              <h1 className="m-0 truncate text-reading leading-[1.3] font-semibold tracking-[-0.01em] text-foreground">
                {roleName || t(($) => $['core-chat-title'])}
              </h1>
              {roleName && (
                <span className="hidden truncate text-micro font-normal text-muted-foreground sm:inline">
                  {activeSessionTitle || t(($) => $['core-chat-title'])}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="long-chat-titlebar-actions flex shrink-0 items-center gap-tight">
          {hasTimeline && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="compact"
                  variant="ghost"
                  className="max-w-[min(38vw,15rem)] gap-tight"
                  aria-controls="story-timeline"
                  aria-expanded={timelineOpen}
                  aria-label={t(($) => $['core-story-timeline'])}
                  onClick={() => setTimelineOpen((open) => !open)}
                >
                  <Milestone className="size-3.5 text-primary" aria-hidden="true" />
                  <span className="truncate">{storyTitle}</span>
                  <ChevronDown className={cn('size-3.5', timelineOpen && 'rotate-180')} aria-hidden="true" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{storyTitle}</TooltipContent>
            </Tooltip>
          )}
          <Dialog>
            <Tooltip>
              <TooltipTrigger asChild>
                <DialogTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-compact"
                    type="button"
                    aria-label={t(($) => $['core-chat-assist-settings'])}
                  >
                    <Settings className="size-4" aria-hidden="true" />
                  </Button>
                </DialogTrigger>
              </TooltipTrigger>
              <TooltipContent side="bottom">{t(($) => $['core-chat-assist-settings'])}</TooltipContent>
            </Tooltip>
            <DialogContent aria-describedby={undefined} onEscapeKeyDown={(event) => event.stopPropagation()}>
              <DialogHeader>
                <DialogTitle>{t(($) => $['core-chat-assist-settings'])}</DialogTitle>
              </DialogHeader>
              <div className="min-h-0 overflow-y-auto">
                <ChatAssistSettings client={client} />
              </div>
            </DialogContent>
          </Dialog>
          <Button
            variant="ghost"
            size="compact"
            id="records"
            hidden={!!client}
            className="text-secondary-foreground hover:text-foreground"
          >
            <History className="size-3.5" />
            <span>{t(($) => $['core-chat-records'])}</span>
          </Button>
        </div>
      </header>

      {hasTimeline && timelineOpen && (
        <StoryTimeline
          key={sessionModel.activeSessionId}
          choices={choices}
          selected={storyKey}
          roleName={roleName}
          unavailable={storyUnavailable}
          onSelect={sessionModel.onStory}
        />
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          aria-hidden={!sidebarOpen}
          onClick={() => setSidebarOpen(false)}
          className={cn(
            'absolute inset-0 z-20 bg-background/25 backdrop-blur-[3px] transition-opacity duration-(--motion-control) ease-(--motion-ease) motion-reduce:transition-none',
            sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
        />
        <aside
          id="chat-sidebar"
          aria-label={t(($) => $['core-chat-session-list'])}
          aria-hidden={!sidebarOpen}
          inert={!sidebarOpen}
          className={cn(
            'absolute inset-y-2.5 left-2.5 z-30 flex w-[248px] max-w-[calc(100%-20px)] flex-col overflow-hidden rounded-surface border border-border/75 bg-popover/78 shadow-floating backdrop-blur-xl backdrop-saturate-150 transition-[transform,opacity] duration-(--motion-enter) ease-(--motion-settle) motion-reduce:transition-none',
            sidebarOpen ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-3 opacity-0',
          )}
        >
          <div className="flex items-center justify-between gap-control border-b border-border/50 px-field py-row">
            <div className="flex items-baseline gap-compact">
              <span className="text-body font-semibold text-foreground">{t(($) => $['core-chat-sessions'])}</span>
              <span className="text-micro tabular-nums text-muted-foreground/80">
                {sessionNumber.format(sessionModel.sessions.length)}
              </span>
            </div>
            <Button
              id="session-new"
              type="button"
              variant="secondary"
              size="compact"
              className="gap-tight px-control"
              onClick={() => {
                sessionModel.onCreate?.();
                setSidebarOpen(false);
              }}
            >
              <Plus className="size-3" />
              <span>{t(($) => $['core-chat-session-new'])}</span>
            </Button>
          </div>
          <ScrollArea className="min-h-0 flex-1 px-compact py-compact">
            <div className="grid gap-control px-control pb-row text-caption">
              <label className="flex items-center justify-between gap-control">
                {t($ => $['core-memory-range'])}
                <select className="rounded-control border bg-card p-control" value={activeSession?.memoryPolicy || 'timeline'}
                  onChange={event => sessionModel.onPolicy?.(event.target.value)}>
                  <option value="timeline">{t($ => $['core-memory-timeline'])}</option>
                  <option value="isolated">{t($ => $['core-memory-isolated'])}</option>
                  <option value="global">{t($ => $['core-memory-global'])}</option>
                </select>
              </label>
              <p className="text-muted-foreground">{t($ => $['core-memory-help'])}</p>
              <Button type="button" size="compact" variant="outline" onClick={() => {
                sessionModel.onCreate?.(true);
                setSidebarOpen(false);
              }}>{t($ => $['core-memory-temporary'])}</Button>
              {confirmDeleteId && <div role="status">
                <p>{t($ => $['core-memory-purge'])}</p>
                <label className="flex gap-control">
                  <input type="checkbox" checked={forgetRelated} onChange={event => setForgetRelated(event.target.checked)} />
                  {t($ => $['core-memory-delete'])}
                </label>
              </div>}
            </div>
            {sessionModel.contextMessages !== undefined && <p className="mb-control px-control text-caption leading-relaxed text-muted-foreground">
              {t($ => $['core-session-history-available'],{total:sessionModel.contextMessages})}
            </p>}
            <div id="session-list" className="flex flex-col gap-control">
              {groupSessions(sessionModel.sessions).map(({ group, items }) => (
                <div key={group} className="flex flex-col gap-0.5">
                  <div className="px-row pt-tight pb-0.5 text-micro font-medium tracking-wide text-muted-foreground/70">
                    {t(sessionGroupLabels[group])}
                  </div>
                  {items.map((item) => {
                    const active = item.id === sessionModel.activeSessionId;
                    const ts = item.updatedAt || item.createdAt;
                    const timeLabel =
                      typeof ts === 'number' && Number.isFinite(ts)
                        ? (group === 'today' ? sessionTime : sessionDate).format(ts)
                        : '';
                    const title =
                      item.automaticTitle === 'default'
                        ? t(($) => $['core-chat-session-default'])
                        : typeof item.automaticTitle === 'number'
                          ? t(($) => $['core-chat-session-numbered'], {
                              number: sessionNumber.format(item.automaticTitle),
                            })
                          : item.title;
                    const confirming = confirmDeleteId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={cn(
                          'flex min-w-0 items-center gap-tight rounded-panel px-tight py-0.5 transition-colors',
                          active
                            ? 'bg-secondary/90 text-foreground'
                            : 'text-muted-foreground hover:bg-muted/55 hover:text-foreground focus-within:bg-muted/55',
                        )}
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="compact"
                          aria-current={active || undefined}
                          className={cn(
                            'min-w-0 flex-1 justify-start gap-control px-tight text-body text-inherit hover:bg-transparent',
                            !active && 'font-normal',
                          )}
                          onClick={() => {
                            if (confirming) {
                              setConfirmDeleteId(null);
                              return;
                            }
                            if (!active) sessionModel.onSwitch?.(item.id);
                            setSidebarOpen(false);
                          }}
                        >
                          <span
                            aria-hidden="true"
                            className={cn(
                              'h-3.5 w-(--selection-indicator) shrink-0 rounded-full',
                              active ? 'bg-primary' : 'bg-transparent',
                            )}
                          />
                          <span className="min-w-0 flex-1 truncate text-start">{title}</span>
                          {!confirming && timeLabel && (
                            <span className="shrink-0 text-micro font-normal tabular-nums text-muted-foreground/80">
                              {timeLabel}
                            </span>
                          )}
                        </Button>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-compact"
                              disabled={(item.messageCount ?? 0) < 2 || confirming}
                              aria-label={t(($) => $['core-chat-assist-title-regenerate'])}
                              onClick={() => sessionModel.onTitle?.(item.id)}
                            >
                              <RefreshCw className="size-3.5" aria-hidden="true" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">{t(($) => $['core-chat-assist-title-regenerate'])}</TooltipContent>
                        </Tooltip>
                        {canDeleteSession && (
                          <Tooltip open={confirming ? false : undefined}>
                            <TooltipTrigger asChild>
                              <Button
                                type="button"
                                variant={confirming ? 'destructive' : 'ghost'}
                                size={confirming ? 'compact' : 'icon-compact'}
                                aria-label={confirming ? confirmDeleteLabel : deleteLabel}
                                className={cn(
                                  'min-w-action',
                                  confirming
                                    ? 'px-control text-micro'
                                    : 'text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
                                )}
                                onKeyDown={(event) => {
                                  if (event.key === 'Enter' && event.repeat) event.preventDefault();
                                }}
                                onClick={() => {
                                  if (!confirming) {
                                    setForgetRelated(false);
                                    setConfirmDeleteId(item.id);
                                    return;
                                  }
                                  setConfirmDeleteId(null);
                                  sessionModel.onDelete?.(item.id, forgetRelated);
                                }}
                              >
                                {confirming ? confirmDeleteLabel : <Trash2 className="size-3.5" aria-hidden="true" />}
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent side="top">{deleteLabel}</TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </ScrollArea>
        </aside>

        <div className="long-chat-stage relative flex min-h-0 flex-1 flex-col">
          <LongChatMessages imMode={!!client} avatar={avatar} />

          <section id="chat-dock" className="long-chat-dock" aria-label={t(($) => $['core-chat-current'])}>
            <div className="long-chat-dock-inner mx-auto flex w-full max-w-(--chat-content-width) flex-col">
              <LatestMessagesButton id="latest" className="long-chat-latest mb-row self-center" hidden />

              <div id="current-exchange" className="flex min-w-0 items-end gap-field">
                {!client && (
                  <canvas
                    id="chat-head"
                    aria-label={t(($) => $['core-chat-expression'], {
                      name: roleName || t(($) => $['core-chat-character']),
                    })}
                    role="img"
                  />
                )}
                <form id="form" className="long-chat-composer min-w-0 flex-1 rounded-surface border border-border">
                  <div className="chat-fields grid min-w-0 grid-cols-[minmax(0,1fr)] gap-tight">
                    <ChatSuggestions />
                    <div className="chat-field m-0 flex min-w-0 flex-col">
                      <Textarea
                        className="field-sizing-fixed block w-full border-0 bg-transparent p-0 text-reading shadow-none outline-none"
                        id="message"
                        rows={2}
                        maxLength={2000}
                        aria-label={
                          roleName
                            ? t(($) => $['core-chat-message-label'], { name: roleName })
                            : t(($) => $['core-chat-dialogue'])
                        }
                        placeholder={t(($) => $['core-chat-long-placeholder'])}
                      />
                      <Action
                        id="chat-completion"
                        type="button"
                        hidden
                        className="mt-tight text-left text-caption text-muted-foreground"
                      />
                    </div>
                    <ChatActionPanel open={actionDrawer.open} onDraftChange={actionDrawer.syncDraft} />
                  </div>

                  <div className="input-row mt-control flex min-w-0 flex-wrap items-center justify-between gap-control border-t border-border/60 pt-control">
                    <div className="flex min-w-0 flex-wrap items-center gap-compact">
                      <ChatActionToggle
                        open={actionDrawer.open}
                        hasDraft={actionDrawer.hasDraft}
                        onToggle={actionDrawer.toggle}
                      />
                      {!client && <ChatWardrobePicker />}
                    </div>
                    <div className="flex shrink-0 items-center gap-row">
                      <small className="composer-hint hidden text-micro leading-[1.4] text-muted-foreground sm:inline">
                        {t(($) => $['core-chat-hint'])}
                      </small>
                      <Button id="send" type="submit" size="compact" className="px-field text-body">
                        <Send className="size-3.5" />
                        <span>{t(($) => $['core-chat-send'])}</span>
                      </Button>
                    </div>
                  </div>

                  <div
                    className="composer-footer mt-control flex flex-wrap items-center justify-end gap-control border-t border-border/60 pt-control"
                    hidden
                  >
                    <span
                      id="status"
                      className="min-w-0 flex-1 whitespace-pre-wrap text-caption leading-[1.6] text-muted-foreground"
                      role="status"
                    />
                    <Button variant="outline" size="xs" id="settings" type="button" hidden>
                      <Settings className="size-3" />
                      <span>{t(($) => $['core-chat-interface'])}</span>
                    </Button>
                    <Button variant="outline" size="xs" id="cancel" type="button" hidden>
                      <Square className="size-3" />
                      <span>{t(($) => $['core-chat-cancel-wait'])}</span>
                    </Button>
                  </div>
                </form>
              </div>
            </div>
          </section>
        </div>
      </div>
    </ThemeScope>
  );
}

function ChatWindow() {
  useWindowAppearance(Reflect.get(window, 'desket'));
  return window.inbox ? (
    <ChatInbox renderChat={(client) => <LongChat key={client.token} client={client} />} />
  ) : (
    <LongChat />
  );
}

mountWindow(<ChatWindow />);
window.renderChatSuggestions = (suggestions) => {
  if (suggestions.length || chatSuggestions.read().length) chatSuggestions.publish(suggestions);
};
window.renderLongChatMessages = chatMessages.publishSync;
window.renderChatWardrobe = chatWardrobePicker.publish;
window.renderLongChatTheme = longChatTheme.publish;
window.renderLongChatPack = longChatPack.publish;
window.renderLongChatSessions = longChatSessions.publish;

declare global {
  interface Window {
    renderChatSuggestions: typeof chatSuggestions.publish;
    renderLongChatTheme: typeof longChatTheme.publish;
    renderLongChatPack: typeof longChatPack.publish;
    renderLongChatSessions: typeof longChatSessions.publish;
  }
}

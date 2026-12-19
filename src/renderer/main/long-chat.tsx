import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, ChevronDown, History, Milestone, PanelLeft, Plus, RefreshCw, Send, Settings, Square, Trash2 } from 'lucide-react';
import { localizedRoleName } from '../shared/i18n';
import { mountWindow } from '../shared/mount-window';
import { createWindowView } from '../shared/window-view';
import { Action, Button } from '../shared/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from '../shared/ui/dialog';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Textarea } from '../shared/ui/textarea';
import { cn } from '../shared/ui/utils';
import { ThemeScope } from './platform/theme';
import { ChatActionPanel, ChatActionToggle, useActionDrawer, useChatAppearance } from './chat-action-field';
import { chatMessages, LongChatMessages } from './long-chat-messages';
import { chatWardrobePicker, ChatWardrobePicker } from './chat-wardrobe-picker';
import { ChatInbox, type DirectClient } from './chat-inbox';
import { ChatAssistSettings } from './panel/components/chat-assist-settings';
import { StoryTimeline, type StoryChoice } from './story-timeline';

type SessionItem = {
  storyKey?: string;
  id: string;
  title: string;
  automaticTitle?: 'default' | number | null;
  updatedAt?: number;
  createdAt?: number;
  messageCount?: number;
};
type SessionSidebarModel = {
  storyChoices?: StoryChoice[];
  storyError?: boolean;
  onStory?: (key: string | null) => void;
  activeSessionId: string;
  sessions: SessionItem[];
  onSwitch?: (id: string) => void;
  onCreate?: () => void;
  onDelete?: (id: string) => void;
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

function LongChat({ client }: { key?: string; client?: DirectClient }) {
  const { t, i18n } = useTranslation();
  const theme = longChatTheme.useSnapshot();
  const pack = longChatPack.useSnapshot();
  const sessionModel = longChatSessions.useSnapshot();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [timelineOpen, setTimelineOpen] = useState(true);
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
  useChatAppearance();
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
  const currentStory = choices.find(item => item.key === storyKey);
  const storyUnavailable = !!sessionModel.storyError || (!!storyKey && !currentStory);
  const hasTimeline = choices.length > 0 || storyUnavailable;
  const storyTitle = currentStory?.label || (storyUnavailable ? t($ => $['core-story-unavailable']) : t($ => $['core-story-timeline']));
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
          'platform-window-bar long-chat-titlebar flex shrink-0 items-center justify-between gap-3 border-b border-border/80',
          client ? 'bg-card/90 backdrop-blur-md' : 'bg-background/95',
        )}
      >
        <div className="long-chat-identity flex min-w-0 items-center gap-2.5">
          <Button
            variant="ghost"
            size="icon-xs"
            id="session-sidebar-toggle"
            type="button"
            title={sidebarLabel}
            aria-label={sidebarLabel}
            aria-expanded={sidebarOpen}
            className="size-7 text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
            onClick={() => setSidebarOpen((open) => !open)}
          >
            <PanelLeft className="size-4" />
          </Button>
          {client ? (
            <span className="relative flex size-8 shrink-0 items-center justify-center">
              <span className="flex size-full items-center justify-center overflow-hidden rounded-full border border-border/70 bg-secondary text-xs font-semibold text-primary">
                {avatar ? (
                  <img src={avatar} alt="" className="size-full object-cover object-top" />
                ) : (
                  Array.from(roleName || '?')[0]
                )}
              </span>
              {isOnline && (
                <span
                  title={t(($) => $['core-chat-online'])}
                  className="absolute right-0 bottom-0 size-2 rounded-full bg-success ring-2 ring-card"
                />
              )}
            </span>
          ) : (
            avatar && (
              <span className="long-chat-avatar relative block size-7 shrink-0 overflow-hidden rounded-full border border-border bg-secondary">
                <img src={avatar} alt="" />
              </span>
            )
          )}
          {client ? (
            <div className="flex min-w-0 flex-col">
              <div className="flex min-w-0 items-center gap-1.5">
                <h1 className="m-0 truncate text-[14px] leading-tight font-semibold tracking-[-0.01em] text-foreground">
                  {roleName || t(($) => $['core-chat-title'])}
                </h1>
                {isOnline && (
                  <span className="hidden shrink-0 rounded-full bg-success-soft px-1.5 py-0.5 text-[10px] leading-none font-medium text-success sm:inline">
                    {t(($) => $['core-chat-online'])}
                  </span>
                )}
              </div>
              {activeSessionTitle && (
                <span className="truncate text-[11.5px] leading-tight text-muted-foreground">
                  {activeSessionTitle}
                </span>
              )}
            </div>
          ) : (
            <div className="flex min-w-0 items-baseline gap-2">
              <h1 className="m-0 truncate text-[14px] leading-[1.3] font-semibold tracking-[-0.01em] text-foreground">
                {roleName || t(($) => $['core-chat-title'])}
              </h1>
              {roleName && (
                <span className="hidden truncate text-[11px] font-normal text-muted-foreground sm:inline">
                  {t(($) => $['core-chat-title'])}
                </span>
              )}
            </div>
          )}
        </div>
        <div className="long-chat-titlebar-actions flex shrink-0 items-center gap-1">
          {hasTimeline && (
            <Button type="button" size="sm" variant="ghost" className="h-7 max-w-[min(38vw,15rem)] gap-1 text-xs"
              aria-controls="story-timeline" aria-expanded={timelineOpen} title={storyTitle}
              aria-label={t($ => $['core-story-timeline'])} onClick={() => setTimelineOpen(open => !open)}>
              <Milestone className="size-3.5 text-primary" />
              <span className="truncate">{storyTitle}</span>
              <ChevronDown className={cn('size-3.5', timelineOpen && 'rotate-180')} />
            </Button>
          )}
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="ghost" size="icon-xs" type="button" title={t(($) => $['core-chat-assist-settings'])} aria-label={t(($) => $['core-chat-assist-settings'])}>
                <Settings className="size-4" />
              </Button>
            </DialogTrigger>
            <DialogContent aria-describedby={undefined} onEscapeKeyDown={(event) => event.stopPropagation()}>
              <DialogHeader><DialogTitle>{t(($) => $['core-chat-assist-settings'])}</DialogTitle></DialogHeader>
              <div className="min-h-0 overflow-y-auto"><ChatAssistSettings client={client} /></div>
            </DialogContent>
          </Dialog>
          <Button
            variant="ghost"
            size="sm"
            id="records"
            hidden={!!client}
            className="h-7 gap-1.5 px-2.5 text-[12px] text-secondary-foreground hover:text-foreground"
          >
            <History className="size-3.5" />
            <span>{t(($) => $['core-chat-records'])}</span>
          </Button>
        </div>
      </header>

      {hasTimeline && timelineOpen && (
        <StoryTimeline key={sessionModel.activeSessionId} choices={choices} selected={storyKey}
          roleName={roleName} unavailable={storyUnavailable} onSelect={sessionModel.onStory} />
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          aria-hidden={!sidebarOpen}
          onClick={() => setSidebarOpen(false)}
          className={cn(
            'absolute inset-0 z-20 bg-background/25 backdrop-blur-[3px] transition-opacity duration-200 ease-out motion-reduce:transition-none',
            sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
        />
        <aside
          id="chat-sidebar"
          aria-label={t(($) => $['core-chat-session-list'])}
          aria-hidden={!sidebarOpen}
          inert={!sidebarOpen}
          className={cn(
            'absolute inset-y-2.5 left-2.5 z-30 flex w-[248px] max-w-[calc(100%-20px)] flex-col overflow-hidden rounded-xl border border-border/75 bg-popover/78 shadow-[0_12px_36px_rgb(0_0_0/18%)] backdrop-blur-xl backdrop-saturate-150 transition-[transform,opacity] duration-220 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none',
            sidebarOpen ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-3 opacity-0',
          )}
        >
          <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5">
            <div className="flex items-baseline gap-1.5">
              <span className="text-[12.5px] font-semibold text-foreground">{t(($) => $['core-chat-sessions'])}</span>
              <span className="text-[11px] tabular-nums text-muted-foreground/80">
                {sessionNumber.format(sessionModel.sessions.length)}
              </span>
            </div>
            <Button
              id="session-new"
              type="button"
              variant="secondary"
              size="xs"
              className="h-6.5 gap-1 rounded-md px-2 text-[11.5px] font-medium"
              onClick={() => {
                sessionModel.onCreate?.();
                setSidebarOpen(false);
              }}
            >
              <Plus className="size-3" />
              <span>{t(($) => $['core-chat-session-new'])}</span>
            </Button>
          </div>
          <ScrollArea className="min-h-0 flex-1 px-1.5 py-1.5">
            <div id="session-list" className="flex flex-col gap-2">
              {groupSessions(sessionModel.sessions).map(({ group, items }) => (
                <div key={group} className="flex flex-col gap-0.5">
                  <div className="px-2.5 pt-1 pb-0.5 text-[10.5px] font-medium tracking-wide text-muted-foreground/70">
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
                          'flex min-w-0 items-center gap-1 rounded-lg px-1 py-0.5 transition-colors',
                          active
                            ? 'bg-secondary/90 text-foreground'
                            : 'text-muted-foreground hover:bg-muted/55 hover:text-foreground focus-within:bg-muted/55',
                        )}
                      >
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          aria-current={active || undefined}
                          className={cn(
                            'h-7 min-w-0 flex-1 justify-start gap-2 px-1 text-[12.5px] text-inherit hover:bg-transparent',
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
                              'h-3.5 w-[2.5px] shrink-0 rounded-full',
                              active ? 'bg-primary' : 'bg-transparent',
                            )}
                          />
                          <span className="min-w-0 flex-1 truncate text-start">{title}</span>
                          {!confirming && timeLabel && (
                            <span className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground/80">
                              {timeLabel}
                            </span>
                          )}
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-xs"
                          className="h-7 w-7"
                          title={t(($) => $['core-chat-assist-title-regenerate'])}
                          disabled={(item.messageCount ?? 0) < 2 || confirming}
                          aria-label={t(($) => $['core-chat-assist-title-regenerate'])}
                          onClick={() => sessionModel.onTitle?.(item.id)}
                        >
                          <RefreshCw className="size-3.5" aria-hidden="true" />
                        </Button>
                        {canDeleteSession && (
                          <Button
                            type="button"
                            variant={confirming ? 'destructive' : 'ghost'}
                            size={confirming ? 'xs' : 'icon-xs'}
                            title={confirming ? undefined : deleteLabel}
                            aria-label={confirming ? confirmDeleteLabel : deleteLabel}
                            className={cn(
                              'h-7 min-w-7',
                              confirming
                                ? 'px-2 text-[11px]'
                                : 'w-7 text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
                            )}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter' && event.repeat) event.preventDefault();
                            }}
                            onClick={() => {
                              if (!confirming) {
                                setConfirmDeleteId(item.id);
                                return;
                              }
                              setConfirmDeleteId(null);
                              sessionModel.onDelete?.(item.id);
                            }}
                          >
                            {confirming ? confirmDeleteLabel : <Trash2 className="size-3.5" aria-hidden="true" />}
                          </Button>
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
            <div
              className={cn(
                'long-chat-dock-inner mx-auto flex w-full flex-col',
                client ? 'max-w-[780px]' : 'max-w-[760px]',
              )}
            >
              <Button
                variant="outline"
                size="sm"
                id="latest"
                className="long-chat-latest mb-2.5 h-8 self-center gap-1.5 rounded-full bg-card/90 px-3.5 text-[12px] shadow-(--shadow-popover) backdrop-blur-md"
                hidden
              >
                <ArrowDown className="size-3.5" />
                <span>{t(($) => $['core-chat-new-messages'])}</span>
              </Button>

              <div id="current-exchange" className="flex min-w-0 items-end gap-3">
                {!client && <canvas
                  id="chat-head"
                  aria-label={t(($) => $['core-chat-expression'], {
                    name: roleName || t(($) => $['core-chat-character']),
                  })}
                  role="img"
                />}
                <form
                  id="form"
                  className="long-chat-composer min-w-0 flex-1 rounded-[calc(var(--radius)+3px)] border border-border"
                >
                  <div className="chat-fields grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
                    <div
                      id="chat-suggestions"
                      className="flex flex-wrap gap-1.5"
                      aria-label={t(($) => $['core-chat-assist-suggest'])}
                    />
                    <div className="chat-field m-0 flex min-w-0 flex-col">
                      <Textarea
                        className="field-sizing-fixed block w-full border-0 bg-transparent p-0 text-[14px] shadow-none outline-none"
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
                        className="mt-1 text-left text-xs text-muted-foreground"
                      />
                    </div>
                    <ChatActionPanel open={actionDrawer.open} onDraftChange={actionDrawer.syncDraft} />
                  </div>

                  <div className="input-row mt-2 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <ChatActionToggle
                        open={actionDrawer.open}
                        hasDraft={actionDrawer.hasDraft}
                        onToggle={actionDrawer.toggle}
                      />
                      {!client && <ChatWardrobePicker />}
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5">
                      <small className="composer-hint hidden text-[11px] leading-[1.4] text-muted-foreground sm:inline">
                        {t(($) => $['core-chat-hint'])}
                      </small>
                      <Button
                        id="send"
                        type="submit"
                        size="sm"
                        className="h-8 shrink-0 gap-1.5 px-3.5 text-[13px] font-medium"
                      >
                        <Send className="size-3.5" />
                        <span>{t(($) => $['core-chat-send'])}</span>
                      </Button>
                    </div>
                  </div>

                  <div
                    className="composer-footer mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border/60 pt-2"
                    hidden
                  >
                    <span
                      id="status"
                      className="min-w-0 flex-1 whitespace-pre-wrap text-[12px] leading-[1.6] text-muted-foreground"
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

mountWindow(window.inbox ? <ChatInbox renderChat={(client) => <LongChat key={client.token} client={client} />} /> : <LongChat />);
window.renderLongChatMessages = chatMessages.publishSync;
window.renderChatWardrobe = chatWardrobePicker.publish;
window.renderLongChatTheme = longChatTheme.publish;
window.renderLongChatPack = longChatPack.publish;
window.renderLongChatSessions = longChatSessions.publish;

declare global {
  interface Window {
    renderLongChatTheme: typeof longChatTheme.publish;
    renderLongChatPack: typeof longChatPack.publish;
    renderLongChatSessions: typeof longChatSessions.publish;
  }
}

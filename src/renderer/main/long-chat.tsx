import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ChevronDown,
  Coffee,
  Bell,
  Bot,
  History,
  MessageSquareDashed,
  Milestone,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  Plus,
  Send,
  Settings,
  Share2,
  Sparkles,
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
import { Input } from '../shared/ui/input';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Tabs, TabsList, TabsTrigger } from '../shared/ui/tabs';
import { Textarea } from '../shared/ui/textarea';
import { IconTooltipButton, InfoTip, Tooltip, TooltipContent, TooltipTrigger } from '../shared/ui/tooltip';
import { cn } from '../shared/ui/utils';
import { ThemeScope } from './platform/theme';
import { ChatActionPanel, ChatActionToggle, useActionDrawer } from './chat-action-field';
import { ChatAvatar, LatestMessagesButton } from './chat-controls';
import { chatMessages, LongChatMessages } from './long-chat-messages';
import { chatWardrobePicker, ChatWardrobePicker } from './chat-wardrobe-picker';
import { ChatFiles, ChatShareDialog } from './chat-files';
import { ChatInbox, type DirectClient } from './chat-inbox';
import { ChatAssistSettings } from './panel/components/chat-assist-settings';
import { StoryTimeline, type StoryChoice } from './story-timeline';
import {
  LongChatTour,
  MemoryMilestoneBanner,
  MemoryPolicyDiagram,
  MemoryPolicyIcon,
  QuickMemoryDialog,
  UnconfiguredModelCard,
  useLongChatGuides,
  type LongChatRuntimeState,
} from './long-chat-enhancements';

type SessionItem = {
  memoryPolicy?: string;
  storyKey?: string;
  pinned?: boolean;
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
  activeMessageSessionId?: string | null;
  activeMessageSessionMode?: 'last-used' | 'manual';
  botSessionId?: string | null;
  botSessionMode?: 'last-used' | 'manual';
  botAvailable?: boolean;
  sessions: SessionItem[];
  onImported?: () => void;
  onSwitch?: (id: string) => void;
  onCreate?: (temporary?: boolean) => void;
  onPolicy?: (memoryPolicy: string) => void;
  onDelete?: (id: string, forget: boolean) => void;
  onTitle?: (id: string) => Promise<string | undefined> | void;
  onRename?: (id: string, title: string) => Promise<void> | void;
  onPin?: (id: string, pinned: boolean) => Promise<void> | void;
  onActiveMessage?: (id: string | null, mode: 'last-used' | 'manual') => void;
  onBotSession?: (id: string | null, mode: 'last-used' | 'manual') => void;
};
const longChatSessions = createWindowView<SessionSidebarModel>({ activeSessionId: '', sessions: [] });

const SIDEBAR_STORAGE_KEY = 'desket.longChat.sidebarOpen';
const DOCKED_BREAKPOINT_QUERY = '(min-width: 700px)';

const memoryPolicies = [
  { value: 'timeline', label: ($) => $['core-memory-timeline'] },
  { value: 'isolated', label: ($) => $['core-memory-isolated'] },
  { value: 'global', label: ($) => $['core-memory-global'] },
] as const satisfies ReadonlyArray<{ value: string; label: (catalog: Record<string, string>) => string }>;

const sessionGroups = ['pinned', 'today', 'yesterday', 'earlier'] as const;
type SessionGroup = (typeof sessionGroups)[number];
const sessionGroupLabels = {
  pinned: ($) => $['core-chat-session-pinned'],
  today: ($) => $['core-chat-session-today'],
  yesterday: ($) => $['core-chat-session-yesterday'],
  earlier: ($) => $['core-chat-session-earlier'],
} satisfies Record<SessionGroup, (catalog: Record<string, string>) => string>;

function readStoredSidebarOpen(): boolean {
  try {
    const stored = localStorage.getItem(SIDEBAR_STORAGE_KEY);
    if (stored === '1') return true;
    if (stored === '0') return false;
  } catch {
    // Ignore storage access failures.
  }
  return typeof window !== 'undefined' ? window.matchMedia(DOCKED_BREAKPOINT_QUERY).matches : true;
}

function useWideViewport() {
  const [wide, setWide] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(DOCKED_BREAKPOINT_QUERY).matches : true,
  );
  useEffect(() => {
    const query = window.matchMedia(DOCKED_BREAKPOINT_QUERY);
    const update = () => setWide(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);
  return wide;
}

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
    const group: SessionGroup = item.pinned ? 'pinned' : sessionGroup(item.updatedAt || item.createdAt);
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
  chatFiles?: (input: unknown) => Promise<unknown>;
  characterAsset?: (file: string) => string;
};

const longChatTheme = createWindowView<unknown>(null);
const longChatPack = createWindowView<RolePack | null>(null);
const longChatRuntimeState = createWindowView<LongChatRuntimeState>({
  ready: false,
  aiConfigured: true,
  dialogueEnabled: true,
  messageCount: 0,
});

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
          key={`${index}:${text}`}
          type="button"
          variant="outline"
          size="compact"
          style={{ animationDelay: `${Math.min(index, 4) * 35}ms` }}
          className="chat-suggestion-chip h-auto max-w-full rounded-full px-field py-tight text-start whitespace-normal text-muted-foreground transition-[border-color,background-color,color,transform] duration-(--motion-control) ease-(--motion-ease) hover:border-primary/35 hover:text-foreground [overflow-wrap:anywhere]"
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
  const runtimeState = longChatRuntimeState.useSnapshot();
  const { guide, dismissTask } = useLongChatGuides();
  const [memoryDialogOpen, setMemoryDialogOpen] = useState(false);
  const wideViewport = useWideViewport();
  const dockedSidebar = !client && wideViewport;
  const [sidebarOpen, setSidebarOpen] = useState(() => (client ? false : readStoredSidebarOpen()));
  const [timelineOpen, setTimelineOpen] = useState(true);
  const [forgetRelated, setForgetRelated] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [shareTarget, setShareTarget] = useState<{ id: string; title: string } | null>(null);
  const [renameTarget, setRenameTarget] = useState<{ id: string; title: string; canGenerate: boolean } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [generatingTitle, setGeneratingTitle] = useState(false);

  const toggleSidebar = () => {
    setSidebarOpen((open) => {
      const next = !open;
      if (!client) {
        try {
          localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
        } catch {
          // Ignore storage write failures.
        }
      }
      return next;
    });
  };

  useEffect(() => {
    if (!sidebarOpen) {
      setConfirmDeleteId(null);
    }
  }, [sidebarOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing) return;
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === 's') {
        event.preventDefault();
        setSidebarOpen((open) => {
          const next = !open;
          if (!client) {
            try {
              localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
            } catch {
              // Ignore storage write failures.
            }
          }
          return next;
        });
        return;
      }
      if (event.key === 'Escape') {
        if (confirmDeleteId) {
          event.stopImmediatePropagation();
          setConfirmDeleteId(null);
        } else if (sidebarOpen && !dockedSidebar) {
          event.stopImmediatePropagation();
          setSidebarOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [sidebarOpen, dockedSidebar, confirmDeleteId, client]);

  const actionDrawer = useActionDrawer();
  const api: LongChatApi | undefined = Reflect.get(window, 'desket');
  const roleName = pack ? localizedRoleName(pack, i18n.language) : '';
  const avatar = client ? client.role.avatar : resolveAvatar(api, pack?.presentation?.avatar);
  const isMac = typeof navigator !== 'undefined' && /mac/i.test(navigator.platform || navigator.userAgent);
  const sidebarShortcut = isMac ? '⌘⇧S' : 'Ctrl+Shift+S';
  const sidebarLabel = sidebarOpen ? t(($) => $['core-chat-session-hide']) : t(($) => $['core-chat-session-show']);
  const deleteLabel = t(($) => $['core-chat-session-delete']);
  const confirmDeleteLabel = t(($) => $['core-chat-session-confirm-delete']);
  const canDeleteSession = sessionModel.sessions.length > 1;
  const sessionTime = new Intl.DateTimeFormat(i18n.language, { hour: '2-digit', minute: '2-digit' });
  const sessionDate = new Intl.DateTimeFormat(i18n.language, { month: 'numeric', day: 'numeric' });
  const sessionNumber = new Intl.NumberFormat(i18n.language);
  const activeSession = sessionModel.sessions.find((item) => item.id === sessionModel.activeSessionId);
  const activeMemoryPolicy = activeSession?.memoryPolicy || 'timeline';
  const storyKey = activeSession?.storyKey;
  const choices = sessionModel.storyChoices ?? [];
  const currentStory = choices.find((item) => item.key === storyKey);
  const storyUnavailable = !!sessionModel.storyError || (!!storyKey && !currentStory);
  const hasTimeline = choices.length > 0 || storyUnavailable;
  const storyButtonLabel =
    currentStory?.name || (storyUnavailable ? t(($) => $['core-story-unavailable']) : t(($) => $['core-story-daily']));
  const storyTooltip = currentStory
    ? `${t(($) => $['core-story-timeline'])} / ${currentStory.label}`
    : storyUnavailable
      ? t(($) => $['core-story-unavailable'])
      : `${t(($) => $['core-story-timeline'])} / ${t(($) => $['core-story-daily'])}`;
  const resolveSessionTitle = (item: SessionItem) =>
    item.automaticTitle === 'default'
      ? t(($) => $['core-chat-session-default'])
      : typeof item.automaticTitle === 'number'
        ? t(($) => $['core-chat-session-numbered'], { number: sessionNumber.format(item.automaticTitle) })
        : item.title;
  const activeSessionTitle = activeSession ? resolveSessionTitle(activeSession) : '';
  const chatFilesInvoke = client?.chatFiles ?? api?.chatFiles;
  const exportableSessions = sessionModel.sessions.map((item) => ({
    id: item.id,
    title: resolveSessionTitle(item),
    messageCount: item.messageCount,
  }));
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
                aria-controls="chat-sidebar"
                aria-expanded={sidebarOpen}
                className={cn(
                  'text-muted-foreground transition-colors duration-(--motion-control) ease-(--motion-ease) hover:text-foreground [-webkit-app-region:no-drag]',
                  sidebarOpen && dockedSidebar && 'bg-secondary/80 text-foreground',
                )}
                onClick={toggleSidebar}
              >
                {sidebarOpen ? (
                  <PanelLeftClose className="size-4" aria-hidden="true" />
                ) : (
                  <PanelLeftOpen className="size-4" aria-hidden="true" />
                )}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              {sidebarLabel} ({sidebarShortcut})
            </TooltipContent>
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
                <span
                  key={activeSession?.id || 'default'}
                  className="long-chat-title-enter hidden truncate text-micro font-normal text-muted-foreground sm:inline"
                >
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
                  className={cn(
                    'max-w-[min(36vw,14rem)] gap-tight rounded-full border border-transparent px-row transition-colors duration-(--motion-control) ease-(--motion-ease)',
                    timelineOpen && 'border-border/80 bg-secondary/75 text-foreground',
                    currentStory && !timelineOpen && 'border-primary/25 bg-primary/8 text-primary',
                  )}
                  aria-controls="story-timeline"
                  aria-expanded={timelineOpen}
                  aria-label={t(($) => $['core-story-timeline'])}
                  onClick={() => setTimelineOpen((open) => !open)}
                >
                  {currentStory ? (
                    <Milestone className="size-3.5 shrink-0 text-primary" aria-hidden="true" />
                  ) : (
                    <Coffee className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span className="truncate">{storyButtonLabel}</span>
                  <ChevronDown
                    className={cn(
                      'size-3.5 shrink-0 transition-transform duration-(--motion-enter) ease-(--motion-settle) motion-reduce:transition-none',
                      timelineOpen && 'rotate-180',
                    )}
                    aria-hidden="true"
                  />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{storyTooltip}</TooltipContent>
            </Tooltip>
          )}
          {chatFilesInvoke && sessionModel.activeSessionId && (
            <IconTooltipButton
              variant="ghost"
              size="icon-compact"
              type="button"
              tooltip={t(($) => $['core-chat-files-share-trigger'])}
              ariaLabel={t(($) => $['core-chat-files-share-trigger'])}
              side="bottom"
              onClick={() => setShareTarget({ id: sessionModel.activeSessionId, title: activeSessionTitle })}
            >
              <Share2 className="size-4" aria-hidden="true" />
            </IconTooltipButton>
          )}
          <QuickMemoryDialog
            open={memoryDialogOpen}
            onOpenChange={setMemoryDialogOpen}
            client={client}
            memoryActive={!!(runtimeState.memoryEnabled && runtimeState.memoryOnline)}
            onConfigureRoute={() => document.getElementById('settings')?.click()}
          />
          <Dialog>
            <Tooltip>
              <TooltipTrigger asChild>
                <DialogTrigger asChild>
                  <Button
                    id="chat-assist-trigger"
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
            <History className="size-3.5" aria-hidden="true" />
            <span>{t(($) => $['core-chat-records'])}</span>
          </Button>
        </div>
      </header>

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {!dockedSidebar && (
          <div
            aria-hidden={!sidebarOpen}
            onClick={() => setSidebarOpen(false)}
            className={cn(
              'absolute inset-0 z-20 bg-background/25 backdrop-blur-[3px] transition-opacity duration-(--motion-control) ease-(--motion-ease) motion-reduce:transition-none',
              sidebarOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
            )}
          />
        )}

        <aside
          id="chat-sidebar"
          aria-label={t(($) => $['core-chat-session-list'])}
          aria-hidden={!sidebarOpen}
          inert={!sidebarOpen}
          data-mode={dockedSidebar ? 'docked' : 'overlay'}
          data-open={sidebarOpen}
          className={cn(
            'long-chat-sidebar flex flex-col overflow-hidden',
            dockedSidebar
              ? 'long-chat-sidebar-docked relative z-10 shrink-0 border-r bg-surface-subtle/90'
              : 'long-chat-sidebar-overlay absolute inset-y-2.5 left-2.5 z-30 w-[256px] max-w-[calc(100%-20px)] rounded-surface border border-border/75 bg-popover/85 shadow-floating backdrop-blur-xl backdrop-saturate-150',
          )}
        >
          <div className="long-chat-sidebar-inner flex h-full w-[256px] max-w-full flex-col">
            <div className="flex shrink-0 items-center justify-between gap-compact border-b border-border/60 px-field py-row">
              <div className="flex min-w-0 items-baseline gap-compact">
                <span className="truncate text-body font-semibold text-foreground">
                  {t(($) => $['core-chat-sessions'])}
                </span>
                <span className="text-micro tabular-nums text-muted-foreground/80">
                  {sessionNumber.format(sessionModel.sessions.length)}
                </span>
              </div>
              <div className="flex shrink-0 items-center gap-tight">
                <div className="flex items-center gap-0.5">
                  <IconTooltipButton
                    type="button"
                    variant="ghost"
                    size="icon-compact"
                    tooltip={t(($) => $['core-memory-temporary'])}
                    ariaLabel={t(($) => $['core-memory-temporary'])}
                    side="bottom"
                    className="text-muted-foreground hover:text-foreground"
                    onClick={() => {
                      sessionModel.onCreate?.(true);
                      if (!dockedSidebar) setSidebarOpen(false);
                    }}
                  >
                    <MessageSquareDashed className="size-3.5" aria-hidden="true" />
                  </IconTooltipButton>
                  <InfoTip
                    label={t(($) => $['core-memory-temporary'])}
                    content={t(($) => $['core-memory-temporary-help'])}
                    side="bottom"
                  />
                </div>
                <Button
                  id="session-new"
                  type="button"
                  variant="secondary"
                  size="compact"
                  className="shrink-0 gap-tight px-control"
                  onClick={() => {
                    sessionModel.onCreate?.();
                    if (!dockedSidebar) setSidebarOpen(false);
                  }}
                >
                  <Plus className="size-3.5" aria-hidden="true" />
                  <span>{t(($) => $['core-chat-session-new'])}</span>
                </Button>
              </div>
            </div>

            <ScrollArea className="min-h-0 flex-1 px-compact py-compact">
              <div id="session-list" className="flex flex-col gap-control">
                {groupSessions(sessionModel.sessions).map(({ group, items }) => (
                  <div key={group} className="flex flex-col gap-0.5">
                    <div className="px-row pt-tight pb-0.5 text-micro font-medium tracking-wide text-muted-foreground/75">
                      {t(sessionGroupLabels[group])}
                    </div>
                    {items.map((item) => {
                      const active = item.id === sessionModel.activeSessionId;
                      const receivesMessages = item.id === sessionModel.activeMessageSessionId;
                      const fixedTarget = receivesMessages && sessionModel.activeMessageSessionMode === 'manual';
                      const receivesBot = item.id === sessionModel.botSessionId;
                      const fixedBot = receivesBot && sessionModel.botSessionMode === 'manual';
                      const botLabel = fixedBot
                        ? t(($) => $['core-chat-session-bot-clear'])
                        : t(($) => $['core-chat-session-bot']);
                      const targetLabel = fixedTarget
                        ? t(($) => $['core-chat-session-active-message-clear'])
                        : t(($) => $['core-chat-session-active-message']);
                      const ts = item.updatedAt || item.createdAt;
                      const timeLabel =
                        typeof ts === 'number' && Number.isFinite(ts)
                          ? (group === 'today' ? sessionTime : sessionDate).format(ts)
                          : '';
                      const title = resolveSessionTitle(item);
                      const confirming = confirmDeleteId === item.id;
                      const isIsolated = item.memoryPolicy === 'isolated';
                      const isPinned = !!item.pinned;
                      return (
                        <div key={item.id} className="flex min-w-0 flex-col">
                          <div
                            className={cn(
                              'session-item-row group flex min-w-0 items-center gap-0.5 rounded-panel px-tight py-0.5 transition-colors duration-(--motion-control) ease-(--motion-ease)',
                              active
                                ? 'bg-card text-foreground shadow-raised'
                                : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground focus-within:bg-accent/70',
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
                                if (!dockedSidebar) setSidebarOpen(false);
                              }}
                            >
                              <span
                                aria-hidden="true"
                                className={cn(
                                  'h-3.5 w-(--selection-indicator) shrink-0 rounded-full transition-[background-color,transform,opacity] duration-(--motion-enter) ease-(--motion-settle) motion-reduce:transition-none',
                                  active ? 'scale-y-100 bg-primary opacity-100' : 'scale-y-50 bg-transparent opacity-0',
                                )}
                              />
                              <span className="min-w-0 flex-1 truncate text-start">{title}</span>
                              {isIsolated && (
                                <MessageSquareDashed
                                  className="size-3 shrink-0 text-muted-foreground/75 group-hover:hidden group-focus-within:hidden"
                                  aria-hidden="true"
                                />
                              )}
                              {item.storyKey && (
                                <Milestone
                                  className="size-3 shrink-0 text-primary/80 group-hover:hidden group-focus-within:hidden"
                                  aria-hidden="true"
                                />
                              )}
                              {receivesBot && (
                                <Bot
                                  className={cn(
                                    'size-3 shrink-0 text-primary group-hover:hidden group-focus-within:hidden',
                                    fixedBot && 'fill-current',
                                  )}
                                  aria-hidden="true"
                                />
                              )}
                              {!confirming && timeLabel && (
                                <span className="shrink-0 text-micro font-normal tabular-nums text-muted-foreground/80 group-hover:hidden group-focus-within:hidden">
                                  {timeLabel}
                                </span>
                              )}
                            </Button>
                            <div
                              className={cn(
                                'shrink-0 items-center gap-0.5',
                                confirming ? 'flex' : 'hidden group-hover:flex group-focus-within:flex',
                              )}
                            >
                              <IconTooltipButton
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                tooltip={
                                  isPinned
                                    ? t(($) => $['core-chat-session-unpin'])
                                    : t(($) => $['core-chat-session-pin'])
                                }
                                ariaLabel={
                                  isPinned
                                    ? t(($) => $['core-chat-session-unpin'])
                                    : t(($) => $['core-chat-session-pin'])
                                }
                                aria-pressed={isPinned}
                                disabled={confirming}
                                side="top"
                                className={cn(
                                  'text-muted-foreground hover:text-foreground',
                                  isPinned && 'text-primary',
                                )}
                                onClick={() => sessionModel.onPin?.(item.id, !isPinned)}
                              >
                                <Pin className={cn('size-3', isPinned && 'fill-current')} aria-hidden="true" />
                              </IconTooltipButton>
                              {sessionModel.botAvailable && (
                                <IconTooltipButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  tooltip={botLabel}
                                  ariaLabel={botLabel}
                                  aria-pressed={fixedBot}
                                  disabled={confirming}
                                  side="top"
                                  className={cn(
                                    'text-muted-foreground hover:text-foreground',
                                    receivesBot && 'text-primary',
                                  )}
                                  onClick={() =>
                                    sessionModel.onBotSession?.(
                                      fixedBot ? null : item.id,
                                      fixedBot ? 'last-used' : 'manual',
                                    )
                                  }
                                >
                                  <Bot className={cn('size-3', fixedBot && 'fill-current')} aria-hidden="true" />
                                </IconTooltipButton>
                              )}
                              <IconTooltipButton
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                tooltip={targetLabel}
                                ariaLabel={targetLabel}
                                aria-pressed={fixedTarget}
                                disabled={confirming}
                                side="top"
                                className={cn(
                                  'text-muted-foreground hover:text-foreground',
                                  receivesMessages && 'text-primary',
                                )}
                                onClick={() =>
                                  sessionModel.onActiveMessage?.(
                                    fixedTarget ? null : item.id,
                                    fixedTarget ? 'last-used' : 'manual',
                                  )
                                }
                              >
                                <Bell className={cn('size-3', fixedTarget && 'fill-current')} aria-hidden="true" />
                              </IconTooltipButton>
                              <IconTooltipButton
                                type="button"
                                variant="ghost"
                                size="icon-xs"
                                disabled={confirming}
                                tooltip={t(($) => $['core-chat-session-rename'])}
                                ariaLabel={t(($) => $['core-chat-session-rename'])}
                                side="top"
                                className="text-muted-foreground hover:text-foreground"
                                onClick={() => {
                                  setRenameDraft(title);
                                  setRenameTarget({
                                    id: item.id,
                                    title,
                                    canGenerate: (item.messageCount ?? 0) >= 2,
                                  });
                                }}
                              >
                                <Pencil className="size-3" aria-hidden="true" />
                              </IconTooltipButton>
                              {chatFilesInvoke && (
                                <IconTooltipButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  disabled={confirming}
                                  tooltip={t(($) => $['core-chat-session-share'])}
                                  ariaLabel={t(($) => $['core-chat-session-share'])}
                                  side="top"
                                  className="text-muted-foreground hover:text-foreground"
                                  onClick={() => setShareTarget({ id: item.id, title })}
                                >
                                  <Share2 className="size-3" aria-hidden="true" />
                                </IconTooltipButton>
                              )}
                              {canDeleteSession && (
                                <IconTooltipButton
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  tooltip={deleteLabel}
                                  ariaLabel={deleteLabel}
                                  side="top"
                                  className={cn(
                                    confirming
                                      ? 'bg-destructive/15 text-destructive'
                                      : 'text-muted-foreground hover:bg-destructive/10 hover:text-destructive',
                                  )}
                                  onClick={() => {
                                    if (confirming) {
                                      setConfirmDeleteId(null);
                                      return;
                                    }
                                    setForgetRelated(false);
                                    setConfirmDeleteId(item.id);
                                  }}
                                >
                                  <Trash2 className="size-3" aria-hidden="true" />
                                </IconTooltipButton>
                              )}
                            </div>
                          </div>

                          <div
                            className="long-chat-inline-collapse"
                            data-open={confirming}
                            aria-hidden={!confirming}
                            inert={!confirming}
                          >
                            <div className="min-h-0 overflow-hidden">
                              <div
                                role={confirming ? 'status' : undefined}
                                className="mt-tight mb-compact flex flex-col gap-compact rounded-panel border border-destructive/25 bg-destructive-soft/55 p-row text-caption"
                              >
                                <p className="m-0 leading-snug text-foreground">{t(($) => $['core-memory-purge'])}</p>
                                <label className="flex cursor-pointer items-start gap-compact leading-snug text-muted-foreground">
                                  <input
                                    type="checkbox"
                                    className="mt-0.5 shrink-0 accent-primary"
                                    checked={forgetRelated}
                                    onChange={(event) => setForgetRelated(event.target.checked)}
                                  />
                                  <span>{t(($) => $['core-memory-delete'])}</span>
                                </label>
                                <div className="flex items-center justify-end gap-tight pt-0.5">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    onClick={() => setConfirmDeleteId(null)}
                                  >
                                    {t(($) => $['core-common-cancel'])}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="destructive"
                                    size="xs"
                                    onKeyDown={(event) => {
                                      if (event.key === 'Enter' && event.repeat) event.preventDefault();
                                    }}
                                    onClick={() => {
                                      setConfirmDeleteId(null);
                                      sessionModel.onDelete?.(item.id, forgetRelated);
                                    }}
                                  >
                                    {confirmDeleteLabel}
                                  </Button>
                                </div>
                              </div>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </ScrollArea>

            <div className="flex shrink-0 flex-col gap-compact border-t border-border/60 bg-background/45 px-field py-row">
              <ChatFiles
                key={sessionModel.activeSessionId}
                id={sessionModel.activeSessionId}
                sessions={exportableSessions}
                invoke={chatFilesInvoke}
                refresh={sessionModel.onImported}
              />
              <div className="flex items-center justify-between gap-compact">
                <span className="text-caption font-medium text-foreground">{t(($) => $['core-memory-range'])}</span>
                <InfoTip label={t(($) => $['core-memory-range'])} content={<MemoryPolicyDiagram />} side="top" />
              </div>
              <Tabs
                value={activeMemoryPolicy}
                onValueChange={(value) => {
                  if (value !== activeMemoryPolicy) sessionModel.onPolicy?.(value);
                }}
                className="w-full gap-0"
              >
                <TabsList
                  aria-label={t(($) => $['core-memory-range'])}
                  className="grid h-8 w-full grid-cols-3 items-stretch group-data-[orientation=horizontal]/tabs:h-8"
                >
                  {memoryPolicies.map((option) => (
                    <TabsTrigger
                      key={option.value}
                      value={option.value}
                      className="h-full gap-1 px-compact py-0 text-caption leading-none"
                    >
                      <MemoryPolicyIcon value={option.value} />
                      <span>{t(option.label)}</span>
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
              {sessionModel.contextMessages !== undefined && (
                <p className="m-0 text-micro leading-relaxed text-muted-foreground">
                  {t(($) => $['core-session-history-available'], { total: sessionModel.contextMessages })}
                </p>
              )}
            </div>
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {hasTimeline && (
            <StoryTimeline
              key={sessionModel.activeSessionId}
              choices={choices}
              selected={storyKey}
              roleName={roleName}
              unavailable={storyUnavailable}
              open={timelineOpen}
              onSelect={sessionModel.onStory}
            />
          )}

          <div className="long-chat-stage relative flex min-h-0 flex-1 flex-col">
            <LongChatMessages sessionKey={sessionModel.activeSessionId} imMode={!!client} avatar={avatar} />

            <section id="chat-dock" className="long-chat-dock" aria-label={t(($) => $['core-chat-current'])}>
              <div className="long-chat-dock-inner mx-auto flex w-full max-w-(--chat-content-width) flex-col">
                <LatestMessagesButton id="latest" className="long-chat-latest mb-row self-center" hidden />
                {runtimeState.ready && runtimeState.dialogueEnabled && !runtimeState.aiConfigured && (
                  <UnconfiguredModelCard onConfigure={() => document.getElementById('settings')?.click()} />
                )}
                {runtimeState.ready &&
                  runtimeState.dialogueEnabled &&
                  runtimeState.aiConfigured &&
                  runtimeState.messageCount >= 6 &&
                  runtimeState.memoryEnabled !== false &&
                  !runtimeState.memoryOnline &&
                  activeMemoryPolicy !== 'isolated' &&
                  guide &&
                  guide.home !== 'skipped' &&
                  !guide.dismissed.includes('memory') && (
                    <MemoryMilestoneBanner
                      onDismiss={() => void dismissTask('memory')}
                      onOpenMemory={() => {
                        void dismissTask('memory');
                        setMemoryDialogOpen(true);
                      }}
                    />
                  )}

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
                          <Send className="size-3.5" aria-hidden="true" />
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
                        <Settings className="size-3" aria-hidden="true" />
                        <span>{t(($) => $['core-chat-interface'])}</span>
                      </Button>
                      <Button variant="outline" size="xs" id="retry-reply" type="button" hidden>
                        {t(($) => $['core-common-retry'])}
                      </Button>
                      <Button variant="outline" size="xs" id="cancel" type="button" hidden>
                        <Square className="size-3" aria-hidden="true" />
                        <span>{t(($) => $['core-chat-cancel-wait'])}</span>
                      </Button>
                    </div>
                  </form>
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>

      <LongChatTour
        active={
          !!(
            runtimeState.ready &&
            runtimeState.dialogueEnabled &&
            runtimeState.aiConfigured &&
            guide &&
            guide.home !== 'skipped' &&
            !guide.dismissed.includes('long-chat')
          )
        }
        sidebarOpen={sidebarOpen && dockedSidebar}
        onDismiss={() => void dismissTask('long-chat')}
      />

      <ChatShareDialog
        open={!!shareTarget}
        onOpenChange={(open) => {
          if (!open) setShareTarget(null);
        }}
        id={shareTarget?.id ?? ''}
        title={shareTarget?.title}
        role={roleName}
        avatar={avatar}
        invoke={chatFilesInvoke}
      />

      <Dialog
        open={!!renameTarget}
        onOpenChange={(open) => {
          if (!open && !generatingTitle) setRenameTarget(null);
        }}
      >
        <DialogContent
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => event.stopPropagation()}
          className="sm:max-w-sm"
        >
          <DialogHeader>
            <DialogTitle>{t(($) => $['core-chat-session-rename'])}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col gap-field">
            <Input
              value={renameDraft}
              maxLength={80}
              disabled={generatingTitle}
              placeholder={t(($) => $['core-chat-session-rename-placeholder'])}
              onChange={(event) => setRenameDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && renameTarget && renameDraft.trim() && !generatingTitle) {
                  event.preventDefault();
                  void sessionModel.onRename?.(renameTarget.id, renameDraft.trim());
                  setRenameTarget(null);
                }
              }}
            />
            {!renameTarget?.canGenerate && (
              <p className="m-0 text-micro text-muted-foreground">
                {t(($) => $['core-chat-session-generate-title-hint'])}
              </p>
            )}
            <div className="flex items-center justify-between gap-compact">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-compact"
                disabled={!renameTarget?.canGenerate || generatingTitle}
                onClick={async () => {
                  if (!renameTarget || !sessionModel.onTitle) return;
                  setGeneratingTitle(true);
                  try {
                    const generated = await sessionModel.onTitle(renameTarget.id);
                    if (generated) setRenameDraft(generated);
                  } finally {
                    setGeneratingTitle(false);
                  }
                }}
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                <span>
                  {generatingTitle
                    ? t(($) => $['core-chat-session-generating-title'])
                    : t(($) => $['core-chat-session-generate-title'])}
                </span>
              </Button>
              <div className="flex items-center gap-compact">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={generatingTitle}
                  onClick={() => setRenameTarget(null)}
                >
                  {t(($) => $['core-common-cancel'])}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={generatingTitle || !renameDraft.trim()}
                  onClick={() => {
                    if (!renameTarget || !renameDraft.trim()) return;
                    void sessionModel.onRename?.(renameTarget.id, renameDraft.trim());
                    setRenameTarget(null);
                  }}
                >
                  {t(($) => $['core-chat-session-save'])}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>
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
window.renderLongChatRuntimeState = longChatRuntimeState.publish;

declare global {
  interface Window {
    renderChatSuggestions: typeof chatSuggestions.publish;
    renderLongChatTheme: typeof longChatTheme.publish;
    renderLongChatPack: typeof longChatPack.publish;
    renderLongChatSessions: typeof longChatSessions.publish;
    renderLongChatRuntimeState: typeof longChatRuntimeState.publish;
  }
}

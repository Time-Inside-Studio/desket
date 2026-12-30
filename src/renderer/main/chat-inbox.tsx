import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageCircle, UserRoundPlus, X } from 'lucide-react';
import { Badge } from '../shared/ui/badge';
import { Action, Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { SearchInput } from '../shared/ui/input';
import { EmptyState } from '../shared/ui/page-layout';
import { SegmentedControl } from '../shared/ui/segmented-control';
import { ScrollArea } from '../shared/ui/scroll-area';
import { cn } from '../shared/ui/utils';
import { ChatAlert, ChatAvatar, GroupAvatar } from './chat-controls';
import { chatMessages } from './long-chat-messages';
import { GroupConversation } from './group-conversation';
import type { ChatParticipant } from './platform/group-chat/types';

export type InboxRole = ChatParticipant & {
  version?: string;
  avatar?: string;
  preview?: string;
  time?: number;
  phase?: string;
};
type Group = {
  id: string;
  topic: string;
  names: string[];
  memberIds?: string[];
  status?: string;
  active?: boolean;
  preview?: string;
  time: number;
};
type Directory = { roles: InboxRole[]; groups: Group[] };
type Target = { kind: 'direct'; role: InboxRole } | { kind: 'group'; id: string };
type FilterKind = 'all' | 'direct' | 'group';

declare global {
  interface Window {
    inbox: {
      command(name: string, input?: object): Promise<any>;
      onChange(listener: () => void): () => void;
      onDetached(listener: () => void): () => void;
      onState(listener: (event: { token: string; state: unknown }) => void): () => void;
    };
    bindLongChat(client: DirectClient, signal: AbortSignal): Promise<void>;
  }
}

type Drafts = Map<string, { dialogue: string; action: string }>;

function directClient(role: InboxRole, token: string, drafts: Drafts, setSending: (value: boolean) => void) {
  let sends = 0;
  const { command, onState } = window.inbox;
  const call = (name: string, value?: unknown) => command('direct', { token, name, value });
  return {
    token,
    role,
    drafts,
    textOnly: true,
    characterPack: async () => role,
    get: () => call('state:get'),
    chatSession: () => call('long-chat:session'),
    async chat(value: unknown) {
      sends++;
      setSending(true);
      try {
        return await call('chat:send', value);
      } finally {
        if (--sends === 0) setSending(false);
      }
    },
    cancelChat: () => call('chat:cancel'),
    chatFiles: (input: unknown) => call('session:files', input),
    sessionList: () => call('session:list'),
    sessionStory: (id: string, key: string | null) => call('session:story', { id, key }),
    sessionCreate: (input: object) => call('session:create', input),
    sessionUpdate: (input: object) => call('session:update', input),
    sessionSwitch: (id: string) => call('session:switch', id),
    sessionDelete: (id: string | { id: string; forget: boolean }) => call('session:delete', id),
    sessionActive: (input: { id?: string | null; mode?: 'last-used' | 'manual' }) => call('session:active', input),
    sessionBot: (input: { id?: string | null; mode?: 'last-used' | 'manual' }) => call('session:bot', input),
    companion: call,
    onUpdate: (listener: (state: unknown) => void) =>
      onState((event) => {
        if (event.token === token) listener(event.state);
      }),
    confirm: (message: string) => command('confirm', { message }),
    closeLongChat: () => command('close'),
    openPanel: () => command('settings', { token }),
  };
}
export type DirectClient = ReturnType<typeof directClient>;

function formatConversationTime(time: number | undefined, locale: string, yesterdayLabel: string) {
  if (!time) return '';
  const date = new Date(time);
  const now = new Date();
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    date.getFullYear() === yesterday.getFullYear() &&
    date.getMonth() === yesterday.getMonth() &&
    date.getDate() === yesterday.getDate()
  ) {
    return yesterdayLabel;
  }
  return new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric' }).format(date);
}

function draftPreviewFor(drafts: Drafts, role: InboxRole) {
  const prefix = JSON.stringify([role.characterId, role.version ?? '']).slice(0, -1) + ',';
  for (const [key, value] of drafts) {
    if (!key.startsWith(prefix)) continue;
    const text = value.dialogue.trim() || value.action.trim();
    if (text) return text;
  }
  return '';
}

export function ChatInbox({ renderChat }: { renderChat: (client: DirectClient) => ReactNode }) {
  const { t, i18n } = useTranslation();
  const [directory, setDirectory] = useState<Directory>({ roles: [], groups: [] });
  const [target, setTarget] = useState<Target>();
  const [client, setClient] = useState<DirectClient>();
  const [error, setError] = useState('');
  const [opening, setOpening] = useState(false);
  const [sending, setSending] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKind>('all');
  const [draftTick, setDraftTick] = useState(0);
  const drafts = useRef<Drafts>(new Map());
  const groupDrafts = useRef(new Map<string, { text: string; members: string[] }>());
  const sequence = useRef(0);
  const searchRef = useRef<HTMLInputElement>(null);
  const title = t(($) => $['core-nav-chat']);
  const yesterdayLabel = t(($) => $['core-chat-session-yesterday']);

  useEffect(() => {
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      try {
        const next = await window.inbox.command('list');
        if (current === revision) setDirectory(next);
      } catch (failure) {
        if (current === revision) setError(String(failure));
      }
    };
    const offChange = window.inbox.onChange(refresh);
    const offDetached = window.inbox.onDetached(() => {
      sequence.current++;
      setClient(undefined);
      setTarget(undefined);
      setOpening(false);
    });
    void refresh();
    return () => {
      revision++;
      offChange();
      offDetached();
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && (event.key === 'k' || event.key === 'f')) {
        event.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useLayoutEffect(() => {
    if (!client) {
      document.title = title;
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const start = () =>
      void window.bindLongChat(client, signal).catch((failure) => {
        if (!signal.aborted) setError(String(failure));
      });
    if (window.bindLongChat) start();
    else window.addEventListener('inbox-ready', start, { signal, once: true });
    return () => {
      controller.abort();
      setDraftTick((tick) => tick + 1);
    };
  }, [client, title]);

  async function choose(next: Target) {
    const request = ++sequence.current;
    setOpening(true);
    setError('');
    try {
      const selected = await window.inbox.command(
        'select',
        next.kind === 'direct' ? { characterId: next.role.characterId } : { groupId: next.id },
      );
      if (request !== sequence.current || selected?.cancelled) return;
      setTarget(next);
      setDraftTick((tick) => tick + 1);
      if (next.kind !== 'direct') {
        setClient(undefined);
        return;
      }
      chatMessages.publish({ rows: [], name: next.role.name, busy: false });
      window.renderLongChatPack(next.role);
      window.renderLongChatSessions({ activeSessionId: '', sessions: [] });
      setClient(directClient(next.role, selected.token, drafts.current, setSending));
    } catch (failure) {
      if (request === sequence.current) setError(String(failure));
    } finally {
      if (request === sequence.current) setOpening(false);
    }
  }

  const rolesById = useMemo(() => new Map(directory.roles.map((role) => [role.characterId, role])), [directory.roles]);
  const rolesByName = useMemo(() => new Map(directory.roles.map((role) => [role.name, role])), [directory.roles]);

  const allRows = useMemo(() => {
    void draftTick;
    return [
      ...directory.roles.map((role) => {
        const draftText = draftPreviewFor(drafts.current, role);
        return {
          key: 'direct:' + role.characterId,
          kind: 'direct' as const,
          name: role.name,
          searchText: `${role.name} ${role.preview || ''} ${draftText}`.toLowerCase(),
          time: role.time,
          preview: draftText || role.preview || t(($) => $['core-chat-start']),
          hasDraft: !!draftText,
          online: role.phase === 'running',
          liveGroup: false,
          avatar: role.avatar || undefined,
          groupMembers: undefined as Array<{ name: string; avatar?: string }> | undefined,
          active: target?.kind === 'direct' && target.role.characterId === role.characterId,
          open: () => choose({ kind: 'direct', role }),
        };
      }),
      ...directory.groups.map((group) => {
        const members = (group.memberIds?.length ? group.memberIds : group.names).map((key, index) => {
          const found = group.memberIds?.length ? rolesById.get(key) : rolesByName.get(key);
          return { name: group.names[index] || found?.name || '', avatar: found?.avatar };
        });
        return {
          key: 'group:' + group.id,
          kind: 'group' as const,
          name: group.topic,
          searchText: `${group.topic} ${group.names.join(' ')} ${group.preview || ''}`.toLowerCase(),
          time: group.time,
          preview: groupDrafts.current.get(group.id)?.text.trim() || group.preview || group.names.join('、'),
          hasDraft: !!groupDrafts.current.get(group.id)?.text.trim(),
          online: false,
          liveGroup: !!group.active || group.status === 'active',
          avatar: undefined,
          groupMembers: members,
          active: target?.kind === 'group' && group.id === target.id,
          open: () => choose({ kind: 'group', id: group.id }),
        };
      }),
    ].sort((a, b) => Number(b.liveGroup) - Number(a.liveGroup) || (b.time || 0) - (a.time || 0));
  }, [directory, target, draftTick, rolesById, rolesByName, t]);

  const hasGroups = directory.groups.length > 0;
  const effectiveFilter = hasGroups ? filter : 'all';
  const normalizedQuery = query.trim().toLowerCase();
  const visibleRows = useMemo(
    () =>
      allRows.filter((row) => {
        if (effectiveFilter !== 'all' && row.kind !== effectiveFilter) return false;
        if (normalizedQuery && !row.searchText.includes(normalizedQuery)) return false;
        return true;
      }),
    [allRows, effectiveFilter, normalizedQuery],
  );

  return (
    <div className="app-shell chat-inbox-shell flex h-dvh min-h-0 overflow-hidden bg-background text-foreground">
      <aside
        aria-label={title}
        className="chat-inbox-sidebar flex w-[clamp(248px,28vw,312px)] shrink-0 flex-col border-r border-border bg-card"
      >
        <header className="platform-window-bar flex min-h-(--caption-height) shrink-0 items-center justify-between gap-control border-b border-border/80 ps-[max(var(--panel-gap),var(--caption-inset-left))] pe-row [-webkit-app-region:drag]">
          <div className="flex min-w-0 items-baseline gap-control">
            <h1 className="m-0 truncate text-reading font-semibold tracking-[-0.01em] text-foreground">{title}</h1>
            {allRows.length > 0 && (
              <span className="text-micro font-medium tabular-nums text-muted-foreground/80">{allRows.length}</span>
            )}
          </div>
          <IconTooltipButton
            variant="ghost"
            size="icon-compact"
            className="rounded-panel text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
            disabled={sending || directory.roles.length < 2}
            tooltip={t(($) => $['core-chat-new-group'])}
            ariaLabel={t(($) => $['core-chat-new-group'])}
            onClick={() => void choose({ kind: 'group', id: '' })}
          >
            <UserRoundPlus className="size-4" />
          </IconTooltipButton>
        </header>

        {allRows.length > 0 && (
          <div className="flex shrink-0 flex-col gap-control border-b border-border/60 px-row py-control">
            <SearchInput
              ref={searchRef}
              data-slot="inbox-search"
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing) return;
                if (event.key === 'Escape' && query) {
                  event.stopPropagation();
                  setQuery('');
                } else if (event.key === 'Enter' && visibleRows.length > 0 && !sending) {
                  event.preventDefault();
                  const first = visibleRows[0];
                  if (!first.active || error) void first.open();
                }
              }}
              placeholder={t(($) => $['core-chat-search'])}
              aria-label={t(($) => $['core-chat-search'])}
              className="chat-inbox-search h-action border-transparent bg-secondary/75 pe-8 text-body text-foreground placeholder:text-muted-foreground/75 focus:border-border focus:bg-background"
            >
              {query && (
                <Action
                  data-slot="inbox-action"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  aria-label={t(($) => $['core-chat-search-clear'])}
                  className="absolute end-compact top-1/2 flex -translate-y-1/2 size-5 items-center justify-center rounded-control text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="size-3" />
                </Action>
              )}
            </SearchInput>

            {hasGroups && (
              <SegmentedControl
                role="group"
                value={effectiveFilter}
                aria-label={title}
                className="grid w-full grid-cols-3"
              >
                {(
                  [
                    ['all', t(($) => $['core-chat-filter-all'])],
                    ['direct', t(($) => $['core-chat-filter-direct'])],
                    ['group', t(($) => $['core-chat-filter-group'])],
                  ] as const
                ).map(([kind, label]) => (
                  <Action
                    key={kind}
                    data-slot="inbox-tab"
                    aria-pressed={effectiveFilter === kind}
                    onClick={() => setFilter(kind)}
                    className="rounded-control py-tight transition-colors"
                  >
                    {label}
                  </Action>
                ))}
              </SegmentedControl>
            )}
          </div>
        )}

        <ScrollArea className="min-h-0 flex-1 px-compact py-compact">
          {visibleRows.length > 0 ? (
            <ul className="flex list-none flex-col gap-0.5">
              {visibleRows.map((row) => (
                <li key={row.key}>
                  <Action
                    data-slot="inbox-row"
                    aria-current={row.active || undefined}
                    disabled={sending}
                    onClick={() => {
                      if (!row.active || error) void row.open();
                    }}
                    className={cn(
                      'chat-inbox-row group relative flex w-full items-center gap-field rounded-surface px-row py-row text-start transition-colors disabled:pointer-events-none disabled:opacity-60',
                      row.active ? 'bg-selection text-foreground' : 'text-foreground hover:bg-accent/50',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute inset-y-row start-0.5 w-(--selection-indicator) rounded-full transition-opacity',
                        row.active ? 'bg-primary opacity-100' : 'opacity-0',
                      )}
                    />
                    {row.kind === 'group' ? (
                      <span className="relative shrink-0">
                        <GroupAvatar members={row.groupMembers || []} />
                        {row.liveGroup && (
                          <span
                            aria-hidden="true"
                            className="absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full bg-success ring-2 ring-card"
                          />
                        )}
                      </span>
                    ) : (
                      <ChatAvatar name={row.name} avatar={row.avatar} online={row.online} />
                    )}

                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center gap-compact">
                        <span className="min-w-0 flex-1 truncate text-reading leading-snug font-semibold text-foreground">
                          {row.name}
                        </span>
                        {row.kind === 'group' && (
                          <Badge
                            variant={row.liveGroup ? 'success' : 'secondary'}
                            className="rounded-control px-tight text-detail leading-none"
                          >
                            {t(($) => $['core-chat-filter-group'])}
                          </Badge>
                        )}
                        {row.time ? (
                          <time className="shrink-0 text-micro font-normal tabular-nums text-muted-foreground/85">
                            {formatConversationTime(row.time, i18n.language, yesterdayLabel)}
                          </time>
                        ) : null}
                      </span>
                      <span className="flex min-w-0 items-center gap-tight text-caption leading-snug text-muted-foreground">
                        {row.hasDraft && (
                          <span className="shrink-0 font-medium text-destructive">
                            [{t(($) => $['core-chat-draft-tag'])}]
                          </span>
                        )}
                        <span className="min-w-0 flex-1 truncate">{row.preview}</span>
                      </span>
                    </span>
                  </Action>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState className="border-0 bg-transparent px-panel py-12 text-caption">
              <span>{t(($) => (allRows.length ? $['core-chat-no-match'] : $['core-platform-library-empty']))}</span>
              {(query || filter !== 'all') && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  onClick={() => {
                    setQuery('');
                    setFilter('all');
                  }}
                >
                  {t(($) => $['core-common-clear-filter'])}
                </Button>
              )}
            </EmptyState>
          )}
        </ScrollArea>
      </aside>

      <main className="chat-inbox-main relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {client ? (
          renderChat(client)
        ) : target?.kind === 'group' && !opening && !error ? (
          <GroupConversation
            key={target.id}
            roles={directory.roles}
            id={target.id}
            drafts={groupDrafts.current}
            onSelect={(id) => setTarget((current) => (current === target ? { kind: 'group', id } : current))}
          />
        ) : (
          <div className="flex h-full flex-col">
            <header className="platform-window-bar long-chat-titlebar border-b border-border/80 bg-background/95" />
            <EmptyState className="m-auto max-w-[320px] gap-field border-0 bg-transparent">
              <span className="flex size-14 items-center justify-center rounded-surface border border-border/70 bg-card text-muted-foreground shadow-raised">
                <MessageCircle className="size-6" />
              </span>
              {opening ? (
                <p className="m-0 text-body text-muted-foreground">{t(($) => $['core-chat-waiting'])}</p>
              ) : allRows.length ? (
                <>
                  <p className="m-0 text-heading font-semibold text-foreground">{t(($) => $['core-chat-select'])}</p>
                  <p className="m-0 text-caption leading-relaxed text-muted-foreground">
                    {t(($) => $['core-chat-select-hint'])}
                  </p>
                  {directory.roles.length >= 2 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-tight gap-compact"
                      onClick={() => void choose({ kind: 'group', id: '' })}
                    >
                      <UserRoundPlus className="size-3.5" />
                      <span>{t(($) => $['core-chat-new-group'])}</span>
                    </Button>
                  )}
                </>
              ) : (
                <Button variant="outline" onClick={() => void window.inbox.command('library')}>
                  {t(($) => $['core-nav-library'])}
                </Button>
              )}
            </EmptyState>
          </div>
        )}
        {error && <ChatAlert floating message={error} onDismiss={() => setError('')} />}
      </main>
    </div>
  );
}

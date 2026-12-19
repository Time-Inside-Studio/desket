import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageCircle, Search, Users, UserRoundPlus, X } from 'lucide-react';
import { Button } from '../shared/ui/button';
import { ScrollArea } from '../shared/ui/scroll-area';
import { cn } from '../shared/ui/utils';
import { useChatAppearance } from './chat-action-field';
import { chatMessages } from './long-chat-messages';
import { GroupConversation } from './group-conversation';
import type { ChatParticipant } from './platform/group-chat/types';

export type InboxRole = ChatParticipant & {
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
      setSending(true);
      try {
        return await call('chat:send', value);
      } finally {
        setSending(false);
      }
    },
    cancelChat: () => call('chat:cancel'),
    sessionList: () => call('session:list'),
    sessionStory: (id: string, key: string | null) => call('session:story', { id, key }),
    sessionCreate: (input: object) => call('session:create', input),
    sessionSwitch: (id: string) => call('session:switch', id),
    sessionDelete: (id: string) => call('session:delete', id),
    companion: call,
    onUpdate: (listener: (state: unknown) => void) =>
      onState((event) => {
        if (event.token === token) listener(event.state);
      }),
    confirm: (message: string) => command('confirm', { message }),
    closeLongChat: () => command('close'),
    openPanel: () => command('settings'),
  };
}
export type DirectClient = ReturnType<typeof directClient>;

export function GroupAvatar({
  members,
  size = 'md',
}: {
  members: Array<{ name: string; avatar?: string }>;
  size?: 'sm' | 'md';
}) {
  const tiles = members.slice(0, 4);
  const dim = size === 'sm' ? 'size-7 rounded-lg' : 'size-10 rounded-xl';
  if (!tiles.length) {
    return (
      <span
        className={cn(
          'relative flex shrink-0 items-center justify-center overflow-hidden bg-secondary text-primary',
          dim,
        )}
      >
        <Users className={size === 'sm' ? 'size-3.5' : 'size-4.5'} />
      </span>
    );
  }
  const gridClass = tiles.length <= 2 ? 'grid-cols-2 grid-rows-1' : 'grid-cols-2 grid-rows-2';
  return (
    <span
      className={cn(
        'relative grid shrink-0 gap-px overflow-hidden border border-border/70 bg-border/60',
        dim,
        gridClass,
      )}
    >
      {tiles.map((member, index) => (
        <span
          key={`${member.name}:${index}`}
          className="flex size-full items-center justify-center overflow-hidden bg-secondary text-[10px] font-semibold text-primary"
        >
          {member.avatar ? (
            <img src={member.avatar} alt="" className="size-full object-cover object-top" />
          ) : (
            Array.from(member.name)[0] || '?'
          )}
        </span>
      ))}
    </span>
  );
}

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

function draftPreviewFor(drafts: Drafts, characterId: string) {
  const prefix = characterId + ':';
  for (const [key, value] of drafts) {
    if (!key.startsWith(prefix)) continue;
    const text = value.dialogue.trim() || value.action.trim();
    if (text) return text;
  }
  return '';
}

export function ChatInbox({ renderChat }: { renderChat: (client: DirectClient) => ReactNode }) {
  const { t, i18n } = useTranslation();
  useChatAppearance();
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
    setTarget(next);
    setClient(undefined);
    try {
      const selected = await window.inbox.command(
        'select',
        next.kind === 'direct' ? { characterId: next.role.characterId } : { groupId: next.id },
      );
      if (request !== sequence.current || next.kind !== 'direct') return;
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

  const rolesById = useMemo(
    () => new Map(directory.roles.map((role) => [role.characterId, role])),
    [directory.roles],
  );
  const rolesByName = useMemo(
    () => new Map(directory.roles.map((role) => [role.name, role])),
    [directory.roles],
  );

  const allRows = useMemo(() => {
    void draftTick;
    return [
      ...directory.roles.map((role) => {
        const draftText = draftPreviewFor(drafts.current, role.characterId);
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
          preview: group.preview || group.names.join('、'),
          hasDraft: false,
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

  const normalizedQuery = query.trim().toLowerCase();
  const visibleRows = useMemo(
    () =>
      allRows.filter((row) => {
        if (filter !== 'all' && row.kind !== filter) return false;
        if (normalizedQuery && !row.searchText.includes(normalizedQuery)) return false;
        return true;
      }),
    [allRows, filter, normalizedQuery],
  );

  const hasGroups = directory.groups.length > 0;
  const effectiveFilter = hasGroups ? filter : 'all';

  return (
    <div className="app-shell chat-inbox-shell flex h-dvh min-h-0 overflow-hidden bg-background text-foreground">
      <aside
        aria-label={title}
        className="chat-inbox-sidebar flex w-[clamp(248px,28vw,312px)] shrink-0 flex-col border-r border-border bg-card"
      >
        <header className="platform-window-bar flex min-h-(--caption-height) shrink-0 items-center justify-between gap-2 border-b border-border/80 ps-[max(16px,var(--caption-inset-left))] pe-2.5 [-webkit-app-region:drag]">
          <div className="flex min-w-0 items-baseline gap-2">
            <h1 className="m-0 truncate text-[14px] font-semibold tracking-[-0.01em] text-foreground">{title}</h1>
            {allRows.length > 0 && (
              <span className="text-[11px] font-medium tabular-nums text-muted-foreground/80">
                {allRows.length}
              </span>
            )}
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            className="size-7 rounded-lg text-muted-foreground hover:text-foreground [-webkit-app-region:no-drag]"
            disabled={sending || directory.roles.length < 2}
            title={t(($) => $['core-chat-new-group'])}
            aria-label={t(($) => $['core-chat-new-group'])}
            onClick={() => void choose({ kind: 'group', id: '' })}
          >
            <UserRoundPlus className="size-4" />
          </Button>
        </header>

        {allRows.length > 0 && (
          <div className="flex shrink-0 flex-col gap-2 border-b border-border/60 px-2.5 py-2">
            <div className="relative flex items-center">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground/75"
              />
              <input
                ref={searchRef}
                data-slot="inbox-search"
                type="text"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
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
                className="chat-inbox-search h-8 w-full rounded-lg border border-transparent bg-secondary/75 py-1 pr-7 pl-8 text-[12.5px] text-foreground placeholder:text-muted-foreground/75 focus:border-border focus:bg-background focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  data-slot="inbox-action"
                  onClick={() => {
                    setQuery('');
                    searchRef.current?.focus();
                  }}
                  aria-label={t(($) => $['core-chat-search-clear'])}
                  className="absolute right-1.5 flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              )}
            </div>

            {hasGroups && (
              <div
                role="tablist"
                aria-label={title}
                className="grid grid-cols-3 gap-0.5 rounded-lg bg-secondary/70 p-0.5"
              >
                {(
                  [
                    ['all', t(($) => $['core-chat-filter-all'])],
                    ['direct', t(($) => $['core-chat-filter-direct'])],
                    ['group', t(($) => $['core-chat-filter-group'])],
                  ] as const
                ).map(([kind, label]) => {
                  const selected = effectiveFilter === kind;
                  return (
                    <button
                      key={kind}
                      type="button"
                      data-slot="inbox-tab"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setFilter(kind)}
                      className={cn(
                        'h-6.5 rounded-md text-[11.5px] font-medium transition-colors',
                        selected
                          ? 'bg-card text-foreground shadow-xs'
                          : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <ScrollArea className="min-h-0 flex-1 px-1.5 py-1.5">
          {visibleRows.length > 0 ? (
            <div role="list" className="flex flex-col gap-0.5">
              {visibleRows.map((row) => (
                <button
                  key={row.key}
                  type="button"
                  data-slot="inbox-row"
                  role="listitem"
                  aria-current={row.active || undefined}
                  disabled={sending}
                  onClick={() => {
                    if (!row.active || error) void row.open();
                  }}
                  className={cn(
                    'chat-inbox-row group relative flex w-full items-center gap-3 rounded-xl px-2.5 py-2.5 text-start transition-colors disabled:pointer-events-none disabled:opacity-60',
                    row.active
                      ? 'bg-accent/95 text-foreground'
                      : 'text-foreground hover:bg-accent/50',
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'absolute top-2.5 bottom-2.5 left-0.5 w-[3px] rounded-full transition-opacity',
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
                    <span className="relative flex size-10 shrink-0 items-center justify-center">
                      <span className="flex size-full items-center justify-center overflow-hidden rounded-full border border-border/60 bg-secondary text-sm font-semibold text-primary">
                        {row.avatar ? (
                          <img src={row.avatar} alt="" className="size-full object-cover object-top" />
                        ) : (
                          Array.from(row.name)[0]
                        )}
                      </span>
                      {row.online && (
                        <span
                          title={t(($) => $['core-chat-online'])}
                          className="absolute right-0 bottom-0 size-2.5 rounded-full bg-success ring-2 ring-card"
                        />
                      )}
                    </span>
                  )}

                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-1.5">
                      <span className="min-w-0 flex-1 truncate text-[13.5px] leading-snug font-semibold text-foreground">
                        {row.name}
                      </span>
                      {row.kind === 'group' && (
                        <span
                          className={cn(
                            'shrink-0 rounded px-1 py-0.5 text-[10px] leading-none font-medium',
                            row.liveGroup
                              ? 'bg-success-soft text-success'
                              : 'bg-secondary text-muted-foreground',
                          )}
                        >
                          {t(($) => $['core-chat-filter-group'])}
                        </span>
                      )}
                      {row.time ? (
                        <time className="shrink-0 text-[11px] font-normal tabular-nums text-muted-foreground/85">
                          {formatConversationTime(row.time, i18n.language, yesterdayLabel)}
                        </time>
                      ) : null}
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-[12px] leading-snug text-muted-foreground">
                      {row.hasDraft && (
                        <span className="shrink-0 font-medium text-destructive">
                          [{t(($) => $['core-chat-draft-tag'])}]
                        </span>
                      )}
                      <span className="min-w-0 flex-1 truncate">{row.preview}</span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 px-4 py-12 text-center text-xs text-muted-foreground">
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
            </div>
          )}
        </ScrollArea>
      </aside>

      <main className="chat-inbox-main relative flex min-w-0 flex-1 flex-col overflow-hidden bg-background">
        {client ? (
          renderChat(client)
        ) : target?.kind === 'group' && !opening ? (
          <GroupConversation
            key={target.id}
            roles={directory.roles}
            id={target.id}
            onSelect={(id) => setTarget((current) => (current === target ? { kind: 'group', id } : current))}
          />
        ) : (
          <div className="flex h-full flex-col">
            <header className="platform-window-bar long-chat-titlebar border-b border-border/80 bg-background/95" />
            <div className="m-auto flex max-w-[320px] flex-col items-center gap-3 px-6 text-center">
              <span className="flex size-14 items-center justify-center rounded-2xl border border-border/70 bg-card text-muted-foreground shadow-raised">
                <MessageCircle className="size-6" />
              </span>
              {opening ? (
                <p className="m-0 text-sm text-muted-foreground">{t(($) => $['core-chat-waiting'])}</p>
              ) : allRows.length ? (
                <>
                  <p className="m-0 text-[15px] font-semibold text-foreground">{t(($) => $['core-chat-select'])}</p>
                  <p className="m-0 text-xs leading-relaxed text-muted-foreground">
                    {t(($) => $['core-chat-select-hint'])}
                  </p>
                  {directory.roles.length >= 2 && (
                    <Button
                      variant="outline"
                      size="sm"
                      className="mt-1 gap-1.5"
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
            </div>
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="absolute inset-x-6 bottom-5 z-40 flex items-center gap-3 rounded-xl border border-destructive/30 bg-card px-3.5 py-2.5 text-sm text-destructive shadow-floating"
          >
            <span className="min-w-0 flex-1 break-words">{error}</span>
            <button
              type="button"
              data-slot="inbox-action"
              onClick={() => setError('')}
              aria-label={t(($) => $['core-common-close-notification'])}
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}
      </main>
    </div>
  );
}

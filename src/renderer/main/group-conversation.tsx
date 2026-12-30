import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bookmark, ChevronDown, Send, Sparkles, Trash2, X } from 'lucide-react';
import { registerGroupChatResources } from '../shared/locales/group-chat';
import { Badge } from '../shared/ui/badge';
import { Action, Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { Notice, Toolbar } from '../shared/ui/page-layout';
import { Textarea } from '../shared/ui/textarea';
import { ScrollArea } from '../shared/ui/scroll-area';
import { cn } from '../shared/ui/utils';
import type { InboxRole } from './chat-inbox';
import { ChatAlert, ChatAvatar, GroupAvatar, LatestMessagesButton } from './chat-controls';
import { LongChatMessages } from './long-chat-messages';
import { MemoryCandidate } from './platform/group-chat/memory';
import type { ChatSnapshot } from './platform/group-chat/types';

registerGroupChatResources();

function group(name: string, value: object = {}) {
  return window.inbox.command('group', { name, value });
}

export function GroupConversation({
  roles,
  id,
  onSelect,
  drafts,
}: {
  drafts: Map<string, { text: string; members: string[] }>;
  key?: string;
  roles: InboxRole[];
  id: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation(['group-chat', 'translation']);
  const [members, setMembers] = useState<string[]>(() => drafts.get(id)?.members ?? []);
  const [text, setText] = useState(() => drafts.get(id)?.text ?? '');
  useLayoutEffect(() => {
    if (text || members.length) drafts.set(id, { text, members });
    else drafts.delete(id);
  }, [drafts, id, text, members]);
  const [snapshot, setSnapshot] = useState<ChatSnapshot>();
  const [pending, setPending] = useState(false);
  const [renaming, setRenaming] = useState<string>();
  const [error, setError] = useState('');
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  const stickBottom = useRef(true);

  useEffect(() => {
    if (!id) return;
    let revision = 0;
    const refresh = async () => {
      const current = ++revision;
      try {
        const next = await group('view', { records: true, recordId: id });
        if (revision === current) setSnapshot(next);
      } catch (failure) {
        if (revision === current) setError(String(failure));
      }
    };
    const unsubscribe = window.inbox.onChange(refresh);
    void refresh();
    return () => {
      revision++;
      unsubscribe();
    };
  }, [id]);

  const record = snapshot?.record?.id === id ? snapshot.record : undefined;
  const active = snapshot?.active?.id === id ? snapshot.active : undefined;
  const live = active?.live;
  const lines = active?.lines || record?.lines || [];

  useEffect(() => {
    const log = document.getElementById('conversation');
    if (!log) return;
    const onScroll = () => {
      const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 72;
      stickBottom.current = atBottom;
      setAwayFromBottom(!atBottom);
    };
    log.addEventListener('scroll', onScroll, { passive: true });
    return () => log.removeEventListener('scroll', onScroll);
  }, [id]);

  useLayoutEffect(() => {
    const log = document.getElementById('conversation');
    if (!log) return;
    if (stickBottom.current) {
      log.scrollTop = log.scrollHeight;
      setAwayFromBottom(false);
    }
  }, [lines.length, live?.id, active?.stage]);

  useEffect(() => {
    if (!live || active?.stageWindow) return;
    const timer = setTimeout(() => {
      void group('ack', { id: live.id }).catch((failure) => setError(String(failure)));
    }, 650);
    return () => clearTimeout(timer);
  }, [live?.id, active?.stageWindow]);

  async function act(name: string, value: object = {}) {
    if (pending) return false;
    setPending(true);
    setError('');
    try {
      const result = await group(name, name === 'insert' ? { ...value, id } : value);
      if (result?.error) throw Error(result.error);
      if (name === 'start' || name === 'delete' || name === 'insert') {
        const draft = drafts.get(id);
        if (draft?.text === text && draft.members === members) drafts.delete(id);
      }
      if (name === 'start') onSelect(result.sessionId);
      if (name === 'delete') onSelect('');
      if (name === 'insert') {
        setText((current) => (current === text ? '' : current));
        stickBottom.current = true;
      }
      if (name === 'summary') setMemoryOpen(true);
      if (result?.receiptWarning) setError(result.receiptWarning);
      return true;
    } catch (failure) {
      setError(String(failure));
      return false;
    } finally {
      setPending(false);
    }
  }

  const rolesById = useMemo(() => new Map(roles.map((role) => [role.characterId, role])), [roles]);
  const speakerAvatars = useMemo(() => {
    const map: Record<string, string> = {};
    for (const role of roles) {
      if (role.avatar) {
        map[role.name] = role.avatar;
        map[role.characterId] = role.avatar;
      }
    }
    return map;
  }, [roles]);

  const participants = active?.participants || record?.participants || [];
  const headerMembers = participants.map((person) => ({
    name: person.name,
    avatar: rolesById.get(person.characterId)?.avatar,
  }));
  const title = record?.topic || t(($) => $['core-chat-new-group'], { ns: 'translation' });
  const canInsert =
    record?.surface === 'window' &&
    !record.autonomous &&
    !record.scenarioTravel &&
    !record.collectionScene &&
    !active?.stageWindow;
  const candidateCount = record?.candidates?.length || 0;
  const isWaitingTurn = !!active && active.stage !== 'waiting' && !live && !active.retry;

  return (
    <div className="long-chat-shell flex h-full flex-col overflow-hidden bg-background" data-inbox="true">
      <header className="platform-window-bar long-chat-titlebar flex shrink-0 items-center justify-between gap-field border-b border-border/80 bg-card/90 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-row">
          <GroupAvatar members={headerMembers} size="sm" />
          <div className="flex min-w-0 flex-col">
            <div className="flex min-w-0 items-center gap-control">
              <h2 className="m-0 truncate text-reading leading-tight font-semibold tracking-[-0.01em] text-foreground">
                {title}
              </h2>
              {active && (
                <Badge variant="success" className="text-micro">
                  <span className="size-1.5 motion-safe:animate-pulse rounded-full bg-success" aria-hidden="true" />
                  {t(($) => $['group-chat-state-active'])}
                </Badge>
              )}
            </div>
            {participants.length > 0 && (
              <span className="truncate text-caption leading-tight text-muted-foreground">
                {t(($) => $['core-chat-members-count'], { ns: 'translation', count: participants.length })} /{' '}
                {participants.map((person) => person.name).join('、')}
              </span>
            )}
          </div>
        </div>
        {id && (
          <div className="long-chat-titlebar-actions flex shrink-0 items-center gap-tight">
            {active?.stageWindow && (
              <Button
                size="compact"
                variant="outline"
                disabled={pending}
                onClick={() => void act('scenario-stage-focus', { id })}
              >
                {t(($) => $['group-chat-focus-stage'])} ↗
              </Button>
            )}
            {canInsert && !active && (
              <Button
                type="button"
                variant="ghost"
                size="compact"
                disabled={pending}
                onClick={() => setRenaming(title)}
              >
                {t(($) => $['group-chat-rename'])}
              </Button>
            )}
            {record && !active && (
              <IconTooltipButton
                type="button"
                variant="ghost"
                size="icon-compact"
                className="text-muted-foreground hover:text-destructive"
                disabled={pending}
                tooltip={t(($) => $['group-chat-delete'])}
                ariaLabel={t(($) => $['group-chat-delete'])}
                onClick={async () => {
                  if (await window.inbox.command('confirm', { message: t(($) => $['group-chat-delete-confirm']) }))
                    void act('delete', { id });
                }}
              >
                <Trash2 className="size-3.5" />
              </IconTooltipButton>
            )}
          </div>
        )}
      </header>

      {renaming !== undefined && (
        <form
          className="flex gap-control p-field"
          onSubmit={async (event) => {
            event.preventDefault();
            if (await act('rename', { id, topic: renaming })) setRenaming(undefined);
          }}
        >
          <input
            className="min-w-0 flex-1 rounded-field border bg-background px-field"
            maxLength={500}
            aria-label={t(($) => $['group-chat-rename'])}
            value={renaming}
            onChange={(event) => setRenaming(event.target.value)}
          />
          <Button size="compact" disabled={pending || !renaming.trim()} type="submit">
            {t(($) => $['core-common-save'], { ns: 'translation' })}
          </Button>
          <Button size="compact" variant="ghost" type="button" onClick={() => setRenaming(undefined)}>
            {t(($) => $['core-common-cancel'], { ns: 'translation' })}
          </Button>
        </form>
      )}
      {!id ? (
        <form
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          onSubmit={(event) => {
            event.preventDefault();
            if (members.length >= 2) void act('start', { ids: members, topic: text.trim() });
          }}
        >
          <Toolbar className="shrink-0 border-b border-border/60 bg-card/60 px-section py-field">
            <span className="text-caption font-semibold text-foreground">
              {t(($) => $['group-chat-installed'])} / {members.length} / 4
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-compact">
              {members.map((memberId, index) => {
                const role = rolesById.get(memberId);
                if (!role) return null;
                return (
                  <span
                    key={memberId}
                    className="inline-flex items-center gap-compact rounded-full border border-border bg-card py-0.5 pr-compact pl-tight text-caption font-medium text-foreground"
                  >
                    <span className="flex size-5 items-center justify-center overflow-hidden rounded-full bg-secondary text-detail font-semibold text-primary">
                      {role.avatar ? (
                        <img src={role.avatar} alt="" className="size-full object-cover object-top" />
                      ) : (
                        Array.from(role.name)[0]
                      )}
                    </span>
                    <span className="text-micro text-muted-foreground tabular-nums">{index + 1}.</span>
                    <span>{role.name}</span>
                    <Action
                      data-slot="group-action"
                      disabled={pending}
                      aria-label={t(($) => $['core-common-cancel'], { ns: 'translation' }) + ' ' + role.name}
                      onClick={() => setMembers(members.filter((item) => item !== memberId))}
                      className="flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <X className="size-2.5" />
                    </Action>
                  </span>
                );
              })}
            </div>
          </Toolbar>

          <ScrollArea className="min-h-0 flex-1 px-section py-panel">
            <div className="mx-auto grid max-w-[680px] grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-row">
              {roles.map((role) => {
                const order = members.indexOf(role.characterId);
                const checked = order >= 0;
                const disabled = pending || (!checked && (members.length === 4 || !role.eligible));
                return (
                  <Action
                    key={role.characterId}
                    aria-pressed={checked}
                    data-slot="group-member"
                    disabled={disabled}
                    title={role.reason || undefined}
                    onClick={() =>
                      setMembers(
                        checked ? members.filter((item) => item !== role.characterId) : [...members, role.characterId],
                      )
                    }
                    className={cn(
                      'flex items-center gap-field rounded-surface border p-row text-start transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                      checked
                        ? 'border-primary/50 bg-selection shadow-raised'
                        : 'border-border bg-card hover:border-border hover:bg-accent/40',
                    )}
                  >
                    <ChatAvatar name={role.name} avatar={role.avatar} online={role.phase === 'running'} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-body font-semibold text-foreground">{role.name}</span>
                      {role.reason && <span className="truncate text-micro text-muted-foreground">{role.reason}</span>}
                    </span>
                    <span
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-full border text-micro font-semibold tabular-nums transition-colors',
                        checked
                          ? 'border-primary-fill bg-primary-fill text-primary-fill-foreground'
                          : 'border-border bg-background text-transparent',
                      )}
                    >
                      {checked && order + 1}
                    </span>
                  </Action>
                );
              })}
            </div>
          </ScrollArea>

          <div className="shrink-0 border-t border-border bg-card px-section py-field">
            <div className="mx-auto flex max-w-[680px] flex-col gap-row">
              <Textarea
                rows={2}
                maxLength={500}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (!pending && members.length >= 2) {
                      void act('start', { ids: members, topic: text.trim() });
                    }
                  }
                }}
                placeholder={t(($) => $['group-chat-topic-optional'])}
                aria-label={t(($) => $['group-chat-topic'])}
                className="min-h-[calc(2lh+var(--panel-gap))] resize-none rounded-surface border-border bg-background px-field py-control text-reading"
              />
              <div className="flex items-center justify-between gap-field">
                <small className="text-caption text-muted-foreground">
                  {t(($) => $['group-chat-capacity'], { count: members.length, capacity: 4 })}
                </small>
                <Button type="submit" size="sm" className="px-panel" disabled={pending || members.length < 2}>
                  <Send className="size-3.5" />
                  <span>{t(($) => $['group-chat-start'])}</span>
                </Button>
              </div>
            </div>
          </div>
        </form>
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <LongChatMessages
              imMode
              quote={
                canInsert
                  ? {
                      label: t(($) => $['group-chat-quote']),
                      select: (row) => {
                        const prefix =
                          '「' +
                          (row.speaker || t(($) => $['group-chat-you'])) +
                          ' · ' +
                          Array.from(row.text.split('\n').at(-1) || '')
                            .slice(0, 48)
                            .join('') +
                          '」\n';
                        setText((value) => prefix + value);
                      },
                    }
                  : undefined
              }
              speakerAvatars={speakerAvatars}
              messages={{
                name: title,
                showChatDebugInfo: snapshot?.showChatDebugInfo,
                busy: isWaitingTurn,
                pending: isWaitingTurn
                  ? { id: 'group-typing', role: 'assistant', text: '', phase: active.stage }
                  : undefined,
                rows: [...lines, ...(live ? [live] : [])].map((line) => ({
                  ...line,
                  role: line.kind === 'user' ? 'user' : 'assistant',
                  speaker: line.kind === 'user' ? undefined : line.name,
                  speakerId: line.kind === 'user' ? undefined : line.speaker || line.characterId,
                })),
              }}
            />
            {awayFromBottom && (
              <LatestMessagesButton
                onClick={() => {
                  const log = document.getElementById('conversation');
                  if (log) log.scrollTop = log.scrollHeight;
                  stickBottom.current = true;
                  setAwayFromBottom(false);
                }}
                className="absolute end-section bottom-panel z-10"
              />
            )}
          </div>

          {canInsert && (
            <form
              className="chat-im-composer shrink-0 border-t border-border bg-card px-panel py-field"
              onSubmit={(event) => {
                event.preventDefault();
                if (text.trim() && text.length <= 500) void act('insert', { text });
              }}
            >
              <div className="mx-auto flex max-w-(--chat-content-width) flex-col gap-control">
                {!active && record && ['interrupted', 'failed', 'cancelled'].includes(record.status) && (
                  <Button
                    variant="outline"
                    size="xs"
                    type="button"
                    disabled={pending}
                    onClick={() => void act('resume', { id })}
                  >
                    {t(($) => $['group-chat-retry-round'])}
                  </Button>
                )}
                {text.endsWith('@') && (
                  <div className="flex flex-wrap gap-control">
                    {participants.map((person) => (
                      <Button
                        key={person.characterId}
                        variant="outline"
                        size="xs"
                        type="button"
                        onClick={() => setText((value) => value + person.name + ' ')}
                      >
                        @{person.name}
                      </Button>
                    ))}
                  </div>
                )}
                {active?.retry && (
                  <Notice
                    tone="error"
                    className="flex items-center justify-between gap-control px-field py-compact text-caption"
                  >
                    <span className="truncate">{active.retry.message}</span>
                    <Button variant="outline" size="xs" type="button" onClick={() => void act('retry-round')}>
                      {t(($) => $['group-chat-retry-round'])}
                    </Button>
                  </Notice>
                )}
                <Textarea
                  rows={2}
                  maxLength={500}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      if (!pending && text.trim() && text.length <= 500 && canInsert) void act('insert', { text });
                    }
                  }}
                  placeholder={t(($) => $['group-chat-insert'])}
                  aria-label={t(($) => $['group-chat-insert'])}
                  className="min-h-[2lh] max-h-[5lh] resize-none border-0 bg-transparent px-tight py-0.5 text-reading leading-[1.6] shadow-none"
                />
                <div className="flex items-center justify-between gap-control border-t border-border/50 pt-control">
                  <small className="text-caption text-muted-foreground">
                    {active?.typing ? t(($) => $['group-chat-typing'], { name: active.typing }) : ''}
                  </small>
                  <div className="flex items-center gap-control">
                    {active && (
                      <Button type="button" variant="outline" size="compact" onClick={() => void act('stop')}>
                        {t(($) => $['group-chat-stop'])}
                      </Button>
                    )}
                    <Button type="submit" size="compact" disabled={pending || !text.trim() || text.length > 500}>
                      <Send className="size-3.5" />
                      <span>{t(($) => $['core-chat-send'], { ns: 'translation' })}</span>
                    </Button>
                  </div>
                </div>
              </div>
            </form>
          )}

          {record && !active && (
            <div className="shrink-0 border-t border-border bg-card/95">
              <div className="mx-auto flex max-w-(--chat-content-width) flex-wrap items-center justify-between gap-control px-panel py-row">
                <div className="flex min-w-0 items-center gap-control text-caption text-muted-foreground">
                  {!canInsert && (
                    <Badge variant="secondary">
                      {record.status === 'completed'
                        ? t(($) => $['group-chat-state-completed'])
                        : record.status === 'cancelled'
                          ? t(($) => $['group-chat-state-cancelled'])
                          : t(($) => $['group-chat-state-interrupted'])}
                    </Badge>
                  )}
                  {!canInsert && record.reason && <span className="truncate">{record.reason}</span>}
                </div>
                <div className="flex items-center gap-compact">
                  {!candidateCount && !record.scenarioTravel && (
                    <Button
                      variant="outline"
                      size="compact"
                      disabled={pending || !lines.length}
                      onClick={() => void act('summary', { id })}
                    >
                      <Sparkles className="size-3" />
                      <span>{t(($) => $['group-chat-summarize'])}</span>
                    </Button>
                  )}
                  {candidateCount > 0 && (
                    <Button variant="secondary" size="compact" onClick={() => setMemoryOpen((open) => !open)}>
                      <Bookmark className="size-3" />
                      <span>
                        {t(($) => $['group-chat-memory'])} ({candidateCount})
                      </span>
                      <ChevronDown className={cn('size-3 transition-transform', memoryOpen && 'rotate-180')} />
                    </Button>
                  )}
                </div>
              </div>
              {memoryOpen && candidateCount > 0 && (
                <ScrollArea className="max-h-[260px] border-t border-border/70 px-panel py-field">
                  <div className="mx-auto flex max-w-(--chat-content-width) flex-col gap-field">
                    {record.candidates.map((candidate) => (
                      <MemoryCandidate
                        key={candidate.id}
                        candidate={candidate}
                        row={record}
                        receipt={snapshot.receipts.find((item) => item.candidateId === candidate.id)}
                        disabled={pending}
                        act={act}
                        characterName={(_, name) => name}
                      />
                    ))}
                  </div>
                </ScrollArea>
              )}
            </div>
          )}
        </>
      )}

      {error && <ChatAlert message={error} onDismiss={() => setError('')} />}
    </div>
  );
}

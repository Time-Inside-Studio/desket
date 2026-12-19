import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowDown, Bookmark, Check, ChevronDown, Send, Sparkles, Square, Trash2, Users, X } from 'lucide-react';
import { registerGroupChatResources } from '../shared/locales/group-chat';
import { Button } from '../shared/ui/button';
import { Textarea } from '../shared/ui/textarea';
import { ScrollArea } from '../shared/ui/scroll-area';
import { cn } from '../shared/ui/utils';
import { GroupAvatar, type InboxRole } from './chat-inbox';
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
}: {
  key?: string;
  roles: InboxRole[];
  id: string;
  onSelect: (id: string) => void;
}) {
  const { t } = useTranslation(['group-chat', 'translation']);
  const [members, setMembers] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [snapshot, setSnapshot] = useState<ChatSnapshot>();
  const [pending, setPending] = useState(false);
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
      const result = await group(name, value);
      if (result?.error) throw Error(result.error);
      if (name === 'start') onSelect(result.sessionId);
      if (name === 'delete') onSelect('');
      if (name === 'insert') {
        setText('');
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
  const canInsert = active?.surface === 'window' && !active.stageWindow;
  const candidateCount = record?.candidates?.length || 0;
  const isWaitingTurn = !!active && !live && !active.retry;

  return (
    <div className="long-chat-shell flex h-full flex-col overflow-hidden bg-background" data-inbox="true">
      <header className="platform-window-bar long-chat-titlebar flex shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-card/90 backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2.5">
          {id ? (
            <GroupAvatar members={headerMembers} size="sm" />
          ) : (
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-secondary text-primary">
              <Users className="size-3.5" />
            </span>
          )}
          <div className="flex min-w-0 flex-col">
            <div className="flex min-w-0 items-center gap-2">
              <h2 className="m-0 truncate text-[14px] leading-tight font-semibold tracking-[-0.01em] text-foreground">
                {title}
              </h2>
              {active && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-success-soft px-2 py-0.5 text-[10.5px] font-medium text-success">
                  <span className="size-1.5 animate-pulse rounded-full bg-success" aria-hidden="true" />
                  {t(($) => $['group-chat-state-active'])}
                </span>
              )}
            </div>
            {participants.length > 0 && (
              <span className="truncate text-[11.5px] leading-tight text-muted-foreground">
                {t(($) => $['core-chat-members-count'], { ns: 'translation', count: participants.length })} ·{' '}
                {participants.map((person) => person.name).join('、')}
              </span>
            )}
          </div>
        </div>
        {id && (
          <div className="long-chat-titlebar-actions flex shrink-0 items-center gap-1">
            {canInsert && (
              <Button
                type="button"
                variant="ghost"
                size="xs"
                className="h-7 gap-1 px-2 text-[12px] text-muted-foreground hover:text-destructive"
                disabled={pending}
                onClick={() => void act('stop')}
              >
                <Square className="size-3" />
                <span>{t(($) => $['group-chat-stop'])}</span>
              </Button>
            )}
            {record && !active && (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="size-7 text-muted-foreground hover:text-destructive"
                disabled={pending}
                title={t(($) => $['group-chat-delete'])}
                aria-label={t(($) => $['group-chat-delete'])}
                onClick={async () => {
                  if (await window.inbox.command('confirm', { message: t(($) => $['group-chat-delete-confirm']) }))
                    void act('delete', { id });
                }}
              >
                <Trash2 className="size-3.5" />
              </Button>
            )}
          </div>
        )}
      </header>

      {!id ? (
        <form
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          onSubmit={(event) => {
            event.preventDefault();
            if (members.length >= 2 && text.trim()) void act('start', { ids: members, topic: text.trim() });
          }}
        >
          <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border/60 bg-card/60 px-5 py-3">
            <span className="text-xs font-semibold text-foreground">
              {t(($) => $['group-chat-installed'])} · {members.length} / 4
            </span>
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
              {members.map((memberId, index) => {
                const role = rolesById.get(memberId);
                if (!role) return null;
                return (
                  <span
                    key={memberId}
                    className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card py-0.5 pr-1.5 pl-1 text-xs font-medium text-foreground"
                  >
                    <span className="flex size-5 items-center justify-center overflow-hidden rounded-full bg-secondary text-[10px] font-semibold text-primary">
                      {role.avatar ? (
                        <img src={role.avatar} alt="" className="size-full object-cover object-top" />
                      ) : (
                        Array.from(role.name)[0]
                      )}
                    </span>
                    <span className="text-[11px] text-muted-foreground tabular-nums">{index + 1}.</span>
                    <span>{role.name}</span>
                    <button
                      type="button"
                      data-slot="group-action"
                      onClick={() => setMembers(members.filter((item) => item !== memberId))}
                      className="flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <X className="size-2.5" />
                    </button>
                  </span>
                );
              })}
            </div>
          </div>

          <ScrollArea className="min-h-0 flex-1 px-5 py-4">
            <div className="mx-auto grid max-w-[680px] grid-cols-[repeat(auto-fill,minmax(196px,1fr))] gap-2.5">
              {roles.map((role) => {
                const order = members.indexOf(role.characterId);
                const checked = order >= 0;
                const disabled = pending || (!checked && (members.length === 4 || !role.eligible));
                return (
                  <button
                    key={role.characterId}
                    type="button"
                    data-slot="group-member"
                    disabled={disabled}
                    title={role.reason || undefined}
                    onClick={() =>
                      setMembers(
                        checked
                          ? members.filter((item) => item !== role.characterId)
                          : [...members, role.characterId],
                      )
                    }
                    className={cn(
                      'flex items-center gap-3 rounded-xl border p-2.5 text-start transition-colors disabled:cursor-not-allowed disabled:opacity-50',
                      checked
                        ? 'border-primary/50 bg-accent/80 shadow-xs'
                        : 'border-border bg-card hover:border-border hover:bg-accent/40',
                    )}
                  >
                    <span className="relative flex size-10 shrink-0 items-center justify-center">
                      <span className="flex size-full items-center justify-center overflow-hidden rounded-full border border-border/60 bg-secondary text-sm font-semibold text-primary">
                        {role.avatar ? (
                          <img src={role.avatar} alt="" className="size-full object-cover object-top" />
                        ) : (
                          Array.from(role.name)[0]
                        )}
                      </span>
                      {role.phase === 'running' && (
                        <span className="absolute right-0 bottom-0 size-2.5 rounded-full bg-success ring-2 ring-card" />
                      )}
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="truncate text-[13px] font-semibold text-foreground">{role.name}</span>
                      {role.reason && (
                        <span className="truncate text-[11px] text-muted-foreground">{role.reason}</span>
                      )}
                    </span>
                    <span
                      className={cn(
                        'flex size-5 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold tabular-nums transition-colors',
                        checked
                          ? 'border-primary bg-primary text-primary-foreground'
                          : 'border-border bg-background text-transparent',
                      )}
                    >
                      {checked ? order + 1 : <Check className="size-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          </ScrollArea>

          <div className="shrink-0 border-t border-border bg-card px-5 py-3.5">
            <div className="mx-auto flex max-w-[680px] flex-col gap-2.5">
              <Textarea
                rows={2}
                maxLength={500}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing) {
                    event.preventDefault();
                    if (!pending && members.length >= 2 && text.trim()) {
                      void act('start', { ids: members, topic: text.trim() });
                    }
                  }
                }}
                placeholder={t(($) => $['group-chat-topic'])}
                aria-label={t(($) => $['group-chat-topic'])}
                className="min-h-[60px] resize-none rounded-xl border-border bg-background px-3 py-2 text-[13.5px]"
              />
              <div className="flex items-center justify-between gap-3">
                <small className="text-[11.5px] text-muted-foreground">
                  {t(($) => $['group-chat-capacity'], { count: members.length, capacity: 4 })}
                </small>
                <Button size="sm" className="gap-1.5 px-4" disabled={pending || members.length < 2 || !text.trim()}>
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
              speakerAvatars={speakerAvatars}
              messages={{
                name: title,
                busy: isWaitingTurn,
                pending: isWaitingTurn
                  ? { id: 'group-typing', role: 'assistant', text: '', phase: active.stage }
                  : undefined,
                rows: [...lines, ...(live ? [live] : [])].map((line) => ({
                  id: line.id,
                  text: line.text,
                  role: line.kind === 'user' ? 'user' : 'assistant',
                  speaker: line.kind === 'user' ? undefined : line.name,
                  speakerId: line.kind === 'user' ? undefined : line.speaker || line.characterId,
                  time: line.time,
                })),
              }}
            />
            {awayFromBottom && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const log = document.getElementById('conversation');
                  if (log) log.scrollTop = log.scrollHeight;
                  stickBottom.current = true;
                  setAwayFromBottom(false);
                }}
                className="absolute right-5 bottom-4 z-10 h-8 gap-1.5 rounded-full bg-card/95 px-3 text-[12px] shadow-floating backdrop-blur-md"
              >
                <ArrowDown className="size-3.5" />
                <span>{t(($) => $['core-chat-new-messages'], { ns: 'translation' })}</span>
              </Button>
            )}
          </div>

          {canInsert && (
            <form
              className="chat-im-composer shrink-0 border-t border-border bg-card px-4 py-3"
              onSubmit={(event) => {
                event.preventDefault();
                if (text.trim()) void act('insert', { text });
              }}
            >
              <div className="mx-auto flex max-w-[780px] flex-col gap-2">
                {active.retry && (
                  <div
                    role="alert"
                    className="flex items-center justify-between gap-2 rounded-lg border border-destructive/30 bg-destructive-soft px-3 py-1.5 text-xs text-destructive"
                  >
                    <span className="truncate">{active.retry.message}</span>
                    <Button variant="outline" size="xs" type="button" onClick={() => void act('retry-round')}>
                      {t(($) => $['group-chat-retry-round'])}
                    </Button>
                  </div>
                )}
                <Textarea
                  rows={2}
                  maxLength={500}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
                      event.preventDefault();
                      if (!pending && text.trim() && active.queued < 3) void act('insert', { text });
                    }
                  }}
                  placeholder={t(($) => $['group-chat-insert'])}
                  className="min-h-[44px] max-h-[110px] resize-none border-0 bg-transparent px-1 py-0.5 text-[14px] leading-[1.6] shadow-none focus-visible:ring-0 focus-visible:outline-none"
                />
                <div className="flex items-center justify-between gap-2 border-t border-border/50 pt-2">
                  <small className="text-[11.5px] text-muted-foreground">
                    {active.queued
                      ? t(($) => $['group-chat-queued'], { count: active.queued })
                      : t(($) => $['group-chat-turn'], { count: active.turn + 1 })}
                  </small>
                  <div className="flex items-center gap-2">
                    <Button type="button" variant="outline" size="xs" className="h-7.5 px-2.5" onClick={() => void act('stop')}>
                      {t(($) => $['group-chat-stop'])}
                    </Button>
                    <Button size="xs" className="h-7.5 gap-1.5 px-3" disabled={pending || !text.trim() || active.queued >= 3}>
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
              <div className="mx-auto flex max-w-[780px] flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
                  <span className="rounded-md bg-secondary px-2 py-0.5 font-medium text-secondary-foreground">
                    {record.status === 'completed'
                      ? t(($) => $['group-chat-state-completed'])
                      : record.status === 'cancelled'
                        ? t(($) => $['group-chat-state-cancelled'])
                        : t(($) => $['group-chat-state-interrupted'])}
                  </span>
                  {record.reason && <span className="truncate">{record.reason}</span>}
                </div>
                <div className="flex items-center gap-1.5">
                  {!candidateCount && !record.scenarioTravel && (
                    <Button
                      variant="outline"
                      size="xs"
                      className="h-7 gap-1 px-2.5 text-xs"
                      disabled={pending || !lines.length}
                      onClick={() => void act('summary', { id })}
                    >
                      <Sparkles className="size-3" />
                      <span>{t(($) => $['group-chat-summarize'])}</span>
                    </Button>
                  )}
                  {candidateCount > 0 && (
                    <Button
                      variant="secondary"
                      size="xs"
                      className="h-7 gap-1 px-2.5 text-xs"
                      onClick={() => setMemoryOpen((open) => !open)}
                    >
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
                <ScrollArea className="max-h-[260px] border-t border-border/70 px-4 py-3">
                  <div className="mx-auto flex max-w-[780px] flex-col gap-3">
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

      {error && (
        <div
          className="flex shrink-0 items-center justify-between gap-2 border-t border-destructive/25 bg-destructive-soft px-4 py-2 text-xs text-destructive"
          role="alert"
        >
          <span className="min-w-0 flex-1 break-words">{error}</span>
          <button
            type="button"
            data-slot="group-action"
            onClick={() => setError('')}
            aria-label={t(($) => $['core-common-close-notification'], { ns: 'translation' })}
            className="flex size-5 shrink-0 items-center justify-center rounded text-destructive/80 hover:text-destructive"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}

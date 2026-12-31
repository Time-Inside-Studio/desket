import { Skeleton } from '../../shared/ui/skeleton';
import { NativeSelect } from '../../shared/ui/native-select';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { groupChatStages, groupChatAutonomy, groupChatStates, translateKnown } from '../../shared/dynamic-selectors';
import { registerGroupChatResources } from '../../shared/locales/group-chat';
import { ArchiveRestore, Download, MessageCircle, Send, Square, Trash2 } from 'lucide-react';
import { Button } from '../../shared/ui/button';
import { Collapsible } from '../../shared/ui/collapsible';
import { MultiSelect } from '../../shared/ui/multi-select';
import { Input } from '../../shared/ui/input';
import { ActionRow } from '../../shared/ui/page-layout';
import { NativeSwitch } from '../../shared/ui/switch';
import { localizedCatalogLabel } from '../../shared/catalog-display.mts';
import { localizedGroupChatReason } from '../../shared/group-chat-display.mts';
import { ChatLines } from './group-chat/messages';
import { ChatModePicker, ChatRoleGroup, ChatRoleOption } from './group-chat/choices';
import { MemoryCandidate } from './group-chat/memory';
import type { ChatSnapshot, ChatBackdrop, ChatSurface, InlineChatProps } from './group-chat/types';
import { useGroupChatActions } from './group-chat/actions';
import { chat } from './group-chat/chat-api';
import { useGroupChatSnapshot } from './group-chat/subscriptions';
import { getSceneRoles, getTextParticipantIds, isSceneGroupValid } from './group-chat/scene';

registerGroupChatResources();

type Surface = ChatSurface;
type Backdrop = ChatBackdrop;

export function InlineChat({
  pageVisible,
  open,
  setOpen,
  manageable,
  status,
  selected,
  roleName,
  characterName,
  actions,
  children,
}: InlineChatProps) {
  const { t, i18n } = useTranslation();
  const { t: groupT } = useTranslation('group-chat');
  const reason = (source: string | undefined) => localizedGroupChatReason(source, t);
  const [mode, setMode] = useState<Surface>('desktop'),
    [automaticOpen, setAutomaticOpen] = useState(false),
    [recordsOpen, setRecordsOpen] = useState(false),
    [wantedRecord, setWantedRecord] = useState('');
  const [topic, setTopic] = useState<string | null>(null),
    [insert, setInsert] = useState('');
  const [backdropId, setBackdropId] = useState(''),
    [sceneDraft, setSceneDraft] = useState<string | null>(null);
  const [stageSelections, setStageSelections] = useState<Record<string, string[]>>({});
  const [backdropImage, setBackdropImage] = useState<{ id: string; image: string | null } | null>(null);
  const toggle = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  const expanded = pageVisible && (open || automaticOpen || recordsOpen),
    showRoster = open && mode !== 'desktop';
  const snapshot = useGroupChatSnapshot({ expanded, recordsOpen, wantedRecord, showRoster });
  const { act, pending } = useGroupChatActions();
  const conversationVisible = pageVisible && open;
  const current = snapshot?.active,
    record = snapshot?.record;
  const stageWindow = !!current?.stageWindow;
  const displayMode: Surface = current?.backdrop ? 'scenario' : current?.surface || mode;
  const scenario = displayMode === 'scenario';
  const backdrops: Backdrop[] = snapshot?.backdrops || [];
  const backdrop: Backdrop | undefined =
    current?.backdrop || backdrops.find((choice) => choice.id === backdropId) || backdrops[0];
  const imageId = conversationVisible && scenario && !stageWindow ? backdrop?.id : undefined;
  const visibleImage = backdropImage?.id === imageId ? backdropImage : undefined;

  useEffect(() => {
    if (!imageId) return;
    let closed = false;
    void chat('scenario-backdrop', { id: imageId }).then(
      (result) => {
        if (!closed) setBackdropImage({ id: imageId, image: result.image });
      },
      () => {
        if (!closed) setBackdropImage({ id: imageId, image: null });
      },
    );
    return () => {
      closed = true;
    };
  }, [imageId]);

  useLayoutEffect(() => {
    if (!conversationVisible) return;
    const sync = () => {
      void chat('visibility', { visible: !document.hidden }).catch(() => {});
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      void chat('visibility', { visible: false }).catch(() => {});
    };
  }, [conversationVisible]);
  useLayoutEffect(() => {
    if (conversationVisible) {
      panel.current?.scrollIntoView({ block: 'nearest' });
      panel.current?.focus({ preventScroll: true });
    }
  }, [conversationVisible]);

  const presentedId =
    conversationVisible && !stageWindow && current?.surface === 'window' && !current.live?.speech
      ? current.live?.id
      : null;
  const readingTime = Math.min(6500, Math.max(1800, (current?.live?.text?.length || 0) * 60));
  useEffect(() => {
    if (!presentedId || document.hidden) return;
    let frame = 0,
      timer: ReturnType<typeof setTimeout>;
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timer = setTimeout(() => {
          if (!document.hidden) void chat('ack', { id: presentedId }).catch(() => {});
        }, readingTime);
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [presentedId, readingTime]);

  function close() {
    setOpen(false);
    toggle.current?.focus();
  }
  const installed = snapshot?.windowRoles || [],
    desktop = snapshot?.desktopRoles || [];
  const sceneId = scenario ? backdrop?.id : undefined;
  const collectionScene = scenario && backdrop?.collectionId ? backdrop : undefined;
  const sceneRoles = getSceneRoles(installed, collectionScene);
  const savedIds = snapshot?.settings?.selected ?? [];
  const textIds = getTextParticipantIds({
    surface: current?.surface,
    participants: current?.participants,
    scene: collectionScene,
    sceneId,
    stageSelections,
    savedIds,
    roles: sceneRoles,
  });
  const capacity = scenario ? (collectionScene?.seats?.length ?? 3) : 4;
  const roster = selected.map((id: string) => desktop.find((role) => role.instanceId === id));
  const compatible = roster.every((role) => role?.eligible && role.displayId === roster[0]?.displayId);
  const blockers = roster.flatMap((role, index) =>
    role?.eligible
      ? []
      : [
          `${role ? characterName(role.characterId, role.name) : roleName(selected[index])}：${reason(role?.reason) || groupT(($) => $['group-chat-unavailable'])}`,
        ],
  );
  const groupValid =
    displayMode === 'desktop'
      ? selected.length >= 2 && compatible
      : isSceneGroupValid({
          ids: textIds,
          capacity,
          requiredCast: collectionScene?.scriptCast ?? [],
          roles: installed,
        });
  const active = !!current,
    locked = !manageable || !!pending,
    mutating = locked || active || !!snapshot?.summary || !!snapshot?.confirming;
  const unsafeRecord = mutating || !!snapshot?.unsaved,
    shown = current || snapshot?.latest;
  const resume =
    !current &&
    displayMode === 'window' &&
    shown?.surface === 'window' &&
    !shown.collectionScene &&
    !shown.autonomous &&
    !shown.scenarioTravel
      ? shown.id
      : undefined;
  const canInsert = !!resume || (active && !current.autonomous);
  const autoSettings = snapshot?.settings;
  const [checkingAuto, setCheckingAuto] = useState(false);
  const [checkFailed, setCheckFailed] = useState(false);
  const autoRequest = useRef(0);
  useLayoutEffect(() => {
    setCheckingAuto(false);
    setCheckFailed(false);
    return () => {
      autoRequest.current++;
    };
  }, [pageVisible, manageable]);
  const describeAuto = (view: ChatSnapshot) =>
    groupT(($) => $['group-chat-auto-preview'], {
      names:
        view.desktopRoles
          .filter((role) => !view.settings.excluded.includes(role.characterId))
          .map((role) => characterName(role.characterId, role.name))
          .join(' / ') || groupT(($) => $['group-chat-no-roles']),
      minutes: view.settings.intervalMinutes,
    });
  async function enableAuto() {
    const request = ++autoRequest.current;
    setCheckingAuto(true);
    setCheckFailed(false);
    try {
      const current = await chat('view');
      if (request !== autoRequest.current || document.hidden || !pageVisible) return;
      if (confirm(describeAuto(current) + ' ' + groupT(($) => $['group-chat-auto-ask'])))
        await act('settings', { autonomous: true });
    } catch {
      if (request === autoRequest.current) setCheckFailed(true);
    } finally {
      if (request === autoRequest.current) setCheckingAuto(false);
    }
  }
  const statusText = current
    ? `${groupT(current.autonomous ? ($) => $['group-chat-automatic'] : scenario ? ($) => $['group-chat-scenario'] : current.surface === 'desktop' ? ($) => $['group-chat-desktop'] : ($) => $['group-chat-text'])} / ${translateKnown(t, groupChatStages, current.stage, current.stage)}${current.stage === 'waiting' || (current.surface === 'window' && !scenario) ? '' : ` / ${groupT(($) => $['group-chat-turn'], { count: current.turn + 1 })}`}`
    : reason(snapshot?.latest?.reason) || groupT(($) => $['group-chat-not-started']);
  const opening = sceneDraft ?? backdrop?.opening ?? '';
  const startTopic = scenario ? opening : (topic ?? groupT(($) => $['group-chat-default-topic']));

  return (
    <>
      <ActionRow className="inline-chat-toolbar py-control">
        <Button
          ref={toggle}
          id="open-multi-chat"
          data-chat-draft={insert || topic || sceneDraft ? 'true' : undefined}
          type="button"
          disabled={!manageable && !open}
          aria-controls="inline-chat"
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <MessageCircle size={16} />
          {groupT(($) => $['group-chat-open'])}
        </Button>
        {actions}
        <label className="inline-chat-switch ms-auto inline-flex items-center gap-control whitespace-nowrap">
          <NativeSwitch
            id="chat-automatic"
            checked={autoSettings?.autonomous ?? !!status?.autonomous}
            disabled={locked || !status || checkingAuto}
            onChange={(event) =>
              event.target.checked ? void enableAuto() : void act('settings', { autonomous: false })
            }
          />
          {groupT(($) => $['group-chat-automatic'])}
        </label>
      </ActionRow>
      {children}
      {checkFailed && (
        <p role="alert" className="text-caption text-destructive">
          {groupT(($) => $['group-chat-auto-check-failed'])}
        </p>
      )}
      {snapshot?.fault && (
        <p className="inline-chat-error text-caption text-destructive [overflow-wrap:anywhere]" role="alert">
          {snapshot.fault}
        </p>
      )}
      <div
        className="inline-disclosure grid grid-rows-[0fr] overflow-clip opacity-0 data-[open=true]:grid-rows-[1fr] data-[open=true]:opacity-100"
        data-open={open}
        inert={!open}
      >
        <div className="min-h-0">
          <section
            ref={panel}
            id="inline-chat"
            className="inline-chat mt-control min-w-0 border-t border-border py-row"
            tabIndex={-1}
            aria-labelledby="inline-chat-title"
          >
            <div className="inline-chat-heading my-tight flex min-w-0 flex-wrap items-center justify-between gap-control">
              <h3 className="text-heading font-[650]" id="inline-chat-title">
                {groupT(($) => $['group-chat-open'])}
              </h3>
              <Button type="button" variant="ghost" onClick={close}>
                {groupT(($) => $['group-chat-close'])}
              </Button>
            </div>
            <ChatModePicker value={displayMode} disabled={active || locked} onChange={setMode} />
            {displayMode === 'desktop' ? (
              <>
                <p className="text-caption text-muted-foreground">
                  {selected.length
                    ? groupT(($) => $['group-chat-participants'], { names: selected.map(roleName).join('、') })
                    : groupT(($) => $['group-chat-none-selected'])}
                </p>
                {!active &&
                  (blockers.length > 0 ? (
                    <p className="text-caption text-muted-foreground">{blockers.join('；')}</p>
                  ) : selected.length >= 2 && !compatible ? (
                    <p className="text-caption text-muted-foreground">{groupT(($) => $['group-chat-same-screen'])}</p>
                  ) : null)}
              </>
            ) : (
              <ChatRoleGroup disabled={active || locked}>
                <legend>
                  {scenario
                    ? groupT(($) => $['group-chat-capacity'], { count: textIds.length, capacity })
                    : groupT(($) => $['group-chat-installed'])}
                </legend>
                {sceneRoles.map((role) => {
                  const checked = textIds.includes(role.characterId),
                    added = [...textIds, role.characterId];
                  const roomFull = !checked && added.length > capacity;
                  return (
                    <ChatRoleOption key={role.characterId} title={reason(role.reason) || undefined}>
                      <Input
                        type="checkbox"
                        data-character={role.characterId}
                        checked={checked}
                        disabled={(!checked && !role.eligible) || roomFull}
                        onChange={(event) => {
                          const next = event.target.checked ? added : textIds.filter((id) => id !== role.characterId);
                          if (collectionScene && sceneId)
                            setStageSelections((previous) => ({ ...previous, [sceneId]: next }));
                          else void act('preferences', { windowSelection: next });
                        }}
                      />
                      {characterName(role.characterId, role.name)}{' '}
                      <small className="muted">
                        {reason(role.reason) ||
                          (role.instanceId
                            ? t(($) => $['core-status-running'])
                            : groupT(($) => $['group-chat-not-running']))}
                      </small>
                    </ChatRoleOption>
                  );
                })}
                {!sceneRoles.length && (
                  <p className="text-caption text-muted-foreground">
                    {snapshot ? (
                      groupT(($) => $['group-chat-no-roles'])
                    ) : (
                      <Skeleton label={groupT(($) => $['group-chat-loading-roles'])} />
                    )}
                  </p>
                )}
              </ChatRoleGroup>
            )}
            {scenario && (
              <div className="inline-chat-form mt-control">
                <label htmlFor="chat-backdrop">{groupT(($) => $['group-chat-backdrop'])}</label>
                <NativeSelect
                  id="chat-backdrop"
                  value={backdrop?.id || ''}
                  disabled={active || locked || !backdrop}
                  onChange={(event) => {
                    if (!sceneDraft?.trim() || sceneDraft === backdrop?.opening) setSceneDraft(null);
                    setBackdropId(event.target.value);
                  }}
                >
                  {Array.from(new Set(backdrops.map((choice) => choice.group)), (group) => (
                    <optgroup key={group} label={group}>
                      {backdrops
                        .filter((choice) => choice.group === group)
                        .map((choice) => (
                          <option key={choice.id} value={choice.id}>
                            {choice.name}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </NativeSelect>
                {stageWindow ? (
                  <Button
                    id="chat-focus-stage"
                    type="button"
                    onClick={() => void act('scenario-stage-focus')}
                    disabled={locked}
                  >
                    {groupT(($) => $['group-chat-focus-stage'])}
                  </Button>
                ) : !backdrop ? (
                  <p role="status" className="text-caption text-muted-foreground">
                    {groupT(($) => $['group-chat-no-collection-scenes'])}
                  </p>
                ) : visibleImage?.image ? (
                  <img
                    className="inline-chat-backdrop mt-control block max-h-[220px] min-h-[64px] w-full rounded-panel bg-muted object-cover"
                    src={visibleImage.image}
                    alt={backdrop?.name || ''}
                    onError={() => imageId && setBackdropImage({ id: imageId, image: null })}
                  />
                ) : (
                  <p
                    className="inline-chat-backdrop mt-control block max-h-[220px] min-h-[64px] w-full rounded-panel bg-muted p-field text-muted-foreground"
                    role="status"
                  >
                    {visibleImage ? (
                      groupT(($) => $['group-chat-no-backdrop'])
                    ) : (
                      <Skeleton label={groupT(($) => $['group-chat-loading-backdrop'])} />
                    )}
                  </p>
                )}
              </div>
            )}
            <form
              className="inline-chat-form mt-control"
              onSubmit={async (event) => {
                event.preventDefault();
                if (
                  !groupValid ||
                  (displayMode !== 'window' && !startTopic.trim()) ||
                  mutating ||
                  (scenario && !backdrop)
                )
                  return;
                const input =
                  mode === 'desktop'
                    ? { surface: mode, instanceIds: selected, topic: startTopic }
                    : {
                        surface: 'window',
                        ids: textIds,
                        topic: startTopic,
                        ...(scenario ? { backdropId: backdrop?.id } : {}),
                      };
                if (await act('start', input)) {
                  setInsert('');
                }
              }}
            >
              <label htmlFor="chat-topic">
                {scenario ? groupT(($) => $['group-chat-scene-description']) : groupT(($) => $['group-chat-topic'])}
              </label>
              <div className="inline-chat-fields flex items-center flex-wrap gap-control min-w-0">
                <Input
                  id="chat-topic"
                  className="max-w-full flex-[1_1_180px]"
                  value={startTopic}
                  maxLength={500}
                  onChange={(event) => (scenario ? setSceneDraft(event.target.value) : setTopic(event.target.value))}
                  disabled={active || locked}
                />
                <Button
                  id="chat-start"
                  type="submit"
                  disabled={
                    mutating ||
                    !groupValid ||
                    (displayMode !== 'window' && !startTopic.trim()) ||
                    (scenario && !backdrop)
                  }
                >
                  {scenario ? groupT(($) => $['group-chat-enter-scene']) : groupT(($) => $['group-chat-start'])}
                </Button>
              </div>
            </form>
            <div className="inline-chat-heading my-tight flex min-w-0 flex-wrap items-center justify-between gap-control">
              <p className="text-caption text-muted-foreground" role="status">
                {statusText}
              </p>
              {active && (
                <Button
                  id="chat-stop"
                  type="button"
                  variant="outline"
                  disabled={!manageable}
                  onClick={() => void act('stop')}
                >
                  <Square size={14} />
                  {groupT(($) => $['group-chat-stop'])}
                </Button>
              )}
            </div>
            <ChatLines
              lines={shown?.lines}
              live={stageWindow ? null : current?.live}
              participants={shown?.allParticipants || shown?.participants}
              log
            />
            {!stageWindow && current?.retry && (
              <ActionRow>
                <p className="inline-chat-error text-caption text-destructive [overflow-wrap:anywhere]" role="alert">
                  {groupT(($) => $['group-chat-paused'], { message: current.retry.message })}
                </p>
                <Button
                  id="chat-retry-round"
                  type="button"
                  variant="outline"
                  disabled={locked}
                  onClick={() => void act('retry-round')}
                >
                  {current.retry.count === 1
                    ? groupT(($) => $['group-chat-retry-line'])
                    : groupT(($) => $['group-chat-retry-round'])}
                </Button>
              </ActionRow>
            )}
            {current?.queued > 0 && (
              <p className="text-caption text-muted-foreground" role="status">
                {groupT(($) => $['group-chat-queued'], { count: current.queued })}
              </p>
            )}
            {current?.live?.expressionStatus && (
              <p className="text-caption text-muted-foreground">{reason(current.live.expressionStatus)}</p>
            )}
            {!scenario && (
              <form
                className="inline-chat-form inline-chat-fields mt-control flex min-w-0 flex-wrap items-center gap-control"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!insert.trim() || !canInsert || locked) return;
                  if (await act('insert', { id: resume, text: insert }))
                    setInsert((value) => (value === insert ? '' : value));
                }}
              >
                <Input
                  className="max-w-full flex-[1_1_180px]"
                  id="chat-insert"
                  aria-label={groupT(($) => $['group-chat-insert'])}
                  placeholder={groupT(($) => $['group-chat-insert'])}
                  maxLength={500}
                  value={insert}
                  disabled={!canInsert || !manageable}
                  onChange={(event) => setInsert(event.target.value)}
                />
                <Button
                  id="chat-send"
                  type="submit"
                  variant="outline"
                  disabled={!canInsert || locked || !insert.trim() || (current?.queued ?? 0) >= 3}
                >
                  <Send size={15} />
                  {t(($) => $['core-chat-send'])}
                </Button>
              </form>
            )}
          </section>
        </div>
      </div>
      <Collapsible
        className="inline-chat-details mt-tight border-t border-border [&>summary]:py-control [&>summary]:font-semibold"
        label={groupT(($) => $['group-chat-automatic-settings'])}
        open={automaticOpen}
        onToggle={(event) => setAutomaticOpen(event.currentTarget.open)}
      >
        {autoSettings && (
          <div className="inline-chat-disclosure grid min-w-0 gap-control pb-control">
            {snapshot.autonomy && (
              <p className="text-caption text-muted-foreground" role="status">
                {['off', 'suspended', 'occupied', 'storage', 'interval', 'idle', 'roles', 'ready'].includes(
                  snapshot.autonomy.code,
                )
                  ? translateKnown(t, groupChatAutonomy, snapshot.autonomy.code, snapshot.autonomy.code)
                  : snapshot.autonomy.message}
              </p>
            )}
            <label className="inline-chat-interval flex items-center gap-control">
              {groupT(($) => $['group-chat-interval'])}
              <Input
                key={autoSettings.intervalMinutes}
                className="w-[80px]"
                type="number"
                min={1}
                max={180}
                step={1}
                defaultValue={autoSettings.intervalMinutes}
                disabled={locked}
                onBlur={(event) => {
                  if (!event.target.reportValidity() || !event.target.value) {
                    event.target.value = String(autoSettings.intervalMinutes);
                    return;
                  }
                  const minutes = Number(event.target.value);
                  if (minutes !== autoSettings.intervalMinutes)
                    void act('settings', { intervalMinutes: minutes }).then((ok) => {
                      if (!ok) event.target.value = String(autoSettings.intervalMinutes);
                    });
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
              />
            </label>
            <label htmlFor="auto-exclude" className="text-caption font-medium">
              {groupT(($) => $['group-chat-exclude'])}
            </label>
            <MultiSelect
              visible={pageVisible}
              id="auto-exclude"
              label={groupT(($) => $['group-chat-exclude'])}
              options={desktop.map((role) => ({
                value: role.characterId,
                label: characterName(role.characterId, role.name),
              }))}
              value={autoSettings.excluded}
              disabled={locked}
              onChange={(excluded) => void act('settings', { excluded })}
            />
            <p role="status" className="text-caption text-muted-foreground">
              {describeAuto(snapshot)}
            </p>
          </div>
        )}
      </Collapsible>
      <Collapsible
        className="inline-chat-details mt-tight border-t border-border [&>summary]:py-control [&>summary]:font-semibold"
        label={groupT(($) => $['group-chat-records-settings'])}
        id="chat-records"
        open={recordsOpen}
        onToggle={(event) => setRecordsOpen(event.currentTarget.open)}
      >
        {snapshot && (
          <div className="inline-chat-disclosure grid min-w-0 gap-control pb-control">
            <div className="inline-chat-fields flex items-center flex-wrap gap-control min-w-0">
              <label htmlFor="chat-history">{groupT(($) => $['group-chat-records'])}</label>
              <NativeSelect
                className="max-w-full flex-[1_1_180px]"
                id="chat-history"
                value={
                  wantedRecord && snapshot.records.some((row) => row.id === wantedRecord)
                    ? wantedRecord
                    : record?.id || ''
                }
                onChange={(event) => setWantedRecord(event.target.value)}
              >
                {!snapshot.records.length && <option value="">{groupT(($) => $['group-chat-no-records'])}</option>}
                {snapshot.records.map((row) => (
                  <option key={row.id} value={row.id}>
                    {(
                      row.participants?.map((person) => localizedCatalogLabel(person, i18n.language)) ||
                      row.names ||
                      []
                    ).join('、')}{' '}
                    /{' '}
                    {row.surface === 'desktop'
                      ? groupT(($) => $['group-chat-desktop-short'])
                      : groupT(($) => $['group-chat-text-short'])}{' '}
                    / {row.topic} / {translateKnown(t, groupChatStates, row.status, row.status)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <ActionRow>
              <Button
                id="chat-backup"
                type="button"
                variant="outline"
                disabled={locked}
                onClick={() => void act('backup')}
              >
                <Download size={15} />
                {groupT(($) => $['group-chat-backup'])}
              </Button>
              <Button
                id="chat-restore"
                type="button"
                variant="outline"
                disabled={unsafeRecord}
                onClick={() => {
                  if (confirm(groupT(($) => $['group-chat-restore-confirm']))) void act('restore');
                }}
              >
                <ArchiveRestore size={15} />
                {groupT(($) => $['group-chat-restore'])}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={unsafeRecord || !snapshot.records.length}
                onClick={() => {
                  if (confirm(groupT(($) => $['group-chat-clear-confirm']))) void act('clear');
                }}
              >
                {groupT(($) => $['group-chat-clear'])}
              </Button>
              {snapshot.unsaved > 0 && (
                <Button type="button" disabled={locked} onClick={() => void act('retry-save')}>
                  {groupT(($) => $['group-chat-retry-save'])}
                </Button>
              )}
            </ActionRow>
            {record &&
              (!wantedRecord ||
                !snapshot.records.some((row) => row.id === wantedRecord) ||
                record.id === wantedRecord) && (
                <>
                  <ChatLines lines={record.lines} participants={record.participants} />
                  {record.reason && <p className="text-caption text-muted-foreground">{reason(record.reason)}</p>}
                  <ActionRow>
                    {record.scenarioTravel ? (
                      <span className="text-caption text-muted-foreground">
                        {groupT(($) => $['group-chat-travel-history'])}
                      </span>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          mutating ||
                          record.status === 'active' ||
                          !record.lines.some((line) => line.kind === 'assistant')
                        }
                        onClick={() => void act('summary', { id: record.id })}
                      >
                        {snapshot.summary
                          ? groupT(($) => $['group-chat-summarizing'])
                          : groupT(($) => $['group-chat-summarize'])}
                      </Button>
                    )}
                    {snapshot.summary && (
                      <Button type="button" variant="outline" onClick={() => void act('cancel-summary')}>
                        {groupT(($) => $['group-chat-cancel-summary'])}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={unsafeRecord}
                      onClick={() => {
                        if (confirm(groupT(($) => $['group-chat-delete-confirm'])))
                          void act('delete', { id: record.id });
                      }}
                    >
                      <Trash2 size={15} />
                      {groupT(($) => $['group-chat-delete'])}
                    </Button>
                  </ActionRow>
                  {record.profileMismatch && (
                    <ActionRow>
                      <p className="text-caption text-muted-foreground">
                        {groupT(($) => $['group-chat-profile-mismatch'])}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={mutating}
                        onClick={() => {
                          if (confirm(groupT(($) => $['group-chat-rebind-confirm'])))
                            void act('rebind', { id: record.id, confirmed: true });
                        }}
                      >
                        {groupT(($) => $['group-chat-rebind'])}
                      </Button>
                    </ActionRow>
                  )}
                  {record.candidates.map((candidate) => (
                    <MemoryCandidate
                      key={record.id + ':' + candidate.id}
                      candidate={candidate}
                      row={record}
                      receipt={snapshot.receipts.find((receipt) => receipt.candidateId === candidate.id)}
                      disabled={mutating}
                      act={act}
                      characterName={characterName}
                    />
                  ))}
                </>
              )}
          </div>
        )}
      </Collapsible>
    </>
  );
}

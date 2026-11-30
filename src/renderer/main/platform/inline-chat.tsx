import { Textarea } from '../../shared/ui/textarea';
import { NativeSelect } from '../../shared/ui/native-select';
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { groupChatStages, groupChatAutonomy, groupChatStates, translateKnown } from '../../shared/dynamic-selectors';
import { registerGroupChatResources } from '../../shared/locales/group-chat';
import { ArchiveRestore, Download, MessageCircle, Send, Square, Trash2 } from 'lucide-react';
import { Button } from '../../shared/ui/button';
import { ScrollArea } from '../../shared/ui/scroll-area';
import { Collapsible } from '../../shared/ui/collapsible';
import { notify } from './notifications';
import { Input } from '../../shared/ui/input';
import { ScenarioLine } from './scenario-line';
import { scenarioLayout, scenarioCapacity } from '../../../../dist/runtime/scenario-stage/layout.cjs';
import { localizedCatalogLabel, localizedSpeakerName } from '../../shared/catalog-display.mts';
import { localizedGroupChatReason } from '../../shared/group-chat-display.mts';

registerGroupChatResources();

type Surface = 'window' | 'desktop' | 'scenario';
type Backdrop = { id: string; group: string; name: string; opening: string };

async function chat(name: string, input: object = {}) {
  const result = await window.platform.chat(name, input);
  if (result?.error) throw Error(result.error);
  return result;
}

function Lines({ lines, live, participants, log = false }: any) {
  const { t, i18n } = useTranslation();
  const speaker = (line: any) =>
    localizedSpeakerName(
      line,
      participants,
      i18n.language,
      t(($) => $['core-chat-you']),
    );
  const container = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = container.current;
    if (log && list) list.scrollTop = list.scrollHeight;
  }, [log, lines?.length, live?.id]);
  return (
    <ScrollArea
      className="inline-chat-lines max-h-[220px] min-h-[58px] rounded-[6px] border border-border bg-background [overflow-wrap:anywhere]"
      viewport={{
        ref: container,
        role: log ? 'log' : 'region',
        'aria-label': log ? t(($) => $['group-chat-current']) : t(($) => $['group-chat-history']),
        className: 'overscroll-contain px-2.5 py-1.5',
      }}
    >
      <ol className="list-none">
        {!lines?.length && !live && <li className="muted">{t(($) => $['group-chat-empty'])}</li>}
        {lines?.map((line: any) => (
          <li key={line.id} className="select-text">
            <strong>{speaker(line)}</strong> {line.text}
          </li>
        ))}
        {live && (
          <li key={live.id} data-live-id={live.id} className="select-text">
            <strong>{speaker(live)}</strong>{' '}
            {live.speech ? <ScenarioLine id={live.id} text={live.speech} fullText={live.text} /> : live.text}
          </li>
        )}
      </ol>
    </ScrollArea>
  );
}

function MemoryCandidate({ candidate, row, receipt, disabled, act, characterName }: any) {
  const { t } = useTranslation();
  const locked = receipt?.results.some((result: any) => result.ok),
    [text, setText] = useState(candidate.text),
    [targets, setTargets] = useState<string[]>([]);
  const available = (id: string) => !receipt?.results.some((result: any) => result.characterId === id && result.ok);
  const selected = targets.filter(available);
  return (
    <div className="inline-chat-candidate grid gap-[6px] border-t border-border pt-[8px]">
      <Textarea
        aria-label={t(($) => $['group-chat-memory'])}
        maxLength={500}
        value={text}
        disabled={disabled || locked}
        onChange={(event) => setText(event.target.value)}
      />
      <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
        {row.participants.map((person: any) => (
          <label key={person.characterId}>
            <Input
              type="checkbox"
              checked={selected.includes(person.characterId)}
              disabled={disabled || !available(person.characterId)}
              onChange={(event) =>
                setTargets(
                  event.target.checked
                    ? [...selected, person.characterId]
                    : selected.filter((id) => id !== person.characterId),
                )
              }
            />
            {characterName(person.characterId, person.name)}
          </label>
        ))}
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={disabled || row.profileMismatch || !selected.length || !text.trim()}
        onClick={() => act('confirm', { sessionId: row.id, candidateId: candidate.id, text, targets: selected })}
      >
        {t(($) => $['group-chat-confirm-memory'])}
      </Button>
      <p className="small muted text-[12px]" role="status">
        {receipt?.results
          .map(
            (result: any) =>
              `${characterName(result.characterId, row.participants.find((person: any) => person.characterId === result.characterId)?.name || result.characterId)}：${result.ok ? t(($) => $['group-chat-written']) : result.error}`,
          )
          .join('；') || t(($) => $['group-chat-not-written'])}
      </p>
    </div>
  );
}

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
}: any) {
  const { t, i18n } = useTranslation();
  const reason = (source: string | undefined) => localizedGroupChatReason(source, t);
  const [mode, setMode] = useState<Surface>('desktop'),
    [automaticOpen, setAutomaticOpen] = useState(false),
    [recordsOpen, setRecordsOpen] = useState(false),
    [wantedRecord, setWantedRecord] = useState('');
  const [snapshot, setSnapshot] = useState<any>(null),
    [pending, setPending] = useState(''),
    [topic, setTopic] = useState('今天一起休息一下'),
    [insert, setInsert] = useState('');
  const [backdropId, setBackdropId] = useState('break'),
    [sceneDraft, setSceneDraft] = useState<string | null>(null);
  const [stageSelections, setStageSelections] = useState<Record<string, string[]>>({});
  const [backdropImage, setBackdropImage] = useState<{ id: string; image: string | null } | null>(null);
  const [movement, setMovement] = useState(''),
    [addressed, setAddressed] = useState(''),
    [follow, setFollow] = useState(false);
  const requestBusy = useRef(''),
    toggle = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLElement>(null);
  const expanded = pageVisible && (open || automaticOpen || recordsOpen),
    showRoster = open && mode !== 'desktop';
  const conversationVisible = pageVisible && open;
  const current = snapshot?.active,
    record = snapshot?.record;
  const stageWindow = !!current?.stageWindow;
  const displayMode: Surface = current?.backdrop ? 'scenario' : current?.surface || mode;
  const scenario = displayMode === 'scenario';
  const chooseScene = scenario && !current && snapshot?.scenarioCatalog;
  const backdrops: Backdrop[] = snapshot?.backdrops || [];
  const backdrop: Backdrop | undefined = current?.backdrop || backdrops.find((choice) => choice.id === backdropId);
  const imageId = conversationVisible && scenario && !stageWindow && !chooseScene ? backdrop?.id : undefined;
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
  useEffect(() => {
    if (!expanded) {
      setSnapshot(null);
      return;
    }
    let closed = false,
      running = false,
      again = false;
    async function refresh() {
      if (closed) return;
      if (running) {
        again = true;
        return;
      }
      running = true;
      try {
        const next = await chat('view', { records: recordsOpen, recordId: wantedRecord, roster: showRoster });
        if (!closed) setSnapshot(next);
      } catch (error: any) {
        if (!closed) notify(error.message, true);
      } finally {
        running = false;
        if (again) {
          again = false;
          void refresh();
        }
      }
    }
    const unsubscribe = window.platform.onChatChange(refresh);
    void refresh();
    return () => {
      closed = true;
      unsubscribe();
    };
  }, [expanded, recordsOpen, wantedRecord, showRoster]);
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

  async function act(name: string, input: object = {}) {
    if (requestBusy.current && name !== 'cancel-summary' && name !== 'stop') return false;
    const interrupt = !!requestBusy.current;
    if (!interrupt) {
      requestBusy.current = name;
      setPending(name);
    }
    try {
      const result = await chat(name, input);
      if (result?.receiptWarning) notify(result.receiptWarning);
      return true;
    } catch (error: any) {
      notify(error.message, true);
      return false;
    } finally {
      if (!interrupt) {
        requestBusy.current = '';
        setPending('');
      }
    }
  }
  function close() {
    setOpen(false);
    toggle.current?.focus();
  }
  const installed = snapshot?.windowRoles || [],
    desktop = snapshot?.desktopRoles || [];
  const sceneId = scenario ? backdrop?.id : undefined;
  const layout = sceneId ? scenarioLayout(sceneId) : null;
  const savedIds: string[] = snapshot?.settings.selected || [];
  const textIds: string[] = (
    current?.surface === 'window'
      ? current.participants.map((role: any) => role.characterId)
      : layout && sceneId
        ? (stageSelections[sceneId] ?? savedIds)
        : savedIds
  ).filter((id: string) => installed.some((role: any) => role.characterId === id));
  const capacity = scenario ? scenarioCapacity(sceneId, textIds) : 4;
  const roster = selected.map((id: string) => desktop.find((role: any) => role.instanceId === id));
  const compatible = roster.every((role: any) => role?.eligible && role.displayId === roster[0]?.displayId);
  const blockers = roster.flatMap((role: any, index: number) =>
    role?.eligible
      ? []
      : [
          `${role ? characterName(role.characterId, role.name) : roleName(selected[index])}：${reason(role?.reason) || t(($) => $['group-chat-unavailable'])}`,
        ],
  );
  const groupValid =
    displayMode === 'desktop'
      ? selected.length >= 2 && compatible
      : textIds.length >= 2 &&
        textIds.length <= capacity &&
        textIds.every((id) => installed.find((role: any) => role.characterId === id)?.eligible);
  const active = !!current,
    locked = !manageable || !!pending,
    mutating = locked || active || !!snapshot?.summary || !!snapshot?.confirming;
  const unsafeRecord = mutating || !!snapshot?.unsaved,
    shown = current || snapshot?.latest;
  const autoSettings = snapshot?.settings;
  const statusText = current
    ? `${t(current.autonomous ? ($) => $['group-chat-automatic'] : scenario ? ($) => $['group-chat-scenario'] : current.surface === 'desktop' ? ($) => $['group-chat-desktop'] : ($) => $['group-chat-text'])} · ${translateKnown(t, groupChatStages, current.stage, current.stage)}${current.stage === 'waiting' ? '' : ` · ${t(($) => $['group-chat-turn'], { count: current.turn + 1 })}`}`
    : reason(snapshot?.latest?.reason) || t(($) => $['group-chat-not-started']);
  const opening = sceneDraft ?? backdrop?.opening ?? '';
  const startTopic = scenario ? opening : topic;

  return (
    <>
      <div className="action-row inline-chat-toolbar py-[8px] items-center m-[20px_0_10px] flex flex-wrap gap-[10px] flex-wrap">
        <Button
          ref={toggle}
          id="open-multi-chat"
          type="button"
          disabled={!manageable && !open}
          aria-controls="inline-chat"
          aria-expanded={open}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <MessageCircle size={16} />
          {t(($) => $['group-chat-open'])}
        </Button>
        {actions}
        <label className="inline-chat-switch ms-auto inline-flex items-center gap-[7px] whitespace-nowrap">
          <Input
            id="chat-automatic"
            type="checkbox"
            role="switch"
            checked={autoSettings?.autonomous ?? !!status?.autonomous}
            disabled={locked || !status}
            onChange={(event) => void act('settings', { autonomous: event.target.checked })}
          />
          {t(($) => $['group-chat-automatic'])}
        </label>
      </div>
      {children}
      {snapshot?.fault && (
        <p className="small inline-chat-error text-destructive [overflow-wrap:anywhere] text-[12px]" role="alert">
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
            className="inline-chat mt-[8px] border-t border-border py-[10px] min-w-0"
            tabIndex={-1}
            aria-labelledby="inline-chat-title"
          >
            <div className="inline-chat-heading justify-between my-[4px] flex items-center flex-wrap gap-[8px] min-w-0">
              <h3 id="inline-chat-title">{t(($) => $['group-chat-open'])}</h3>
              <Button type="button" variant="ghost" onClick={close}>
                {t(($) => $['group-chat-close'])}
              </Button>
            </div>
            <fieldset
              aria-label={t(($) => $['group-chat-mode'])}
              className="inline-chat-modes inline-flex flex-wrap gap-[2px] p-[2px] bg-secondary rounded-[6px] m-[0_0_6px] border-0"
              disabled={active || locked}
            >
              <label>
                <Input
                  type="radio"
                  name="inline-chat-mode"
                  value="desktop"
                  checked={displayMode === 'desktop'}
                  onChange={() => setMode('desktop')}
                />
                <span>{t(($) => $['group-chat-desktop'])}</span>
              </label>
              <label>
                <Input
                  type="radio"
                  name="inline-chat-mode"
                  value="window"
                  checked={displayMode === 'window'}
                  onChange={() => setMode('window')}
                />
                <span>{t(($) => $['group-chat-text'])}</span>
              </label>
              <label>
                <Input
                  type="radio"
                  name="inline-chat-mode"
                  value="scenario"
                  checked={scenario}
                  onChange={() => setMode('scenario')}
                />
                <span>{t(($) => $['group-chat-scenario'])}</span>
              </label>
            </fieldset>
            {displayMode === 'desktop' ? (
              <>
                <p className="small muted text-[12px]">
                  {selected.length
                    ? t(($) => $['group-chat-participants'], { names: selected.map(roleName).join('、') })
                    : t(($) => $['group-chat-none-selected'])}
                </p>
                {!active &&
                  (blockers.length > 0 ? (
                    <p className="small muted text-[12px]">{blockers.join('；')}</p>
                  ) : selected.length >= 2 && !compatible ? (
                    <p className="small muted text-[12px]">{t(($) => $['group-chat-same-screen'])}</p>
                  ) : null)}
              </>
            ) : chooseScene ? (
              <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                <Button
                  id="chat-open-scene-catalog"
                  type="button"
                  disabled={mutating}
                  onClick={() => void act('scenario-catalog')}
                >
                  {t(($) => $['group-chat-choose-scene'])}
                </Button>
                <p className="small muted text-[12px]">{t(($) => $['group-chat-scene-hint'])}</p>
              </div>
            ) : (
              <fieldset
                className="action-row inline-chat-roles p-0 min-w-0 items-center m-[20px_0_10px] flex flex-wrap gap-[10px] flex-wrap border-0"
                disabled={active || locked}
              >
                <legend>
                  {scenario
                    ? t(($) => $['group-chat-capacity'], { count: textIds.length, capacity })
                    : t(($) => $['group-chat-installed'])}
                </legend>
                {installed.map((role: any) => {
                  const checked = textIds.includes(role.characterId),
                    added = [...textIds, role.characterId];
                  const roomFull = !checked && added.length > (scenario ? scenarioCapacity(sceneId, added) : 4);
                  return (
                    <label key={role.characterId} title={reason(role.reason) || undefined}>
                      <Input
                        type="checkbox"
                        data-character={role.characterId}
                        checked={checked}
                        disabled={(!checked && !role.eligible) || roomFull}
                        onChange={(event) => {
                          const next = event.target.checked ? added : textIds.filter((id) => id !== role.characterId);
                          if (layout && sceneId) setStageSelections((previous) => ({ ...previous, [sceneId]: next }));
                          else void act('preferences', { windowSelection: next });
                        }}
                      />
                      {characterName(role.characterId, role.name)}{' '}
                      <small className="muted">
                        {reason(role.reason) ||
                          (role.instanceId
                            ? t(($) => $['core-status-running'])
                            : t(($) => $['group-chat-not-running']))}
                      </small>
                    </label>
                  );
                })}
                {!installed.length && (
                  <p className="small muted text-[12px]">
                    {snapshot ? t(($) => $['group-chat-no-roles']) : t(($) => $['group-chat-loading-roles'])}
                  </p>
                )}
              </fieldset>
            )}
            {scenario && !chooseScene && !current?.scenarioTravel && (
              <div className="inline-chat-form m-[8px_0_0]">
                <label htmlFor="chat-backdrop">{t(($) => $['group-chat-backdrop'])}</label>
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
                    {t(($) => $['group-chat-focus-stage'])}
                  </Button>
                ) : visibleImage?.image ? (
                  <img
                    className="inline-chat-backdrop block w-full min-h-[64px] max-h-[220px] object-cover rounded-[8px] bg-muted mt-[8px] mx-0 mb-0"
                    src={visibleImage.image}
                    alt={backdrop?.name || ''}
                    onError={() => imageId && setBackdropImage({ id: imageId, image: null })}
                  />
                ) : (
                  <p
                    className="inline-chat-backdrop muted block w-full min-h-[64px] max-h-[220px] object-cover rounded-[8px] bg-muted mt-[8px] mx-0 mb-0"
                    role="status"
                  >
                    {visibleImage ? t(($) => $['group-chat-no-backdrop']) : t(($) => $['group-chat-loading-backdrop'])}
                  </p>
                )}
              </div>
            )}
            {current?.scenarioTravel && stageWindow && (
              <Button
                id="chat-focus-stage"
                type="button"
                disabled={locked}
                onClick={() => void act('scenario-stage-focus')}
              >
                {t(($) => $['group-chat-focus-stage'])}
              </Button>
            )}
            {!chooseScene && !current?.scenarioTravel && (
              <form
                className="inline-chat-form m-[8px_0_0]"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!groupValid || !startTopic.trim() || mutating || (scenario && !backdrop)) return;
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
                    setMovement('');
                    setAddressed('');
                    setFollow(false);
                  }
                }}
              >
                <label htmlFor="chat-topic">
                  {scenario ? t(($) => $['group-chat-scene-description']) : t(($) => $['group-chat-topic'])}
                </label>
                <div className="inline-chat-fields flex items-center flex-wrap gap-[8px] min-w-0">
                  <Input
                    id="chat-topic"
                    value={startTopic}
                    maxLength={500}
                    onChange={(event) => (scenario ? setSceneDraft(event.target.value) : setTopic(event.target.value))}
                    disabled={active || locked}
                  />
                  <Button
                    id="chat-start"
                    type="submit"
                    disabled={mutating || !groupValid || !startTopic.trim() || (scenario && !backdrop)}
                  >
                    {scenario ? t(($) => $['group-chat-enter-scene']) : t(($) => $['group-chat-start'])}
                  </Button>
                </div>
              </form>
            )}
            <div className="inline-chat-heading justify-between my-[4px] flex items-center flex-wrap gap-[8px] min-w-0">
              <p className="small muted text-[12px]" role="status">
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
                  {t(($) => $['group-chat-stop'])}
                </Button>
              )}
            </div>
            <Lines
              lines={shown?.lines}
              live={stageWindow ? null : current?.live}
              participants={shown?.allParticipants || shown?.participants}
              log
            />
            {!stageWindow && current?.retry && (
              <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                <p
                  className="small inline-chat-error text-destructive [overflow-wrap:anywhere] text-[12px]"
                  role="alert"
                >
                  {t(($) => $['group-chat-paused'], { message: current.retry.message })}
                </p>
                <Button
                  id="chat-retry-round"
                  type="button"
                  variant="outline"
                  disabled={locked}
                  onClick={() => void act('retry-round')}
                >
                  {current.retry.count === 1
                    ? t(($) => $['group-chat-retry-line'])
                    : t(($) => $['group-chat-retry-round'])}
                </Button>
              </div>
            )}
            {current?.queued > 0 && (
              <p className="small muted text-[12px]" role="status">
                {t(($) => $['group-chat-queued'], { count: current.queued })}
              </p>
            )}
            {current?.live?.expressionStatus && (
              <p className="small muted text-[12px]">{reason(current.live.expressionStatus)}</p>
            )}
            {stageWindow || chooseScene ? null : scenario ? (
              <form
                className="inline-chat-form m-[8px_0_0]"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!active || locked || !(insert.trim() || movement.trim())) return;
                  if (await act('scenario-turn', { text: insert, action: movement, target: addressed, follow })) {
                    setInsert('');
                    setMovement('');
                  }
                }}
              >
                <label htmlFor="chat-addressed">{t(($) => $['group-chat-addressed'])}</label>
                <NativeSelect
                  id="chat-addressed"
                  disabled={!active || locked}
                  value={addressed}
                  onChange={(event) => setAddressed(event.target.value)}
                >
                  <option value="">{t(($) => $['group-chat-everyone'])}</option>
                  {current?.participants.map((role: any) => (
                    <option key={role.characterId} value={role.characterId}>
                      {characterName(role.characterId, role.name)}
                    </option>
                  ))}
                </NativeSelect>
                <label htmlFor="chat-scenario-speech">{t(($) => $['core-chat-dialogue'])}</label>
                <Input
                  id="chat-scenario-speech"
                  maxLength={500}
                  value={insert}
                  disabled={!active || locked}
                  onChange={(event) => setInsert(event.target.value)}
                />
                <label htmlFor="chat-scenario-action">{t(($) => $['core-chat-action'])}</label>
                <Input
                  id="chat-scenario-action"
                  maxLength={500}
                  value={movement}
                  disabled={!active || locked}
                  onChange={(event) => setMovement(event.target.value)}
                />
                <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                  <label>
                    <Input
                      type="checkbox"
                      checked={follow}
                      disabled={!active || locked}
                      onChange={(event) => {
                        setFollow(event.target.checked);
                        if (!event.target.checked) void act('scenario-pause', { followOnly: true });
                      }}
                    />
                    {t(($) => $['group-chat-follow'])}
                  </label>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!active || locked || current.stage !== 'waiting'}
                    onClick={() => void act('scenario-nudge')}
                  >
                    {t(($) => $['group-chat-nudge'])}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={!active || locked || current.stage === 'waiting'}
                    onClick={() => void act('scenario-pause')}
                  >
                    {t(($) => $['group-chat-pause'])}
                  </Button>
                  <Button
                    id="chat-scenario-send"
                    type="submit"
                    disabled={!active || locked || !(insert.trim() || movement.trim())}
                  >
                    {t(($) => $['core-chat-send'])}
                  </Button>
                </div>
              </form>
            ) : (
              <form
                className="inline-chat-form inline-chat-fields m-[8px_0_0] flex items-center flex-wrap gap-[8px] min-w-0"
                onSubmit={async (event) => {
                  event.preventDefault();
                  if (!insert.trim() || !active || current.autonomous || locked) return;
                  if (await act('insert', { text: insert })) setInsert('');
                }}
              >
                <Input
                  id="chat-insert"
                  aria-label={t(($) => $['group-chat-insert'])}
                  placeholder={t(($) => $['group-chat-insert'])}
                  maxLength={500}
                  value={insert}
                  disabled={!active || current.autonomous || !manageable}
                  onChange={(event) => setInsert(event.target.value)}
                />
                <Button
                  id="chat-send"
                  type="submit"
                  variant="outline"
                  disabled={!active || current.autonomous || locked || !insert.trim() || current.queued >= 3}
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
        className="inline-chat-details mt-[5px] border-t border-border"
        label={t(($) => $['group-chat-automatic-settings'])}
        open={automaticOpen}
        onToggle={(event) => setAutomaticOpen(event.currentTarget.open)}
      >
        {autoSettings && (
          <div className="inline-chat-disclosure grid gap-[8px] p-[0_0_8px] min-w-0">
            <p className="small muted text-[12px]" role="status">
              {['off', 'suspended', 'occupied', 'storage', 'interval', 'idle', 'roles', 'ready'].includes(
                snapshot.autonomy.code,
              )
                ? translateKnown(t, groupChatAutonomy, snapshot.autonomy.code, snapshot.autonomy.code)
                : snapshot.autonomy.message}
            </p>
            <label className="inline-chat-interval flex items-center gap-[8px]">
              {t(($) => $['group-chat-interval'])}
              <Input
                key={autoSettings.intervalMinutes}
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
            <fieldset className="action-row inline-chat-roles p-0 min-w-0 items-center m-[20px_0_10px] flex flex-wrap gap-[10px] flex-wrap border-0">
              <legend>{t(($) => $['group-chat-exclude'])}</legend>
              {desktop.map((role: any) => (
                <label key={role.characterId}>
                  <Input
                    type="checkbox"
                    disabled={locked}
                    checked={autoSettings.excluded.includes(role.characterId)}
                    onChange={(event) => {
                      const ids = new Set(autoSettings.excluded);
                      if (event.target.checked) ids.add(role.characterId);
                      else ids.delete(role.characterId);
                      void act('settings', { excluded: [...ids] });
                    }}
                  />
                  {characterName(role.characterId, role.name)}
                </label>
              ))}
            </fieldset>
          </div>
        )}
      </Collapsible>
      <Collapsible
        className="inline-chat-details mt-[5px] border-t border-border"
        label={t(($) => $['group-chat-records-settings'])}
        id="chat-records"
        open={recordsOpen}
        onToggle={(event) => setRecordsOpen(event.currentTarget.open)}
      >
        {snapshot && (
          <div className="inline-chat-disclosure grid gap-[8px] p-[0_0_8px] min-w-0">
            <div className="inline-chat-fields flex items-center flex-wrap gap-[8px] min-w-0">
              <label htmlFor="chat-history">{t(($) => $['group-chat-records'])}</label>
              <NativeSelect
                id="chat-history"
                value={
                  wantedRecord && snapshot.records.some((row: any) => row.id === wantedRecord)
                    ? wantedRecord
                    : record?.id || ''
                }
                onChange={(event) => setWantedRecord(event.target.value)}
              >
                {!snapshot.records.length && <option value="">{t(($) => $['group-chat-no-records'])}</option>}
                {snapshot.records.map((row: any) => (
                  <option key={row.id} value={row.id}>
                    {(
                      row.participants?.map((person: any) => localizedCatalogLabel(person, i18n.language)) || row.names
                    ).join('、')}{' '}
                    ·{' '}
                    {row.surface === 'desktop'
                      ? t(($) => $['group-chat-desktop-short'])
                      : t(($) => $['group-chat-text-short'])}{' '}
                    · {row.topic} · {translateKnown(t, groupChatStates, row.status, row.status)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
              <Button
                id="chat-backup"
                type="button"
                variant="outline"
                disabled={locked}
                onClick={() => void act('backup')}
              >
                <Download size={15} />
                {t(($) => $['group-chat-backup'])}
              </Button>
              <Button
                id="chat-restore"
                type="button"
                variant="outline"
                disabled={unsafeRecord}
                onClick={() => {
                  if (confirm(t(($) => $['group-chat-restore-confirm']))) void act('restore');
                }}
              >
                <ArchiveRestore size={15} />
                {t(($) => $['group-chat-restore'])}
              </Button>
              <Button
                type="button"
                variant="ghost"
                disabled={unsafeRecord || !snapshot.records.length}
                onClick={() => {
                  if (confirm(t(($) => $['group-chat-clear-confirm']))) void act('clear');
                }}
              >
                {t(($) => $['group-chat-clear'])}
              </Button>
              {snapshot.unsaved > 0 && (
                <Button type="button" disabled={locked} onClick={() => void act('retry-save')}>
                  {t(($) => $['group-chat-retry-save'])}
                </Button>
              )}
            </div>
            {record &&
              (!wantedRecord ||
                !snapshot.records.some((row: any) => row.id === wantedRecord) ||
                record.id === wantedRecord) && (
                <>
                  <Lines lines={record.lines} participants={record.participants} />
                  {record.reason && <p className="small muted text-[12px]">{reason(record.reason)}</p>}
                  <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                    {record.scenarioTravel ? (
                      <span className="small muted text-[12px]">{t(($) => $['group-chat-travel-history'])}</span>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        disabled={
                          mutating ||
                          record.status === 'active' ||
                          !record.lines.some((line: any) => line.kind === 'assistant')
                        }
                        onClick={() => void act('summary', { id: record.id })}
                      >
                        {snapshot.summary ? t(($) => $['group-chat-summarizing']) : t(($) => $['group-chat-summarize'])}
                      </Button>
                    )}
                    {snapshot.summary && (
                      <Button type="button" variant="outline" onClick={() => void act('cancel-summary')}>
                        {t(($) => $['group-chat-cancel-summary'])}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      disabled={unsafeRecord}
                      onClick={() => {
                        if (confirm(t(($) => $['group-chat-delete-confirm']))) void act('delete', { id: record.id });
                      }}
                    >
                      <Trash2 size={15} />
                      {t(($) => $['group-chat-delete'])}
                    </Button>
                  </div>
                  {record.profileMismatch && (
                    <div className="action-row flex flex-wrap items-center gap-[10px] m-[20px_0_10px]">
                      <p className="small muted text-[12px]">{t(($) => $['group-chat-profile-mismatch'])}</p>
                      <Button
                        type="button"
                        variant="outline"
                        disabled={mutating}
                        onClick={() => {
                          if (confirm(t(($) => $['group-chat-rebind-confirm'])))
                            void act('rebind', { id: record.id, confirmed: true });
                        }}
                      >
                        {t(($) => $['group-chat-rebind'])}
                      </Button>
                    </div>
                  )}
                  {record.candidates.map((candidate: any) => (
                    <MemoryCandidate
                      key={record.id + ':' + candidate.id}
                      candidate={candidate}
                      row={record}
                      receipt={snapshot.receipts.find((receipt: any) => receipt.candidateId === candidate.id)}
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

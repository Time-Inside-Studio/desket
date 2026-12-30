import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { Button } from '../../../shared/ui/button';
import { createWindowView } from '../../../shared/window-view';

type Availability = { readyAt?: number; reason?: string };
type CareValues = { hunger: number; energy: number; cleanliness: number };
type ActionResult = { text?: string; error?: string; state?: CareValues; applied?: boolean; carePaused?: boolean };
const attributes = ['hunger', 'energy', 'cleanliness'] as const;

export function careChanges(before: CareValues, response: ActionResult) {
  const after = response.state;
  if (!after || response.error || response.applied === false || response.carePaused) return [];
  return attributes.flatMap((key) => {
    const from = Math.round(before[key]);
    const to = Math.round(after[key]);
    return Number.isFinite(from) && Number.isFinite(to) && from !== to ? [{ key, from, to }] : [];
  });
}
export type DailyView = {
  owner?: string;
  actions: Record<string, Availability>;
  values: CareValues;
  sleeping: boolean;
  disabled: boolean;
  paused: boolean;
  locked: boolean;
  hugReason?: string;
  hasVoice: boolean;
  muted: boolean;
  managed: boolean;
  bath: boolean;
  run: (action: string) => Promise<ActionResult>;
};
export const dailyActions = createWindowView<DailyView | null>(null);

export function DailyActions() {
  const state = dailyActions.useSnapshot();
  return state && <ActionDrawer key={state.owner} state={state} />;
}

export function ActionDrawer({ state }: { state: DailyView; key?: string }) {
  const { t } = useTranslation();
  const label = useCompanionText();
  const text = usePanelText();
  const [open, setOpen] = useState(false);
  const [, setTick] = useState(0);
  const now = Date.now();
  const [result, setResult] = useState<{ text?: string; error?: string; changes?: ReturnType<typeof careChanges> }>();
  const titles = {
    hunger: label(($) => $['companion-fullness']),
    energy: label(($) => $['companion-energy']),
    cleanliness: label(($) => $['companion-cleanliness']),
  };
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const waiting = Object.values(state.actions).some((item) => item.readyAt && item.readyAt > now);
  useEffect(() => {
    if (!open || !waiting) return;
    const timer = setInterval(() => setTick((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [open, waiting]);

  const choices = {
    pet: label(($) => $['companion-pat-head']),
    feed: label(($) => $['companion-eat-together']),
    play: label(($) => $['companion-move-around']),
    hug: label(($) => $['companion-hug']),
    voice: label(($) => $['companion-short-voice']),
    wine: label(($) => $['companion-drink-alcohol']),
    drink: label(($) => $['companion-have-a-drink']),
    groom: label(($) => $['companion-brush-fur']),
    massage: label(($) => $['companion-massage-muscles']),
    bath: label(($) => $['companion-take-a-bath']),
    rest: text(state.sleeping ? ($) => $['panel-wake-up'] : ($) => $['panel-rest-a-while']),
  };
  const disabled = state.disabled ? t(($) => $['core-toolbar-interaction-disabled']) : '';
  const paused = text(($) => $['panel-daily-paused']);
  const missing: string[] = [];
  function blocked(action: string) {
    if (disabled) return disabled;
    if (action === 'hug' || action === 'voice') {
      if (state.hugReason) return state.hugReason;
      return action === 'voice' && state.muted
        ? text(($) => $['panel-enable-character-voice-sounds-and-turn-up-the-volume-first'])
        : '';
    }
    if (state.locked) return text(($) => $['panel-daily-busy']);
    if (action === 'rest') return '';
    if (state.sleeping) return text(($) => $['panel-daily-sleeping']);
    const { readyAt, reason } = state.actions[action];
    if (readyAt && readyAt > now)
      return text(($) => $['panel-daily-wait'], { seconds: Math.ceil((readyAt - now) / 1000) });
    if (reason === 'full') return text(($) => $['panel-daily-full']);
    if (reason === 'tired') return text(($) => $['panel-daily-tired']);
    return reason ? text(($) => $['panel-daily-busy']) : '';
  }
  async function interact(action: string) {
    if (pending.current || blocked(action)) return;
    pending.current = true;
    setBusy(true);
    setResult(undefined);
    try {
      const response = await state.run(action);
      setResult({ text: response.text, error: response.error, changes: careChanges(state.values, response) });
    } catch {
      setResult({ error: text(($) => $['panel-interaction-failed-try-again']) });
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  const buttons = Object.entries(choices).map(([action, title]) => {
    if (state.managed && (action === 'feed' || action === 'rest')) return null;
    const supported =
      action === 'voice'
        ? state.hasVoice
        : action === 'hug' ||
          action === 'rest' ||
          (Object.hasOwn(state.actions, action) && (action !== 'bath' || state.bath));
    if (!supported) {
      missing.push(title);
      return null;
    }
    const reason = blocked(action);
    return (
      <Button
        key={action}
        id={action + '-action'}
        variant="outline"
        type="button"
        data-action={action}
        disabled={busy || !!reason}
        title={reason || undefined}
        onClick={() => void interact(action)}
        className="h-auto min-h-field-control flex-col gap-tight whitespace-normal"
      >
        {title}
        {!disabled && reason && <span className="text-caption font-normal">{reason}</span>}
      </Button>
    );
  });
  return (
    <details
      id="daily-actions"
      className="daily-drawer my-panel rounded-panel border border-border bg-card text-card-foreground shadow-raised"
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary>
        <span>
          <b>{label(($) => $['companion-daily-interaction'])}</b>
          <small>{disabled || (state.paused ? paused : text(($) => $['panel-daily-description']))}</small>
        </span>
        <span
          className="drawer-indicator"
          data-expand-label={label(($) => $['companion-expand'])}
          data-collapse-label={label(($) => $['companion-collapse'])}
          aria-hidden="true"
        />
      </summary>
      <div className="drawer-content grid gap-control px-panel pb-panel">
        <div className="action-grid grid gap-control border-t border-border pt-field" aria-busy={busy}>
          {buttons}
        </div>
        <p className={result?.error ? 'm-0 text-destructive' : 'm-0 empty:hidden'} role="status">
          {result?.error || result?.text}
          {!!result?.changes?.length && (
            <span className="mt-tight flex flex-wrap gap-field text-caption text-muted-foreground tabular-nums">
              {result.changes.map(({ key, from, to }) => (
                <span key={key}>
                  {titles[key]} {from} → {to}
                </span>
              ))}
            </span>
          )}
        </p>
        {missing.length > 0 && (
          <details className="text-caption text-muted-foreground">
            <summary className="cursor-pointer">{text(($) => $['panel-daily-unavailable'])}</summary>
            <div className="mt-control flex flex-wrap gap-control">
              {missing.map((title) => (
                <Button key={title} variant="outline" size="sm" disabled>
                  {title}
                </Button>
              ))}
            </div>
          </details>
        )}
      </div>
    </details>
  );
}

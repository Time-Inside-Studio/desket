import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  History,
  Library,
  Loader2,
  LocateFixed,
  MessageCircle,
  Power,
  RefreshCw,
  Settings,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { roster as rosterSelectors, status as statusSelectors, translateKnown } from '../../shared/dynamic-selectors';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import { CardContent, CardDescription, CardHeader, CardTitle } from '../../shared/ui/card';
import { NativeSelect } from '../../shared/ui/native-select';
import { ActionRow } from '../../shared/ui/page-layout';
import { command, settings } from './api';
import { notify } from './notifications';
import { Portrait, type PortraitItem } from './portrait';
import { ThemeCard } from './theme';

const rosterCard = 'roster-card m-0 min-w-0 gap-0 overflow-hidden rounded-panel p-0 shadow-none';

export type Instance = {
  instanceId: string;
  characterId: string;
  version: string;
  phase: string;
  visible?: boolean;
  minimized?: boolean;
  focusMode?: boolean;
  lockPosition?: boolean;
  clickThrough?: boolean;
  surface?: string;
  leaseHeld: boolean;
  error?: string;
  syncError?: string;
};
export type RosterView = {
  instances: Instance[];
  items: PortraitItem[];
  budget?: { queued?: { owner: string }[] };
  selectedInstanceId?: string;
  capacity: number;
  canManage: boolean;
  lastRoster?: unknown[];
  ui: { revision: string | number };
  restoreErrors?: { characterId: string; error: string }[];
};
type Navigate = (page: string, target?: { characterId: string; version: string }) => Promise<unknown>;
type Act = (operation: () => Promise<unknown>, interrupt?: boolean, key?: string) => Promise<unknown>;
type Props = { view: RosterView; navigate: Navigate } & (
  | { summary: true; busy?: never; pendingAction?: never; act?: never }
  | { summary?: false; busy: boolean; pendingAction: string; act: Act }
);

function RosterStatus({ row, queued }: { row: Instance; queued: boolean }) {
  const { phase, surface, visible } = row;
  const { t } = useTranslation();
  return (
    <span className="inline-flex flex-wrap gap-control">
      <Badge variant={queued || phase !== 'running' ? 'secondary' : 'success'}>
        {queued ? t(($) => $['core-status-queued']) : translateKnown(t, statusSelectors, phase, phase)}
      </Badge>
      {phase === 'running' && (surface === 'scene' || visible === false) && (
        <Badge variant="secondary">
          {surface === 'scene' ? t(($) => $['core-roster-scene']) : t(($) => $['core-roster-hidden'])}
        </Badge>
      )}
    </span>
  );
}

function RosterRow({
  row,
  item,
  queued,
  current,
  busy,
  pendingAction,
  act,
  navigate,
}: {
  key?: string;
  row: Instance;
  item?: PortraitItem;
  queued: boolean;
  current: boolean;
  busy: boolean;
  pendingAction: string;
  act: Act;
  navigate: Navigate;
}) {
  const { t } = useTranslation();
  const running = row.phase === 'running';
  const selectKey = `roster:select:${row.instanceId}`;
  const chatKey = `roster:chat:${row.instanceId}`;
  const scene = row.surface === 'scene';
  const hidden = !scene && row.visible === false;
  const visibilityAction = hidden ? 'show' : 'hide';
  const visibilityKey = 'roster:' + visibilityAction + ':' + row.instanceId;
  const locateKey = 'roster:locate:' + row.instanceId;
  const syncKey = `roster:resync:${row.instanceId}`;
  const stopKey = `roster:stop:${row.instanceId}`;
  const stopLabel =
    row.phase === 'starting'
      ? t(($) => $['core-roster-cancel-start'])
      : running
        ? t(($) => $['core-roster-save-stop'])
        : t(($) => $['core-roster-retry-stop']);
  const canSelectRow = running && !current && !busy;
  return (
    <div
      className="roster-row grid grid-cols-[minmax(0,1fr)_minmax(0,auto)] items-center gap-x-panel gap-y-control border-b border-border px-panel py-field transition-colors duration-(--motion-control) ease-(--motion-ease) last:border-b-0 data-[selected=true]:bg-selection/65 data-[selected=true]:shadow-selected [&:not([data-selected=true]):hover]:bg-secondary/55"
      data-instance-id={row.instanceId}
      data-selected={current ? 'true' : undefined}
      onClick={(event) => {
        if (!canSelectRow) return;
        if ((event.target as HTMLElement).closest('button, a, select, input')) return;
        void act(() => command('select', { instanceId: row.instanceId }), false, selectKey);
      }}
    >
      <div className="character-heading roster-identity m-0 flex min-w-0 flex-wrap items-center gap-row">
        {item && <Portrait item={item} />}
        <div className="flex min-w-0 flex-wrap items-center gap-control">
          <strong className="truncate">{item?.name || row.characterId}</strong>
          <RosterStatus row={row} queued={queued} />
          {current && <Badge>{t(($) => $['core-roster-current'])}</Badge>}
        </div>
      </div>
      {(row.error || row.syncError) && (
        <p className="col-span-full row-start-2 m-0 text-destructive" role="status">
          {row.error || row.syncError}
        </p>
      )}
      <ActionRow className="roster-row-actions m-0 justify-end gap-compact">
        {!current && (
          <Button
            size="compact"
            variant="ghost"
            disabled={busy || !running}
            onClick={() => act(() => command('select', { instanceId: row.instanceId }), false, selectKey)}
          >
            {pendingAction === selectKey ? <Loader2 className="animate-spin" /> : <Check />}
            {translateKnown(t, rosterSelectors, 'select', 'select')}
          </Button>
        )}
        <Button
          size="compact"
          variant="secondary"
          disabled={busy || !running}
          onClick={() => act(() => command('chat', { instanceId: row.instanceId }), false, chatKey)}
        >
          {pendingAction === chatKey ? <Loader2 className="animate-spin" /> : <MessageCircle />}
          {translateKnown(t, rosterSelectors, 'chat', 'chat')}
        </Button>
        {scene ? (
          <Button
            size="compact"
            variant="outline"
            disabled={busy || !running}
            onClick={() => act(() => command('show', { instanceId: row.instanceId }), false, locateKey)}
          >
            {pendingAction === locateKey ? <Loader2 className="animate-spin" /> : <LocateFixed />}
            {t(($) => $['core-roster-locate'])}
          </Button>
        ) : (
          <>
            <Button
              size="compact"
              variant="outline"
              disabled={busy || !running}
              onClick={() => act(() => command(visibilityAction, { instanceId: row.instanceId }), false, visibilityKey)}
            >
              {pendingAction === visibilityKey ? <Loader2 className="animate-spin" /> : hidden ? <Eye /> : <EyeOff />}
              {hidden ? t(($) => $['core-roster-show']) : t(($) => $['core-roster-hide'])}
            </Button>
            <IconTooltipButton
              data-guide-target={running && !hidden && !row.clickThrough && !row.lockPosition ? 'locate' : undefined}
              size="icon-compact"
              variant="ghost"
              tooltip={t(($) => $['core-roster-locate'])}
              ariaLabel={t(($) => $['core-roster-locate'])}
              disabled={busy || !running || hidden}
              onClick={() => act(() => command('locate', { instanceId: row.instanceId }), false, locateKey)}
            >
              {pendingAction === locateKey ? <Loader2 className="animate-spin" /> : <LocateFixed />}
            </IconTooltipButton>
          </>
        )}
        <IconTooltipButton
          size="icon-compact"
          variant="ghost"
          tooltip={t(($) => $['core-common-settings'])}
          ariaLabel={t(($) => $['core-common-settings'])}
          disabled={busy || !item}
          onClick={() => navigate('role', { characterId: row.characterId, version: row.version })}
        >
          <Settings />
        </IconTooltipButton>
        {row.syncError && (
          <Button
            size="compact"
            disabled={busy}
            onClick={() => act(() => command('resync', { instanceId: row.instanceId }), false, syncKey)}
          >
            {pendingAction === syncKey ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            {t(($) => $['core-roster-retry-sync'])}
          </Button>
        )}
        <span className="mx-0.5 h-panel w-px flex-none bg-border" aria-hidden="true" />
        <Button
          size="compact"
          variant="ghost"
          className="text-muted-foreground enabled:hover:bg-destructive-soft enabled:hover:text-destructive-soft-foreground enabled:focus-visible:bg-destructive-soft enabled:focus-visible:text-destructive-soft-foreground"
          disabled={busy && row.phase !== 'starting'}
          onClick={() => act(() => command('stop', { instanceId: row.instanceId }), row.phase === 'starting', stopKey)}
        >
          {pendingAction === stopKey ? <Loader2 className="animate-spin" /> : <Power />}
          {stopLabel}
        </Button>
      </ActionRow>
    </div>
  );
}

export function Roster(props: Props) {
  const { view, navigate } = props;
  const { t } = useTranslation();
  const rows = view.instances || [];
  const usedCount = rows.filter((row) => row.leaseHeld).length;
  if (props.summary) {
    return (
      <ThemeCard className={rosterCard}>
        <CardHeader className="flex flex-wrap items-center justify-between gap-control px-panel py-field">
          <CardTitle>
            <h2>{t(($) => $['core-home-running'])}</h2>
          </CardTitle>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => navigate('runtime').catch((error: Error) => notify(error.message, true))}
          >
            {t(($) => $['core-nav-runtime'])}
            <ArrowRight aria-hidden="true" />
          </Button>
        </CardHeader>
        <CardContent className="border-t border-border p-0">
          <ul className="divide-y divide-border">
            {rows.map((row) => {
              const role = view.items.find(
                (item) => item.characterId === row.characterId && item.version === row.version,
              );
              const queued = !!view.budget?.queued?.some((item) => item.owner === row.instanceId);
              return (
                <li
                  className="flex flex-wrap items-center justify-between gap-control px-panel py-row"
                  key={row.instanceId}
                >
                  <span className="min-w-0 break-words text-body font-medium">{role?.name || row.characterId}</span>
                  <RosterStatus row={row} queued={queued} />
                </li>
              );
            })}
          </ul>
        </CardContent>
      </ThemeCard>
    );
  }
  const { busy, pendingAction, act } = props;
  return (
    <ThemeCard className={rosterCard}>
      <CardHeader className="roster-heading grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto] items-center gap-x-field px-panel py-field">
        <CardTitle>
          <h2>{t(($) => $['core-roster-title'])}</h2>
        </CardTitle>
        <CardDescription className="col-start-1 text-caption">
          {t(($) => $['core-roster-capacity-used'], { count: usedCount, capacity: view.capacity })}
        </CardDescription>
        <ActionRow className="roster-controls m-0 gap-y-control [grid-area:1/2/3]">
          <Button
            size="sm"
            variant="outline"
            disabled={busy || !view.canManage || !view.lastRoster?.length}
            onClick={() => act(() => command('restore', { uiRevision: view.ui.revision }), false, 'roster:restore')}
          >
            {pendingAction === 'roster:restore' ? <Loader2 className="animate-spin" /> : <History />}
            {t(($) => $['core-roster-restore'])}
          </Button>
          <label className="roster-capacity-pill flex items-center gap-control rounded-control border border-border bg-surface-subtle ps-row text-caption text-muted-foreground">
            <span>{t(($) => $['core-roster-capacity'])}</span>
            <NativeSelect
              aria-label={t(($) => $['core-roster-capacity-label'])}
              value={view.capacity}
              disabled={busy || !view.canManage}
              onChange={(event) => {
                const maxInstances = Number(event.target.value);
                void act(
                  async () => {
                    const platform = await settings('platform');
                    await command('capacity', { maxInstances, revision: platform.revision });
                  },
                  false,
                  'roster:capacity',
                );
              }}
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((capacity) => (
                <option key={capacity} value={capacity}>
                  {capacity}
                  {capacity > 4 ? ` / ${t(($) => $['core-roster-experimental'])}` : ''}
                </option>
              ))}
            </NativeSelect>
          </label>
        </ActionRow>
      </CardHeader>
      <CardContent className="border-t border-border p-0">
        {!rows.length && (
          <div className="flex flex-wrap items-center justify-between gap-field p-panel text-body text-muted-foreground">
            <span>{t(($) => $['core-roster-empty'])}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={busy}
              onClick={() => navigate('library').catch((error: Error) => notify(error.message, true))}
            >
              <Library size={14} />
              {t(($) => $['core-home-browse'])}
            </Button>
          </div>
        )}
        {rows.map((row) => (
          <RosterRow
            key={row.instanceId}
            row={row}
            item={view.items.find((item) => item.characterId === row.characterId && item.version === row.version)}
            queued={!!view.budget?.queued?.some((item) => item.owner === row.instanceId)}
            current={view.selectedInstanceId === row.instanceId}
            busy={busy}
            pendingAction={pendingAction}
            act={act}
            navigate={navigate}
          />
        ))}
        {view.restoreErrors?.map((error) => (
          <p className="m-0 px-panel py-row" key={error.characterId} role="status">
            {error.characterId}：{error.error}
          </p>
        ))}
      </CardContent>
    </ThemeCard>
  );
}

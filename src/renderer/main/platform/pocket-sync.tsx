import { TaskGuide } from './guidance';
import { pairingStep } from './workspace/guide-plan';
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BoundCodePairing, type PairingPhase } from './bound-code-pairing';
import { Notice, Toolbar } from '../../shared/ui/page-layout';
import { Card } from '../../shared/ui/card';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { Textarea } from '../../shared/ui/textarea';
import {
  BookOpen,
  Brain,
  CalendarClock,
  Check,
  Copy,
  Cpu,
  FileText,
  FolderHeart,
  Heart,
  KeyRound,
  Laptop,
  MessageCircle,
  MessagesSquare,
  Plus,
  RefreshCw,
  Shirt,
  SlidersHorizontal,
  Smartphone,
  Trash2,
  Users,
} from 'lucide-react';
import { cn } from '../../shared/ui/utils';
import { settings } from './api';

const scopeGroups = {
  library: ['characters', 'collections'],
  life: ['preferences', 'wardrobe', 'care', 'events'],
  history: ['messages', 'groups', 'summaries', 'memories', 'worldbook', 'model'],
} as const;
const syncScopes = Object.values(scopeGroups).flat();

type PeerInfo = {
  id: string;
  label: string;
  alias?: string;
  path?: 'relay' | 'private' | 'direct' | 'lan' | 'incoming';
  outbound?: boolean;
  platform?: string;
  needsReview: boolean;
  pending: boolean;
  connected?: boolean;
  realtime?: boolean;
  syncing?: boolean;
  lastSyncAt?: number;
  lastError?: string;
  memberPin?: string;
  modelConflict?: { peerId?: string; key: string; local: string; remote: string };
};

type PocketStatus = {
  peers: PeerInfo[];
  onlineCount?: number;
  totalCount?: number;
  realtime?: boolean;
  syncing?: boolean;
  paused?: boolean;
  selected?: string;
  groupId?: string;
  running: boolean;
  addresses: string[];
  endpoints?: string[];
  relayHost?: string;
  relayReady?: boolean;
  externalEndpoints?: string[];
  publicEndpoint?: string;
  mode?: 'auto' | 'direct' | 'lan';
  nat?: boolean;
  mapped?: string;
  tailscale: string[];
  address?: string;
  port?: number;
  invite?: string;
  pairingPhase?: PairingPhase;
  paired: boolean;
  needsReview: boolean;
  scopes: string[];
  automatic: boolean;
  pending?: { id: string; summary: string };
  message?: string;
};

function formatHostPort(host: string, port: number) {
  return host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;
}

function platformTitle(peer: PeerInfo) {
  if (peer.alias) return peer.alias;
  switch (peer.platform) {
    case 'iOS':
      return 'iPhone / iPad';
    case 'Android':
      return 'Android 手机';
    case 'PC':
      return '电脑';
    default:
      return peer.label.split(' · ')[0] || '设备';
  }
}

function formatSyncTime(timestamp?: number) {
  if (!timestamp) return '';
  const diff = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diff < 15) return '刚刚同步';
  if (diff < 60) return `${diff} 秒前同步`;
  if (diff < 3600) return `${Math.floor(diff / 60)} 分钟前同步`;
  return new Date(timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function PocketSync({ dirty }: { dirty?: { current: boolean } } = {}) {
  const { t } = useTranslation();
  const [status, setStatus] = useState<PocketStatus>();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [dialog, setDialog] = useState<'show' | 'join'>();
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [removingPeer, setRemovingPeer] = useState<PeerInfo | null>(null);
  const [draft, setDraft] = useState<Pick<PocketStatus, 'scopes' | 'automatic'>>();
  useEffect(() => {
    if (!dirty) return;
    dirty.current = !!draft;
    return () => {
      dirty.current = false;
    };
  }, [draft, dirty]);
  const scopes = draft?.scopes ?? status?.scopes ?? [];
  const automatic = draft?.automatic ?? status?.automatic ?? true;
  const [manual, setManual] = useState<string[]>(
    () => localStorage.getItem('pocket-qr-hosts')?.split(',').filter(Boolean) ?? [],
  );
  const hosts = status?.addresses ?? [];
  const chosen = manual.filter((host) => hosts.includes(host)).slice(0, 4);
  const automaticHosts = [
    hosts[0],
    hosts.find((host) => /^[23][0-9a-f]{3}:/i.test(host)),
    status?.tailscale[0],
    ...hosts,
  ];
  const shown = chosen.length
    ? chosen
    : [...new Set(automaticHosts.filter((host): host is string => !!host))].slice(0, 4);
  const endpoints = shown.map(
    (host) => status?.endpoints?.[hosts.indexOf(host)] ?? formatHostPort(host, status?.port ?? 39761),
  );
  if (status?.externalEndpoints?.length) endpoints.splice(1, 0, ...status.externalEndpoints);
  endpoints.splice(4);
  const invite =
    status?.invite && endpoints.length ? endpoints.join(',') + status.invite.slice(status.invite.indexOf('#')) : '';
  const choose = (values: string[]) => {
    localStorage.setItem('pocket-qr-hosts', values.join(','));
    setManual(values);
  };
  const ownedInvite = useRef<string>(undefined);
  const mounted = useRef(false);
  const pairing = status?.pairingPhase;

  function acceptStatus(result: PocketStatus) {
    if (!mounted.current) return;
    if (
      ownedInvite.current &&
      !result.invite &&
      result.pairingPhase !== 'connecting' &&
      result.pairingPhase !== 'connected'
    ) {
      ownedInvite.current = undefined;
      setDialog(undefined);
    }
    setStatus(result);
    setAddress((current) =>
      result.addresses.includes(current)
        ? current
        : (result.address ??
          result.addresses.find((item) => !result.tailscale.includes(item)) ??
          result.addresses[0] ??
          ''),
    );
  }

  async function run(command: string, input?: object, { quiet = false } = {}) {
    if (!quiet) setBusy(true);
    setError('');
    try {
      const result: PocketStatus = await settings(command, input);
      if (command === 'pocket-invite' && result.invite) {
        if (!mounted.current) {
          await settings('pocket-cancel-invite', { invite: result.invite });
          return;
        }
        ownedInvite.current = result.invite;
        setCopied(false);
        setDialog('show');
      }
      if (!mounted.current) return;
      if (command === 'pocket-options') setDraft(undefined);
      acceptStatus(result);
      if (command === 'pocket-forget') setRemovingPeer(null);
      if (command === 'pocket-connect') {
        setJoinCode('');
        setDialog(undefined);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      if (!quiet) setBusy(false);
    }
  }

  function closeDialog() {
    setDialog(undefined);
    setJoinCode('');
    if (ownedInvite.current) {
      const target = ownedInvite.current;
      ownedInvite.current = undefined;
      void run('pocket-cancel-invite', { invite: target }, { quiet: true });
    }
  }

  useEffect(() => {
    mounted.current = true;
    void run('pocket-status');
    return () => {
      mounted.current = false;
      if (ownedInvite.current) void settings('pocket-cancel-invite', { invite: ownedInvite.current }).catch(() => {});
    };
  }, []);

  useEffect(() => {
    if (!status?.running && !status?.paired) return;
    let current = true;
    let polling = false;
    const timer = window.setInterval(
      async () => {
        if (document.hidden || polling) return;
        polling = true;
        try {
          const next: PocketStatus = await settings('pocket-status');
          if (current) acceptStatus(next);
        } catch {
          return;
        } finally {
          polling = false;
        }
      },
      pairing === 'waiting' || pairing === 'connecting' ? 600 : 2500,
    );
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [status?.running, status?.paired, pairing]);

  useEffect(() => {
    if (dialog === 'show' && pairing === 'connected') {
      const timer = window.setTimeout(() => {
        ownedInvite.current = undefined;
        setDialog(undefined);
      }, 1400);
      return () => window.clearTimeout(timer);
    }
  }, [dialog, pairing]);

  // A poll updates the live device list without committing the form.
  function updateOptions(next: string[], auto = automatic) {
    setDraft({ scopes: next, automatic: auto });
  }

  async function copyInvite() {
    if (!invite) return;
    try {
      await navigator.clipboard.writeText(invite);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    }
  }

  const scopeLabels: Record<(typeof syncScopes)[number], string> = {
    preferences: t(($) => $['platform-extra-pocket-scope-preferences']),
    worldbook: t(($) => $['platform-extra-pocket-scope-worldbook']),
    memories: t(($) => $['platform-extra-pocket-scope-memories']),
    events: t(($) => $['platform-extra-pocket-scope-events']),
    summaries: t(($) => $['platform-extra-pocket-scope-summaries']),
    care: t(($) => $['platform-extra-pocket-scope-care']),
    wardrobe: t(($) => $['platform-extra-pocket-scope-wardrobe']),
    groups: t(($) => $['platform-extra-pocket-scope-groups']),
    messages: t(($) => $['platform-extra-pocket-scope-messages']),
    model: t(($) => $['platform-extra-pocket-scope-model']),
    characters: t(($) => $['platform-extra-pocket-scope-characters']),
    collections: t(($) => $['platform-extra-pocket-scope-collections']),
  };

  const sections = [
    [t(($) => $['platform-extra-pocket-library']), scopeGroups.library],
    [t(($) => $['platform-extra-pocket-life']), scopeGroups.life],
    [t(($) => $['platform-extra-pocket-history']), scopeGroups.history],
  ] as const;

  const visiblePeers = status?.peers ?? [];

  const addressPicker = hosts.length > 1 && (
    <details className="grid w-full gap-control rounded-control border border-border/70 px-panel py-control">
      <summary className="cursor-pointer text-caption text-muted-foreground">
        {t(($) => $['platform-extra-pocket-address'])}
      </summary>
      <div className="mt-control grid max-h-40 gap-control overflow-auto py-1 text-caption">
        <label className="flex items-center gap-control">
          <Input
            type="checkbox"
            checked={!chosen.length}
            onChange={(event) => choose(event.target.checked ? [] : shown)}
          />
          {t(($) => $['platform-extra-pocket-auto-address'])}
        </label>
        {hosts.map((host) => (
          <label key={host} className="flex items-center gap-control">
            <Input
              type="checkbox"
              checked={shown.includes(host)}
              disabled={shown.includes(host) ? shown.length === 1 : shown.length >= 4}
              onChange={(event) =>
                choose(event.target.checked ? [...shown, host] : shown.filter((item) => item !== host))
              }
            />
            {status?.tailscale.includes(host) ? 'Tailscale / ' : ''}
            {host}
          </label>
        ))}
      </div>
    </details>
  );

  const scopeIcons: Record<(typeof syncScopes)[number], typeof Users> = {
    characters: Users,
    collections: FolderHeart,
    preferences: SlidersHorizontal,
    wardrobe: Shirt,
    care: Heart,
    events: CalendarClock,
    messages: MessageCircle,
    groups: MessagesSquare,
    summaries: FileText,
    memories: Brain,
    worldbook: BookOpen,
    model: Cpu,
  };

  const scopeEditor = (
    <fieldset
      disabled={busy}
      className="grid min-w-0 gap-field rounded-panel border border-border bg-surface-subtle/30 p-inset"
    >
      <div data-guide-target="scope" className="flex flex-wrap items-center justify-between gap-control">
        <div className="flex items-center gap-compact">
          <SlidersHorizontal className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <h3 className="text-heading font-semibold tracking-tight">
            {t(($) => $['platform-extra-pocket-scopes-title'])}
          </h3>
          <Badge variant="secondary" className="tabular-nums">
            {scopes.length} / {syncScopes.length}
          </Badge>
        </div>
        <label className="flex cursor-pointer items-center gap-control text-body">
          <Input
            type="checkbox"
            checked={scopes.length === syncScopes.length}
            ref={(element) => {
              if (element) element.indeterminate = scopes.length > 0 && scopes.length < syncScopes.length;
            }}
            onChange={(event) => updateOptions(event.target.checked ? [...syncScopes] : [])}
          />
          {t(($) => $['platform-extra-pocket-all'])}
        </label>
      </div>
      <p className="text-body text-muted-foreground">
        {status?.needsReview
          ? t(($) => $['platform-extra-pocket-review'])
          : t(($) => $['platform-extra-pocket-draft-help'])}
      </p>
      <label className="flex cursor-pointer items-center gap-control text-body">
        <Input type="checkbox" checked={automatic} onChange={(event) => updateOptions(scopes, event.target.checked)} />
        {t(($) => $['platform-extra-pocket-automatic'])}
      </label>
      <div className="grid gap-field">
        {sections.map(([title, kinds]) => (
          <div
            key={title}
            className="grid gap-control rounded-control border border-border/70 bg-surface-subtle/35 p-field"
          >
            <div className="flex items-center justify-between gap-compact text-caption font-medium">
              <span className="text-foreground">{title}</span>
              <span className="tabular-nums text-muted-foreground">
                {kinds.filter((kind) => scopes.includes(kind)).length} / {kinds.length}
              </span>
            </div>
            <div className="grid gap-compact sm:grid-cols-2 md:grid-cols-3">
              {kinds.map((kind) => {
                const Icon = scopeIcons[kind];
                const checked = scopes.includes(kind);
                return (
                  <label
                    key={kind}
                    className={cn(
                      'flex min-h-9 cursor-pointer items-center gap-control rounded-control border px-row py-compact text-caption transition-colors has-focus-visible:outline-2 has-focus-visible:outline-offset-1 has-focus-visible:outline-ring',
                      checked
                        ? 'border-primary/45 bg-primary/8 font-medium text-foreground'
                        : 'border-border/80 bg-card text-muted-foreground hover:bg-accent/50 hover:text-foreground',
                    )}
                  >
                    <Input
                      type="checkbox"
                      className="sr-only"
                      checked={checked}
                      onChange={(event) =>
                        updateOptions(event.target.checked ? [...scopes, kind] : scopes.filter((item) => item !== kind))
                      }
                    />
                    <Icon
                      className={cn('size-4 shrink-0', checked ? 'text-primary' : 'text-muted-foreground')}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">{scopeLabels[kind]}</span>
                    {checked && <Check className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
                  </label>
                );
              })}
            </div>
            {kinds === scopeGroups.history && (
              <p className="m-0 text-caption text-muted-foreground">
                {t(($) => $['platform-extra-pocket-messages-detail'])}
              </p>
            )}
          </div>
        ))}
      </div>
      <div
        className="grid gap-control rounded-control bg-muted/50 p-field text-caption [overflow-wrap:anywhere]"
        role="status"
      >
        <strong>
          {visiblePeers.length
            ? t(($) => $['platform-extra-scope-targets'], { names: visiblePeers.map((peer) => peer.label).join(' / ') })
            : t(($) => $['platform-extra-scope-no-target'])}
        </strong>
        {!scopes.length && <p className="m-0 text-muted-foreground">{t(($) => $['platform-extra-scope-none'])}</p>}
        {draft && <p className="m-0 text-primary">{t(($) => $['platform-extra-scope-draft'])}</p>}
      </div>
      {(status?.needsReview || draft) && (
        <Toolbar>
          <Button disabled={busy} onClick={() => void run('pocket-options', { scopes, automatic })}>
            {status?.needsReview
              ? t(($) => $['platform-extra-pocket-finish'])
              : t(($) => $['platform-extra-scope-save'])}
          </Button>
          {draft && (
            <Button variant="outline" onClick={() => setDraft(undefined)}>
              {t(($) => $['platform-extra-scope-reset'])}
            </Button>
          )}
        </Toolbar>
      )}
    </fieldset>
  );

  const onlineCount = status?.onlineCount ?? 0;
  const step = status ? pairingStep(status, !!draft) : null;

  return (
    <Card className="settings-editor min-w-0 gap-panel rounded-panel border border-border bg-card p-inset shadow-raised">
      <div className="flex flex-wrap items-start justify-between gap-field">
        <div className="settings-section-heading min-w-0">
          <h2 className="flex items-center gap-compact text-heading font-semibold tracking-tight">
            <Smartphone className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['platform-extra-pocket-title'])}</span>
          </h2>
          <p className="mt-1 mb-0 max-w-[68ch] text-caption leading-relaxed text-muted-foreground">
            {t(($) => $['platform-extra-pocket-intro'])}
          </p>
        </div>
        {status && (
          <Toolbar data-guide-target="pair" className="shrink-0">
            <Button
              disabled={busy || status.needsReview || !address}
              onClick={() => void run('pocket-invite', { address })}
            >
              <Plus className="size-4 shrink-0" aria-hidden="true" />
              <span>{t(($) => $['platform-extra-pocket-add'])}</span>
            </Button>
            <Button
              variant="outline"
              disabled={busy || status.needsReview || !address}
              onClick={() => setDialog('join')}
            >
              <KeyRound className="size-4 shrink-0" aria-hidden="true" />
              <span>{t(($) => $['platform-extra-pocket-scan'])}</span>
            </Button>
          </Toolbar>
        )}
      </div>

      {/* Pure self-contained SVG LAN P2P direct topology schematic */}
      <div
        aria-hidden="true"
        className="flex items-center justify-center rounded-control border border-border/80 bg-surface-subtle/50 px-field py-row"
      >
        <svg viewBox="0 0 360 46" className="h-11 w-full max-w-[360px] text-primary">
          {/* Desktop PC */}
          <rect
            x="18"
            y="7"
            width="44"
            height="27"
            rx="4.5"
            fill="currentColor"
            fillOpacity="0.13"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <path d="M31 39h18M40 34v5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
          {/* Encrypted P2P bidirectional link + center lock node */}
          <line
            x1="74"
            y1="19"
            x2="156"
            y2="19"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.4"
            strokeDasharray="3.5 3"
          />
          <line
            x1="204"
            y1="19"
            x2="286"
            y2="19"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.4"
            strokeDasharray="3.5 3"
          />
          <line
            x1="74"
            y1="27"
            x2="156"
            y2="27"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.4"
            strokeDasharray="3.5 3"
          />
          <line
            x1="204"
            y1="27"
            x2="286"
            y2="27"
            stroke="currentColor"
            strokeOpacity="0.45"
            strokeWidth="1.4"
            strokeDasharray="3.5 3"
          />
          <path
            d="M282 15.5l4.5 3.5-4.5 3.5M78 23.5L73.5 27 78 30.5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect
            x="162"
            y="10"
            width="36"
            height="26"
            rx="8"
            fill="currentColor"
            fillOpacity="0.13"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <rect
            x="174"
            y="21"
            width="12"
            height="9"
            rx="2"
            fill="currentColor"
            fillOpacity="0.3"
            stroke="currentColor"
            strokeWidth="1.3"
          />
          <path d="M176.5 21v-2.5a3.5 3.5 0 0 1 7 0V21" fill="none" stroke="currentColor" strokeWidth="1.3" />
          {/* Mobile Phone */}
          <rect
            x="302"
            y="6"
            width="24"
            height="34"
            rx="5"
            fill="currentColor"
            fillOpacity="0.13"
            stroke="currentColor"
            strokeWidth="1.6"
          />
          <line x1="310" y1="35.5" x2="318" y2="35.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      </div>

      {step !== null && !dialog && !removingPeer && (
        <TaskGuide
          task="sync"
          target={
            step === 2
              ? '[data-guide-target=scope]'
              : status?.pending
                ? '[data-guide-target=pending]'
                : '[data-guide-target=pair]'
          }
          title={t(
            step === 0
              ? ($) => $['core-guide-pair']
              : step === 1
                ? ($) => $['core-guide-approve']
                : ($) => $['core-guide-scope'],
          )}
        >
          <p>
            {step === 0
              ? t(($) => $['core-guide-pairHint'])
              : step === 1
                ? t(status?.pending ? ($) => $['core-guide-approveHint'] : ($) => $['core-guide-pairWait'])
                : t(($) => $['core-guide-scopeHint'])}
          </p>
        </TaskGuide>
      )}
      {!status && error ? (
        <Button variant="outline" disabled={busy} onClick={() => void run('pocket-status')}>
          {t(($) => $['platform-extra-pocket-refresh'])}
        </Button>
      ) : (
        !status && <p role="status">{t(($) => $['platform-extra-pocket-loading'])}</p>
      )}

      {error && !removingPeer && <Notice tone="error">{error}</Notice>}
      {status && (
        <details className="rounded-panel border border-border p-panel">
          <summary className="cursor-pointer">{t(($) => $['platform-extra-relay-title'])}</summary>
          <form
            className="mt-2 grid gap-control"
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void run('pocket-relay', {
                address: data.get('address'),
                endpoint: data.get('endpoint'),
                nat: data.has('nat'),
                mode: data.get('mode'),
              });
            }}
          >
            <select
              name="mode"
              aria-label={t(($) => $['platform-extra-relay-title'])}
              defaultValue={status.mode}
              className="rounded-control border border-border bg-background p-2"
            >
              <option value="auto">{t(($) => $['platform-extra-route-auto'])}</option>
              <option value="direct">{t(($) => $['platform-extra-route-direct'])}</option>
              <option value="lan">{t(($) => $['platform-extra-route-lan'])}</option>
            </select>
            <label>
              {t(($) => $['platform-extra-relay-host'])}
              <Input name="address" maxLength={54} defaultValue={status.relayHost} placeholder="relay.example.org" />
            </label>
            <label>
              {t(($) => $['platform-extra-public-endpoint'])}
              <Input
                name="endpoint"
                maxLength={96}
                defaultValue={status.publicEndpoint}
                placeholder="sync.example.org:39761"
              />
            </label>
            <label>
              <input type="checkbox" name="nat" defaultChecked={status.nat} /> {t(($) => $['platform-extra-nat'])}
            </label>
            {status.mapped && <span role="status">{status.mapped}</span>}
            {status.relayHost && status.running && (
              <span role="status">
                {t(status.relayReady ? ($) => $['platform-extra-relay-ready'] : ($) => $['platform-extra-relay-wait'])}
              </span>
            )}
            <Button type="submit" size="sm" disabled={busy}>
              {t(($) => $['core-common-save'])}
            </Button>
          </form>
        </details>
      )}
      {status && !address && <Notice tone="warning">{t(($) => $['platform-extra-pocket-no-address'])}</Notice>}

      {status?.pending && (
        <div
          data-guide-target="pending"
          className="space-y-control rounded-panel border border-border bg-secondary/35 p-panel"
        >
          <h3>{t(($) => $['platform-extra-pocket-pending'])}</h3>
          <p className="whitespace-pre-wrap break-words text-body">{status.pending.summary}</p>
          <Toolbar>
            <Button disabled={busy} onClick={() => void run('pocket-approve', { id: status.pending!.id })}>
              {t(($) => $['platform-extra-pocket-approve'])}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void run('pocket-reject', { id: status.pending!.id })}
            >
              {t(($) => $['platform-extra-pocket-reject'])}
            </Button>
          </Toolbar>
        </div>
      )}

      {!!visiblePeers.length && (
        <div className="grid gap-field rounded-panel border border-border p-panel">
          <div className="flex flex-wrap items-center justify-between gap-control">
            <div className="flex flex-wrap items-center gap-control">
              <h3>{t(($) => $['platform-extra-pocket-trusted'])}</h3>
              <Badge variant={status?.syncing ? 'secondary' : onlineCount > 0 ? 'success' : 'secondary'}>
                {!status?.running
                  ? t(($) => $['platform-extra-pocket-status-paused'])
                  : status.syncing
                    ? t(($) => $['platform-extra-pocket-status-syncing'])
                    : onlineCount > 0
                      ? `${onlineCount}/${visiblePeers.length} ${t(($) => $['platform-extra-pocket-status-online'])}`
                      : t(($) => $['platform-extra-pocket-status-offline'])}
              </Badge>
            </div>
            <Toolbar>
              {!status?.running ? (
                <Button
                  size="sm"
                  disabled={busy || !address || status?.needsReview}
                  onClick={() => void run('pocket-start', { address })}
                >
                  {t(($) => $['platform-extra-pocket-start'])}
                </Button>
              ) : (
                !status.needsReview && (
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={busy || !!draft}
                    onClick={() => void run('pocket-exchange')}
                  >
                    <RefreshCw className={status.syncing ? 'animate-spin' : undefined} />
                    {t(($) => $['platform-extra-pocket-now'])}
                  </Button>
                )
              )}
            </Toolbar>
          </div>
          <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-group'])}</p>
          <div className="grid gap-control">
            {visiblePeers.map((peer) => {
              const Icon = peer.platform === 'PC' ? Laptop : Smartphone;
              const statusLabel = !status?.running
                ? t(($) => $['platform-extra-pocket-status-paused'])
                : peer.pending
                  ? t(($) => $['platform-extra-pocket-status-pending'])
                  : peer.syncing
                    ? t(($) => $['platform-extra-pocket-status-syncing'])
                    : peer.realtime
                      ? t(($) => $['platform-extra-pocket-status-realtime'])
                      : peer.connected
                        ? t(($) => $['platform-extra-pocket-status-online'])
                        : t(($) => $['platform-extra-pocket-status-offline']);
              const timeText = formatSyncTime(peer.lastSyncAt);
              const path =
                peer.path === 'relay'
                  ? t(($) => $['platform-extra-link-relay'])
                  : peer.path === 'lan'
                    ? t(($) => $['platform-extra-link-lan'])
                    : peer.path === 'private'
                      ? t(($) => $['platform-extra-link-private'])
                      : peer.path === 'direct'
                        ? t(($) => $['platform-extra-link-direct'])
                        : t(($) => $['platform-extra-link-incoming']);
              return (
                <div
                  key={peer.id}
                  className="flex items-center justify-between gap-field rounded-control border border-border/80 bg-card/60 px-panel py-control"
                >
                  <div className="flex min-w-0 items-center gap-field">
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
                      <Icon size={18} aria-hidden="true" />
                    </span>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-control">
                        <span className="truncate font-medium">{platformTitle(peer)}</span>
                        <Badge variant={peer.connected ? 'success' : peer.pending ? 'warning' : 'secondary'}>
                          {statusLabel}
                        </Badge>
                      </div>
                      <p className="truncate text-caption text-muted-foreground">
                        {peer.connected && path + ' · '}
                        {peer.lastError || timeText || peer.label}
                      </p>
                      <details className="mt-1 text-caption">
                        <summary className="cursor-pointer">{t(($) => $['platform-extra-device-edit'])}</summary>
                        <form
                          className="mt-2 grid gap-control"
                          onSubmit={(event) => {
                            event.preventDefault();
                            const data = new FormData(event.currentTarget);
                            void run('pocket-device', {
                              id: peer.id,
                              alias: data.get('alias'),
                              endpoint: data.get('endpoint') ?? '',
                            });
                          }}
                        >
                          <label>
                            {t(($) => $['platform-extra-device-name'])}
                            <Input name="alias" maxLength={48} defaultValue={peer.alias} />
                          </label>
                          {peer.outbound && (
                            <label>
                              {t(($) => $['platform-extra-device-address'])}
                              <Input name="endpoint" maxLength={96} placeholder="sync.example.org:443" />
                            </label>
                          )}
                          <Button type="submit" size="sm" disabled={busy || peer.syncing}>
                            {t(($) => $['core-common-save'])}
                          </Button>
                        </form>
                      </details>
                      {peer.modelConflict && (
                        <div className="mt-2 flex flex-wrap items-center gap-control">
                          <span className="text-caption">{t(($) => $['platform-extra-pocket-model-conflict'])}</span>
                          {[false, true].map((pull) => (
                            <Button
                              key={String(pull)}
                              size="sm"
                              variant="outline"
                              disabled={busy || peer.syncing || !!draft}
                              onClick={() =>
                                void run('pocket-exchange', {
                                  id: peer.modelConflict?.peerId ?? peer.id,
                                  choice: { ...peer.modelConflict, pull },
                                })
                              }
                            >
                              {pull
                                ? t(($) => $['platform-extra-pocket-use-peer'])
                                : t(($) => $['platform-extra-pocket-use-local'])}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                  <IconTooltipButton
                    variant="ghost"
                    size="icon-sm"
                    disabled={busy}
                    tooltip={t(($) => $['platform-extra-pocket-forget'])}
                    ariaLabel={`${t(($) => $['platform-extra-pocket-forget'])} ${platformTitle(peer)}`}
                    onClick={() => setRemovingPeer(peer)}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </IconTooltipButton>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {status && (
        <>
          {scopeEditor}
          <details className="rounded-panel border border-border p-panel">
            <summary className="cursor-pointer">{t(($) => $['platform-extra-pocket-advanced'])}</summary>
            <div className="mt-field grid gap-field">
              <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-network'])}</p>
              {addressPicker}
              {status.running && status.paired && (
                <div className="text-caption text-muted-foreground">
                  <p className="font-medium text-foreground">{t(($) => $['platform-extra-pocket-endpoint'])}</p>
                  {status.addresses.map((item) => (
                    <p key={item}>
                      {status.tailscale.includes(item) ? 'Tailscale / ' : ''}
                      {formatHostPort(item, status.port ?? 39761)}
                    </p>
                  ))}
                </div>
              )}
              <Toolbar>
                {status.running && status.paired && (
                  <Button variant="outline" disabled={busy} onClick={() => void run('pocket-stop')}>
                    {t(($) => $['platform-extra-pocket-stop'])}
                  </Button>
                )}
                <Button variant="outline" disabled={busy} onClick={() => void run('pocket-status')}>
                  {t(($) => $['platform-extra-pocket-refresh'])}
                </Button>
              </Toolbar>
            </div>
          </details>
        </>
      )}

      {status && (
        <Dialog
          open={!!dialog}
          onOpenChange={(open) => {
            if (!open) closeDialog();
          }}
        >
          <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
            <DialogHeader>
              <DialogTitle>
                {dialog === 'join'
                  ? t(($) => $['platform-extra-pocket-scan'])
                  : t(($) => $['platform-extra-pocket-add'])}
              </DialogTitle>
              <DialogDescription>
                {dialog === 'join'
                  ? t(($) => $['platform-extra-pocket-scan-detail'])
                  : t(($) => $['platform-extra-pocket-private'])}
              </DialogDescription>
            </DialogHeader>
            {dialog === 'show' && (invite || pairing === 'connecting' || pairing === 'connected') && (
              <div className="grid justify-items-center gap-field">
                <BoundCodePairing invite={invite} phase={pairing ?? 'waiting'} />
                {invite && (
                  <Button variant="outline" size="sm" onClick={() => void copyInvite()}>
                    {copied ? <Check size={15} /> : <Copy size={15} />}
                    {copied ? t(($) => $['platform-extra-pocket-copied']) : t(($) => $['platform-extra-pocket-image'])}
                  </Button>
                )}
                {addressPicker}
              </div>
            )}
            {dialog === 'join' && (
              <div className="grid gap-field">
                <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-camera'])}</p>
                <Textarea
                  rows={3}
                  value={joinCode}
                  placeholder={t(($) => $['platform-extra-pocket-join-placeholder'])}
                  onChange={(event) => setJoinCode(event.currentTarget.value)}
                />
                <div className="flex justify-end gap-control">
                  <Button variant="outline" disabled={busy} onClick={closeDialog}>
                    {t(($) => $['core-common-cancel'])}
                  </Button>
                  <Button
                    disabled={busy || !joinCode.trim()}
                    onClick={() => void run('pocket-connect', { address, invite: joinCode.trim() })}
                  >
                    {t(($) => $['platform-extra-pocket-join-submit'])}
                  </Button>
                </div>
              </div>
            )}
          </DialogContent>
        </Dialog>
      )}

      <Dialog
        open={!!removingPeer}
        onOpenChange={(open) => {
          if (!open) setRemovingPeer(null);
        }}
      >
        <DialogContent
          footer={
            <div className="flex justify-end gap-control">
              <Button variant="outline" disabled={busy} onClick={() => setRemovingPeer(null)}>
                {t(($) => $['core-common-cancel'])}
              </Button>
              <Button
                variant="destructive"
                disabled={busy}
                onClick={() => removingPeer && void run('pocket-forget', { id: removingPeer.id })}
              >
                {t(($) => $['platform-extra-pocket-forget'])}
              </Button>
            </div>
          }
        >
          <DialogHeader>
            <DialogTitle>{t(($) => $['platform-extra-pocket-forget'])}</DialogTitle>
            <DialogDescription>{t(($) => $['platform-extra-pocket-forget-detail'])}</DialogDescription>
          </DialogHeader>
          {error && <Notice tone="error">{error}</Notice>}
        </DialogContent>
      </Dialog>
    </Card>
  );
}

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BoundCodePairing, type PairingPhase } from './bound-code-pairing';
import { Notice, Toolbar } from '../../shared/ui/page-layout';
import { Card } from '../../shared/ui/card';
import { Button } from '../../shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';
import { Textarea } from '../../shared/ui/textarea';
import { settings } from './api';

const syncScopes = ['preferences', 'worldbook', 'messages', 'memories', 'events', 'summaries', 'care', 'wardrobe', 'groups', 'model', 'characters', 'collections', 'credentials'] as const;

type PocketStatus = {
  peers: {id: string; label: string; needsReview: boolean; pending: boolean}[];
  outbound?: boolean;
  discovering?: boolean;
  nearby?: {endpoint: string; fingerprint: string}[];
  conflicts?: {key: string; local: string; remote: string; scope: {kind: typeof syncScopes[number]; characterId?: string}}[];
  selected?: string;
  group: boolean;
  running: boolean;
  addresses: string[];
  endpoints?: string[];
  tailscale: string[];
  address?: string;
  port?: number;
  invite?: string;
  pairingPhase?: PairingPhase;
  expiresAt?: number;
  paired: boolean;
  needsReview: boolean;
  scopes: string[];
  automatic: boolean;
  pin?: string;
  fingerprint?: string;
  pending?: { id: string; summary: string };
  message?: string;
};

function formatHostPort(host: string, port: number) {
  return host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;
}

function buildMultiInvite(status: PocketStatus | undefined, preferred: string) {
  if (!status?.invite) return '';
  const hash = status.invite.indexOf('#');
  if (hash < 0) return '';
  const suffix = status.invite.slice(hash);
  const endpoints = status.endpoints?.length ? status.endpoints : [status.invite.slice(0, hash)];
  const port = status.port ?? 39761;
  const preferredEndpoint = preferred ? formatHostPort(preferred, port) : '';
  const ordered = preferredEndpoint && endpoints.includes(preferredEndpoint)
    ? [preferredEndpoint, ...endpoints.filter((item) => item !== preferredEndpoint)]
    : endpoints;
  return `${ordered.join(',')}${suffix}`;
}

export function PocketSync() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<PocketStatus>();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [otherInvite, setOtherInvite] = useState('');
  const [nearby, setNearby] = useState('');
  const [code, setCode] = useState('');
  const candidate = status?.nearby?.find(item => item.endpoint + '#' + item.fingerprint === nearby);
  const [copied, setCopied] = useState(false);
  const [showPairing, setShowPairing] = useState(false);
  const [confirmForget, setConfirmForget] = useState(false);
  const [draft, setDraft] = useState<Pick<PocketStatus, 'scopes' | 'automatic'>>();
  const scopes = draft?.scopes ?? status?.scopes ?? [];
  const automatic = draft?.automatic ?? status?.automatic ?? false;
  const invite = buildMultiInvite(status, address);
  const pairing = status?.pairingPhase;
  const confirming = pairing === 'connecting';
  const [showReview, setShowReview] = useState(false);
  useEffect(() => {
    if (pairing !== 'connected') {
      setShowReview(false);
      return;
    }
    const timer = window.setTimeout(() => setShowReview(true), 850);
    return () => window.clearTimeout(timer);
  }, [pairing]);
  const steps = [t(($) => $['platform-extra-pocket-prepare']), t(($) => $['platform-extra-pocket-scan']), t(($) => $['platform-extra-pocket-finish'])];
  const step = status?.needsReview && !confirming && (pairing !== 'connected' || showReview) ? 2 : status?.running ? 1 : 0;

  function acceptStatus(result: PocketStatus) {
    if (result.selected !== status?.selected) {
      setDraft(undefined);
      setConfirmForget(false);
    }
    setStatus(result);
    setAddress((current) => result.addresses.includes(current) ? current :
      result.address ?? result.addresses.find((item) => !result.tailscale.includes(item)) ?? result.addresses[0] ?? '');
  }

  async function run(command: string, input?: object) {
    setBusy(true);
    setError('');
    try {
      const result: PocketStatus = await settings(command, input);
      acceptStatus(result);
      if (command === 'pocket-discover' || command === 'pocket-connect') {
        setNearby('');
        setCode('');
      }
      if (command === 'pocket-connect') {
        setOtherInvite('');
        setShowPairing(true);
      }
      if (command === 'pocket-invite') setShowPairing(true);
      setCopied(false);
      if (command === 'pocket-options' || command === 'pocket-forget') {
        setDraft(undefined);
        setShowPairing(false);
        setConfirmForget(false);
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    void run('pocket-status');
  }, []);
  useEffect(() => {
    if ((!status?.running && !status?.discovering) || busy) return;
    let current = true;
    let polling = false;
    const timer = window.setInterval(async () => {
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
    }, status.discovering || pairing === 'waiting' || confirming ? 600 : 4000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [status?.running, status?.discovering, busy, pairing, confirming]);

  function saveOptions() {
    void run('pocket-options', { scopes, automatic, id: status?.selected });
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
    credentials: t(($) => $['platform-extra-pocket-scope-credentials']),
  };

  const scopeEditor = <div className="grid gap-field text-start">
    <label className="flex items-center gap-control">
      <Input type="checkbox" checked={automatic} disabled={busy}
        onChange={(event) => setDraft({ scopes, automatic: event.target.checked })} />
      {t(($) => $['platform-extra-pocket-automatic'])}
    </label>
    <h3>{t(($) => $['platform-extra-pocket-scopes-title'])} · {scopes.length} / {syncScopes.length}</h3>
    <div className="grid gap-control sm:grid-cols-2">
      {syncScopes.filter(scope => !status?.outbound || scope !== 'credentials').map((scope) => <label key={scope} className="flex items-center gap-control">
        <Input type="checkbox" checked={scopes.includes(scope)} disabled={busy} onChange={(event) => {
          const next = event.target.checked ? [...scopes, scope] : scopes.filter((item) => item !== scope);
          setDraft({ scopes: next, automatic });
        }} />
        {scopeLabels[scope]}
      </label>)}
    </div>
    {scopes.includes('messages') && <p className="text-body text-muted-foreground">
      {t(($) => $['platform-extra-pocket-messages-detail'])}
    </p>}
  </div>;

  const addressPicker = status && (!status.running || invite) && (
    <label className="grid gap-control">
      <span>{t(($) => $['platform-extra-pocket-address'])}</span>
      <NativeSelect
        className="w-full"
        value={address}
        onChange={(event) => { setAddress(event.target.value); setCopied(false); }}
        disabled={busy || !status.addresses.length}
      >
        {!status.addresses.length && <option value="">{t(($) => $['platform-extra-pocket-no-address'])}</option>}
        {status.addresses.map((item) => (
          <option key={item} value={item}>{status.tailscale.includes(item) ? `Tailscale · ${item}` : item}</option>
        ))}
      </NativeSelect>
    </label>
  );

  return (
    <Card className="settings-editor min-w-0 gap-panel rounded-panel p-inset">
      <div>
        <h2>{t(($) => $['platform-extra-pocket-title'])}</h2>
        {!status?.paired && <p className="settings-intro text-muted-foreground">{t(($) => $['platform-extra-pocket-intro'])}</p>}
      </div>
      <p role="status">
        {status ? (
          <>
            {status.running
              ? t(($) => $['platform-extra-pocket-running'])
              : t(($) => $['platform-extra-pocket-stopped'])}{' '}
            ·{' '}
            {confirming ? t(($) => $['platform-extra-bound-code-connecting']) : status.paired
              ? t(($) => $['platform-extra-pocket-paired'])
              : t(($) => $['platform-extra-pocket-unpaired'])}
          </>
        ) : (
          t(($) => $['platform-extra-pocket-loading'])
        )}
      </p>
      {status && !status.needsReview && !status.pending && (
        <div className="grid gap-control">
          <div className="flex gap-control">
            <Button variant="outline" disabled={busy || !!draft || status.discovering || !address} onClick={() => void run('pocket-discover')}>
              {status.discovering ? t(($) => $['platform-extra-pocket-searching']) : t(($) => $['platform-extra-pocket-discover'])}
            </Button>
            {!!status.nearby?.length && <NativeSelect value={nearby} onChange={event => { setNearby(event.currentTarget.value); setCode(''); }}>
              <option value="">{t(($) => $['platform-extra-pocket-nearby'])}</option>
              {status.nearby.map(item => <option key={item.endpoint} value={item.endpoint + '#' + item.fingerprint}>
                {item.endpoint} · {item.fingerprint.slice(0, 8)}
              </option>)}
            </NativeSelect>}
          </div>
          <div className="flex gap-control">
            {candidate ? <Input inputMode="numeric" autoComplete="off" maxLength={8} placeholder={t(($) => $['platform-extra-pocket-code'])}
              value={code} onChange={event => setCode(event.currentTarget.value.replace(/\D/g, ''))} /> :
            <Input type="password" autoComplete="off" placeholder={t(($) => $['platform-extra-pocket-paste'])}
              value={otherInvite} onChange={event => setOtherInvite(event.currentTarget.value)} />}
            <Button variant="outline" disabled={busy || !!draft || (candidate ? code.length !== 8 : !otherInvite.trim()) || !address}
              onClick={() => void run('pocket-connect', candidate ? { address, ...candidate, code } : { address, invite: otherInvite.trim() })}>
              {t(($) => $['platform-extra-pocket-connect'])}
            </Button>
          </div>
        </div>
      )}
      {status?.outbound && status.running && !status.needsReview && <>
        <Button disabled={busy || !!draft} onClick={() => void run('pocket-exchange', { id: status.selected })}>
          {t(($) => $['platform-extra-pocket-now'])}
        </Button>
        {status.conflicts?.map(conflict => <div className="flex gap-control" key={conflict.key}>
          <span>{conflict.scope.characterId} {scopeLabels[conflict.scope.kind]}</span>
          {[false, true].map(pull => <Button key={String(pull)} variant="outline" disabled={busy || !!draft}
            onClick={() => void run('pocket-exchange', { id: status.selected, choice: { ...conflict, pull } })}>
            {pull ? t(($) => $['platform-extra-pocket-remote']) : t(($) => $['platform-extra-pocket-local'])}
          </Button>)}
        </div>)}
      </>}
      {!!status?.peers?.length && (
        <div className="grid gap-field">
          <label className="grid gap-control">
            {t(($) => $['platform-extra-pocket-trusted'])}
            <NativeSelect disabled={busy || !!status.pending || !!draft} value={status.selected}
              onChange={event => void run('pocket-select', { id: event.currentTarget.value })}>
              {status.peers.map(peer => <option key={peer.id} value={peer.id}>{peer.label}{peer.pending || peer.needsReview ? ' •' : ''}</option>)}
            </NativeSelect>
          </label>
          <label className="flex items-center gap-control">
            <input type="checkbox" checked={status.group} disabled={busy || !!status.pending || !!draft || status.needsReview}
              onChange={event => void run('pocket-select', { id: status.selected, group: event.currentTarget.checked })} />
            {t(($) => $['platform-extra-pocket-group'])}
          </label>
          <Button variant="outline" disabled={busy || !!status.pending || !!draft || status.needsReview || !!invite}
            onClick={() => void run('pocket-invite', {address})}>
            {t(($) => $['platform-extra-pocket-add'])}
          </Button>
        </div>
      )}
      {status?.message && !status.pending && !confirming && <p role="status">{status.message}</p>}
      {error && !showPairing && (
        <Notice tone="error">{error}</Notice>
      )}
      {status && !status.running && !address && <p role="status">{t(($) => $['platform-extra-pocket-no-address'])}</p>}
      {status && (
        <Toolbar>
          {status.running ? (
            <Button variant="outline" disabled={busy} onClick={() => void run('pocket-stop')}>
              {t(($) => $['platform-extra-pocket-stop'])}
            </Button>
          ) : (
            <Button disabled={busy || !address} onClick={() => status.paired ? void run('pocket-start', { address }) : setShowPairing(true)}>
              {t(($) => $['platform-extra-pocket-start'])}
            </Button>
          )}
          {(invite || status.needsReview) && <Button disabled={busy} onClick={() => setShowPairing(true)}>
            {step === 2 ? steps[2] : confirming ? t(($) => $['platform-extra-bound-code-connecting']) : t(($) => $['platform-extra-pocket-review'])}
          </Button>}
        </Toolbar>
      )}
      {status?.running && status.expiresAt != null && status.expiresAt > 0 && (
        <p>
          {t(($) => $['platform-extra-pocket-expires'])}: {new Date(status.expiresAt).toLocaleString(i18n.language)}
        </p>
      )}
      {status && <Dialog open={showPairing} onOpenChange={setShowPairing}>
        <DialogContent className="sm:max-w-xl" footer={<div className="flex justify-end gap-control">
          {step !== 2 && <Button variant="outline" disabled={busy} onClick={() => setShowPairing(false)}>{t(($) => $['core-common-close'])}</Button>}
          {step === 0 && <Button disabled={busy || !address} onClick={() => void run('pocket-start', { address })}>
            {t(($) => $['platform-extra-pocket-review'])}
          </Button>}
          {step === 2 && <Button disabled={busy} onClick={saveOptions}>{steps[2]}</Button>}
        </div>}>
          <DialogHeader>
            <DialogTitle>{t(($) => $['platform-extra-pocket-title'])}</DialogTitle>
            <DialogDescription>{step === 2 ? t(($) => $['platform-extra-pocket-scope-intersection']) : t(($) => $['platform-extra-pocket-intro'])}</DialogDescription>
          </DialogHeader>
          <ol className="grid grid-cols-3 gap-control text-body">
            {steps.map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}
              className={`border-t-2 pt-control motion-safe:transition-colors ${index <= step ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}>
              {index + 1}. {label}
            </li>)}
          </ol>
          {error && <Notice tone="error">{error}</Notice>}
          {step === 0 ? <div key="network" className="grid gap-field">
            <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-network'])}</p>
          </div> : step === 2 ? <div key="review" className="platform-enter">{scopeEditor}</div> : <div key="scan" className="platform-enter grid min-h-[min(540px,60dvh)] content-start justify-items-center gap-field text-center">
            {pairing && <BoundCodePairing invite={invite} phase={pairing} />}
            {status.message && !invite && <p role="status">{status.message}</p>}
            {status.pin && status.addresses.some(item => !item.includes(':') && !status.tailscale.includes(item)) && (
              <div className="grid gap-tight">
                <span>{t(($) => $['platform-extra-pocket-pin'])}</span>
                <strong className="font-mono text-title tracking-[0.25em]">{status.pin}</strong>
                {status.fingerprint && <span className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-fingerprint'])}: {status.fingerprint.slice(0, 10)}</span>}
              </div>
            )}
            {invite && <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-private'])}</p>}
          </div>}
        </DialogContent>
      </Dialog>}
      {status?.pending && (
        <div className="space-y-control rounded-panel border border-border p-panel">
          <h3>{t(($) => $['platform-extra-pocket-pending'])}</h3>
          <p>{status.message}</p>
          <p className="whitespace-pre-wrap break-words">{status.pending.summary}</p>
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
      {status && <>
        {status.paired && !status.needsReview && <div className="grid gap-field rounded-panel border border-border p-panel">
          {scopeEditor}
          <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-scope-intersection'])}</p>
          <Toolbar>
            <Button disabled={busy || !draft} onClick={saveOptions}>{t(($) => $['core-common-save'])}</Button>
            <Button variant="outline" disabled={busy || !draft} onClick={() => setDraft(undefined)}>{t(($) => $['core-common-cancel'])}</Button>
          </Toolbar>
        </div>}
        <details className="rounded-panel border border-border p-panel">
          <summary className="cursor-pointer">{t(($) => $['platform-extra-pocket-advanced'])}</summary>
          <div className="mt-field grid gap-field">
            <p className="text-body text-muted-foreground">{t(($) => $['platform-extra-pocket-network'])}</p>
            {addressPicker}
            {status.running && status.paired && (
              <div>
                {t(($) => $['platform-extra-pocket-endpoint'])}
                {status.addresses.map((item) => (
                  <p key={item}>{status.tailscale.includes(item) ? 'Tailscale · ' : ''}{formatHostPort(item, status.port ?? 39761)}</p>
                ))}
              </div>
            )}
            {invite && <div>
              <label htmlFor="pocket-invite">{t(($) => $['platform-extra-pocket-manual-invite'])}</label>
              <Textarea id="pocket-invite" readOnly rows={3} value={invite} onFocus={(event) => event.currentTarget.select()} className="my-control" />
              <Button variant="outline" disabled={busy} onClick={async () => {
                try {
                  await navigator.clipboard.writeText(invite);
                  setCopied(true);
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : String(reason));
                }
              }}>
                {copied ? t(($) => $['platform-extra-pocket-copied']) : t(($) => $['platform-extra-pocket-copy'])}
              </Button>
            </div>}
            <div className="flex flex-wrap gap-control">
              <Button variant="outline" disabled={busy} onClick={() => void run('pocket-status')}>
                {t(($) => $['platform-extra-pocket-refresh'])}
              </Button>
            </div>
          </div>
        </details>
        {status.paired && <Button variant="destructive" disabled={busy} onClick={() => setConfirmForget(true)}>
          {t(($) => $['platform-extra-pocket-forget'])}
        </Button>}
        <Dialog open={confirmForget} onOpenChange={setConfirmForget}>
          <DialogContent footer={<div className="flex justify-end gap-control">
            <Button variant="outline" disabled={busy} onClick={() => setConfirmForget(false)}>{t(($) => $['core-common-cancel'])}</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void run('pocket-forget', { id: status.selected })}>{t(($) => $['platform-extra-pocket-forget'])}</Button>
          </div>}>
            <DialogHeader>
              <DialogTitle>{t(($) => $['platform-extra-pocket-forget'])}</DialogTitle>
              <DialogDescription>{t(($) => $['platform-extra-pocket-forget-detail'])}</DialogDescription>
            </DialogHeader>
            {error && <Notice tone="error">{error}</Notice>}
          </DialogContent>
        </Dialog>
      </>}
    </Card>
  );
}

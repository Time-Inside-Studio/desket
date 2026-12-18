import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BoundCodePairing, type PairingPhase } from './bound-code-pairing';
import { Button } from '../../shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../shared/ui/dialog';
import { Input } from '../../shared/ui/input';
import { NativeSelect } from '../../shared/ui/native-select';
import { Textarea } from '../../shared/ui/textarea';
import { settings } from './api';

const syncScopes = ['preferences', 'worldbook', 'messages', 'memories', 'events', 'summaries', 'care', 'wardrobe', 'groups', 'model', 'characters', 'collections', 'credentials'] as const;

type PocketStatus = {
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
    if (!status?.running || busy) return;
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
    }, pairing === 'waiting' || confirming ? 600 : 4000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [status?.running, busy, pairing, confirming]);

  function saveOptions() {
    void run('pocket-options', { scopes, automatic });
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

  const scopeEditor = <div className="grid gap-3 text-start">
    <label className="flex items-center gap-2">
      <Input type="checkbox" checked={automatic} disabled={busy}
        onChange={(event) => setDraft({ scopes, automatic: event.target.checked })} />
      {t(($) => $['platform-extra-pocket-automatic'])}
    </label>
    <h3>{t(($) => $['platform-extra-pocket-scopes-title'])} · {scopes.length} / {syncScopes.length}</h3>
    <div className="grid gap-2 sm:grid-cols-2">
      {syncScopes.map((scope) => <label key={scope} className="flex items-center gap-2">
        <Input type="checkbox" checked={scopes.includes(scope)} disabled={busy} onChange={(event) => {
          const next = event.target.checked ? [...scopes, scope] : scopes.filter((item) => item !== scope);
          setDraft({ scopes: next, automatic });
        }} />
        {scopeLabels[scope]}
      </label>)}
    </div>
    {scopes.includes('messages') && <p className="text-sm text-muted-foreground">
      {t(($) => $['platform-extra-pocket-messages-detail'])}
    </p>}
  </div>;

  const addressPicker = status && (!status.running || invite) && (
    <label className="grid gap-2">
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
    <div className="settings-editor min-w-0 space-y-4 rounded-(--radius) border border-border bg-card p-(--panel-padding) text-card-foreground">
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
      {status?.message && !status.pending && !confirming && <p role="status">{status.message}</p>}
      {error && !showPairing && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {status && !status.running && !address && <p role="status">{t(($) => $['platform-extra-pocket-no-address'])}</p>}
      {status && (
        <div className="flex flex-wrap items-center gap-4">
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
        </div>
      )}
      {status?.running && status.expiresAt != null && status.expiresAt > 0 && (
        <p>
          {t(($) => $['platform-extra-pocket-expires'])}: {new Date(status.expiresAt).toLocaleString(i18n.language)}
        </p>
      )}
      {status && <Dialog open={showPairing} onOpenChange={setShowPairing}>
        <DialogContent className="sm:max-w-xl" footer={<div className="flex justify-end gap-2">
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
          <ol className="grid grid-cols-3 gap-2 text-sm">
            {steps.map((label, index) => <li key={label} aria-current={step === index ? 'step' : undefined}
              className={`border-t-2 pt-2 motion-safe:transition-colors ${index <= step ? 'border-primary text-primary' : 'border-border text-muted-foreground'}`}>
              {index + 1}. {label}
            </li>)}
          </ol>
          {error && <p role="alert" className="text-destructive">{error}</p>}
          {step === 0 ? <div key="network" className="grid gap-3">
            <p className="text-sm text-muted-foreground">{t(($) => $['platform-extra-pocket-network'])}</p>
          </div> : step === 2 ? <div key="review" className="platform-enter">{scopeEditor}</div> : <div key="scan" className="platform-enter grid min-h-[min(540px,60dvh)] content-start justify-items-center gap-3 text-center">
            {pairing && <BoundCodePairing invite={invite} phase={pairing} />}
            {status.message && !invite && <p role="status">{status.message}</p>}
            {status.pin && status.addresses.some(item => !item.includes(':') && !status.tailscale.includes(item)) && (
              <div className="grid gap-1">
                <span>{t(($) => $['platform-extra-pocket-pin'])}</span>
                <strong className="font-mono text-xl tracking-[0.25em]">{status.pin}</strong>
                {status.fingerprint && <span className="text-sm text-muted-foreground">{t(($) => $['platform-extra-pocket-fingerprint'])}: {status.fingerprint.slice(0, 10)}</span>}
              </div>
            )}
            {invite && <p className="text-sm text-muted-foreground">{t(($) => $['platform-extra-pocket-private'])}</p>}
          </div>}
        </DialogContent>
      </Dialog>}
      {status?.pending && (
        <div className="space-y-2 rounded-(--radius) border border-border p-4">
          <h3>{t(($) => $['platform-extra-pocket-pending'])}</h3>
          <p>{status.message}</p>
          <p className="whitespace-pre-wrap break-words">{status.pending.summary}</p>
          <div className="flex flex-wrap gap-2">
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
          </div>
        </div>
      )}
      {status && <>
        {status.paired && !status.needsReview && <div className="grid gap-3 rounded-(--radius) border border-border p-4">
          {scopeEditor}
          <p className="text-sm text-muted-foreground">{t(($) => $['platform-extra-pocket-scope-intersection'])}</p>
          <div className="flex gap-2">
            <Button disabled={busy || !draft} onClick={saveOptions}>{t(($) => $['core-common-save'])}</Button>
            <Button variant="outline" disabled={busy || !draft} onClick={() => setDraft(undefined)}>{t(($) => $['core-common-cancel'])}</Button>
          </div>
        </div>}
        <details className="rounded-(--radius) border border-border p-4">
          <summary className="cursor-pointer">{t(($) => $['platform-extra-pocket-advanced'])}</summary>
          <div className="mt-3 grid gap-3">
            <p className="text-sm text-muted-foreground">{t(($) => $['platform-extra-pocket-network'])}</p>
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
            <div className="flex flex-wrap gap-2">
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
          <DialogContent footer={<div className="flex justify-end gap-2">
            <Button variant="outline" disabled={busy} onClick={() => setConfirmForget(false)}>{t(($) => $['core-common-cancel'])}</Button>
            <Button variant="destructive" disabled={busy} onClick={() => void run('pocket-forget')}>{t(($) => $['platform-extra-pocket-forget'])}</Button>
          </div>}>
            <DialogHeader>
              <DialogTitle>{t(($) => $['platform-extra-pocket-forget'])}</DialogTitle>
              <DialogDescription>{t(($) => $['platform-extra-pocket-forget-detail'])}</DialogDescription>
            </DialogHeader>
            {error && <p role="alert" className="text-destructive">{error}</p>}
          </DialogContent>
        </Dialog>
      </>}
    </div>
  );
}

import React, { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '../../shared/ui/button';
import { settings } from './api';

const syncScopes = ['preferences', 'worldbook', 'model', 'characters', 'collections', 'credentials'] as const;

type PocketStatus = {
  running: boolean;
  addresses: string[];
  address?: string;
  port?: number;
  invite?: string;
  expiresAt?: number;
  paired: boolean;
  scopes: string[];
  automatic: boolean;
  pin?: string;
  fingerprint?: string;
  pending?: { id: string; summary: string };
  message?: string;
};

export function PocketSync() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<PocketStatus>();
  const [address, setAddress] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const scopes = status?.scopes ?? [];
  const automatic = status?.automatic ?? false;

  function acceptStatus(result: PocketStatus) {
    setStatus(result);
    setAddress((current) => (result.addresses.includes(current) ? current : result.addresses[0] || ''));
  }

  async function run(command: string, input?: object) {
    setBusy(true);
    setError('');
    try {
      const result: PocketStatus = await settings(command, input);
      acceptStatus(result);
      setCopied(false);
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
    const timer = window.setInterval(async () => {
      if (document.hidden) return;
      try {
        const next: PocketStatus = await settings('pocket-status');
        if (current) acceptStatus(next);
      } catch {
        return;
      }
    }, 4000);
    return () => {
      current = false;
      window.clearInterval(timer);
    };
  }, [status?.running, busy]);

  function saveOptions(nextScopes: string[], nextAutomatic: boolean) {
    return run('pocket-options', { scopes: nextScopes, automatic: nextAutomatic });
  }

  const scopeLabels: Record<(typeof syncScopes)[number], string> = {
    preferences: t(($) => $['platform-extra-pocket-scope-preferences']),
    worldbook: t(($) => $['platform-extra-pocket-scope-worldbook']),
    model: t(($) => $['platform-extra-pocket-scope-model']),
    characters: t(($) => $['platform-extra-pocket-scope-characters']),
    collections: t(($) => $['platform-extra-pocket-scope-collections']),
    credentials: t(($) => $['platform-extra-pocket-scope-credentials']),
  };

  return (
    <div className="settings-editor min-w-0 space-y-4 rounded-(--radius) border border-border bg-card p-(--panel-padding) text-card-foreground">
      <div>
        <h2>{t(($) => $['platform-extra-pocket-title'])}</h2>
        <p className="settings-intro text-muted-foreground">{t(($) => $['platform-extra-pocket-intro'])}</p>
      </div>
      <p role="status">
        {status ? (
          <>
            {status.running
              ? t(($) => $['platform-extra-pocket-running'])
              : t(($) => $['platform-extra-pocket-stopped'])}{' '}
            ·{' '}
            {status.paired
              ? t(($) => $['platform-extra-pocket-paired'])
              : t(($) => $['platform-extra-pocket-unpaired'])}
          </>
        ) : (
          t(($) => $['platform-extra-pocket-loading'])
        )}
      </p>
      {status?.message && <p role="status">{status.message}</p>}
      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}
      {status && !status.running && (
        <label className="grid gap-2">
          <span>{t(($) => $['platform-extra-pocket-address'])}</span>
          <select
            className="w-full rounded-control border border-border bg-background p-2"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
            disabled={busy || !status.addresses.length}
          >
            {!status.addresses.length && <option value="">{t(($) => $['platform-extra-pocket-no-address'])}</option>}
            {status.addresses.map((item) => (
              <option key={item} value={item}>
                {item}
              </option>
            ))}
          </select>
        </label>
      )}
      {status?.running && status.address && (
        <p>
          {t(($) => $['platform-extra-pocket-endpoint'])}: {status.address}
          {status.port != null ? `:${status.port}` : ''}
        </p>
      )}
      {status?.running && status.expiresAt != null && status.expiresAt > 0 && (
        <p>
          {t(($) => $['platform-extra-pocket-expires'])}: {new Date(status.expiresAt).toLocaleString(i18n.language)}
        </p>
      )}
      <fieldset className="grid gap-2 rounded-(--radius) border border-border p-4">
        <legend className="px-1">{t(($) => $['platform-extra-pocket-scopes-title'])}</legend>
        <p className="text-sm text-muted-foreground">{t(($) => $['platform-extra-pocket-scope-intersection'])}</p>
        {syncScopes.map((scope) => (
          <label key={scope} className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={scopes.includes(scope)}
              disabled={busy}
              onChange={(event) => {
                const next = event.target.checked ? [...scopes, scope] : scopes.filter((item) => item !== scope);
                void saveOptions(next, automatic);
              }}
            />
            <span>{scopeLabels[scope]}</span>
          </label>
        ))}
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            checked={automatic}
            disabled={busy}
            onChange={(event) => void saveOptions(scopes, event.target.checked)}
          />
          <span>{t(($) => $['platform-extra-pocket-automatic'])}</span>
        </label>
      </fieldset>
      {status?.running && status.invite && (
        <div className="grid gap-2">
          <p>{t(($) => $['platform-extra-pocket-invite'])}</p>
          <p className="text-muted-foreground">{t(($) => $['platform-extra-pocket-private'])}</p>
          <div className="flex w-fit rounded-control bg-white p-3"><QRCodeSVG value={status.invite} size={208} level="Q" marginSize={4} title={t(($) => $['platform-extra-pocket-invite'])} /></div>
          {status.pin && (
            <div className="grid gap-1">
              <span>{t(($) => $['platform-extra-pocket-pin'])}</span>
              <strong className="font-mono text-xl tracking-[0.25em]">{status.pin}</strong>
              {status.fingerprint && <span className="text-sm text-muted-foreground">{t(($) => $['platform-extra-pocket-fingerprint'])}: {status.fingerprint.slice(0, 10)}</span>}
            </div>
          )}
          <details className="rounded-(--radius) border border-border p-3">
            <summary className="cursor-pointer">{t(($) => $['platform-extra-pocket-manual-invite'])}</summary>
            <label htmlFor="pocket-invite" className="mt-2 block">{t(($) => $['platform-extra-pocket-invite'])}</label>
            <textarea id="pocket-invite" readOnly rows={3} value={status.invite} onFocus={(event) => event.currentTarget.select()} className="mt-2 w-full rounded-control border border-border bg-background p-2" />
            <Button
              variant="outline"
              disabled={busy}
              className="mt-2"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(status.invite!);
                  setCopied(true);
                } catch (reason) {
                  setError(reason instanceof Error ? reason.message : String(reason));
                }
              }}
            >
              {copied ? t(($) => $['platform-extra-pocket-copied']) : t(($) => $['platform-extra-pocket-copy'])}
            </Button>
          </details>
        </div>
      )}
      {status?.pending && (
        <div className="space-y-2 rounded-(--radius) border border-border p-4">
          <h3>{t(($) => $['platform-extra-pocket-pending'])}</h3>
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
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" disabled={busy} onClick={() => void run('pocket-status')}>
          {t(($) => $['platform-extra-pocket-refresh'])}
        </Button>
        {status &&
          (status.running ? (
            <Button variant="outline" disabled={busy} onClick={() => void run('pocket-stop')}>
              {t(($) => $['platform-extra-pocket-stop'])}
            </Button>
          ) : (
            <Button disabled={busy || !address} onClick={() => void run('pocket-start', { address })}>
              {t(($) => $['platform-extra-pocket-start'])}
            </Button>
          ))}
        {status?.paired && (
          <Button variant="outline" disabled={busy} onClick={() => void run('pocket-forget')}>
            {t(($) => $['platform-extra-pocket-forget'])}
          </Button>
        )}
      </div>
    </div>
  );
}

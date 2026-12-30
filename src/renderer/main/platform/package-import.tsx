import { TaskGuide } from './guidance';
import { useEffect, useRef, useState } from 'react';
import { ArrowRight, CircleCheck, LoaderCircle, Package } from 'lucide-react';
import { SignatureBadge } from './package-management/signature';
import { useTranslation } from 'react-i18next';
import { packageTypes, translateKnown } from '../../shared/dynamic-selectors';
import { registerPackageUIResources } from '../../shared/locales/package-ui';
import { Button } from '../../shared/ui/button';
import { Badge } from '../../shared/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/dialog';
import { installPackagePreview, packageCommand, previewPackages, selectPackageFiles } from './api';
import type { PackagePreviewPlan } from '../../../shared/contracts/package-preview';

registerPackageUIResources();

export type ImportRequest = { paths?: string[]; origin: HTMLElement | null };

function packageSize(bytes: number) {
  return bytes < 1048576 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
}

function InstallationPlan({ plan }: { plan: PackagePreviewPlan }) {
  const { t } = useTranslation();
  const duplicates = plan.packages.filter((item) => item.duplicate).length;
  const updates = plan.packages.filter((item) => !item.duplicate && item.update).length;
  const bytes = plan.packages.reduce((total, item) => total + (item.duplicate ? 0 : item.bytes), 0);
  return (
    <div className="grid min-w-0 gap-field text-body [overflow-wrap:anywhere]">
      <p className="text-caption text-muted-foreground">
        {t(($) => $['package-ui-import-impact'], {
          added: plan.packages.length - duplicates - updates,
          updates,
          duplicates,
        })}
      </p>
      <div
        data-guide-target={plan.packages.length > 1 ? 'review' : undefined}
        className="flex items-center gap-control font-medium"
      >
        <Package className="size-4 text-primary" aria-hidden="true" />
        {t(($) => $['package-ui-summary'], { count: plan.packages.length, size: packageSize(bytes) })}
      </div>
      <ul
        data-guide-target={plan.packages.length === 1 ? 'review' : undefined}
        className="divide-y divide-border rounded-panel border border-border bg-card"
      >
        {plan.packages.map(({ contentHash, manifest, trust, duplicate, update, installedVersion, files, bytes }) => (
          <li key={contentHash} className="grid gap-compact p-inset">
            <div className="flex flex-wrap items-center justify-between gap-control">
              <strong className="min-w-0 font-semibold">{manifest.name}</strong>
              <Badge variant={duplicate ? 'outline' : update ? 'success' : 'default'}>
                {duplicate
                  ? t(($) => $['package-ui-reused'])
                  : update
                    ? t(($) => $['package-ui-update'])
                    : installedVersion
                      ? t(($) => $['package-ui-other-version'])
                      : t(($) => $['package-ui-new'])}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-control text-body tabular-nums">
              {!duplicate && installedVersion && installedVersion !== manifest.version && (
                <>
                  <span className="text-muted-foreground">{installedVersion}</span>
                  <ArrowRight className="size-3.5 text-muted-foreground" aria-hidden="true" />
                </>
              )}
              <span className="font-medium">{manifest.version}</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-field gap-y-tight text-caption text-muted-foreground">
              <span>{translateKnown(t, packageTypes, manifest.packageType, manifest.packageType)}</span>
              <span>
                {t(($) => $['package-ui-files'], { count: files })} / {packageSize(bytes)}
              </span>
              <SignatureBadge status={trust.status} />
            </div>
            <p className="text-caption">
              {trust.publisherId}
              {trust.keyId && ' / ' + trust.keyId}
            </p>
            {trust.fingerprint && (
              <code className="select-text break-all text-caption">SHA-256 / {trust.fingerprint}</code>
            )}
            {manifest.permissions?.map(({ id, purpose }) => (
              <p className="border-s-2 border-primary ps-2 text-caption" key={id}>
                {t(($) => $['package-ui-declared-permission'], { id, purpose })}
              </p>
            ))}
          </li>
        ))}
      </ul>
      {plan.locks.length > 0 && (
        <details className="text-caption text-muted-foreground">
          <summary className="cursor-pointer">
            {t(($) => $['package-ui-dependency-plan'], { count: plan.locks.length })}
          </summary>
          <ul className="mt-control grid gap-tight font-mono">
            {plan.locks.map(({ packageId, version }, position) => (
              <li key={position}>
                {packageId} / {version}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

export function PackageImport({
  request,
  close,
  onActivated,
  viewPackages,
}: {
  request: ImportRequest;
  close: () => void;
  onActivated: (characters: { characterId: string; version: string }[]) => void;
  viewPackages?: () => void;
}) {
  const { t } = useTranslation();
  const [reviewVisible, setReviewVisible] = useState(true);
  const [paths, setPaths] = useState(request.paths);
  const [plan, setPlan] = useState<PackagePreviewPlan | null>(null);
  const [phase, setPhase] = useState<'selecting' | 'checking' | 'review' | 'installing' | 'done' | 'activating'>(
    'selecting',
  );
  const [error, setError] = useState('');
  const [approval, setApproval] = useState('');
  const [acknowledged, setAcknowledged] = useState(false);
  const keys = useRef<string[]>([]);
  const missing = plan?.packages.find((item) => item.trust.status === 'missing-key');
  const signed = plan?.packages.some((item) => item.trust.status === 'signed');
  const unsigned = plan?.packages.some((item) => ['local-unsigned', 'legacy-unverified'].includes(item.trust.status));
  const started = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const installed = phase === 'done' || phase === 'activating';
  const busy = phase === 'checking' || phase === 'installing' || phase === 'activating';

  async function preview(files?: string[]) {
    setError('');
    setApproval('');
    setAcknowledged(false);
    setPlan(null);
    if (!files) setPhase('selecting');
    try {
      const source = files ? { paths: files } : await selectPackageFiles();
      if ('cancelled' in source) {
        close();
        return;
      }
      setPaths(source.paths);
      setPhase('checking');
      setPlan(await previewPackages({ ...source, keyTokens: keys.current }));
    } catch (failure) {
      setError((failure as Error).message);
    }
    setPhase('review');
  }

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void preview(request.paths);
  }, [request]);

  useEffect(() => {
    if (phase === 'done' || approval) title.current?.focus();
  }, [phase, approval]);

  async function install() {
    if (!plan || busy || error) return;
    setPhase('installing');
    try {
      if (missing) {
        const key = await packageCommand('publisher-preview');
        if (!key.cancelled) {
          if (key.keyId !== missing.trust.keyId || key.publisherId !== missing.trust.publisherId)
            throw Error(t(($) => $['package-ui-key-mismatch']));
          const tokens = [...keys.current, key.token];
          const next = await previewPackages({ paths: paths!, keyTokens: tokens });
          keys.current = tokens;
          setPlan(next);
        }
        setPhase('review');
        return;
      }
      if ((unsigned || signed) && !approval) {
        const result = await packageCommand('review-install', { token: plan.token });
        setApproval(result.approval);
        setPhase('review');
        return;
      }
      await installPackagePreview(plan.token, approval || undefined);
      setPhase('done');
    } catch (failure) {
      setError((failure as Error).message);
      setPhase('review');
    }
  }

  async function activate() {
    if (!plan || phase !== 'done') return;
    setError('');
    setPhase('activating');
    try {
      const result = await packageCommand('activate-import', { token: plan.token });
      if (!result.cancelled) {
        onActivated(result.characters);
        close();
        return;
      }
    } catch (failure) {
      setError((failure as Error).message);
    }
    setPhase('done');
  }

  return (
    <Dialog
      open={phase !== 'selecting'}
      onOpenChange={(open) => {
        if (!open && !busy) close();
      }}
    >
      <DialogContent
        id="packages-preview"
        className="sm:max-w-xl"
        footer={
          installed ? (
            <DialogFooter className="flex-wrap">
              <Button variant="outline" disabled={busy} onClick={close}>
                {t(($) => $['core-common-close'])}
              </Button>
              {viewPackages && (
                <Button variant="outline" disabled={busy} onClick={viewPackages}>
                  {t(($) => $['package-ui-view-installed'])}
                </Button>
              )}
              <Button id="packages-enable-all" disabled={busy} onClick={() => void activate()}>
                {busy && <LoaderCircle className="size-4 motion-safe:animate-spin" aria-hidden="true" />}
                {t(($) => $['package-ui-enable-all'])}
              </Button>
            </DialogFooter>
          ) : (
            <DialogFooter>
              <Button variant="outline" disabled={busy} onClick={close}>
                {t(($) => $['core-common-cancel'])}
              </Button>
              {error ? (
                <Button onClick={() => void preview(paths)}>
                  {paths ? t(($) => $['package-ui-recheck']) : t(($) => $['core-home-choose-package'])}
                </Button>
              ) : (
                <Button
                  id="packages-install"
                  disabled={busy || !plan || (!!approval && !acknowledged)}
                  onClick={() => void install()}
                >
                  {missing
                    ? t(($) => $['package-ui-choose-key'])
                    : approval
                      ? t(signed ? ($) => $['package-ui-trust-install'] : ($) => $['package-ui-install-once'])
                      : t(($) => $['package-ui-confirm-install'])}
                </Button>
              )}
            </DialogFooter>
          )
        }
        aria-busy={busy}
        showCloseButton={!busy}
        onInteractOutside={(event) => {
          if (busy) event.preventDefault();
        }}
        onEscapeKeyDown={(event) => {
          if (busy) event.preventDefault();
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          const origin = request.origin;
          if (origin?.getClientRects().length && !origin.closest(':disabled')) origin.focus({ preventScroll: true });
          else if (!document.activeElement || document.activeElement === document.body) {
            document.getElementById('page-title')?.focus({ preventScroll: true });
          }
        }}
      >
        <DialogHeader className="pe-7">
          <DialogTitle ref={title} tabIndex={-1}>
            {installed
              ? t(($) => $['package-ui-complete'])
              : approval
                ? t(($) => $['package-ui-review-trust'])
                : t(($) => $['package-ui-preview-title'])}
          </DialogTitle>
          <DialogDescription className="flex items-center gap-control">
            {installed && <CircleCheck className="size-5 shrink-0 text-success" aria-hidden="true" />}
            {installed
              ? t(($) => $['package-ui-installed-message'])
              : approval
                ? t(($) => $['package-ui-review-impact'])
                : t(($) => $['package-ui-preview-hint'])}
          </DialogDescription>
        </DialogHeader>
        {!busy && !error && !approval && (installed || (plan && reviewVisible)) && (
          <TaskGuide
            task="import"
            target={installed ? '#packages-enable-all' : '#packages-preview [data-guide-target=review]'}
            title={t(installed ? ($) => $['core-guide-activate'] : ($) => $['core-guide-check'])}
          >
            {installed ? (
              t(($) => $['package-ui-installed-message'])
            ) : (
              <>
                <p>{t(($) => $['core-guide-reviewHint'])}</p>
                <Button type="button" size="sm" className="justify-self-end" onClick={() => setReviewVisible(false)}>
                  {t(($) => $['core-guide-reviewPlan'])}
                </Button>
              </>
            )}
          </TaskGuide>
        )}
        {!installed && busy && (
          <p role="status" className="flex items-center gap-control">
            <LoaderCircle className="size-4 text-primary motion-safe:animate-spin" aria-hidden="true" />
            {phase === 'checking' ? t(($) => $['package-ui-checking']) : t(($) => $['core-import-dialog-installing'])}
          </p>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-panel bg-destructive-soft p-inset text-body text-destructive-soft-foreground [overflow-wrap:anywhere]"
          >
            {error}
          </p>
        )}
        {phase === 'review' && plan && !error && (
          <>
            {approval && (
              <div
                role="alert"
                className="grid gap-control rounded-panel border border-border bg-muted p-inset text-body"
              >
                {signed && <p>{t(($) => $['package-ui-review-signed'])}</p>}
                {unsigned && <p>{t(($) => $['package-ui-review-unsigned'])}</p>}
              </div>
            )}
            <InstallationPlan plan={plan} />
            {approval && (
              <label className="flex items-center gap-control text-body font-medium">
                <input
                  type="checkbox"
                  checked={acknowledged}
                  onChange={(event) => setAcknowledged(event.target.checked)}
                />
                {t(($) => $['package-ui-review-ack'])}
              </label>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

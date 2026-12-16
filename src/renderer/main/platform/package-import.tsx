import { useEffect, useRef, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { packageTypes, translateKnown } from '../../shared/dynamic-selectors';
import { registerPackageUIResources } from '../../shared/locales/package-ui';
import { Button } from '../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../shared/ui/dialog';
import { packageCommand } from './api';

registerPackageUIResources();

export type ImportRequest = { paths?: string[]; origin: HTMLElement | null };

type InstallPlan = {
  token: string;
  packages: Array<{
    contentHash: string;
    manifest: {
      name: string;
      version: string;
      packageType: string;
      permissions?: Array<{ id: string; purpose: string }>;
    };
    trust: { status: string };
    duplicate: boolean;
    files: number;
    bytes: number;
  }>;
  locks: Array<{ packageId: string; version: string }>;
};

export function PackageImport({
  request,
  close,
  viewPackages,
}: {
  request: ImportRequest;
  close: () => void;
  viewPackages?: () => void;
}) {
  const { t } = useTranslation();
  const [paths, setPaths] = useState(request.paths);
  const [plan, setPlan] = useState<InstallPlan | null>(null);
  const [phase, setPhase] = useState<'selecting' | 'checking' | 'review' | 'installing' | 'done'>('selecting');
  const [error, setError] = useState('');
  const started = useRef(false);
  const title = useRef<HTMLHeadingElement>(null);
  const busy = phase === 'checking' || phase === 'installing';

  async function preview(files?: string[]) {
    setError('');
    if (!files) setPhase('selecting');
    try {
      const source = files ? { paths: files } : await packageCommand('select-import-files');
      if (source.cancelled) {
        close();
        return;
      }
      setPaths(source.paths);
      setPhase('checking');
      setPlan(await packageCommand('preview', source));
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
    if (phase === 'done') title.current?.focus();
  }, [phase]);

  async function install() {
    if (!plan || busy || error) return;
    setPhase('installing');
    try {
      await packageCommand('install', { token: plan.token });
      setPhase('done');
    } catch (failure) {
      setError((failure as Error).message);
      setPhase('review');
    }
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
        <DialogHeader>
          <DialogTitle ref={title} tabIndex={-1}>
            {t(($) => $['package-ui-preview-title'])}
          </DialogTitle>
          <DialogDescription>{t(($) => $['package-ui-preview-hint'])}</DialogDescription>
        </DialogHeader>
        {phase === 'done' ? (
          <p role="status">{t(($) => $['package-ui-installed-message'])}</p>
        ) : (
          <>
            {busy && (
              <p role="status" className="flex items-center gap-2">
                <LoaderCircle className="size-4 text-primary motion-safe:animate-spin" aria-hidden="true" />
                {phase === 'checking'
                  ? t(($) => $['package-ui-checking'])
                  : t(($) => $['core-import-dialog-installing'])}
              </p>
            )}
            {error && (
              <p role="alert" className="break-words text-destructive">
                {error}
              </p>
            )}
            {plan && (
              <div className="grid min-w-0 gap-3 break-words">
                {plan.packages.map(({ contentHash, manifest, trust, duplicate, files, bytes }) => (
                  <div key={contentHash}>
                    <strong>
                      {manifest.name} · {manifest.version}
                    </strong>
                    <p>
                      {translateKnown(t, packageTypes, manifest.packageType, manifest.packageType)}
                      {' · '}
                      {trust.status === 'trusted'
                        ? t(($) => $['package-ui-verified'])
                        : t(($) => $['package-ui-local'])}
                      {' · '}
                      {duplicate ? t(($) => $['package-ui-reused']) : t(($) => $['package-ui-new'])}
                    </p>
                    <p>
                      {t(($) => $['package-ui-files'], { count: files })} · {(bytes / 1048576).toFixed(1)} MB
                    </p>
                    {manifest.permissions?.map(({ id, purpose }) => (
                      <p key={id}>{t(($) => $['package-ui-declared-permission'], { id, purpose })}</p>
                    ))}
                  </div>
                ))}
                <p>
                  {t(($) => $['package-ui-dependency-plan'], {
                    plan:
                      plan.locks.map(({ packageId, version }) => `${packageId} ${version}`).join(' · ') ||
                      t(($) => $['package-ui-none']),
                  })}
                </p>
              </div>
            )}
          </>
        )}
        {phase === 'done' ? (
          <DialogFooter>
            <Button variant={viewPackages ? 'outline' : 'default'} onClick={close}>
              {t(($) => $['core-common-close'])}
            </Button>
            {viewPackages && <Button onClick={viewPackages}>{t(($) => $['package-ui-view-installed'])}</Button>}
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
              <Button id="packages-install" disabled={busy || !plan} onClick={() => void install()}>
                {t(($) => $['package-ui-confirm-install'])}
              </Button>
            )}
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}

import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { packageChecks, packageCommands, packageStatuses, translateKnown } from '../../../shared/dynamic-selectors';
import { packageDiagnosticsResources } from '../../../shared/locales/package-diagnostics';
import { Badge } from '../../../shared/ui/badge';
import { Button } from '../../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../shared/ui/dialog';
import { ScrollArea } from '../../../shared/ui/scroll-area';
import { packageCommand } from '../api';

const defaults = (selectors: Record<string, (catalog: Record<string, string>) => string>) =>
  Object.fromEntries(
    Object.entries(selectors).map(([id, selector]) => [id, selector(packageDiagnosticsResources['zh-CN'])]),
  );
const commands = defaults(packageCommands);
const statuses = defaults(packageStatuses);
const checks = defaults(packageChecks);

type ImportDiagnostic = {
  time: string;
  command: string;
  status: string;
  durationMs: number;
  code?: string;
  check?: string;
  packages?: { id: string; version: string; duplicate: boolean }[];
  duplicate?: boolean;
};

export function usePackageDiagnostics(notify: (text: string, error?: boolean) => void) {
  const { t } = useTranslation('package-ui');
  const [diagnostics, setDiagnostics] = useState<ImportDiagnostic[] | null>(null);
  async function open() {
    try {
      const result = await packageCommand('diagnostic-log');
      setDiagnostics(result.entries);
    } catch (error) {
      notify(error instanceof Error ? error.message : t(($) => $['package-ui-log-read-error']), true);
    }
  }
  async function copy() {
    try {
      await packageCommand('copy-diagnostic-log');
      notify(t(($) => $['package-ui-log-copied']));
    } catch (error) {
      notify(error instanceof Error ? error.message : t(($) => $['package-ui-log-copy-error']), true);
    }
  }
  return { diagnostics, close: () => setDiagnostics(null), open, copy };
}

export function DiagnosticsDialog({
  diagnostics,
  close,
  open,
  copy,
  openAll,
}: ReturnType<typeof usePackageDiagnostics> & {
  openAll?: () => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <Dialog open={diagnostics !== null} onOpenChange={(isOpen) => !isOpen && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t(($) => $['package-diagnostics-title'])}</DialogTitle>
          <DialogDescription>{t(($) => $['package-diagnostics-help'])}</DialogDescription>
        </DialogHeader>
        {diagnostics?.length ? (
          <ScrollArea
            className="max-h-[min(52vh,32rem)]"
            viewport={{ 'aria-label': t(($) => $['package-diagnostics-region']) }}
          >
            <ol className="select-text divide-y">
              {diagnostics.map((entry, index) => (
                <li className="grid gap-tight py-control text-body" key={index}>
                  <div className="flex flex-wrap items-center justify-between gap-control">
                    <strong>
                      {translateKnown(t, packageCommands, entry.command, commands[entry.command] || entry.command)}
                    </strong>
                    <Badge variant={entry.status === 'failed' ? 'destructive' : 'secondary'}>
                      {translateKnown(t, packageStatuses, entry.status, statuses[entry.status] || entry.status)}
                    </Badge>
                  </div>
                  <small className="text-muted-foreground">
                    {new Date(entry.time).toLocaleString(i18n.language, { hour12: false })} / {entry.durationMs} ms
                  </small>
                  {entry.code && (
                    <div className="break-all">
                      <code>{entry.code}</code>
                      {entry.check && (
                        <> / {translateKnown(t, packageChecks, entry.check, checks[entry.check] || entry.check)}</>
                      )}
                    </div>
                  )}
                  {entry.packages?.map((pkg) => (
                    <small className="break-all" key={pkg.id + '@' + pkg.version}>
                      {pkg.id} / {pkg.version}
                      {pkg.duplicate && ' / ' + t(($) => $['package-diagnostics-duplicate'])}
                    </small>
                  ))}
                  {entry.duplicate && <small>{t(($) => $['package-diagnostics-reused'])}</small>}
                </li>
              ))}
            </ol>
          </ScrollArea>
        ) : (
          <p className="text-body leading-[1.75] text-muted-foreground">{t(($) => $['package-diagnostics-empty'])}</p>
        )}
        <DialogFooter>
          {openAll && (
            <Button
              variant="ghost"
              onClick={() => {
                close();
                openAll();
              }}
            >
              {t(($) => $['core-logs-view-all'])}
            </Button>
          )}
          <Button variant="outline" onClick={open}>
            {t(($) => $['package-diagnostics-refresh'])}
          </Button>
          <Button disabled={!diagnostics?.length} onClick={copy}>
            {t(($) => $['package-diagnostics-copy'])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

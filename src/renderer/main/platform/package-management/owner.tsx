import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../shared/ui/dialog';
import { Input } from '../../../shared/ui/input';
import { consumePreview } from './preview';

type OwnerPlan = {
  token: string;
  name: string;
  packageId: string;
  version: string;
  publisherId: string;
  keyId: string;
  keyFingerprint: string;
  contentHash: string;
  dataVersion: number;
};

export function useOwnerConfirmation() {
  const [plan, setPlan] = useState<OwnerPlan | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  return { plan, setPlan, acknowledged, setAcknowledged };
}

export function OwnerConfirmation({
  state,
  busy,
  act,
  notify,
}: {
  state: ReturnType<typeof useOwnerConfirmation>;
  busy: boolean;
  act: (action: () => Promise<void>) => Promise<void>;
  notify: (text: string, error?: boolean) => void;
}) {
  const { t } = useTranslation(['package-security', 'translation']);
  const { plan, setPlan, acknowledged, setAcknowledged } = state;
  return (
    <Dialog
      open={!!plan}
      onOpenChange={(open) => {
        if (!open && !busy) setPlan(null);
      }}
    >
      <DialogContent id="plugin-owner-preview">
        <DialogHeader>
          <DialogTitle>{t(($) => $['package-security-owner-review'])}</DialogTitle>
          <DialogDescription>{t(($) => $['package-security-owner-warning'])}</DialogDescription>
        </DialogHeader>
        <div className="min-w-0">
          <p>
            {plan?.name} / {plan?.packageId} / {plan?.version}
          </p>
          <p>{t(($) => $['package-security-publisher'], { value: plan?.publisherId })}</p>
          <p>{t(($) => $['package-security-key'], { value: plan?.keyId })}</p>
          <code className="package-fingerprint select-text [overflow-wrap:anywhere] whitespace-normal">
            {plan?.keyFingerprint}
          </code>
          <p>
            {t(($) => $['package-security-digest'])}
            <code className="package-fingerprint select-text [overflow-wrap:anywhere] whitespace-normal">
              {plan?.contentHash}
            </code>
          </p>
          <p>{t(($) => $['package-security-old-version'], { value: plan?.dataVersion })}</p>
          <label>
            <Input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} />{' '}
            {t(($) => $['package-security-owner-ack'])}
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" disabled={busy} onClick={() => setPlan(null)}>
            {t(($) => $['core-common-cancel'], { ns: 'translation' })}
          </Button>
          <Button
            disabled={busy || !acknowledged}
            onClick={() =>
              act(async () => {
                if (!plan) return;
                await consumePreview(
                  'plugin-owner-confirm',
                  { token: plan.token, ack: true },
                  () => setPlan(null),
                  t(($) => $['package-security-owner-retry']),
                );
                notify(t(($) => $['package-security-owner-done']));
              })
            }
          >
            {t(($) => $['package-security-owner-confirm'])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

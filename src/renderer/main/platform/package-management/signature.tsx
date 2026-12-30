import { BadgeCheck, CircleHelp, Shield, ShieldAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function SignatureBadge({ status }: { status: string }) {
  const { t } = useTranslation();
  const verified = status === 'trusted';
  const missing = status === 'missing-key';
  const signed = status === 'signed';
  const invalid = status === 'invalid';
  const Icon = verified ? BadgeCheck : invalid ? ShieldAlert : signed || missing ? Shield : CircleHelp;
  const label = verified
    ? t(($) => $['package-ui-verified'])
    : invalid
      ? t(($) => $['package-ui-invalid-signature'])
      : signed
        ? t(($) => $['package-ui-unknown-publisher'])
        : missing
          ? t(($) => $['package-ui-key-required'])
          : t(($) => $['package-ui-local']);
  const color = verified
    ? 'text-success'
    : invalid
      ? 'text-destructive'
      : signed || missing
        ? 'text-amber-700 dark:text-amber-400'
        : 'text-muted-foreground';
  return (
    <span className={'inline-flex items-center gap-tight align-middle ' + color}>
      <Icon className="size-4 shrink-0" aria-hidden="true" />
      {label}
    </span>
  );
}

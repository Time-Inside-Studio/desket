import { useTranslation } from 'react-i18next';
import { SignatureBadge } from './signature';
import { Badge } from '../../../shared/ui/badge';
import { Button } from '../../../shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../shared/ui/card';
import { NativeSelect } from '../../../shared/ui/native-select';
import { Input } from '../../../shared/ui/input';
import { ActionRow } from '../../../shared/ui/page-layout';
import { packageStates, packageTypes, translateKnown } from '../../../shared/dynamic-selectors';
import { isActive, type PackageManifest, type PackageRecord, type PackageRuntime } from './inventory';

type PluginAction = { id: string; title?: string; kind?: string };

export function PackageRecordCard({
  record,
  available,
  runtime,
  selected,
  busy,
  types,
  states,
  characterName,
  onSelect,
  onVersion,
  onChange,
  onReviewPermissions,
  onSetting,
  onPluginAction,
  onDetails,
  onUninstall,
}: {
  key?: string;
  record: PackageRecord;
  available: PackageRecord[];
  runtime?: PackageRuntime;
  selected: boolean;
  busy: boolean;
  types: Record<string, string>;
  states: Record<string, string>;
  characterName: (manifest: PackageManifest) => string;
  onSelect: (hash: string, selected: boolean) => void;
  onVersion: (record: PackageRecord, hash: string) => void;
  onChange: (command: 'activate' | 'deactivate' | 'verify' | 'revoke', record: PackageRecord) => void;
  onReviewPermissions: (record: PackageRecord) => void;
  onSetting: (record: PackageRecord, setting: { id: string; title: string }) => void;
  onPluginAction: (record: PackageRecord, action: PluginAction) => void;
  onDetails: (record: PackageRecord) => void;
  onUninstall: (record: PackageRecord) => void;
}) {
  const { t } = useTranslation('package-ui');
  const { t: translate } = useTranslation();
  const { manifest } = record;
  const active = isActive(record);

  return (
    <Card className="package-record" data-package-id={manifest.packageId} data-package-version={manifest.version}>
      <CardHeader>
        <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-control">
          <Input
            type="checkbox"
            aria-label={`${manifest.name} ${manifest.version}`}
            disabled={busy}
            checked={selected}
            onChange={(event) => onSelect(record.contentHash, event.target.checked)}
          />
          <CardTitle>{manifest.packageType === 'character' ? characterName(manifest) : manifest.name}</CardTitle>
          {available.length > 1 && (
            <NativeSelect
              className="h-8 text-caption"
              disabled={busy}
              value={record.contentHash}
              aria-label={translate(($) => $['core-platform-resource-version'], { name: manifest.name })}
              onChange={(event) => onVersion(record, event.target.value)}
            >
              {available.map((version) => (
                <option key={version.contentHash} value={version.contentHash}>
                  {version.manifest.version}
                  {isActive(version) ? ` · ${t(($) => $['package-ui-state-active'])}` : ''}
                </option>
              ))}
            </NativeSelect>
          )}
          <Badge variant="outline">
            {translateKnown(
              translate,
              packageTypes,
              manifest.packageType,
              types[manifest.packageType] || manifest.packageType,
            )}
          </Badge>
          <Badge variant={active ? 'success' : 'secondary'}>
            {translateKnown(
              translate,
              packageStates,
              record.activation,
              states[record.activation] || record.activation,
            )}
          </Badge>
        </div>
        <CardDescription>
          {manifest.packageId} · {available.length === 1 && `${manifest.version} · `}
          {manifest.publisherId}
        </CardDescription>
      </CardHeader>
      <CardContent className="package-record-body">
        <p className="package-record-meta text-caption text-muted-foreground [overflow-wrap:anywhere]">
          {translateKnown(
            translate,
            packageStates,
            record.availability,
            states[record.availability] || record.availability,
          )}{' '}
          · <SignatureBadge status={['publisher-revoked', 'verification-failed'].includes(record.availability) ? 'invalid' : record.trust.status} />
          {record.inUse.length
            ? ' · ' +
              t(($) => $['package-ui-in-use'], { names: record.inUse.map(({ instanceId }) => instanceId).join('、') })
            : ''}
        </p>
        <ActionRow>
          <Button disabled={busy || active || record.inUse.length > 0} onClick={() => onChange('activate', record)}>
            {manifest.packageType === 'character'
              ? t(($) => $['package-ui-default'])
              : t(($) => $['package-ui-enable'])}
          </Button>
          <Button
            variant="outline"
            disabled={busy || !active || record.inUse.length > 0}
            onClick={() => onChange('deactivate', record)}
          >
            {t(($) => $['package-ui-disable'])}
          </Button>
          <Button
            variant="outline"
            disabled={busy || active || record.inUse.length > 0}
            onClick={() => onUninstall(record)}
          >
            {t(($) => $['package-ui-uninstall'])}
          </Button>
          {manifest.packageType === 'function-plugin' && (
            <>
              <Button variant="outline" disabled={busy} onClick={() => onReviewPermissions(record)}>
                {t(($) => $['package-ui-review-permissions'])}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => onChange('revoke', record)}>
                {t(($) => $['package-ui-revoke-permissions'])}
              </Button>
              {(runtime?.settings || []).map((setting) => (
                <Button
                  key={setting.id}
                  variant="outline"
                  disabled={busy || record.activation !== 'running'}
                  onClick={() => onSetting(record, setting)}
                >
                  {t(($) => $['package-ui-plugin-setting'], { title: setting.title })}
                </Button>
              ))}
              {[...(runtime?.commands || []), ...(runtime?.menus || [])].map((action) => (
                <Button
                  key={action.id}
                  disabled={busy || record.activation !== 'running'}
                  onClick={() => onPluginAction(record, action)}
                >
                  {action.kind === 'menu'
                    ? t(($) => $['package-ui-plugin-menu'], { title: action.title || action.id })
                    : action.title || action.id}
                </Button>
              ))}
            </>
          )}
          <Button variant="outline" disabled={busy} onClick={() => onChange('verify', record)}>
            {t(($) => $['package-ui-verify'])}
          </Button>
        </ActionRow>
        {record.diagnostic && (
          <p role="alert">{t(($) => $['package-ui-diagnostic'], { code: record.diagnostic.code })}</p>
        )}
        <Button variant="ghost" size="sm" disabled={busy} onClick={() => onDetails(record)}>
          {t(($) => $['package-ui-dependencies'])}
        </Button>
      </CardContent>
    </Card>
  );
}

import { useTranslation } from 'react-i18next';
import { ChevronDown, Power } from 'lucide-react';
import { DropdownMenu } from 'radix-ui';
import { SignatureBadge } from './signature';
import { Badge } from '../../../shared/ui/badge';
import { Button } from '../../../shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../../../shared/ui/card';
import { NativeSelect } from '../../../shared/ui/native-select';
import { Input } from '../../../shared/ui/input';
import { ActionRow } from '../../../shared/ui/page-layout';
import { IconTooltipButton } from '../../../shared/ui/tooltip';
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
  const name = manifest.packageType === 'character' ? characterName(manifest) : manifest.name;
  const action = active
    ? t(($) => $['package-ui-disable-package'], { name })
    : t(manifest.packageType === 'character' ? ($) => $['package-ui-default'] : ($) => $['package-ui-enable'], {
        name,
      });
  const actionHint = record.inUse.length ? t(($) => $['package-ui-in-use-action'], { action }) : action;
  const menuItem =
    'flex min-h-9 cursor-default items-center rounded-control px-row py-compact text-body outline-none select-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50';

  return (
    <Card className="package-record" data-package-id={manifest.packageId} data-package-version={manifest.version}>
      <CardHeader>
        <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-control">
          <Input
            type="checkbox"
            aria-label={`${name} ${manifest.version}`}
            disabled={busy}
            checked={selected}
            onChange={(event) => onSelect(record.contentHash, event.target.checked)}
          />
          <CardTitle>{name}</CardTitle>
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
          <dl className="package-record-identifiers">
            <div>
              <dt>{t(($) => $['package-ui-id-label'])}</dt>
              <dd>{manifest.packageId}</dd>
            </div>
            <div>
              <dt>{t(($) => $['package-ui-version-label'])}</dt>
              <dd>
                {available.length > 1 ? (
                  <NativeSelect
                    className="h-8 max-w-full text-caption"
                    disabled={busy}
                    value={record.contentHash}
                    aria-label={translate(($) => $['core-platform-resource-version'], { name })}
                    onChange={(event) => onVersion(record, event.target.value)}
                  >
                    {available.map((version) => (
                      <option key={version.contentHash} value={version.contentHash}>
                        {version.manifest.version}
                        {isActive(version) ? ` / ${t(($) => $['package-ui-state-active'])}` : ''}
                      </option>
                    ))}
                  </NativeSelect>
                ) : (
                  manifest.version
                )}
              </dd>
            </div>
            <div>
              <dt>{t(($) => $['package-ui-publisher-label'])}</dt>
              <dd>{manifest.publisherId}</dd>
            </div>
          </dl>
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
          /{' '}
          <SignatureBadge
            status={
              ['publisher-revoked', 'verification-failed'].includes(record.availability)
                ? 'invalid'
                : record.trust.status
            }
          />
          {record.inUse.length
            ? ' / ' +
              t(($) => $['package-ui-in-use'], { names: record.inUse.map(({ instanceId }) => instanceId).join('、') })
            : ''}
        </p>
        <ActionRow>
          <IconTooltipButton
            type="button"
            variant={active ? 'secondary' : 'outline'}
            size="icon-sm"
            className="focus-visible:ring-2 focus-visible:ring-ring aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
            tooltip={actionHint}
            disabled={busy}
            aria-disabled={record.inUse.length > 0}
            onClick={() => {
              if (!record.inUse.length) onChange(active ? 'deactivate' : 'activate', record);
            }}
          >
            <Power aria-hidden="true" />
          </IconTooltipButton>
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                className="focus-visible:ring-2 focus-visible:ring-ring"
                aria-label={t(($) => $['package-ui-more-for'], { name })}
              >
                {t(($) => $['package-ui-more'])}
                <ChevronDown aria-hidden="true" />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
              <DropdownMenu.Content
                align="start"
                sideOffset={5}
                collisionPadding={10}
                className="z-50 min-w-40 rounded-panel border border-border bg-popover p-tight text-popover-foreground shadow-floating"
              >
                <DropdownMenu.Item className={menuItem} onSelect={() => onChange('verify', record)}>
                  {t(($) => $['package-ui-verify'])}
                </DropdownMenu.Item>
                <DropdownMenu.Item className={menuItem} onSelect={() => onDetails(record)}>
                  {t(($) => $['package-ui-dependencies'])}
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-tight h-px bg-border" />
                <DropdownMenu.Item
                  className={menuItem}
                  disabled={active || record.inUse.length > 0}
                  onSelect={() => onUninstall(record)}
                >
                  {t(($) => $['package-ui-uninstall'])}
                </DropdownMenu.Item>
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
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
        </ActionRow>
        {record.diagnostic && (
          <p role="alert">{t(($) => $['package-ui-diagnostic'], { code: record.diagnostic.code })}</p>
        )}
      </CardContent>
    </Card>
  );
}

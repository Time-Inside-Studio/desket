import { File, Loader2, Play, Settings } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { localizedRoleDescription } from '../../shared/i18n';
import { Badge } from '../../shared/ui/badge';
import { IconTooltipButton } from '../../shared/ui/tooltip';
import { CardContent, CardDescription, CardHeader, CardTitle } from '../../shared/ui/card';
import { NativeSelect } from '../../shared/ui/native-select';
import { Portrait, type PortraitItem } from './portrait';
import { ActionButton, ThemeCard } from './theme';

export type CharacterVersion = PortraitItem & {
  packageVersion: string;
  builtin?: boolean;
  features?: { archive?: boolean };
  presentation?: { localized?: Record<string, { description?: string }>; description?: string };
};

type Props = {
  key?: string;
  rows: CharacterVersion[];
  item: CharacterVersion;
  version: string;
  available: boolean;
  active: boolean;
  busy: boolean;
  canLaunch: boolean;
  pending: boolean;
  history?: { startedAt: number };
  onVersionChange: (version: string) => void;
  onSettings: () => void;
  onArchive: () => void;
  onLaunch: () => void;
};

export function CharacterCard({
  rows,
  item,
  version,
  available,
  active,
  busy,
  canLaunch,
  pending,
  history,
  onVersionChange,
  onSettings,
  onArchive,
  onLaunch,
}: Props) {
  const { t, i18n } = useTranslation();
  const launchLabel = active ? t(($) => $['core-platform-show-role']) : t(($) => $['core-card-launch']);
  const settingsLabel = t(($) => $['core-nav-role']);
  const archiveLabel = t(($) => $['core-nav-archive']);
  const description = localizedRoleDescription(item, i18n.language);
  return (
    <ThemeCard
      className="character-card min-w-0 gap-field rounded-panel py-field shadow-none transition-[box-shadow,border-color] hover:border-primary/30 hover:shadow-raised"
      data-character-id={item.characterId}
    >
      <CardHeader className="grid-cols-1 gap-field px-field">
        <div className="character-heading flex items-center gap-field">
          <div className="flex min-w-0 flex-1 items-center gap-field">
            <Portrait key={version} item={item} />
            <div className="min-w-0 flex-1 [overflow-wrap:anywhere]">
              <CardTitle className="mb-tight truncate text-heading" title={item.name}>
                {item.name}
              </CardTitle>
              <CardDescription className="character-id text-detail [overflow-wrap:anywhere]">
                {item.characterId}
              </CardDescription>
              {description && <CardDescription className="line-clamp-1">{description}</CardDescription>}
            </div>
          </div>
          <NativeSelect
            className="character-version ms-auto h-small-control max-w-[60%] min-h-small-control shrink-0 text-caption tabular-nums"
            aria-label={t(($) => $['core-platform-resource-version'], { name: item.name })}
            value={version}
            disabled={busy || active || !!history}
            onChange={(event) => onVersionChange(event.target.value)}
          >
            {!available && (
              <option value={version}>
                {version} / {t(($) => $['core-platform-unavailable'])}
              </option>
            )}
            {rows.map((row) => (
              <option key={row.version} value={row.version}>
                {row.packageVersion}
                {row.builtin ? ` / ${t(($) => $['core-platform-bundled'])}` : ''}
              </option>
            ))}
          </NativeSelect>
        </div>
      </CardHeader>
      <CardContent className="mt-auto grid gap-control px-field">
        {(active || history) && (
          <div className="flex min-w-0 flex-wrap items-center gap-x-control gap-y-tight text-caption">
            {active && (
              <Badge variant="success" className="running-indicator">
                {t(($) => $['core-status-running'])}
              </Badge>
            )}
            {history && (
              <small className="history-time block truncate text-muted-foreground text-detail tabular-nums">
                {t(($) => $['core-platform-last-launched'])} /{' '}
                {new Date(history.startedAt).toLocaleString(i18n.language, {
                  month: 'numeric',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </small>
            )}
          </div>
        )}
        <div className="flex min-w-0 items-center gap-tight">
          <IconTooltipButton
            size="icon-sm"
            variant="ghost"
            tooltip={settingsLabel}
            ariaLabel={settingsLabel}
            data-return-focus={`${item.characterId}:settings`}
            disabled={busy}
            onClick={onSettings}
          >
            <Settings />
          </IconTooltipButton>
          {available && item.features?.archive && (
            <IconTooltipButton
              size="icon-sm"
              variant="ghost"
              tooltip={archiveLabel}
              ariaLabel={archiveLabel}
              disabled={busy}
              data-open-archive={item.characterId}
              data-return-focus={`${item.characterId}:archive`}
              onClick={onArchive}
            >
              <File />
            </IconTooltipButton>
          )}
          <ActionButton
            className="character-launch ms-auto min-w-field-control gap-0 overflow-hidden px-row has-[>svg]:px-row"
            variant={active ? 'secondary' : 'default'}
            aria-label={launchLabel}
            disabled={busy || !available || (!active && !canLaunch)}
            onClick={onLaunch}
          >
            {pending ? <Loader2 className="animate-spin" /> : <Play fill="currentColor" />}
            <span>{launchLabel}</span>
          </ActionButton>
        </div>
      </CardContent>
    </ThemeCard>
  );
}

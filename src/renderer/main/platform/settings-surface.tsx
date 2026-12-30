import React, { memo } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../shared/ui/button';
import { settingsPages } from './breadcrumbs';
import { SettingsBody, SettingsTabs, settingsView } from './settings-form';

window.renderPlatformSettings = settingsView.publish;
export const GlobalSettingsSurface = memo(function GlobalSettingsSurface({ labels, onNavigate, page, onSelectTab, generalControls, children }: {
  labels: Record<string, string>;
  onNavigate: (next: string) => void;
  page: string;
  onSelectTab: (id: string) => void;
  generalControls?: React.ReactNode;
  children: React.ReactNode;
}) {
  const secondary = settingsPages.includes(page);
  const activeTab =
    page === 'usage'
      ? 'links'
      : page === 'tutorials'
        ? 'about'
        : secondary
          ? page
          : undefined;
  return (
    <div className="legacy-settings grid min-w-0 items-start gap-panel min-[881px]:grid-cols-[148px_minmax(0,1fr)]">
      <SettingsTabs mode="platform" alternateSelected={activeTab} onSelectTab={onSelectTab}>
        {settingsPages
          .filter((next) => next !== 'usage' && next !== 'tutorials')
          .map((next) => (
            <Button
              key={next}
              variant="ghost"
              size="sm"
              className="min-w-0 whitespace-normal min-[881px]:h-auto min-[881px]:min-h-8 min-[881px]:justify-start min-[881px]:py-compact min-[881px]:text-start"
              aria-current={activeTab === next ? 'page' : undefined}
              onClick={() => onNavigate(next)}
            >
              {labels[next]}
            </Button>
          ))}
      </SettingsTabs>
      {secondary ? children : <SettingsBody mode="platform" generalControls={generalControls} />}
    </div>
  );
});
export const RoleSettingsSurface = memo(function RoleSettingsSurface({
  renderAssets,
  onArchive,
  identityControls,
}: {
  onArchive?: () => void;
  renderAssets?: React.ComponentProps<typeof SettingsBody>['renderAssets'];
  identityControls?: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <div className="legacy-settings role-workspace">
      <header className="platform-surface role-heading gap-x-panel gap-y-control m-0 p-inset min-w-0 rounded-panel border border-border bg-card text-card-foreground items-center justify-between">
        <div>
          <h2 id="role-name" />
          <p id="role-identity" />
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-control">
          {onArchive && <Button variant="outline" type="button" onClick={onArchive} data-return-focus="role-archive">
            {t(($) => $['core-nav-archive'])}
          </Button>}
          <Button id="role-open-panel" variant="outline" type="button" hidden>
            {t(($) => $['core-platform-open-role-panel'])}
          </Button>
          <Button id="role-launch" type="button">
            {t(($) => $['core-common-launch'])}
          </Button>
        </div>
      </header>
      <p className="settings-intro mb-panel text-caption leading-[1.9] text-muted-foreground" id="role-setting-note" />
      <div className="grid min-w-0 items-start gap-panel min-[881px]:grid-cols-[148px_minmax(0,1fr)]">
        <SettingsTabs mode="role" />
        <div className="role-settings-content min-w-0">
          <SettingsBody mode="role" renderAssets={renderAssets} identityControls={identityControls} />
        </div>
      </div>
    </div>
  );
});

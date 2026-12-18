import React, { memo } from 'react';
import { Button } from '../../shared/ui/button';
import { settingsPages } from './breadcrumbs';
import { RoleGrouping, SettingsBody, SettingsTabs, settingsView } from './settings-form';

window.renderPlatformSettings = settingsView.publish;
export const GlobalSettingsSurface = memo(function GlobalSettingsSurface({ labels, onNavigate, page, onSelectTab, children }: {
  labels: Record<string, string>;
  onNavigate: (next: string) => void;
  page: string;
  onSelectTab: (id: string) => void;
  children: React.ReactNode;
}) {
  const secondary = settingsPages.includes(page);
  return (
    <div className="legacy-settings grid min-w-0 items-start gap-(--panel-gap) min-[881px]:grid-cols-[148px_minmax(0,1fr)]">
      <SettingsTabs mode="platform" alternateSelected={secondary ? page : undefined} onSelectTab={onSelectTab}>
        {settingsPages.map((next) => <Button key={next} variant="ghost" size="sm" className="min-w-0 whitespace-normal min-[881px]:h-auto min-[881px]:min-h-8 min-[881px]:justify-start min-[881px]:py-1.5 min-[881px]:text-start" aria-current={page === next ? 'page' : undefined} onClick={() => onNavigate(next)}>
          {labels[next]}
        </Button>)}
      </SettingsTabs>
      {secondary ? children : <SettingsBody mode="platform" />}
    </div>
  );
});
export const RoleSettingsSurface = memo(function RoleSettingsSurface({
  renderAssets,
  identityControls,
}: {
  renderAssets?: React.ComponentProps<typeof SettingsBody>['renderAssets'];
  identityControls?: React.ReactNode;
}) {
  return (
    <div className="legacy-settings role-workspace">
      <header className="platform-surface role-heading [column-gap:var(--panel-gap)] [row-gap:var(--control-gap)] [margin:0] p-(--panel-padding) min-w-0 rounded-(--radius) border border-border bg-card text-card-foreground flex items-center justify-between gap-[20px]">
        <div>
          <h2 id="role-name" />
          <p id="role-identity" />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button id="role-open-panel" variant="outline" type="button" hidden>
            打开角色面板
          </Button>
          <Button id="role-launch" type="button">
            启动角色
          </Button>
        </div>
        <RoleGrouping />
      </header>
      <p className="settings-intro mb-[18px] text-[12px] leading-[1.9] text-muted-foreground" id="role-setting-note" />
      <div className="grid min-w-0 items-start gap-(--panel-gap) min-[881px]:grid-cols-[148px_minmax(0,1fr)]">
        <SettingsTabs mode="role" />
        <div className="role-settings-content min-w-0">
          <SettingsBody mode="role" renderAssets={renderAssets} identityControls={identityControls} />
        </div>
      </div>
    </div>
  );
});

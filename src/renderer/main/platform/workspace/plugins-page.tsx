import React from 'react';
import { useTranslation } from 'react-i18next';
import { Badge } from '../../../shared/ui/badge';
import { Button } from '../../../shared/ui/button';
import { PageSkeleton, Skeleton } from '../../../shared/ui/skeleton';
import { settings } from '../api';
import { notify } from '../notifications';
import { RecordViewToggle, type RecordView } from '../record-view';
import { EmptyState, PageToolbar } from '../../../shared/ui/page-layout';

interface Plugin {
  id: string;
  name: string;
  description: string;
  version: string;
  apiVersion: string;
  enabled: boolean;
  status: string;
  error?: string;
  dependencies?: { name: string }[];
  inUse?: number;
}

export interface PluginData {
  items: Plugin[];
  revision: number;
}

interface PluginsPageProps {
  active: boolean;
  plugins: PluginData | null;
  setPlugins: (plugins: PluginData) => void;
  error: string;
  recordView: RecordView;
  setRecordView: (view: RecordView) => void;
  busy: boolean;
  act: (action: () => Promise<unknown>) => Promise<unknown>;
  label: string;
}

export function PluginsPage({
  active,
  plugins,
  setPlugins,
  error,
  recordView,
  setRecordView,
  busy,
  act,
  label,
}: PluginsPageProps) {
  const { t } = useTranslation();
  const installedCount = plugins?.items.length ?? 0;
  const [filter, setFilter] = React.useState('all');
  const visible = plugins?.items.filter(
    (plugin) =>
      filter === 'all' ||
      (filter === 'attention'
        ? plugin.error || plugin.status?.includes('failed')
        : filter === 'enabled'
          ? plugin.enabled
          : !plugin.enabled),
  );
  const enabledCount = plugins?.items.filter((plugin) => plugin.enabled).length ?? 0;
  return (
    <section
      className="page platform-enter @container mx-auto min-w-0 max-w-[1180px]"
      id="page-plugins"
      hidden={!active}
    >
      <PageToolbar
        summary={
          plugins
            ? t(($) => $['core-plugin-ui-count'], { enabled: enabledCount, total: installedCount })
            : error || <Skeleton label={t(($) => $['core-plugin-ui-loading'])} />
        }
      >
        <div className="flex flex-wrap gap-tight">
          {Object.entries({
            all: t(($) => $['core-plugin-filter-all']),
            enabled: t(($) => $['core-common-enabled']),
            disabled: t(($) => $['core-common-disabled']),
            attention: t(($) => $['core-plugin-attention']),
          }).map(([id, title]) => (
            <Button
              key={id}
              size="sm"
              variant={filter === id ? 'secondary' : 'ghost'}
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
            >
              {title}
            </Button>
          ))}
        </div>
        <RecordViewToggle value={recordView} onChange={setRecordView} controls="plugin-items" />
      </PageToolbar>
      <div id="plugin-items" className="record-collection plugin-list" data-view={recordView}>
        {active && !plugins && !error && (
          <PageSkeleton layout={recordView === 'list' ? 'records' : 'cards'} label={label} />
        )}
        {visible?.map((plugin) => (
          <article
            key={plugin.id}
            className="platform-record plugin-row grid grid-cols-[minmax(0,1fr)_minmax(0,min(40%,340px))] items-center gap-x-panel gap-y-control p-inset"
            data-plugin-id={plugin.id}
          >
            <div className="platform-record-copy min-w-0">
              <div className="platform-record-title flex min-w-0 flex-wrap items-center gap-control">
                <h2>{plugin.name}</h2>
                <Badge variant={plugin.error ? 'destructive' : plugin.enabled ? 'success' : 'outline'}>
                  {plugin.status === 'stop-failed'
                    ? t(($) => $['core-plugin-ui-stop-failed'])
                    : plugin.status === 'failed'
                      ? t(($) => $['core-plugin-ui-start-failed'])
                      : plugin.enabled
                        ? t(($) => $['core-common-enabled'])
                        : t(($) => $['core-common-disabled'])}
                </Badge>
              </div>
              <p>{plugin.description}</p>
              <details>
                <summary className="cursor-pointer text-caption text-muted-foreground">
                  {t(($) => $['core-plugin-details'])}
                </summary>
                <p className="plugin-version">
                  {t(($) => $['core-plugin-ui-version'], { version: plugin.version, api: plugin.apiVersion })}
                </p>
                {plugin.dependencies && plugin.dependencies.length > 0 && (
                  <p className="small muted text-caption">
                    {t(($) => $['core-plugin-ui-dependencies'], {
                      names: plugin.dependencies.map((dependency) => dependency.name).join('、'),
                    })}
                  </p>
                )}
              </details>
              {(plugin.inUse ?? 0) > 0 && (
                <p className="small muted text-caption">{t(($) => $['core-plugin-ui-in-use'])}</p>
              )}
              {plugin.error && (
                <p className="error" role="status">
                  {plugin.error}
                </p>
              )}
            </div>
            <div className="platform-record-actions flex min-w-0 flex-wrap justify-end gap-control">
              <Button
                size="sm"
                variant={plugin.enabled ? 'outline' : 'default'}
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    if (plugin.enabled || plugin.status === 'stop-failed') {
                      const { approved } = await settings('confirm', {
                        message: t(plugin.inUse ? ($) => $['core-plugin-stop-all'] : ($) => $['core-plugin-impact'], {
                          name: plugin.name,
                          description: plugin.description,
                        }),
                      });
                      if (!approved) return;
                    }
                    const result = await settings('plugin-toggle', {
                      id: plugin.id,
                      enabled: plugin.status === 'stop-failed' ? false : !plugin.enabled,
                      revision: plugins.revision,
                    });
                    setPlugins(await settings('plugins'));
                    notify(
                      result.restarting
                        ? t(($) => $['core-plugin-ui-restarted'])
                        : t(plugin.enabled ? ($) => $['core-plugin-ui-disabled'] : ($) => $['core-plugin-ui-enabled'], {
                            name: plugin.name,
                          }),
                    );
                  })
                }
              >
                {plugin.status === 'stop-failed'
                  ? t(($) => $['core-plugin-ui-retry-disable'])
                  : plugin.enabled
                    ? t(($) => $['core-plugin-ui-disable'])
                    : t(($) => $['core-plugin-ui-enable'])}
              </Button>
              {plugin.enabled && plugin.status === 'failed' && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      await settings('plugin-toggle', { id: plugin.id, enabled: true, revision: plugins.revision });
                      setPlugins(await settings('plugins'));
                    })
                  }
                >
                  {t(($) => $['core-plugin-ui-retry-enable'])}
                </Button>
              )}
            </div>
          </article>
        ))}
        {plugins && !!plugins.items.length && !visible?.length && (
          <EmptyState>{t(($) => $['core-plugin-no-match'])}</EmptyState>
        )}
        {plugins && !plugins.items.length && (
          <EmptyState className="plugin-empty">{t(($) => $['core-plugin-ui-empty'])}</EmptyState>
        )}
      </div>
    </section>
  );
}

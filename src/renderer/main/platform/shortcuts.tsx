import { useTranslation } from 'react-i18next';
import { navigationShortcut, roleShortcuts, type ShortcutStatuses } from '../../../shared/contracts/desktop-shortcuts';
import { Badge } from '../../shared/ui/badge';

export function Shortcuts({ status = {} }: { status?: ShortcutStatuses }) {
  const { t } = useTranslation();
  const labels = {
    ready: t(($) => $['core-shortcuts-ready']),
    idle: t(($) => $['core-shortcuts-idle']),
    pending: t(($) => $['core-shortcuts-pending']),
    unavailable: t(($) => $['core-shortcuts-unavailable']),
  };
  const alternatives = {
    [roleShortcuts.visibility]: t(($) => $['core-shortcuts-alt-visibility']),
    [roleShortcuts.quickChat]: t(($) => $['core-shortcuts-alt-chat']),
    [roleShortcuts.focus]: t(($) => $['core-shortcuts-alt-focus']),
    [roleShortcuts.appearance]: t(($) => $['core-shortcuts-alt-appearance']),
  };
  const groups = [
    {
      title: t(($) => $['core-shortcuts-all']),
      actions: [[roleShortcuts.visibility, t(($) => $['core-shortcuts-visibility'])]],
      description: t(($) => $['core-shortcuts-help']),
    },
    {
      title: t(($) => $['core-shortcuts-current']),
      description: t(($) => $['core-shortcuts-target']),
      actions: [
        [roleShortcuts.quickChat, t(($) => $['core-shortcuts-chat'])],
        [roleShortcuts.focus, t(($) => $['core-shortcuts-focus'])],
        [roleShortcuts.appearance, t(($) => $['core-shortcuts-appearance'])],
      ],
    },
    {
      title: t(($) => $['core-shortcuts-main']),
      actions: [[navigationShortcut, t(($) => $['core-shortcuts-nav'])]],
    },
  ] as const;
  return (
    <div className="grid min-w-0 gap-panel">
      {groups.map((group) => {
        const { title, actions } = group;
        return (
          <section key={title} className="rounded-panel border border-border bg-card px-inset py-field">
            <h2 className="text-heading font-semibold">{title}</h2>
            <dl className="m-0 divide-y divide-border">
              {actions.map(([shortcut, action]) => {
                const state = shortcut === navigationShortcut ? undefined : (status[shortcut] ?? 'idle');
                return (
                  <div key={shortcut} className="flex flex-wrap items-center justify-between gap-control py-row">
                    <dt className="flex flex-wrap items-center gap-control text-body">
                      {action}
                      {state && (
                        <Badge
                          variant={state === 'unavailable' ? 'warning' : state === 'ready' ? 'success' : 'secondary'}
                        >
                          {labels[state]}
                        </Badge>
                      )}
                    </dt>
                    <dd className="m-0 inline-flex flex-wrap items-center gap-tight" aria-label={shortcut}>
                      {shortcut.split('+').map((key) => (
                        <kbd
                          key={key}
                          className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-caption shadow-sm"
                        >
                          {key === 'Control' ? 'Ctrl' : key}
                        </kbd>
                      ))}
                    </dd>
                    {state === 'unavailable' && shortcut !== navigationShortcut && (
                      <dd role="status" className="m-0 w-full text-caption leading-relaxed text-muted-foreground">
                        {alternatives[shortcut]}
                      </dd>
                    )}
                  </div>
                );
              })}
            </dl>
            {'description' in group && (
              <p className="m-0 text-caption leading-relaxed text-muted-foreground">{group.description}</p>
            )}
          </section>
        );
      })}
    </div>
  );
}

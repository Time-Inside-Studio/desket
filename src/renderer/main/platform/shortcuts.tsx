import { useTranslation } from 'react-i18next';
import { navigationShortcut, roleShortcuts } from '../../../shared/contracts/desktop-shortcuts';

export function Shortcuts() {
  const { t } = useTranslation();
  const groups = [
    {
      title: t(($) => $['core-shortcuts-all']),
      actions: [[roleShortcuts.visibility, t(($) => $['core-shortcuts-visibility'])]],
      description: t(($) => $['core-shortcuts-help']),
    },
    {
      title: t(($) => $['core-shortcuts-current']),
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
  ];
  return (
    <div className="grid min-w-0 gap-panel">
      {groups.map(({ title, actions, description }) => (
        <section key={title} className="rounded-panel border border-border bg-card px-inset py-field">
          <h2 className="text-heading font-semibold">{title}</h2>
          <dl className="m-0 divide-y divide-border">
            {actions.map(([shortcut, action]) => (
              <div key={shortcut} className="flex flex-wrap items-center justify-between gap-control py-row">
                <dt className="text-body">{action}</dt>
                <dd className="m-0 inline-flex items-center gap-tight" aria-label={shortcut}>
                  {shortcut.split('+').map((key) => (
                    <kbd key={key} className="min-w-6 rounded-md border border-border bg-muted px-1.5 py-0.5 text-center font-sans text-caption shadow-sm">
                      {key === 'Control' ? 'Ctrl' : key}
                    </kbd>
                  ))}
                </dd>
              </div>
            ))}
          </dl>
          {description && <p className="m-0 text-caption leading-relaxed text-muted-foreground">{description}</p>}
        </section>
      ))}
    </div>
  );
}

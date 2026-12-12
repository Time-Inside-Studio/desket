import { mountWindow } from '../shared/mount-window';
import { useTranslation } from 'react-i18next';
import { applyWindowTheme } from './platform/window-theme';

type MenuItem = {
  id: number;
  label?: string;
  type?: string;
  checked?: boolean;
  enabled: boolean;
  children?: MenuItem[];
};

type PetMenuApi = {
  menuItems(): Promise<MenuItem[]>;
  menuChoice(id: number | null): void;
};

const api = (window as Window & { desket?: PetMenuApi }).desket;
const itemStyle = 'flex min-h-7 w-full items-center gap-2 rounded-md px-2 py-1 text-left leading-snug hover:bg-accent focus-visible:bg-accent focus-visible:outline-none disabled:opacity-50';

function MenuItems({ items }: { items: MenuItem[] }) {
  return (
    <ul className="grid list-none gap-0.5">
      {items.map((item) => (
        <li key={item.id}>
          {item.type === 'separator' ? (
            <hr className="my-1 border-border" />
          ) : item.children ? (
            <details>
              <summary className={itemStyle + ' cursor-pointer'}>
                <span className="flex-1">{item.label}</span>
                <span aria-hidden="true">›</span>
              </summary>
              <div className="ml-3 border-l border-border pl-1"><MenuItems items={item.children} /></div>
            </details>
          ) : (
            <button
              type="button"
              className={itemStyle}
              disabled={!item.enabled}
              aria-pressed={item.type === 'radio' || item.type === 'checkbox' ? !!item.checked : undefined}
              onClick={() => api?.menuChoice(item.id)}
            >
              <span className="w-3 shrink-0 text-primary" aria-hidden="true">{item.checked ? '✓' : ''}</span>
              {item.label}
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

function PetMenu({ items }: { items: MenuItem[] }) {
  const { t } = useTranslation();
  return (
    <nav
      id="pet-menu"
      aria-label={t(($) => $['core-toolbar-title'])}
      className="h-dvh overflow-y-auto rounded-md border border-border bg-card p-1.5 text-[13px] text-foreground [font-family:var(--role-theme-font,Geist),sans-serif]"
    >
      <MenuItems items={items} />
    </nav>
  );
}

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') api?.menuChoice(null);
});
void api?.menuItems().then((items) => {
  mountWindow(<PetMenu items={items} />);
  document.querySelector<HTMLElement>('nav button:not(:disabled), nav summary')?.focus();
}).catch(() => api.menuChoice(null));
applyWindowTheme();

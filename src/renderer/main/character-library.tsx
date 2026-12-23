import { ActionRow } from '../shared/ui/page-layout';
import { useEffect, useRef, useState } from 'react';
import { Skeleton } from '../shared/ui/skeleton';
import { useTranslation } from 'react-i18next';
import { packageLibraryMessages, translateKnown } from '../shared/dynamic-selectors';
import { localizedRoleName } from '../shared/i18n';
import { Button } from '../shared/ui/button';
import { NativeSwitch } from '../shared/ui/switch';
import { Label } from '../shared/ui/label';
import { WindowSelect } from '../shared/ui/window-select';

type Selection = { characterId: string; version: string };
type PackageInfo = Selection & { name: string; packageVersion: string; packageType: string; presentation?: unknown };
type LibraryView = {
  items: (PackageInfo & { builtin?: boolean })[];
  extensions: {
    packageId: string;
    packageVersion: string;
    name: string;
    targetCharacterId: string;
    current: boolean;
    enabled: boolean;
  }[];
  activeId?: string;
  activeVersion?: string;
  loadedId?: string;
  loadedVersion?: string;
  error?: string;
  errors?: { error: string }[];
};
type ActionReply = { cancelled?: boolean };
type LibraryApi = {
  platformManaged: boolean;
  characterLibrary(command: string, input?: unknown): Promise<unknown>;
  confirm(message: string): Promise<boolean>;
};

export function CharacterLibrary({ compact = false }: { compact?: boolean }) {
  const { t, i18n } = useTranslation();
  const api = (window as unknown as { desket: LibraryApi }).desket;
  const [view, setView] = useState<LibraryView>();
  const [selection, setSelection] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const selectedElement = useRef<HTMLSelectElement>(null);
  const [status, setStatus] = useState<{ text: string; error: boolean; key?: string }>({ text: '', error: false });

  async function call<T>(command: string, input?: unknown): Promise<T> {
    const result = await api.characterLibrary(command, input);
    if (result && typeof result === 'object' && 'error' in result && result.error) {
      throw Error(String(result.error));
    }
    return result as T;
  }

  async function refresh() {
    const next = (await api.characterLibrary('view')) as LibraryView;
    if (!next?.items) throw Error(next?.error || t(($) => $['core-package-library-read-error']));
    setView(next);
    setSelection(JSON.stringify({ characterId: next.activeId, version: next.activeVersion }));
    const messages = [next.error, ...(next.errors ?? []).map((error) => error.error)].filter(Boolean);
    if (messages.length) showStatus(messages.join('；'), true);
  }

  function showStatus(text: string, error = false) {
    setStatus({ text, error });
  }
  function showStatusKey(key: string) {
    setStatus({ text: '', error: false, key });
  }

  useEffect(() => {
    if (api.platformManaged) return;
    void refresh().catch((error) => showStatus(error.message, true));
  }, [api]);

  async function run(action: () => Promise<void>) {
    if (lock.current || api.platformManaged) return;
    lock.current = true;
    setBusy(true);
    try {
      await action();
    } catch (error) {
      showStatus(error instanceof Error ? error.message : t(($) => $['core-package-library-failure']), true);
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const selectedRole = view?.items.find(
    (item) => item.characterId === view.loadedId && item.packageVersion === view.loadedVersion,
  );

  const switchButton = (
    <Button
      id="character-package-switch"
      type="button"
      variant="outline"
      disabled={busy}
      onClick={() =>
        void run(async () => {
          const value = selectedElement.current?.value;
          if (!value) return;
          showStatusKey('switching');
          const result = await call<ActionReply>('select', JSON.parse(value));
          if (result.cancelled) showStatusKey('switchCancelled');
        })
      }
    >
      {t(($) => $['core-package-library-switch'])}
    </Button>
  );

  return (
    <>
      <p id="character-package-current" className={compact ? 'help' : undefined}>
        {view ? (
          view.loadedId ? (
            t(($) => $['core-package-library-current'], {
              name: localizedRoleName(selectedRole, i18n.language) || view.loadedId,
              version: view.loadedVersion,
            })
          ) : (
            t(($) => $['core-package-library-none'])
          )
        ) : (
          <Skeleton label={t(($) => $['core-package-library-loading'])} />
        )}
      </p>
      <Label htmlFor="character-package-select-trigger" className={compact ? undefined : 'mt-panel mb-control block'}>
        {t(($) => $['core-package-library-installed'])}
      </Label>
      <WindowSelect
        id="character-package-select"
        className={compact ? undefined : 'w-full'}
        ref={selectedElement}
        aria-label={t(($) => $['core-package-library-choose'])}
        value={selection}
        onChange={(event) => setSelection(event.target.value)}
      >
        {view?.items.map((item) => {
          const value = JSON.stringify({ characterId: item.characterId, version: item.version });
          return (
            <option key={value} value={value}>
              {localizedRoleName(item, i18n.language)} / {item.packageVersion}
              {item.builtin ? `（${t(($) => $['core-package-library-builtin'])}）` : ''}
            </option>
          );
        })}
      </WindowSelect>
      <ActionRow className={compact ? 'switch-row' : 'buttons'}>
        {switchButton}
        <Button
          id="character-package-restart"
          type="button"
          variant="outline"
          disabled={busy}
          hidden={!compact}
          onClick={() =>
            void run(async () => {
              showStatusKey('reloading');
              const result = await call<ActionReply>('restart');
              if (result.cancelled) showStatusKey('reloadCancelled');
            })
          }
        >
          {t(($) => $['core-package-library-reload'])}
        </Button>
      </ActionRow>
      <div id="character-package-extensions">
        {view?.extensions
          .filter((item) => item.current)
          .map((item) => (
            <Label key={item.packageId} className={compact ? 'check' : 'check mt-panel mb-control'}>
              <NativeSwitch
                checked={item.enabled}
                disabled={busy}
                onChange={(event) => {
                  const enabled = event.target.checked;
                  void run(async () => {
                    if (!(await api.confirm(t(($) => $['core-package-library-extension-confirm'])))) return;
                    await call('extension', { packageId: item.packageId, enabled });
                    showStatusKey('extensionSaved');
                  });
                }}
              />
              {item.name} / {item.packageVersion}（
              {localizedRoleName(
                view.items.find((role) => role.characterId === item.targetCharacterId),
                i18n.language,
              ) || item.targetCharacterId}
              ）
            </Label>
          ))}
      </div>
      <p
        id="character-package-status"
        className={[compact ? 'help' : 'whitespace-pre-wrap text-primary', status.error && 'error']
          .filter(Boolean)
          .join(' ')}
        role="status"
      >
        {status.key ? translateKnown(t, packageLibraryMessages, status.key, status.key) : status.text}
      </p>
    </>
  );
}

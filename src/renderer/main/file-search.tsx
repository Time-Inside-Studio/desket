import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { useTranslation } from 'react-i18next';
import { fileSearchMessages, translateKnown } from '../shared/dynamic-selectors';
import i18n from 'i18next';
import { initAppI18n } from '../shared/i18n';
import { useWindowAppearance } from '../shared/window-appearance';
import { Badge } from '../shared/ui/badge';
import { Button } from '../shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '../shared/ui/card';
import { Input, SearchInput } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { TooltipProvider } from '../shared/ui/tooltip';

type SearchOptions = { executable?: string; folder?: string; error?: string };
type SearchItem = { id: string; name: string; file: string };
type SearchReply = { items?: SearchItem[]; limited?: boolean; error?: string };
type SearchApi = {
  options(): Promise<SearchOptions>;
  pick(kind: 'executable' | 'folder'): Promise<SearchOptions>;
  search(request: { keyword: string; global: boolean }): Promise<SearchReply>;
  reveal(id: string): Promise<{ error?: string }>;
};

function FileSearch({ api }: { api: SearchApi }) {
  useWindowAppearance();
  const { t } = useTranslation();
  const [options, setOptions] = useState<SearchOptions>({});
  const [keyword, setKeyword] = useState('');
  const [global, setGlobal] = useState(false);
  const [busy, setBusy] = useState(true);
  const [items, setItems] = useState<SearchItem[]>([]);
  const [status, setStatus] = useState<{ key?: string; text?: string; count?: number }>({ key: 'intro' });
  const [error, setError] = useState(false);

  useEffect(() => {
    document.title = t(($) => $['core-file-search-title']);
  }, [t]);

  function announce(message: string, failed = false) {
    setStatus({ text: message });
    setError(failed);
  }
  function announceKey(key: string, failed = false, count?: number) {
    setStatus({ key, count });
    setError(failed);
  }

  useEffect(() => {
    let disposed = false;
    void api
      .options()
      .then((result) => {
        if (disposed) return;
        if (result.error) announce(result.error, true);
        else setOptions(result);
      })
      .catch(() => {
        if (!disposed) announceKey('readError', true);
      })
      .finally(() => {
        if (!disposed) setBusy(false);
      });
    return () => {
      disposed = true;
    };
  }, [api]);

  async function pick(kind: 'executable' | 'folder') {
    setBusy(true);
    try {
      const result = await api.pick(kind);
      if (result.error) announce(result.error, true);
      else setOptions(result);
      setItems([]);
    } catch {
      announceKey('pickError', true);
    } finally {
      setBusy(false);
    }
  }

  async function search() {
    const query = keyword.trim();
    if (!query) {
      announceKey('keywordRequired', true);
      return;
    }
    setItems([]);
    setBusy(true);
    announceKey('searching');
    try {
      const result = await api.search({ keyword: query, global });
      if (result.error) {
        announce(result.error, true);
        return;
      }
      const rows = result.items ?? [];
      setItems(rows);
      announceKey(result.limited ? 'limited' : rows.length ? 'found' : 'noMatch', false, rows.length);
    } catch {
      announceKey('searchError', true);
    } finally {
      setBusy(false);
    }
  }

  async function reveal(id: string) {
    try {
      const result = await api.reveal(id);
      if (result.error) announce(result.error, true);
    } catch {
      announceKey('revealError', true);
    }
  }

  return (
    <main className="grid h-dvh overflow-y-auto overscroll-contain content-start bg-background px-section pb-section pt-[max(0px,calc(var(--ui-section-padding)_-_var(--mygo-titlebar-height,0px)))]">
      <header className="sticky top-0 z-10 -mx-section flex h-[var(--mygo-titlebar-height,0px)] items-center justify-center overflow-hidden bg-background text-body font-semibold select-none [--app-region:drag]">
        Desket
      </header>
      <Card className="mb-field">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-control">
            <CardTitle>
              <h1 className="text-title">{t(($) => $['core-file-search-title'])}</h1>
            </CardTitle>
            <Badge variant="secondary">Everything</Badge>
          </div>
          <CardDescription>{t(($) => $['core-file-search-description'])}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            id="search-form"
            className="grid gap-panel"
            onSubmit={(event) => {
              event.preventDefault();
              if (!busy) void search();
            }}
          >
            <div className="flex items-center gap-field">
              <Button
                id="executable"
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void pick('executable')}
              >
                {t(($) => $['core-file-search-choose-program'])}
              </Button>
              <span id="program-status" className="truncate text-body text-muted-foreground" title={options.executable}>
                {options.executable || t(($) => $['core-file-search-not-selected'])}
              </span>
            </div>
            <fieldset className="mt-field grid gap-control" disabled={busy}>
              <legend className="mb-control text-body font-medium">{t(($) => $['core-file-search-scope'])}</legend>
              <div className="flex flex-wrap gap-panel">
                <Label htmlFor="scoped">
                  <Input id="scoped" type="radio" name="scope" checked={!global} onChange={changeScope} />
                  {t(($) => $['core-file-search-folder-scope'])}
                </Label>
                <Label htmlFor="global">
                  <Input id="global" type="radio" name="scope" checked={global} onChange={changeScope} />
                  {t(($) => $['core-file-search-indexed'])}
                </Label>
              </div>
              {!global && (
                <div id="folder-row" className="flex items-center gap-field">
                  <Button
                    id="folder"
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void pick('folder')}
                  >
                    {t(($) => $['core-file-search-choose-folder'])}
                  </Button>
                  <span id="folder-status" className="truncate text-body text-muted-foreground" title={options.folder}>
                    {options.folder || t(($) => $['core-file-search-not-selected'])}
                  </span>
                </div>
              )}
            </fieldset>
            <div className="flex items-center gap-control">
              <SearchInput
                wrapperClassName="flex-1"
                id="keyword"
                aria-label={t(($) => $['core-file-search-keyword'])}
                placeholder={t(($) => $['core-file-search-keyword-placeholder'])}
                maxLength={120}
                required
                autoFocus
                disabled={busy}
                value={keyword}
                onChange={(event) => setKeyword(event.target.value)}
              />
              <Button id="submit" type="submit" disabled={busy}>
                {t(($) => $['core-file-search-search'])}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
      <p
        id="status"
        role="status"
        aria-live="polite"
        className={error ? 'text-body text-destructive' : 'text-body text-muted-foreground'}
      >
        {status.key
          ? translateKnown(t, fileSearchMessages, status.key, status.key, { count: status.count })
          : status.text}
      </p>
      <ul id="results" aria-label={t(($) => $['core-file-search-results'])} className="grid gap-control">
        {items.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-field rounded-control border bg-card px-field py-control"
          >
            <div className="min-w-0 break-all">
              <strong>{item.name}</strong>
              <span className="block text-caption text-muted-foreground">{item.file}</span>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => void reveal(item.id)}>
              {t(($) => $['core-file-search-reveal'])}
            </Button>
          </li>
        ))}
      </ul>
    </main>
  );

  function changeScope() {
    setGlobal((value) => !value);
    if (items.length) {
      setItems([]);
      announceKey('scopeChanged');
    }
  }
}

declare global {
  interface Window {
    fileSearch: SearchApi;
  }
}

const api = window.fileSearch;
void initAppI18n();
createRoot(document.getElementById('root')!).render(
  <I18nextProvider i18n={i18n}>
    <TooltipProvider delayDuration={250} skipDelayDuration={300}>
      <FileSearch api={api} />
    </TooltipProvider>
  </I18nextProvider>,
);

import { useState, type ReactNode } from 'react';
import { Library } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { Collapsible } from '../../../shared/ui/collapsible';
import { Input } from '../../../shared/ui/input';
import { ActionRow, EmptyState } from '../../../shared/ui/page-layout';
import { settings } from '../api';
import { notify } from '../notifications';
import { Collection } from './collection';
import { filterLibrary, type LibraryItem, type LibraryView } from './library-model';
import { LibraryToolbar } from './library-toolbar';

type LibraryPageProps = {
  openGraph?: (id: string, version: string) => void;
  active: boolean;
  view: LibraryView | null;
  groups: LibraryItem[][];
  busy: boolean;
  canImport: boolean;
  selection: (rows: LibraryItem[]) => string;
  renderCards: (groups: LibraryItem[][]) => ReactNode;
  launch: (id: string, version?: string, actionKey?: string) => Promise<unknown>;
  requestImport: (paths?: string[], origin?: HTMLElement) => void;
  act: (operation: () => Promise<void>) => Promise<void>;
};

export function LibraryPage({
  active,
  openGraph,
  view,
  groups,
  busy,
  canImport,
  selection,
  renderCards,
  launch,
  requestImport,
  act,
}: LibraryPageProps) {
  const { t } = useTranslation();
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('');
  const [collectionName, setCollectionName] = useState('');
  const visible = active && view ? filterLibrary(groups, group, query) : null;

  function createGroup() {
    return act(async () => {
      const assets = await settings('assets');
      await settings('group-save', { name: collectionName, revision: assets.revision });
      setCollectionName((draft) => (draft === collectionName ? '' : draft));
      notify(t(($) => $['platform-extra-group-added']));
    });
  }

  return (
    <section
      className="page platform-enter @container mx-auto min-w-0 max-w-[1180px]"
      id="page-library"
      hidden={!visible}
    >
      {visible && view && (
        <>
          <LibraryToolbar
            groups={groups}
            collections={view.groups}
            group={group}
            setGroup={setGroup}
            query={query}
            setQuery={setQuery}
          />
          <div id="library-characters">
            {view.libraryAvailable === false ? (
              <EmptyState>{t(($) => $['core-library-unavailable'])}</EmptyState>
            ) : visible.size ? (
              view.groups.map((collection) => {
                const rows = visible.get(collection.id);
                return rows?.length ? (
                  <Collection
                    key={collection.id}
                    group={collection}
                    openGraph={openGraph}
                    rows={rows}
                    selection={selection}
                    renderCards={renderCards}
                    launch={launch}
                    notify={notify}
                    busy={busy}
                    revision={view.collectionRevision}
                  />
                ) : null;
              })
            ) : (
              <EmptyState>
                <Library aria-hidden="true" />
                <h3>
                  {groups.length
                    ? t(($) => $['core-platform-library-no-match'])
                    : t(($) => $['core-platform-library-empty'])}
                </h3>
                {groups.length ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setGroup('');
                      setQuery('');
                    }}
                  >
                    {t(($) => $['core-common-clear-filter'])}
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    disabled={busy || !canImport}
                    onClick={(event) => requestImport(undefined, event.currentTarget)}
                  >
                    {t(($) => $['core-home-choose-package'])}
                  </Button>
                )}
              </EmptyState>
            )}
          </div>
          <Collapsible
            className="platform-surface group-create mt-panel rounded-panel border border-border bg-card px-inset py-compact text-caption text-muted-foreground"
            label={t(($) => $['platform-extra-manage-groups'])}
          >
            <ActionRow className="my-tight">
              <Input
                id="new-collection-name"
                maxLength={60}
                placeholder={t(($) => $['platform-extra-group-placeholder'])}
                aria-label={t(($) => $['platform-extra-group-placeholder'])}
                value={collectionName}
                onChange={(event) => setCollectionName(event.target.value)}
              />
              <Button
                variant="outline"
                id="create-collection"
                disabled={busy || !collectionName.trim()}
                onClick={createGroup}
              >
                {t(($) => $['platform-extra-add-group'])}
              </Button>
            </ActionRow>
          </Collapsible>
        </>
      )}
    </section>
  );
}

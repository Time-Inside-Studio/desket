import React from 'react';
import { Search } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Input } from '../../../shared/ui/input';
import { PageToolbar, Toolbar } from '../../../shared/ui/page-layout';
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '../../../shared/ui/select';

interface LibraryToolbarProps {
  groups: { groupId: string }[][];
  collections: { id: string; name: string }[];
  group: string;
  setGroup: (value: string) => void;
  query: string;
  setQuery: (value: string) => void;
}

export function LibraryToolbar({ groups, collections, group, setGroup, query, setQuery }: LibraryToolbarProps) {
  const { t } = useTranslation();
  return (
    <PageToolbar className="library-toolbar mb-panel" summary={t(($) => $['core-platform-installed-count'], { count: groups.length })}>
      <Toolbar className="library-search min-w-0 flex-initial">
        <Select value={group ? 'group:' + group : 'all'} onValueChange={(value) => setGroup(value === 'all' ? '' : value.slice(6))}>
          <SelectTrigger id="group-filter" aria-label={t(($) => $['core-library-group'])} size="sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="all">{t(($) => $['core-library-all-groups'])}</SelectItem>
              {collections.map((collection) => (
                <SelectItem key={collection.id} value={'group:' + collection.id}>
                  {collection.name}（{groups.filter(([role]) => role.groupId === collection.id).length}）
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        <div className="platform-search relative min-w-0 flex-[1_1_205px]">
          <Search aria-hidden="true" />
          <Input id="search" type="search" placeholder={t(($) => $['core-library-search'])}
            aria-label={t(($) => $['core-library-search-label'])} value={query} onChange={(event) => setQuery(event.target.value)} />
        </div>
      </Toolbar>
    </PageToolbar>
  );
}

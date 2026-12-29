import { PageHeader, PageToolbar } from '../../../shared/ui/page-layout';
import { useCompanionText } from '../../../shared/companion-text';
import { useTranslation } from 'react-i18next';
import { ArchiveContent, ArchiveDetail, ArchiveNavigation } from '../../character-archive-view';
import { Button } from '../../../shared/ui/button';
import { SearchInput } from '../../../shared/ui/input';
import { Badge } from '../../../shared/ui/badge';
import { CharacterPreferences } from './character-preferences';
import { PageSkeleton } from '../../../shared/ui/skeleton';

export function Archive({ generic, name }: { generic: boolean; name: string }) {
  const __companionText = useCompanionText();
  const { t } = useTranslation();
  return (
    <section id={'archive'} aria-busy="true" className="page platform-enter m-auto scroll-mt-panel" hidden>
      <PageSkeleton
        layout="article"
        label={__companionText(($) => $['companion-read-local-data-when-entering-for-the-first-time'])}
      />
      <PageHeader
        className="ba-header"
        title={name || t(($) => $['core-common-current-role'])}
        description={__companionText(($) => $['companion-a-character-s-background-relationships-and-life-together'])}
        actions={
          <Badge variant="secondary" className="ba-stamp">
            {__companionText(($) => $['companion-original-material-local-settings'])}
          </Badge>
        }
      />
      <div className="ba-premise grid gap-x-panel gap-y-tight rounded-panel border border-border bg-card px-inset py-field text-card-foreground shadow-selected">
        <b>{__companionText(($) => $['companion-current-desktop-character-settings'])}</b>
        <p id={'ba-premise-text'}>{t(($) => $['archive-default-relationship-hint'])}</p>
        <Button variant="ghost" type={'button'} data-character-target={'settings'}>
          {__companionText(($) => $['companion-adjust-relationship-settings'])}
        </Button>
      </div>
      <PageToolbar className="my-panel">
        <SearchInput
          id="ba-search"
          wrapperClassName="ba-search-input min-w-0"
          aria-label={__companionText(($) => $['companion-search-archive'])}
          maxLength={100}
          placeholder={__companionText(($) => $['companion-character-setting-text-keywords-or-source-id'])}
          autoComplete="off"
        />
        <ArchiveNavigation />
      </PageToolbar>
      <p id={'ba-status'} className="help" role={'status'} aria-live={'polite'}>
        {__companionText(($) => $['companion-read-local-data-when-entering-for-the-first-time'])}
      </p>
      <div id={'ba-browser'} className="ba-workspace grid gap-panel">
        <ArchiveContent />
        <ArchiveDetail />
      </div>
      <div id={'ba-settings'} hidden>
        {!generic && <CharacterPreferences />}
      </div>
      <p className="ba-footnote pt-panel border-t border-border text-muted-foreground text-micro mt-wide">
        {__companionText(
          ($) =>
            $[
              'companion-document-edits-do-not-automatically-update-the-runtime-character-cards-and-the-fact-index-follow-their-existing-generation-and-consistency-checks-rebuild-or-restart-to-verify-changes-this-page-does-not-rebuild-the-index-or-hot-reload-it-original-material-may-include-complete-plots-and-special-branches'
            ],
        )}
      </p>
    </section>
  );
}

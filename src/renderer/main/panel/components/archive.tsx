import { useCompanionText } from '../../../shared/companion-text';
import { ArchiveContent, ArchiveDetail, ArchiveNavigation } from '../../character-archive-view';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { CharacterPreferences } from './character-preferences';
import { PageSkeleton } from '../../../shared/ui/skeleton';

export function Archive({ generic }: { generic: boolean }) {
  const __companionText = useCompanionText();
  return (
    <section
      id={'bunji'}
      aria-busy="true"
      className="page platform-enter m-auto scroll-mt-[calc(var(--panel-header-height,88px)_+_16px)]"
      hidden
    >
      <PageSkeleton layout="article" label={__companionText(($) => $['companion-read-local-data-when-entering-for-the-first-time'])} />
      <header className={'ba-header flex justify-between gap-[18px] mb-[18px] items-center'}>
        <div>
          <h1>{'示例角色'}</h1>
          <p>{__companionText(($) => $['companion-a-character-s-background-relationships-and-life-together'])}</p>
        </div>
        <span
          className={
            'ba-stamp p-[7px_12px] whitespace-nowrap border border-border text-[color:var(--ui-soft)] text-[11px]'
          }
        >
          {__companionText(($) => $['companion-original-material-local-settings'])}
        </span>
      </header>
      <div
        className={
          'ba-premise grid gap-[4px_14px] p-[13px_16px] bg-card grid-cols-[1fr_auto] border border-border border-l-[4px] border-l-primary'
        }
      >
        <b>{__companionText(($) => $['companion-current-desktop-character-settings'])}</b>
        <p id={'ba-premise-text'}>{'示例角色线结局后 · 恋人 · 同居中 · 尚未正式结婚'}</p>
        <Button variant="ghost" type={'button'} data-bunji-target={'settings'}>
          {__companionText(($) => $['companion-adjust-relationship-settings'])}
        </Button>
      </div>
      <Label className={'ba-search-label m-[17px_0_12px] text-muted-foreground block text-[11px] leading-none'}>
        {__companionText(($) => $['companion-search-archive'])}
        <Input
          id={'ba-search'}
          type={'search'}
          maxLength={100}
          placeholder={__companionText(($) => $['companion-character-setting-text-keywords-or-source-id'])}
          autoComplete={'off'}
        />
      </Label>
      <ArchiveNavigation />
      <p
        id={'ba-status'}
        className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
        role={'status'}
        aria-live={'polite'}
      >
        {__companionText(($) => $['companion-read-local-data-when-entering-for-the-first-time'])}
      </p>
      <div id={'ba-browser'} className={'ba-workspace grid grid-cols-[minmax(0,1fr)] gap-[18px] [align-items:start]'}>
        <ArchiveContent />
        <ArchiveDetail />
      </div>
      <div id={'ba-settings'} hidden>
        {!generic && <CharacterPreferences />}
      </div>
      <p
        className={
          'ba-footnote leading-[1.8] pt-[15px] border-t border-border text-muted-foreground text-[11px] mt-[23px]'
        }
      >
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

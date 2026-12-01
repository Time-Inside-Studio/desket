import { useCompanionText } from '../../../shared/companion-text';
import { PanelJournal } from '../../panel-journal';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';

export function Journal() {
  const __companionText = useCompanionText();
  return (
    <section
      id={'chat'}
      className="page platform-enter m-auto flex h-[calc(100vh_-_113px)] min-h-[430px] flex-col"
      hidden
    >
      <header className={'row flex items-center justify-between gap-[16px]'}>
        <div>
          <h1>{__companionText(($) => $['companion-chat-history'])}</h1>
          <p id={'chat-status'} role={'status'} hidden />
        </div>
        <div className={'row flex items-center justify-between gap-[16px]'}>
          <Button
            variant="ghost"
            className={'text-button min-h-[32px] px-[10px] py-[5px] text-[11px]'}
            id={'clear-history'}
          >
            {__companionText(($) => $['companion-reset-conversation-context'])}
          </Button>
          <Button variant="ghost" className={'secondary'} id={'delete-chat-history'}>
            {__companionText(($) => $['companion-clear-chat-history'])}
          </Button>
        </div>
      </header>
      <div
        className={
          'journal-tools flex justify-between items-center pb-[11px] shrink-0 border-b border-border gap-[12px]'
        }
      >
        <nav id={'journal-filters'} aria-label={__companionText(($) => $['companion-record-type'])}>
          <Button variant="ghost" data-kind={'all'} className={'active'}>
            {__companionText(($) => $['companion-all'])}
          </Button>
          <Button variant="ghost" data-kind={'chat'}>
            {__companionText(($) => $['companion-chat'])}
          </Button>
          <Button variant="ghost" data-kind={'interaction'}>
            {__companionText(($) => $['companion-interactions'])}
          </Button>
          <Button variant="ghost" data-kind={'event'}>
            {__companionText(($) => $['companion-relationship-events'])}
          </Button>
        </nav>
        <Label>
          {__companionText(($) => $['companion-date'])}
          <Input
            id={'journal-date'}
            type={'date'}
            aria-label={__companionText(($) => $['companion-filter-records-by-date'])}
          />
        </Label>
      </div>
      <Button
        variant="ghost"
        id={'new-records'}
        className="my-[6px] min-h-[28px] self-center border-border bg-card px-[13px] py-[4px] text-[11px] text-foreground"
        hidden
      >
        {__companionText(($) => $['companion-new-entries-view-latest'])}
      </Button>
      <PanelJournal />
      <footer className={'journal-footer flex items-center gap-[12px] pt-[11px] shrink-0 border-t border-border'}>
        <Button variant="ghost" id={'load-older'} className={'text-button'} hidden>
          {__companionText(($) => $['companion-load-older-records'])}
        </Button>
        <span id={'journal-count'} role={'status'} />
        <Button variant="ghost" id={'desktop-chat'} className={'primary'}>
          {__companionText(($) => $['companion-chat-on-the-desktop'])}
        </Button>
      </footer>
      <p className={'chat-privacy m-0 mt-[10px] text-[10px] text-foreground'}>
        {__companionText(
          ($) =>
            $[
              'companion-notes-are-stored-locally-chat-sends-only-the-last-six-conversation-turns-reset-conversation-context-keeps-the-notes-clear-chat-history-removes-chats-from-the-notes-and-ordinary-backups-while-keeping-interactions-long-term-memories-and-important-events-historical-upgrade-snapshots-and-qq-bridge-records-are-unaffected'
            ],
        )}
      </p>
    </section>
  );
}

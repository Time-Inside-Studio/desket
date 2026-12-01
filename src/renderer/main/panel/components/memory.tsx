import { useCompanionText } from '../../../shared/companion-text';
import { CompanionMemory } from '../../companion-settings';
import { ScrollArea } from '../../../shared/ui/scroll-area';

export function Memory() {
  const __companionText = useCompanionText();
  return (
    <section id={'memory'} className="page platform-enter m-auto" hidden>
      <header className={'settings-head flex justify-between gap-[20px] mb-[14px] items-end'}>
        <div>
          <div className={'eyebrow'}>{'BUNJI / MEMORY'}</div>
          <h1>{__companionText(($) => $['companion-memory-summary'])}</h1>
          <p>{__companionText(($) => $['companion-remember-the-things-you-shared-and-the-days-ahead'])}</p>
        </div>
        <span
          className={
            'settings-head-note p-[5px_10px] whitespace-nowrap text-[11px] text-foreground border border-border'
          }
        >
          {__companionText(($) => $['companion-memories-and-events-are-saved-locally'])}
        </span>
      </header>
      <div className={'settings-workspace'}>
        <ScrollArea
          className="settings-jump memory-jump flex flex-wrap gap-[5px] mb-[12px]"
          viewport={{ className: 'overscroll-contain' }}
        >
          <nav aria-label={__companionText(($) => $['companion-memory-and-event-categories'])}>
            <span className={'settings-nav-caption'}>{__companionText(($) => $['companion-chat-memory'])}</span>
            <a href={'#memory-model-options'} aria-current={'location'}>
              {__companionText(($) => $['companion-summary-model-and-automatic-organization'])}
            </a>
            <a href={'#memory-section'}>{__companionText(($) => $['companion-local-memory'])}</a>
            <span className={'settings-nav-caption'}>
              {__companionText(($) => $['companion-schedule-and-reminders'])}
            </span>
            <a href={'#event-section'}>{__companionText(($) => $['companion-important-events-and-memos'])}</a>
          </nav>
        </ScrollArea>
        <CompanionMemory />
      </div>
    </section>
  );
}

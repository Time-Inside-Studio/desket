import { PageHeader } from '../../../shared/ui/page-layout';
import { useCompanionText } from '../../../shared/companion-text';
import { CompanionMemory } from '../../companion-settings';
import { ScrollArea } from '../../../shared/ui/scroll-area';

export function Memory() {
  const __companionText = useCompanionText();
  return (
    <section id={'memory'} className="page platform-enter m-auto" hidden>
      <PageHeader
        title={__companionText(($) => $['companion-memory-summary'])}
        description={__companionText(($) => $['companion-remember-the-things-you-shared-and-the-days-ahead'])}
      />
      <div className={'settings-workspace'}>
        <ScrollArea className="settings-jump memory-jump" viewport={{ className: 'overscroll-contain' }}>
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

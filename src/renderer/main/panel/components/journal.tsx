import { PageHeader, Toolbar, Notice, PageToolbar } from '../../../shared/ui/page-layout';
import { useState } from 'react';
import { MessageSquare, Table2 } from 'lucide-react';
import { useCompanionText } from '../../../shared/companion-text';
import { PanelJournal, type JournalViewMode } from '../../panel-journal';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { SegmentedControl } from '../../../shared/ui/segmented-control';

const viewStorageKey = 'desket.panel.journalView';

function readViewMode(): JournalViewMode {
  try {
    return localStorage.getItem(viewStorageKey) === 'table' ? 'table' : 'chat';
  } catch {
    return 'chat';
  }
}

export function Journal() {
  const __companionText = useCompanionText();
  const [kind, setKind] = useState<'all' | 'chat' | 'interaction' | 'event'>('all');
  const [viewMode, setViewMode] = useState<JournalViewMode>(readViewMode);

  const changeView = (next: JournalViewMode) => {
    setViewMode(next);
    try {
      localStorage.setItem(viewStorageKey, next);
    } catch {
      // Ignore storage errors in restricted contexts.
    }
  };

  const filters: { value: 'all' | 'chat' | 'interaction' | 'event'; label: string }[] = [
    { value: 'all', label: __companionText(($) => $['companion-all']) },
    { value: 'chat', label: __companionText(($) => $['companion-chat']) },
    { value: 'interaction', label: __companionText(($) => $['companion-interactions']) },
    { value: 'event', label: __companionText(($) => $['companion-relationship-events']) },
  ];

  return (
    <section id={'chat'} className="page platform-enter m-auto flex flex-col" hidden>
      <PageHeader
        className="shrink-0"
        title={__companionText(($) => $['companion-chat-history'])}
        actions={
          <Toolbar>
            <Button variant="ghost" size="compact" id={'clear-history'}>
              {__companionText(($) => $['companion-reset-conversation-context'])}
            </Button>
            <Button variant="outline" size="compact" id={'delete-chat-history'}>
              {__companionText(($) => $['companion-clear-chat-history'])}
            </Button>
          </Toolbar>
        }
      />
      <Notice id="chat-status" tone="error" role="status" className="mb-field" hidden />
      <PageToolbar className="journal-tools shrink-0">
        <SegmentedControl
          as="nav"
          id="journal-filters"
          value={kind}
          aria-label={__companionText(($) => $['companion-record-type'])}
        >
          {filters.map(({ value, label }) => (
            <Button
              key={value}
              type="button"
              variant="ghost"
              size="compact"
              data-kind={value}
              aria-current={kind === value ? 'page' : undefined}
              className={kind === value ? 'active' : undefined}
              onClick={() => setKind(value)}
            >
              {label}
            </Button>
          ))}
        </SegmentedControl>
        <div className="flex flex-wrap items-center gap-row">
          <Label>
            {__companionText(($) => $['companion-date'])}
            <Input
              id={'journal-date'}
              className="w-auto"
              type={'date'}
              aria-label={__companionText(($) => $['companion-filter-records-by-date'])}
            />
          </Label>
          <SegmentedControl value={viewMode} id="journal-view-mode" aria-label="记录视图模式">
            <Button
              type="button"
              variant="ghost"
              size="compact"
              aria-pressed={viewMode === 'chat'}
              onClick={() => changeView('chat')}
              title="聊天视图"
            >
              <MessageSquare className="size-3.5" />
              <span>聊天</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="compact"
              aria-pressed={viewMode === 'table'}
              onClick={() => changeView('table')}
              title="表格视图"
            >
              <Table2 className="size-3.5" />
              <span>表格</span>
            </Button>
          </SegmentedControl>
        </div>
      </PageToolbar>
      <Button
        variant="outline"
        size="compact"
        id={'new-records'}
        className="my-compact self-center rounded-full"
        hidden
      >
        {__companionText(($) => $['companion-new-entries-view-latest'])}
      </Button>
      <PanelJournal view={viewMode} />
      <footer className="journal-footer flex shrink-0 flex-wrap items-center gap-field border-t border-border pt-field text-micro">
        <Button variant="ghost" id={'load-older'} hidden>
          {__companionText(($) => $['companion-load-older-records'])}
        </Button>
        <span id={'journal-count'} role={'status'} />
        <Button id={'desktop-chat'} size="compact" className="ml-auto">
          {__companionText(($) => $['companion-chat-on-the-desktop'])}
        </Button>
      </footer>
      <p className="chat-privacy mt-row text-micro leading-relaxed text-muted-foreground">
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

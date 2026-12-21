import { settingsSubcardClassName } from '../shared/settings-surfaces';
import { useState } from 'react';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { usePanelText } from '../shared/panel-text';

type Outgoing = { id: string; title: string; text: string; retry?: () => Promise<void> };
const outbox = createWindowView<Outgoing[]>([]);
const inbox = createWindowView<string[]>([]);
const matches = createWindowView<string[]>([]);

function RetryDelivery({ retry }: { retry: () => Promise<void> }) {
  const text = usePanelText();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await retry();
        } finally {
          setBusy(false);
        }
      }}
    >
      {text(($) => $['panel-confirmed-not-received-continue-undelivered-portion'])}
    </Button>
  );
}

export function QqOutbox() {
  return (
    <div id="qq-outbox">
      {outbox.useSnapshot().map((item) => (
        <div className={settingsSubcardClassName} key={item.id}>
          <p>{item.title}</p>
          <p className="help">{item.text}</p>
          {item.retry && <RetryDelivery retry={item.retry} />}
        </div>
      ))}
    </div>
  );
}

export function QqInbox() {
  return (
    <div id="qq-inbox">
      {inbox.useSnapshot().map((text, index) => (
        <p className="help" key={index}>
          {text}
        </p>
      ))}
    </div>
  );
}

export function WorldbookMatches() {
  return (
    <ul id="wb-matches" className="pl-section worldbook-matches">
      {matches.useSnapshot().map((text, index) => (
        <li key={index}>{text}</li>
      ))}
    </ul>
  );
}

export const characterSettingsLists = {
  outbox: outbox.publish,
  inbox: inbox.publish,
  matches: matches.publish,
};

declare global {
  interface Window {
    characterSettingsLists: typeof characterSettingsLists;
  }
}

import { useState } from 'react';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { usePanelText } from '../shared/panel-text';

type Outgoing = { id: string; title: string; text: string; retry?: () => Promise<void> };
type Check = { label: string; text: string; ok?: boolean };
const outbox = createWindowView<Outgoing[]>([]);
const inbox = createWindowView<string[]>([]);
const matches = createWindowView<string[]>([]);
const health = createWindowView<Check[]>([
  { label: '进程', text: '尚未检查' },
  { label: '管理页面', text: '尚未检查' },
  { label: 'OneBot 接口', text: '尚未检查' },
]);

function RetryDelivery({ retry }: { retry: () => Promise<void> }) {
  const text = usePanelText();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      className="text-button"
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
        <div className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary" key={item.id}>
          <p>{item.title}</p>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">{item.text}</p>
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
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground" key={index}>
          {text}
        </p>
      ))}
    </div>
  );
}

export function WorldbookMatches() {
  return (
    <ul id="wb-matches" className="pl-[20px] [overflow-wrap:anywhere]">
      {matches.useSnapshot().map((text, index) => (
        <li key={index}>{text}</li>
      ))}
    </ul>
  );
}

export function NapcatHealth() {
  const text = usePanelText();
  return (
    <div id="napcat-health" className="napcat-health" aria-label={text(($) => $['panel-napcat-status'])}>
      {health.useSnapshot().map(({ label, text: status, ok }) => (
        <p
          key={label}
          className={ok === undefined ? undefined : ok ? 'napcat-health-ok' : 'napcat-health-warn'}
        >{`${label}：${status}`}</p>
      ))}
    </div>
  );
}

export const characterSettingsLists = {
  outbox: outbox.publish,
  inbox: inbox.publish,
  matches: matches.publish,
  health: health.publish,
};

declare global {
  interface Window {
    characterSettingsLists: typeof characterSettingsLists;
  }
}

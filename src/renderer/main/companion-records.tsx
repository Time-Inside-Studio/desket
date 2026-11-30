import { useCompanionText } from '../shared/companion-text';
import { Fragment, useState } from 'react';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';

type Action = () => Promise<void> | void;
type ActionProps = { label: string; action: Action; disabled?: boolean };
type Link = { id: string; subject: string; predicate: string; object: string };
type Share = { kind: string; roleIds?: string[] };
type Memory = {
  id: string;
  text: string;
  meta: string;
  pinned: boolean;
  advanced?: {
    scope?: Share;
    links: Link[];
    share: (scope: Share) => Promise<void>;
    add: (link: Omit<Link, 'id'>) => Promise<void>;
    remove: (id: string) => Promise<void>;
  };
  save: (text: string) => Promise<void>;
  pin: Action;
  forget: Action;
};
type MemoryList = {
  owner?: string;
  enabled: boolean;
  records: Memory[];
  notes: string[];
  actions: ActionProps[];
  pageLabel?: string;
  previous?: Action;
  next?: Action;
};
type Event = { id: string; label: string; detail: string; edit: ActionProps; remove: Action };
type Preview = { id: string; text: string; meta: string };
const preview = createWindowView<Preview[]>([]);
const memories = createWindowView<MemoryList | null>(null);
const events = createWindowView<{ enabled: boolean; records: Event[] }>({ enabled: true, records: [] });

function RecordAction({ label, action, disabled }: ActionProps) {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      type="button"
      variant="ghost"
      className="text-button"
      disabled={disabled || busy}
      onClick={async () => {
        setBusy(true);
        try {
          await action();
        } finally {
          setBusy(false);
        }
      }}
    >
      {label}
    </Button>
  );
}

export function MemoryPreviewResults() {
  return (
    <div id="memory-preview-results">
      {preview.useSnapshot().map((item) => (
        <article
          key={item.id}
          className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
          data-memory-id={item.id}
        >
          <p>{item.text}</p>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">{item.meta}</p>
        </article>
      ))}
    </div>
  );
}

function MemoryAdvanced({ advanced, disabled }: { advanced: NonNullable<Memory['advanced']>; disabled: boolean }) {
  const __companionText = useCompanionText();
  const [kind, setKind] = useState(advanced.scope?.kind || 'private');
  const [roles, setRoles] = useState(advanced.scope?.roleIds?.join(',') || '');
  const [link, setLink] = useState({ subject: '', predicate: '', object: '' });
  const fields = {
    subject: ($) => $['companion-entity-or-person'],
    predicate: ($) => $['companion-relationship-e-g-friend-or-likes'],
    object: ($) => $['companion-related-entity-or-fact'],
  };
  return (
    <details>
      <summary>{__companionText(($) => $['companion-sharing-and-relationship-links'])}</summary>
      <NativeSelect
        value={kind}
        aria-label={__companionText(($) => $['companion-memory-sharing-scope'])}
        disabled={disabled}
        onChange={(event) => setKind(event.currentTarget.value)}
      >
        <option value="private">{__companionText(($) => $['companion-this-character-only'])}</option>
        <option value="profile">{__companionText(($) => $['companion-all-characters-in-this-data-directory'])}</option>
        <option value="roles">{__companionText(($) => $['companion-specified-characters'])}</option>
      </NativeSelect>
      <Input
        placeholder={__companionText(($) => $['companion-stable-character-ids-separated-by-commas'])}
        aria-label={__companionText(($) => $['companion-authorized-character-ids'])}
        value={roles}
        disabled={disabled}
        onChange={(event) => setRoles(event.currentTarget.value)}
      />
      <RecordAction
        label={__companionText(($) => $['companion-save-sharing-scope'])}
        disabled={disabled}
        action={() =>
          advanced.share({
            kind,
            ...(kind === 'roles' && {
              roleIds: roles
                .split(',')
                .map((role) => role.trim())
                .filter(Boolean),
            }),
          })
        }
      />
      {Object.entries(fields).map(([name, label]) => (
        <Input
          key={name}
          placeholder={__companionText(label)}
          aria-label={__companionText(label)}
          maxLength={100}
          disabled={disabled}
          value={link[name]}
          onChange={(event) => {
            const value = event.currentTarget.value;
            setLink((previous: Omit<Link, 'id'>) => ({ ...previous, [name]: value }));
          }}
        />
      ))}
      <RecordAction
        label={__companionText(($) => $['companion-add-source-link'])}
        disabled={disabled}
        action={() => advanced.add(link)}
      />
      {advanced.links.map((link) => (
        <div key={link.id}>
          <p>{`${link.subject} → ${link.predicate} → ${link.object}`}</p>
          <RecordAction
            label={__companionText(($) => $['companion-remove-link'])}
            disabled={disabled}
            action={() => advanced.remove(link.id)}
          />
        </div>
      ))}
    </details>
  );
}

function MemoryRow({ record, disabled }: { record: Memory; disabled: boolean }) {
  const __companionText = useCompanionText();
  const [text, setText] = useState(record.text);
  return (
    <div className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary">
      <Textarea
        rows={2}
        maxLength={600}
        aria-label={__companionText(($) => $['companion-memory-content'])}
        value={text}
        disabled={disabled}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">{record.meta}</p>
      {record.advanced && <MemoryAdvanced advanced={record.advanced} disabled={disabled} />}
      <RecordAction
        label={__companionText(($) => $['companion-save-edits'])}
        disabled={disabled}
        action={() => record.save(text)}
      />
      <RecordAction
        label={
          record.pinned ? __companionText(($) => $['companion-unpin']) : __companionText(($) => $['companion-pin'])
        }
        disabled={disabled}
        action={record.pin}
      />
      <RecordAction label={__companionText(($) => $['companion-forget'])} disabled={disabled} action={record.forget} />
    </div>
  );
}

export function MemoryRecords() {
  const __companionText = useCompanionText();
  const data = memories.useSnapshot();
  return (
    <div id="memory-items">
      {data && (
        <>
          {data.pageLabel && (
            <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">{data.pageLabel}</p>
          )}
          {data.notes.map((text, index) => (
            <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground" key={index}>
              {text}
            </p>
          ))}
          {data.actions.map((item) => (
            <Fragment key={item.label}>
              <RecordAction {...item} disabled={item.disabled || !data.enabled} />
            </Fragment>
          ))}
          {data.records.map((record) => (
            <div key={`${data.owner}:${record.id}:${record.text}`} className="contents">
              <MemoryRow record={record} disabled={!data.enabled} />
            </div>
          ))}
          {data.previous && (
            <RecordAction label={__companionText(($) => $['companion-previous-page'])} action={data.previous} />
          )}
          {data.next && <RecordAction label={__companionText(($) => $['companion-next-page'])} action={data.next} />}
        </>
      )}
    </div>
  );
}

export function CompanionEvents() {
  const __companionText = useCompanionText();
  const { enabled, records } = events.useSnapshot();
  return (
    <div id="event-items">
      {records.map((record) => (
        <div className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary" key={record.id}>
          <p>{record.label}</p>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">{record.detail}</p>
          <RecordAction {...record.edit} disabled={!enabled} />
          <RecordAction
            label={__companionText(($) => $['companion-delete'])}
            action={record.remove}
            disabled={!enabled}
          />
        </div>
      ))}
    </div>
  );
}

export const companionRecords = { preview: preview.publish, memories: memories.publish, events: events.publish };

declare global {
  interface Window {
    renderCompanionRecords: typeof companionRecords;
  }
}

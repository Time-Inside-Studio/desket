import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Field } from '../../../shared/ui/field';
import { Collapsible } from '../../../shared/ui/collapsible';
import { NativeSelect } from '../../../shared/ui/native-select';
import { ActionRow } from '../../../shared/ui/page-layout';
import { packageCommand as call } from '../api';
import type { PackageActionProps } from './inventory';

type Status = {
  opened: boolean;
  revision?: string;
  name?: string;
  model?: string;
  node?: string;
  choices?: { id: string; label: string }[];
  peers?: { name: string; characterId: string }[];
  settings?: unknown;
  latest?: { id: string; reply?: { text: string } };
  reloadError?: string;
};
type Preview = {
  width: number;
  height: number;
  layers: { image: string; x: number; y: number; width: number; height: number }[];
};
type Voice = { id: string; kind: string };

export function PackageDebug({ act, busy, notify }: Pick<PackageActionProps, 'act' | 'busy' | 'notify'>) {
  const { t } = useTranslation('package-author');
  const [status, setStatus] = useState<Status>({ opened: false });
  const [preview, setPreview] = useState<Preview>();
  const [trace, setTrace] = useState<unknown>();
  const [text, setText] = useState('');
  const [collection, setCollection] = useState(false);
  const [peers, setPeers] = useState(false);
  const [voices, setVoices] = useState<Voice[]>([]);
  const [voice, setVoice] = useState('');
  const [topic, setTopic] = useState('');
  const [model, setModel] = useState({ baseUrl: '', model: '', key: '', provider: 'chat' });
  const [connectionError, setConnectionError] = useState(false);
  const viewKey = JSON.stringify([status.revision, status.settings, status.latest?.id]);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const next = await call('debug-status');
        if (active) {
          setStatus(next);
          setConnectionError(false);
        }
      } catch {
        if (active) setConnectionError(true);
      } finally {
        if (active) timer = setTimeout(refresh, 1000);
      }
    }
    void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, []);
  useEffect(() => {
    let active = true;
    if (status.opened)
      void call('debug-call', { name: 'get_preview' }).then(
        (value) => {
          if (active) setPreview(value);
        },
        () => {
          if (active) setPreview(undefined);
        },
      );
    else setPreview(undefined);
    return () => {
      active = false;
    };
  }, [status.opened, viewKey]);
  useEffect(() => {
    let active = true;
    setVoice('');
    setVoices([]);
    if (status.opened)
      void call('debug-call', { name: 'list_voices' }).then(
        (result) => {
          if (active) setVoices(result.voices);
        },
        () => {},
      );
    return () => {
      active = false;
    };
  }, [status.opened, status.revision]);
  const run = (name: string, args = {}, showTrace = false) =>
    act(async () => {
      const result = await call('debug-call', { name, args });
      if (showTrace) setTrace(result);
      setStatus(await call('debug-status'));
    });
  return (
    <Collapsible label={t(($) => $['debug-title'])}>
      <p className="text-body text-muted-foreground">{t(($) => $['debug-description'])}</p>
      {!status.opened ? (
        <div className="space-y-3">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={collection} onChange={(e) => setCollection(e.target.checked)} />
            {t(($) => $['debug-collection'])}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={peers} onChange={(e) => setPeers(e.target.checked)} />
            {t(($) => $['debug-peers'])}
          </label>
          <Collapsible label={t(($) => $['debug-model'])}>
            <Field label={t(($) => $['debug-url'])}>
              <Input value={model.baseUrl} onChange={(e) => setModel({ ...model, baseUrl: e.target.value })} />
            </Field>
            <Field label={t(($) => $['debug-model-name'])}>
              <Input value={model.model} onChange={(e) => setModel({ ...model, model: e.target.value })} />
            </Field>
            <Field label={t(($) => $['debug-key'])}>
              <Input type="password" value={model.key} onChange={(e) => setModel({ ...model, key: e.target.value })} />
            </Field>
            <Field label={t(($) => $['debug-provider'])}>
              <NativeSelect value={model.provider} onChange={(e) => setModel({ ...model, provider: e.target.value })}>
                <option value="chat">Chat Completions</option>
                <option value="responses">Responses</option>
                <option value="messages">Messages</option>
                <option value="interactions">Interactions</option>
              </NativeSelect>
            </Field>
          </Collapsible>
          <Button
            disabled={busy}
            onClick={() =>
              act(async () => {
                const result = await call('debug-open', { collection, peers, model });
                if (!result.cancelled) {
                  setStatus(result);
                  setTrace(undefined);
                  setModel((previous) => ({ ...previous, key: '' }));
                }
              })
            }
          >
            {t(($) => $['debug-open'])}
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="text-body">
            {status.name} / {status.revision?.slice(0, 12)}{' '}
            {status.model && <span className="text-muted-foreground">/ {status.model}</span>}
          </p>
          <ActionRow>
            <Button disabled={busy} variant="outline" onClick={() => run('reload_project')}>
              {t(($) => $['debug-reload'])}
            </Button>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() =>
                act(async () => {
                  await call('debug-copy-connection');
                  notify(t(($) => $['debug-copied']));
                })
              }
            >
              {t(($) => $['debug-connect'])}
            </Button>
            <Button disabled={busy} variant="outline" onClick={() => run('reset_session')}>
              {t(($) => $['debug-reset'])}
            </Button>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() =>
                act(async () => {
                  setStatus(await call('debug-close'));
                  setTrace(undefined);
                })
              }
            >
              {t(($) => $['debug-close'])}
            </Button>
          </ActionRow>
          {status.reloadError && (
            <p role="alert" className="text-destructive text-body">
              {status.reloadError}
            </p>
          )}
          {!!status.choices?.length && (
            <Field label={t(($) => $['debug-story'])}>
              <NativeSelect
                value={status.node || ''}
                disabled={busy}
                onChange={(e) => run('set_context', { node: e.target.value || null })}
              >
                <option value="">{t(($) => $['debug-daily'])}</option>
                {status.choices.map((row) => (
                  <option value={row.id} key={row.id}>
                    {row.label}
                  </option>
                ))}
              </NativeSelect>
            </Field>
          )}
          {preview && (
            <div
              className="mx-auto relative overflow-hidden"
              style={{ width: 'min(100%, 280px)', aspectRatio: preview.width / preview.height }}
            >
              {preview.layers.map((layer, index) => (
                <img
                  key={index}
                  src={layer.image}
                  alt=""
                  className="absolute pointer-events-none"
                  style={{
                    left: (100 * layer.x) / preview.width + '%',
                    top: (100 * layer.y) / preview.height + '%',
                    width: (100 * layer.width) / preview.width + '%',
                    height: (100 * layer.height) / preview.height + '%',
                  }}
                />
              ))}
              {status.latest?.reply?.text && (
                <p className="absolute bottom-2 left-2 right-2 rounded-md bg-background/90 p-3 text-body shadow-sm">
                  {status.latest.reply.text}
                </p>
              )}
            </div>
          )}
          <Field label={t(($) => $['debug-input'])}>
            <Input value={text} onChange={(e) => setText(e.target.value)} />
          </Field>
          <ActionRow>
            <Button
              disabled={busy || !text.trim()}
              variant="outline"
              onClick={() => run('inspect_context', { text }, true)}
            >
              {t(($) => $['debug-inspect'])}
            </Button>
            <Button
              disabled={busy || !text.trim() || !status.model}
              onClick={() => run('send_message', { text }, true)}
            >
              {t(($) => $['debug-send'])}
            </Button>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() => run('trigger_interaction', { action: 'hello' }, true)}
            >
              {t(($) => $['debug-greet'])}
            </Button>
            <Button
              disabled={busy || !status.latest?.id}
              variant="outline"
              onClick={() => run('get_trace', { id: status.latest?.id }, true)}
            >
              {t(($) => $['debug-trace'])}
            </Button>
            <Button
              disabled={busy}
              variant="outline"
              onClick={() =>
                act(async () => {
                  const result = await call('debug-replay-file');
                  if (!result.cancelled) setTrace(result);
                })
              }
            >
              {t(($) => $['debug-replay'])}
            </Button>
          </ActionRow>
          {!!status.peers?.length && (
            <Collapsible label={t(($) => $['debug-group'])}>
              <p className="text-body">{[status.name, ...status.peers.map((peer) => peer.name)].join(' / ')}</p>
              <Field label={t(($) => $['debug-topic'])}>
                <Input value={topic} onChange={(e) => setTopic(e.target.value)} />
              </Field>
              <ActionRow>
                <Button
                  disabled={busy || !topic.trim() || !text.trim()}
                  variant="outline"
                  onClick={() => run('group_test', { topic, text }, true)}
                >
                  {t(($) => $['debug-inspect'])}
                </Button>
                <Button
                  disabled={busy || !topic.trim() || !text.trim() || !status.model}
                  onClick={() => run('group_test', { topic, text, generate: true }, true)}
                >
                  {t(($) => $['debug-send'])}
                </Button>
              </ActionRow>
            </Collapsible>
          )}
          {!!voices.length && (
            <Collapsible label={t(($) => $['debug-voice'])}>
              <ActionRow>
                {voices.map((row) => (
                  <Button
                    key={row.kind + row.id}
                    disabled={busy}
                    variant="outline"
                    onClick={() =>
                      act(async () => {
                        const result = await call('debug-call', { name: 'get_voice', args: row });
                        setVoice('data:' + result.mimeType + ';base64,' + result.data);
                      })
                    }
                  >
                    {row.id}
                  </Button>
                ))}
              </ActionRow>
              {voice && <audio controls src={voice} aria-label={t(($) => $['debug-voice'])} />}
            </Collapsible>
          )}
          {trace !== undefined && (
            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md border p-3 text-xs">
              {JSON.stringify(trace, null, 2)}
            </pre>
          )}
        </div>
      )}
      {connectionError && (
        <p role="alert" className="text-destructive text-body">
          {t(($) => $['debug-error'])}
        </p>
      )}
    </Collapsible>
  );
}

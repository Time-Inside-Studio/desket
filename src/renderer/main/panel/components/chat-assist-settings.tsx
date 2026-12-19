import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Textarea } from '../../../shared/ui/textarea';

type AssistKind = 'title' | 'suggest' | 'complete';
type AssistSettings = Record<AssistKind, { enabled: boolean; model: string }>;
type AssistPrompts = Record<'global' | 'character', Record<AssistKind, string>>;
type AssistResponse = { settings?: AssistSettings; prompts?: AssistPrompts; error?: string };
type AssistApi = { companion: (command: string, input: unknown) => Promise<AssistResponse> };

export function ChatAssistSettings({ client }: { client?: AssistApi } = {}) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<AssistSettings | null>(null);
  const [prompts, setPrompts] = useState<AssistPrompts | null>(null);
  const [previous, setPrevious] = useState<AssistPrompts | null>(null);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const api: AssistApi = client ?? Reflect.get(window, 'desket');
  useEffect(() => {
    let active = true;
    api
      .companion('chat-assist', { kind: 'settings' })
      .then((result) => {
        if (!active) return;
        if (result.settings && result.prompts) {
          setSettings(result.settings);
          setPrompts(result.prompts);
          setPrevious(result.prompts);
        } else setStatus(result.error || t(($) => $['core-chat-assist-error']));
      })
      .catch(() => {
        if (active) setStatus(t(($) => $['core-chat-assist-error']));
      });
    return () => {
      active = false;
    };
  }, [api, t]);
  const labels = {
    title: t(($) => $['core-chat-assist-title']),
    suggest: t(($) => $['core-chat-assist-suggest']),
    complete: t(($) => $['core-chat-assist-complete']),
  };
  async function save() {
    if (!settings || !prompts || saving) return;
    setSaving(true);
    try {
      const result = await api.companion('chat-assist', { kind: 'save', settings, prompts, previous });
      if (result.error) setStatus(result.error);
      else {
        if (result.settings) setSettings(result.settings);
        if (result.prompts) { setPrompts(result.prompts); setPrevious(result.prompts); }
        window.dispatchEvent(new CustomEvent('chat-assist-saved', { detail: result.settings || settings }));
        setStatus(t(($) => $['core-chat-assist-saved']));
      }
    } catch {
      setStatus(t(($) => $['core-chat-assist-error']));
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="settings-content settings-form border-t border-border p-[15px_16px]">
      {settings && prompts &&
        (Object.keys(labels) as AssistKind[]).map((kind) => (
          <div key={kind} className="mb-4 flex flex-col gap-2">
            <label className="flex items-center gap-2">
              <Input
                type="checkbox"
                checked={settings[kind].enabled}
                onChange={(event) =>
                  setSettings({ ...settings, [kind]: { ...settings[kind], enabled: event.target.checked } })
                }
              />
              {labels[kind]}
            </label>
            {kind === 'complete' && <p className="text-xs text-muted-foreground">{t(($) => $['core-chat-assist-complete-privacy'])}</p>}
            <Input
              aria-label={`${labels[kind]}: ${t(($) => $['core-chat-assist-model'])}`}
              placeholder={t(($) => $['core-chat-assist-model'])}
              value={settings[kind].model}
              onChange={(event) =>
                setSettings({ ...settings, [kind]: { ...settings[kind], model: event.target.value } })
              }
              maxLength={500}
            />
            <label className="flex flex-col gap-1 text-sm">
              {t(($) => $['core-chat-assist-prompt-global'])}
              <Textarea
                aria-label={`${labels[kind]}: ${t(($) => $['core-chat-assist-prompt-global'])}`}
                value={prompts.global[kind]}
                maxLength={2000}
                rows={3}
                onChange={(event) => setPrompts({ ...prompts, global: { ...prompts.global, [kind]: event.target.value } })}
              />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              {t(($) => $['core-chat-assist-prompt-character'])}
              <Textarea
                aria-label={`${labels[kind]}: ${t(($) => $['core-chat-assist-prompt-character'])}`}
                value={prompts.character[kind]}
                maxLength={2000}
                rows={3}
                onChange={(event) => setPrompts({ ...prompts, character: { ...prompts.character, [kind]: event.target.value } })}
              />
            </label>
          </div>
        ))}
      <p className="mb-4 text-xs text-muted-foreground">{t(($) => $['core-chat-assist-prompt-help'])}</p>
      <Button type="button" className="primary" disabled={!settings || !prompts || saving} onClick={save}>
        {t(($) => $['core-chat-assist-save'])}
      </Button>
      <p role="status" className="help">
        {status}
      </p>
    </div>
  );
}

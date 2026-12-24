import { NativeSwitch } from '../../../shared/ui/switch';
import { Label } from '../../../shared/ui/label';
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
  const [guideMode, setGuideMode] = useState<'one' | 'two' | ''>('');
  const [guideUseMain, setGuideUseMain] = useState<'yes' | 'no' | ''>('');
  const [guidePrimary, setGuidePrimary] = useState('');
  const [guideSecondary, setGuideSecondary] = useState('');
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
        if (result.prompts) {
          setPrompts(result.prompts);
          setPrevious(result.prompts);
        }
        window.dispatchEvent(new CustomEvent('chat-assist-saved', { detail: result.settings || settings }));
        setStatus(t(($) => $['core-chat-assist-saved']));
      }
    } catch {
      setStatus(t(($) => $['core-chat-assist-error']));
    } finally {
      setSaving(false);
    }
  }
  function applyGuide() {
    if (!settings || !guideMode) return;
    const secondary = guideSecondary.trim();
    const primary = guidePrimary.trim();
    const useAssist = guideMode === 'two' || guideUseMain === 'yes';
    if (guideMode === 'one' && !guideUseMain) return;
    if (guideMode === 'two' && !secondary) return;
    const assistModel = guideMode === 'two' ? secondary : primary;
    setSettings({
      ...settings,
      title: { ...settings.title, enabled: useAssist, model: assistModel },
      suggest: { ...settings.suggest, enabled: useAssist, model: assistModel },
    });
    setStatus(t(($) => $['core-chat-assist-guide-applied']));
  }
  return (
    <div className="settings-form border-t border-border p-inset">
      <section className="mb-panel flex flex-col gap-control rounded-panel border border-border bg-muted/30 p-inset">
        <h3 className="text-body font-medium">{t(($) => $['core-chat-assist-guide-title'])}</h3>
        <p className="text-caption text-muted-foreground">{t(($) => $['core-chat-assist-guide-detail'])}</p>
        <Label className="flex flex-col items-stretch gap-tight text-body">
          {t(($) => $['core-chat-assist-guide-primary'])}
          <Input value={guidePrimary} onChange={(event) => setGuidePrimary(event.target.value)} maxLength={500} />
        </Label>
        <p className="text-body">{t(($) => $['core-chat-assist-guide-one-question'])}</p>
        <div className="flex flex-wrap gap-control">
          <Button type="button" variant={guideMode === 'one' ? 'default' : 'outline'} aria-pressed={guideMode === 'one'} onClick={() => setGuideMode('one')}>
            {t(($) => $['core-chat-assist-guide-yes'])}
          </Button>
          <Button type="button" variant={guideMode === 'two' ? 'default' : 'outline'} aria-pressed={guideMode === 'two'} onClick={() => setGuideMode('two')}>
            {t(($) => $['core-chat-assist-guide-no'])}
          </Button>
        </div>
        {guideMode === 'one' && (
          <>
            <p className="text-body">{t(($) => $['core-chat-assist-guide-use-main'])}</p>
            <div className="flex flex-wrap gap-control">
              <Button type="button" variant={guideUseMain === 'yes' ? 'default' : 'outline'} aria-pressed={guideUseMain === 'yes'} onClick={() => setGuideUseMain('yes')}>
                {t(($) => $['core-chat-assist-guide-yes'])}
              </Button>
              <Button type="button" variant={guideUseMain === 'no' ? 'default' : 'outline'} aria-pressed={guideUseMain === 'no'} onClick={() => setGuideUseMain('no')}>
                {t(($) => $['core-chat-assist-guide-no'])}
              </Button>
            </div>
          </>
        )}
        {guideMode === 'two' && (
          <Label className="flex flex-col items-stretch gap-tight text-body">
            {t(($) => $['core-chat-assist-guide-secondary'])}
            <Input value={guideSecondary} onChange={(event) => setGuideSecondary(event.target.value)} maxLength={500} />
            <span className="text-caption text-muted-foreground">{t(($) => $['core-chat-assist-guide-secondary-help'])}</span>
          </Label>
        )}
        <Button type="button" disabled={!settings || !guideMode || (guideMode === 'one' && !guideUseMain) || (guideMode === 'two' && !guideSecondary.trim())} onClick={applyGuide}>
          {t(($) => $['core-chat-assist-guide-apply'])}
        </Button>
      </section>
      {settings &&
        prompts &&
        (Object.keys(labels) as AssistKind[]).map((kind) => (
          <div key={kind} className="mb-panel flex flex-col gap-control">
            <Label className="flex items-center gap-control">
              <NativeSwitch
                checked={settings[kind].enabled}
                onChange={(event) =>
                  setSettings({ ...settings, [kind]: { ...settings[kind], enabled: event.target.checked } })
                }
              />
              {labels[kind]}
            </Label>
            {kind === 'complete' && (
              <p className="text-caption text-muted-foreground">{t(($) => $['core-chat-assist-complete-privacy'])}</p>
            )}
            <Input
              aria-label={`${labels[kind]}: ${t(($) => $['core-chat-assist-model'])}`}
              placeholder={t(($) => $['core-chat-assist-model'])}
              value={settings[kind].model}
              onChange={(event) =>
                setSettings({ ...settings, [kind]: { ...settings[kind], model: event.target.value } })
              }
              maxLength={500}
            />
            <Label className="flex flex-col items-stretch gap-tight text-body">
              {t(($) => $['core-chat-assist-prompt-global'])}
              <Textarea
                aria-label={`${labels[kind]}: ${t(($) => $['core-chat-assist-prompt-global'])}`}
                value={prompts.global[kind]}
                maxLength={2000}
                rows={3}
                onChange={(event) =>
                  setPrompts({ ...prompts, global: { ...prompts.global, [kind]: event.target.value } })
                }
              />
            </Label>
            <Label className="flex flex-col items-stretch gap-tight text-body">
              {t(($) => $['core-chat-assist-prompt-character'])}
              <Textarea
                aria-label={`${labels[kind]}: ${t(($) => $['core-chat-assist-prompt-character'])}`}
                value={prompts.character[kind]}
                maxLength={2000}
                rows={3}
                onChange={(event) =>
                  setPrompts({ ...prompts, character: { ...prompts.character, [kind]: event.target.value } })
                }
              />
            </Label>
          </div>
        ))}
      <p className="mb-panel text-caption text-muted-foreground">{t(($) => $['core-chat-assist-prompt-help'])}</p>
      <Button type="button" disabled={!settings || !prompts || saving} onClick={save}>
        {t(($) => $['core-chat-assist-save'])}
      </Button>
      <p role="status" className="mt-compact text-caption text-muted-foreground">
        {status}
      </p>
    </div>
  );
}

import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { Spotlight } from '../../../shared/ui/guide';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../shared/ui/select';
import { NativeSwitch } from '../../../shared/ui/switch';
import { Textarea } from '../../../shared/ui/textarea';

type AssistKind = 'title' | 'suggest' | 'complete';
type AssistSettings = Record<AssistKind, { enabled: boolean; model: string }>;
type AssistPrompts = Record<'global' | 'character', Record<AssistKind, string>>;
type ReplySpeeds = Record<'direct' | 'group', string>;
const defaultSpeeds: ReplySpeeds = { direct: 'normal', group: 'normal' };
type AssistResponse = { speeds?: ReplySpeeds; settings?: AssistSettings; prompts?: AssistPrompts; error?: string };
type AssistApi = { companion: (command: string, input: unknown) => Promise<AssistResponse> };
type ModelGuideStep = 'primary' | 'mode' | 'use-main' | 'secondary' | 'save';

export function ChatAssistSettings({ client }: { client?: AssistApi } = {}) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<AssistSettings | null>(null);
  const [prompts, setPrompts] = useState<AssistPrompts | null>(null);
  const [previous, setPrevious] = useState<AssistPrompts | null>(null);
  const [speeds, setSpeeds] = useState(defaultSpeeds);
  const [previousSpeeds, setPreviousSpeeds] = useState(defaultSpeeds);
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [guideStep, setGuideStep] = useState<ModelGuideStep | null>(null);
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
          setSpeeds(result.speeds ?? defaultSpeeds);
          setPreviousSpeeds(result.speeds ?? defaultSpeeds);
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
      const result = await api.companion('chat-assist', { kind: 'save', settings, prompts, previous, speeds, previousSpeeds });
      if (result.error) setStatus(result.error);
      else {
        if (result.settings) setSettings(result.settings);
        setPreviousSpeeds(result.speeds ?? speeds);
        if (result.prompts) {
          setPrompts(result.prompts);
          setPrevious(result.prompts);
        }
        window.dispatchEvent(new CustomEvent('chat-assist-saved', { detail: result.settings || settings }));
        setStatus(t(($) => $['core-chat-assist-saved']));
        if (guideStep === 'save') setGuideStep(null);
      }
    } catch {
      setStatus(t(($) => $['core-chat-assist-error']));
    } finally {
      setSaving(false);
    }
  }
  function applyGuide(mode: 'one' | 'two', useMain?: boolean) {
    if (!settings) return;
    const secondary = guideSecondary.trim();
    const primary = guidePrimary.trim();
    if (mode === 'two' && !secondary) return;
    const useAssist = mode === 'two' || !!useMain;
    const assistModel = mode === 'two' ? secondary : primary;
    setSettings({
      ...settings,
      title: { ...settings.title, enabled: useAssist, model: assistModel },
      suggest: { ...settings.suggest, enabled: useAssist, model: assistModel },
    });
    setStatus(t(($) => $['core-chat-assist-guide-applied']));
    setGuideStep('save');
  }

  const guideTarget =
    guideStep === 'secondary'
      ? '[data-guide-target="assist-title-model"]'
      : guideStep === 'use-main'
        ? '[data-guide-target="assist-suggest"]'
        : guideStep === 'save'
          ? '[data-guide-target="assist-save"]'
          : '[data-guide-target="assist-title"]';

  const guideTitle =
    guideStep === 'primary'
      ? `${t(($) => $['core-chat-assist-guide-title'])} 1/3`
      : guideStep === 'mode'
        ? `${t(($) => $['core-chat-assist-guide-title'])} 2/3`
        : guideStep === 'use-main' || guideStep === 'secondary'
          ? `${t(($) => $['core-chat-assist-guide-title'])} 3/3`
          : t(($) => $['core-chat-assist-guide-title']);

  return (
    <div className="settings-form border-t border-border p-inset">
      <div className="mb-panel flex flex-wrap items-center justify-between gap-control">
        <p className="m-0 text-caption text-muted-foreground">{t(($) => $['core-chat-assist-guide-detail'])}</p>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!settings}
          className="gap-tight"
          onClick={() => setGuideStep('primary')}
        >
          <Sparkles className="size-3.5" aria-hidden="true" />
          <span>{t(($) => $['core-chat-assist-guide-title'])}</span>
        </Button>
      </div>
      {settings && (
        <div className="mb-panel flex flex-col gap-control">
          {(['direct', 'group'] as const).map((key) => {
            const label = key === 'direct' ? t(($) => $['core-speed-direct']) : t(($) => $['core-speed-group']);
            return (
              <div key={key} className="flex items-center justify-between gap-control">
                <Label>{label}</Label>
                <Select value={speeds[key]} disabled={saving} onValueChange={(value) => setSpeeds({ ...speeds, [key]: value })}>
                  <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fast">{t(($) => $['core-speed-fast'])}</SelectItem>
                    <SelectItem value="normal">{t(($) => $['core-speed-normal'])}</SelectItem>
                    <SelectItem value="slow">{t(($) => $['core-speed-slow'])}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            );
          })}
          <p className="text-caption text-muted-foreground">{t(($) => $['core-speed-help'])}</p>
        </div>
      )}
      {settings &&
        prompts &&
        (Object.keys(labels) as AssistKind[]).map((kind) => (
          <div key={kind} data-guide-target={`assist-${kind}`} className="mb-panel flex flex-col gap-control">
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
              data-guide-target={`assist-${kind}-model`}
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
      <Button
        data-guide-target="assist-save"
        type="button"
        disabled={!settings || !prompts || saving}
        onClick={save}
      >
        {t(($) => $['core-chat-assist-save'])}
      </Button>
      <p role="status" className="mt-compact text-caption text-muted-foreground">
        {status}
      </p>

      {guideStep && settings && (
        <Spotlight
          key={`${guideStep}:${guideTarget}`}
          id="chat-assist-model-guide"
          target={guideTarget}
          title={guideTitle}
          onDismiss={() => setGuideStep(null)}
        >
          {guideStep === 'primary' && (
            <>
              <p className="m-0">{t(($) => $['core-chat-assist-guide-detail'])}</p>
              <Label className="flex flex-col items-stretch gap-tight text-body text-foreground">
                {t(($) => $['core-chat-assist-guide-primary'])}
                <Input
                  value={guidePrimary}
                  onChange={(event) => setGuidePrimary(event.target.value)}
                  maxLength={500}
                />
              </Label>
              <div className="flex justify-end gap-control">
                <Button type="button" size="sm" onClick={() => setGuideStep('mode')}>
                  {t(($) => $['core-guide-next'])}
                </Button>
              </div>
            </>
          )}
          {guideStep === 'mode' && (
            <>
              <p className="m-0 text-foreground">{t(($) => $['core-chat-assist-guide-one-question'])}</p>
              <div className="flex flex-wrap items-center justify-between gap-control">
                <Button type="button" size="sm" variant="ghost" onClick={() => setGuideStep('primary')}>
                  {t(($) => $['core-guide-prev'])}
                </Button>
                <div className="flex gap-control">
                  <Button type="button" size="sm" variant="outline" onClick={() => setGuideStep('secondary')}>
                    {t(($) => $['core-chat-assist-guide-no'])}
                  </Button>
                  <Button type="button" size="sm" onClick={() => setGuideStep('use-main')}>
                    {t(($) => $['core-chat-assist-guide-yes'])}
                  </Button>
                </div>
              </div>
            </>
          )}
          {guideStep === 'use-main' && (
            <>
              <p className="m-0 text-foreground">{t(($) => $['core-chat-assist-guide-use-main'])}</p>
              <div className="flex flex-wrap items-center justify-between gap-control">
                <Button type="button" size="sm" variant="ghost" onClick={() => setGuideStep('mode')}>
                  {t(($) => $['core-guide-prev'])}
                </Button>
                <div className="flex gap-control">
                  <Button type="button" size="sm" variant="outline" onClick={() => applyGuide('one', false)}>
                    {t(($) => $['core-chat-assist-guide-no'])}
                  </Button>
                  <Button type="button" size="sm" onClick={() => applyGuide('one', true)}>
                    {t(($) => $['core-chat-assist-guide-yes'])}
                  </Button>
                </div>
              </div>
            </>
          )}
          {guideStep === 'secondary' && (
            <>
              <Label className="flex flex-col items-stretch gap-tight text-body text-foreground">
                {t(($) => $['core-chat-assist-guide-secondary'])}
                <Input
                  value={guideSecondary}
                  onChange={(event) => setGuideSecondary(event.target.value)}
                  maxLength={500}
                />
                <span className="text-caption text-muted-foreground">
                  {t(($) => $['core-chat-assist-guide-secondary-help'])}
                </span>
              </Label>
              <div className="flex flex-wrap items-center justify-between gap-control">
                <Button type="button" size="sm" variant="ghost" onClick={() => setGuideStep('mode')}>
                  {t(($) => $['core-guide-prev'])}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={!guideSecondary.trim()}
                  onClick={() => applyGuide('two')}
                >
                  {t(($) => $['core-chat-assist-guide-apply'])}
                </Button>
              </div>
            </>
          )}
          {guideStep === 'save' && (
            <>
              <p className="m-0 text-foreground">{t(($) => $['core-chat-assist-guide-applied'])}</p>
              <div className="flex justify-end gap-control">
                <Button type="button" size="sm" variant="outline" onClick={() => setGuideStep(null)}>
                  {t(($) => $['core-guide-finish'])}
                </Button>
              </div>
            </>
          )}
        </Spotlight>
      )}
    </div>
  );
}

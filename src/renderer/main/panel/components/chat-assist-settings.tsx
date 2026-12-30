import { Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../../shared/ui/select';
import { NativeSwitch } from '../../../shared/ui/switch';
import { Textarea } from '../../../shared/ui/textarea';

type AssistKind = 'title' | 'suggest' | 'complete';
type AssistSettings = Record<AssistKind, { enabled: boolean; model: string }>;
type AssistPrompts = Record<'global' | 'character', Record<AssistKind, string>>;
type ReplySpeeds = Record<'direct' | 'group', string>;
const defaultSpeeds: ReplySpeeds = { direct: 'slow', group: 'slow' };
type AssistResponse = {
  speeds?: ReplySpeeds;
  settings?: AssistSettings;
  prompts?: AssistPrompts;
  primaryModel?: string;
  error?: string;
};
type AssistApi = { companion: (command: string, input: unknown) => Promise<AssistResponse> };

export function ChatAssistSettings({ client }: { client?: AssistApi } = {}) {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<AssistSettings | null>(null);
  const [prompts, setPrompts] = useState<AssistPrompts | null>(null);
  const [previous, setPrevious] = useState<AssistPrompts | null>(null);
  const [speeds, setSpeeds] = useState(defaultSpeeds);
  const [previousSpeeds, setPreviousSpeeds] = useState(defaultSpeeds);
  const [primaryModel, setPrimaryModel] = useState('');
  const [status, setStatus] = useState('');
  const [saving, setSaving] = useState(false);
  const [inquiryOpen, setInquiryOpen] = useState(false);
  const [pickingLight, setPickingLight] = useState(false);
  const [lightModelDraft, setLightModelDraft] = useState('');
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
          setPrimaryModel(result.primaryModel ?? '');
          if (!result.settings.title.enabled && !result.settings.suggest.enabled) {
            setInquiryOpen(true);
          }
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

  async function saveWith(nextSettings = settings) {
    if (!nextSettings || !prompts || saving) return;
    setSaving(true);
    try {
      const result = await api.companion('chat-assist', {
        kind: 'save',
        settings: nextSettings,
        prompts,
        previous,
        speeds,
        previousSpeeds,
      });
      if (result.error) setStatus(result.error);
      else {
        const applied = result.settings ?? nextSettings;
        setSettings(applied);
        setPreviousSpeeds(result.speeds ?? speeds);
        if (result.prompts) {
          setPrompts(result.prompts);
          setPrevious(result.prompts);
        }
        window.dispatchEvent(new CustomEvent('chat-assist-saved', { detail: applied }));
        setStatus(t(($) => $['core-chat-assist-saved']));
        setInquiryOpen(false);
        setPickingLight(false);
      }
    } catch {
      setStatus(t(($) => $['core-chat-assist-error']));
    } finally {
      setSaving(false);
    }
  }

  function applyInquiry(useLight: boolean) {
    if (!settings) return;
    const chosenModel = useLight ? lightModelDraft.trim() : '';
    if (useLight && !chosenModel) return;
    const nextSettings: AssistSettings = {
      ...settings,
      title: { ...settings.title, enabled: true, model: chosenModel },
      suggest: { ...settings.suggest, enabled: true, model: chosenModel },
    };
    setSettings(nextSettings);
    void saveWith(nextSettings);
  }

  return (
    <div className="settings-form border-t border-border p-inset">
      {settings && inquiryOpen ? (
        <div
          data-slot="chat-assist-proactive-inquiry"
          className="mb-panel grid gap-control rounded-panel border border-primary/35 bg-selection/55 p-panel"
        >
          <div className="flex items-start gap-control">
            <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <div className="grid min-w-0 gap-0.5">
              <strong className="text-body font-semibold text-foreground">
                {t(($) => $['core-chat-assist-guide-proactive-question'])}
              </strong>
              {primaryModel && (
                <span className="text-caption text-muted-foreground [overflow-wrap:anywhere]">
                  {t(($) => $['core-chat-assist-guide-current-primary'], { model: primaryModel })}
                </span>
              )}
            </div>
          </div>

          {pickingLight ? (
            <div className="grid gap-control">
              <Label className="flex flex-col items-stretch gap-tight text-body text-foreground">
                {t(($) => $['core-chat-assist-guide-secondary'])}
                <Input
                  value={lightModelDraft}
                  placeholder={t(($) => $['core-chat-assist-model'])}
                  onChange={(event) => setLightModelDraft(event.target.value)}
                  maxLength={500}
                />
                <span className="text-caption text-muted-foreground">
                  {t(($) => $['core-chat-assist-guide-secondary-help'])}
                </span>
              </Label>
              <div className="flex flex-wrap justify-end gap-control">
                <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={() => setPickingLight(false)}>
                  {t(($) => $['core-guide-prev'])}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={saving || !lightModelDraft.trim()}
                  onClick={() => applyInquiry(true)}
                >
                  {t(($) => $['core-chat-assist-guide-apply'])}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-control">
              <Button
                type="button"
                size="sm"
                disabled={saving}
                onClick={() => setPickingLight(true)}
              >
                {t(($) => $['core-chat-assist-guide-use-light-btn'])}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={saving}
                onClick={() => applyInquiry(false)}
              >
                {t(($) => $['core-chat-assist-guide-use-primary-btn'])}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                disabled={saving}
                onClick={() => setInquiryOpen(false)}
              >
                {t(($) => $['core-chat-assist-guide-skip-btn'])}
              </Button>
            </div>
          )}
        </div>
      ) : (
        <div className="mb-panel flex flex-wrap items-center justify-between gap-control">
          <p className="m-0 text-caption text-muted-foreground">{t(($) => $['core-chat-assist-guide-detail'])}</p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!settings}
            className="gap-tight"
            onClick={() => {
              setPickingLight(false);
              setInquiryOpen(true);
            }}
          >
            <Sparkles className="size-3.5" aria-hidden="true" />
            <span>{t(($) => $['core-chat-assist-guide-title'])}</span>
          </Button>
        </div>
      )}

      {settings && (
        <div className="mb-panel flex flex-col gap-control">
          <h3 className="m-0 text-sm font-medium">{t(($) => $['core-speed-style'])}</h3>
          {(['direct', 'group'] as const).map((key) => {
            const label = key === 'direct' ? t(($) => $['core-speed-direct']) : t(($) => $['core-speed-group']);
            return (
              <div key={key} className="flex items-center justify-between gap-control">
                <Label>{label}</Label>
                <Select
                  value={speeds[key]}
                  disabled={saving}
                  onValueChange={(value) => setSpeeds({ ...speeds, [key]: value })}
                >
                  <SelectTrigger aria-label={label}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="fast">{t(($) => $['core-speed-fast'])}</SelectItem>
                    <SelectItem value="slow">{t(($) => $['core-speed-slow'])}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            );
          })}
          <p className="text-caption whitespace-pre-line text-muted-foreground">{t(($) => $['core-speed-help'])}</p>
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
        onClick={() => void saveWith()}
      >
        {t(($) => $['core-chat-assist-save'])}
      </Button>
      <p role="status" className="mt-compact text-caption text-muted-foreground">
        {status}
      </p>
    </div>
  );
}

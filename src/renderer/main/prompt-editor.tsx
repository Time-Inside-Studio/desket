import { useCompanionText } from '../shared/companion-text';
import { Skeleton } from '../shared/ui/skeleton';
import { usePanelText } from '../shared/panel-text';
import { useState } from 'react';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { Label } from '../shared/ui/label';
import { Textarea } from '../shared/ui/textarea';

type Role = 'dialogue' | 'memory' | 'presentation';
type PromptSettings = {
  titles: Record<Role, string>;
  MAX_LENGTH: number;
  presets: Record<Role, { general: string; deepseek: string }>;
  resolve: (role: Role, value: string) => string;
};
type PromptApi = { promptRules: (role: Role) => Promise<{ error?: string; rules: string }> };
const counts = createWindowView<Partial<Record<Role, number>>>({});

export function attachPromptEditor(role: Role) {
  const input = document.querySelector<HTMLTextAreaElement>(`#${role}-prompt`);
  const update = () => counts.publish({ ...counts.read(), [role]: input.value.length });
  input.addEventListener('input', update);
  return {
    input,
    set(value: string) {
      input.value = window.DesketModelPrompts.resolve(role, value);
      update();
    },
  };
}

export function PromptEditor({ role }: { role: Role }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  const [rules, setRules] = useState<{ state: 'empty' | 'loading' | 'failed' | 'content'; text?: string }>({
    state: 'empty',
  });
  const count = counts.useSnapshot()[role] ?? 0;
  const settings = window.DesketModelPrompts;
  if (!settings) return null;

  async function readRules() {
    const api = (window as Window & { desket?: PromptApi }).desket;
    setRules({ state: 'loading' });
    try {
      const result = await api.promptRules(role);
      setRules({ state: 'content', text: result.error || result.rules });
    } catch {
      setRules({ state: 'failed' });
    }
  }

  function fill(preset: 'general' | 'deepseek') {
    const input = document.querySelector<HTMLTextAreaElement>(`#${role}-prompt`);
    input.value = settings.presets[role][preset];
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  return (
    <div
      className="settings-subcard prompt-editor m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
      data-prompt-role={role}
    >
      <Label>
        {text(($) => $['panel-prompt'], {
          role: text(
            role === 'dialogue'
              ? ($) => $['panel-text-chat']
              : role === 'presentation'
                ? ($) => $['panel-character-presentation-planning']
                : ($) => $['panel-memory-summary'],
          ),
        })}
        <Textarea
          name="prompt"
          id={`${role}-prompt`}
          rows={5}
          maxLength={settings.MAX_LENGTH}
          placeholder={__companionText(($) => $['companion-leave-blank-to-use-the-general-preset'])}
        />
      </Label>
      <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground" aria-live="polite">
        {text(
          ($) =>
            $[
              'panel-characters-fixed-output-rules-are-maintained-by-the-application-leave-blank-to-use-the-general-preset-save-to-apply'
            ],
          {
            count,
            max: settings.MAX_LENGTH,
          },
        )}
      </p>
      <Button
        type="button"
        variant="ghost"
        className="text-button"
        data-preset="general"
        onClick={() => fill('general')}
      >
        {__companionText(($) => $['companion-use-general-preset'])}
      </Button>
      <Button
        type="button"
        variant="ghost"
        className="text-button"
        data-preset="deepseek"
        onClick={() => fill('deepseek')}
      >
        {__companionText(($) => $['companion-use-deepseek-preset'])}
      </Button>
      <details
        onToggle={(event) => {
          if (event.currentTarget.open) void readRules();
        }}
      >
        <summary>{__companionText(($) => $['companion-view-current-fixed-rules-read-only'])}</summary>
        <pre className="max-h-[320px] overflow-auto whitespace-pre-wrap [font:inherit] [overflow-wrap:anywhere]">
          {rules.state === 'loading'
            ? <Skeleton label={text(($) => $['panel-loading-current-rules'])} />
            : rules.state === 'failed'
              ? text(($) => $['panel-could-not-load-rules-collapse-and-reopen-to-retry'])
              : rules.text}
        </pre>
      </details>
    </div>
  );
}

declare global {
  interface Window {
    DesketModelPrompts: PromptSettings;
    attachPromptEditor: typeof attachPromptEditor;
  }
}

import { Check } from 'lucide-react';
import { Button } from '../shared/ui/button';
import { createWindowView } from '../shared/window-view';

type Choice = { value: string; label: string; disabled: boolean };
type Field = { options: Choice[]; value: string };
const wardrobe = createWindowView<Record<string, Field>>({});

export function SceneWardrobeField({ id, label }: { id: string; label: string }) {
  const field = wardrobe.useSnapshot()[id];
  return (
    <div role="group" aria-label={label} hidden={!field?.options.length} className="scene-wardrobe-field">
      <span>{label}</span>
      <div className="scene-wardrobe-options">
        {field?.options.map(({ value, label, disabled }) => (
          <Button
            key={value}
            type="button"
            size="sm"
            variant="outline"
            aria-pressed={value === field.value}
            disabled={disabled}
            onClick={() => {
              const select = document.getElementById(id) as HTMLSelectElement;
              if (select.value === value) return;
              select.value = value;
              select.dispatchEvent(new Event('change', { bubbles: true }));
            }}
          >
            {value === field.value && <Check aria-hidden="true" />}
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

function refreshSceneWardrobe() {
  const controls = document.querySelectorAll<HTMLSelectElement>('#appearance select');
  const busy = document.getElementById('appearance')?.getAttribute('aria-busy') === 'true';
  wardrobe.publish(
    Object.fromEntries(
      Array.from(controls, (control) => [
        control.id,
        {
          value: control.value,
          options: control.parentElement?.hidden
            ? []
            : Array.from(control.options)
                .filter((option) => !option.hidden)
                .map((option) => ({
                  value: option.value,
                  label: option.text,
                  disabled: option.disabled || busy,
                })),
        },
      ]),
    ),
  );
}

window.refreshSceneWardrobe = refreshSceneWardrobe;

declare global {
  interface Window {
    refreshSceneWardrobe?: typeof refreshSceneWardrobe;
  }
}

import { Check } from 'lucide-react';
import { Button } from '../shared/ui/button';
import { NativeSelect } from '../shared/ui/native-select';
import { Toolbar } from '../shared/ui/page-layout';
import { WindowOptions } from '../shared/window-options';
import { createWindowView } from '../shared/window-view';

type Choice = { value: string; label: string; disabled: boolean };
type Field = { options: Choice[]; value: string };
const wardrobe = createWindowView<Record<string, Field>>({});

export function SceneWardrobeField({ id, label }: { id: string; label: string }) {
  const field = wardrobe.useSnapshot()[id];
  return (
    <>
      {/* The appearance controller updates the select and toggles its parent independently. */}
      <div>
        <NativeSelect id={id} hidden aria-hidden="true">
          <WindowOptions id={id} />
        </NativeSelect>
      </div>
      <div role="group" aria-label={label} hidden={!field?.options.length} className="mb-field grid gap-compact">
        <span className="text-caption text-muted-foreground">{label}</span>
        <Toolbar className="gap-compact">
          {field?.options.map(({ value, label, disabled }) => (
            <Button
              key={value}
              type="button"
              size="compact"
              variant="outline"
              className="h-auto max-w-full whitespace-normal aria-pressed:border-primary aria-pressed:bg-selection aria-pressed:text-primary"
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
        </Toolbar>
      </div>
    </>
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

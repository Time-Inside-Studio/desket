import { useCompanionText } from '../shared/companion-text';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';

const groups = [
  [($) => $['companion-head'], ['ears', 'crown', 'nose', 'chin', 'occiput']],
  [($) => $['companion-body'], ['torso', 'chest', 'nipples', 'abdomen', 'groin', 'back', 'buttocks']],
  [($) => $['companion-limbs-and-tail'], ['hand', 'legs', 'feet', 'tail']],
] as const;
type Parts = {
  labels: Record<string, string>;
  available: string[];
  hidden: (part: string) => boolean;
  enabled: boolean;
  interact: (part: string) => void;
};
export const interactionParts = createWindowView<Parts | null>(null);

export function InteractionParts() {
  const __companionText = useCompanionText();
  const state = interactionParts.useSnapshot();
  return (
    <div id="panel-parts" className="part-groups">
      {state &&
        groups.map(([title, parts], index) => (
          <div className="part-group" key={index}>
            <h3>{__companionText(title)}</h3>
            <div className="part-grid grid gap-control">
              {parts.map((part: string) => {
                const label = state.labels[part];
                return (
                  <Button
                    key={part}
                    variant="outline"
                    size="compact"
                    className="h-auto min-w-0 px-tight py-compact whitespace-normal"
                    type="button"
                    data-part={part}
                    aria-label={__companionText(($) => $['companion-interact-with'], { label })}
                    title={
                      state.enabled
                        ? __companionText(($) => $['companion-interaction'], { label })
                        : __companionText(
                            ($) => $['companion-the-local-interaction-plugin-is-disabled-enable-it-in-plugins'],
                          )
                    }
                    hidden={state.hidden(part)}
                    disabled={!state.enabled || !state.available.includes(part)}
                    onClick={() => state.interact(part)}
                  >
                    {label}
                  </Button>
                );
              })}
            </div>
          </div>
        ))}
    </div>
  );
}

declare global {
  interface Window {
    renderInteractionParts: typeof interactionParts.publish;
  }
}

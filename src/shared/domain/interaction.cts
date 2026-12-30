import { createInteractionRegions, type InteractionRules } from '../core/interaction-regions';

declare const desketCommonJS: boolean;
type InteractionOptions = { rules?: InteractionRules };
type InteractionButton = { dataset: { part?: string }; hidden: boolean; disabled: boolean };

function createInteraction({ rules }: InteractionOptions = {}) {
  const context = createInteractionRegions(rules);
  function updateButtons(container: { querySelectorAll(selectors: string): InteractionButton[] }, pose: string) {
    const back = pose.startsWith('back-'),
      available = context.availableParts(pose);
    container.querySelectorAll('[data-part]').forEach((button) => {
      const part = button.dataset.part || '';
      button.hidden = context.hiddenPart(part, back);
      button.disabled = !available.includes(part);
    });
  }
  return { ...context, updateButtons };
}

let legacy: ReturnType<typeof createInteraction> | undefined;
function initializeLegacy(options: InteractionOptions) {
  const next = createInteraction(options);
  legacy?.dispose();
  legacy = next;
  return next;
}
function current() {
  return (
    legacy ??
    initializeLegacy({
      rules: desketCommonJS ? require('./character-pack.cjs').active().read('interactionRules') : undefined,
    })
  );
}
const api = { createInteraction, initializeLegacy };
const shape = createInteraction();
for (const key of Object.keys(shape) as (keyof typeof shape)[]) {
  Object.defineProperty(api, key, { enumerable: true, get: () => current()[key] });
}
shape.dispose();
module.exports = api;

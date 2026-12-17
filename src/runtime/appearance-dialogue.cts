import { createAppearanceDialogue } from '../shared/core/appearance-dialogue';
export { createAppearanceDialogue };
let legacy;
export function reply(...args: Parameters<ReturnType<typeof createAppearanceDialogue>['reply']>) {
  legacy ||= createAppearanceDialogue({ composition: require('./composition.js'), substates: require('./substate-catalog.cjs') });
  return legacy.reply(...args);
}

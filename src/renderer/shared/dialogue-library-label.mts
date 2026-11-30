import type { DialogueSelector, DialogueTranslate } from './dialogue-library-text';

type Combo = {
  label: string;
  scope: string;
  scene?: string;
  outfit?: string;
  helmet?: boolean;
  display?: {
    scene: string;
    outfit: string;
    pose: string;
    localized?: Record<string, { outfit?: string; pose?: string }>;
  };
};
type Text = DialogueTranslate;

export function localizedDialogueCombo(combo: Combo, language: string, text: Text) {
  if (combo.scope === 'edge') return text(($) => $['dialogue-screen-edge-interactions-all-outfits']);
  if (!combo.display) return combo.label;
  const translated = combo.display.localized?.[language];
  const scenes: Record<string, DialogueSelector> = {
    work: ($) => $['dialogue-worksite'],
    break: ($) => $['dialogue-worksite-break-room'],
    home: ($) => $['dialogue-home'],
    festival: ($) => $['dialogue-festival'],
    bath: ($) => $['dialogue-bathroom'],
  };
  return text(($) => $['dialogue-message'], {
    scene: combo.scene && Object.hasOwn(scenes, combo.scene) ? text(scenes[combo.scene]) : combo.display.scene,
    outfit: translated?.outfit || combo.display.outfit,
    helmet:
      combo.outfit === 'work'
        ? ' · ' + text(combo.helmet ? ($) => $['dialogue-helmet'] : ($) => $['dialogue-helmet-off'])
        : '',
    pose: translated?.pose || combo.display.pose,
  });
}

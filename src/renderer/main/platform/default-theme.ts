import plugin from 'tailwindcss/plugin';
import { accentProperties, deriveThemePalettePair } from './theme-palette';

// Unified default theme color across PC, Android, and iOS (Warm Charcoal).
export const defaultThemeLightAccent = '#3B322C';
export const defaultThemeDarkAccent = '#DDD2C4';

export default plugin(({ addBase }) => {
  const palette = deriveThemePalettePair(defaultThemeLightAccent, defaultThemeDarkAccent);
  if (!palette) throw new Error('The default theme accents must be six-digit hex colors.');

  addBase({
    ':root': accentProperties(palette.light),
    ":root[data-platform-appearance='dark']": accentProperties(palette.dark),
  });
});

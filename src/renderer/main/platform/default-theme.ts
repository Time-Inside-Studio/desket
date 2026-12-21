import plugin from 'tailwindcss/plugin';
import { accentProperties, deriveThemePalettePair } from './theme-palette';

// Unified default theme color across PC, Android, and iOS (Desket Indigo).
export const defaultThemeLightAccent = '#4849CD';
export const defaultThemeDarkAccent = '#A6ACFF';

export default plugin(({ addBase }) => {
  const palette = deriveThemePalettePair(defaultThemeLightAccent, defaultThemeDarkAccent);
  if (!palette) throw new Error('The default theme accents must be six-digit hex colors.');

  addBase({
    ':root': accentProperties(palette.light),
    ":root[data-platform-appearance='dark']": accentProperties(palette.dark),
  });
});

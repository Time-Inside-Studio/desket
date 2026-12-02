import plugin from 'tailwindcss/plugin';
import { accentProperties, deriveThemePalette } from './theme-palette';

// Edit this sRGB hex color to regenerate the default palette for both modes.
const defaultThemeAccent = '#0088ff';

export default plugin(({ addBase }) => {
  const palette = deriveThemePalette(defaultThemeAccent, undefined);
  if (!palette) throw new Error('The default theme accent must be a six-digit hex color.');

  addBase({
    ':root': accentProperties(palette.light),
    ":root[data-platform-appearance='dark']": accentProperties(palette.dark),
  });
});

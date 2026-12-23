type RGB = [number, number, number];
type Lab = [number, number, number];

const hexColor = /^#[a-f\d]{6}$/i;
const black: RGB = [0, 0, 0];
const white: RGB = [1, 1, 1];
const minimumTextContrast = 4.5;

export function normalizeHex(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const candidate = trimmed.startsWith('#') ? trimmed : `#${trimmed}`;
  if (/^#[a-f\d]{3}$/i.test(candidate)) {
    const [, r, g, b] = candidate;
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return hexColor.test(candidate) ? candidate.toUpperCase() : null;
}

function rgb(hex: string): RGB {
  const value = Number.parseInt(hex.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255].map((channel) => channel / 255) as RGB;
}

function linearize(channel: number) {
  return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
}

function luminance(color: RGB) {
  const [red, green, blue] = color.map(linearize);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first: RGB, second: RGB) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function toLab(color: RGB): Lab {
  const [red, green, blue] = color.map(linearize);
  const l = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const m = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const s = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

function fromLab([lightness, a, b]: Lab): RGB {
  const l = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

function tone(seed: Lab, lightness: number, maxChroma = 0.16): RGB {
  const [, a, b] = seed;
  // Scaling both axes preserves OKLCH hue while reducing chroma to fit sRGB.
  let high = Math.min(1, maxChroma / Math.hypot(a, b));
  let low = 0;
  let color = fromLab([lightness, a * high, b * high]);
  if (color.some((channel) => channel < 0 || channel > 1)) {
    for (let step = 0; step < 14; step++) {
      const scale = (low + high) / 2;
      const candidate = fromLab([lightness, a * scale, b * scale]);
      if (candidate.every((channel) => channel >= 0 && channel <= 1)) low = scale;
      else high = scale;
    }
    color = fromLab([lightness, a * low, b * low]);
  }
  return color.map((channel) => {
    const encoded = channel <= 0.0031308 ? 12.92 * channel : 1.055 * channel ** (1 / 2.4) - 0.055;
    return Math.round(Math.min(1, Math.max(0, encoded)) * 255) / 255;
  }) as RGB;
}

function hex(color: RGB) {
  return (
    '#' +
    color
      .map((channel) =>
        Math.round(channel * 255)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}

function mix(first: RGB, second: RGB, amount: number): RGB {
  return first.map((channel, index) => channel * amount + second[index] * (1 - amount)) as RGB;
}

function palette(seed: Lab, background: RGB, card: RGB, dark: boolean) {
  const backgroundLightness = toLab(background)[0];
  const foregroundExtreme = contrast(black, background) >= contrast(white, background) ? black : white;
  const direction = foregroundExtreme === black ? -1 : 1;
  const selectionTint = tone(seed, backgroundLightness + direction * (dark ? 0.1 : 0.02), dark ? 0.035 : 0.018);
  const selection = contrast(foregroundExtreme, selectionTint) >= minimumTextContrast ? selectionTint : background;
  const primarySurfaces = [background, selection];
  if (contrast(foregroundExtreme, card) >= minimumTextContrast) primarySurfaces.push(card);

  let primary = foregroundExtreme;
  const preferredLightness = direction < 0 ? 0.51 : 0.78;
  for (let step = 0; step < 80; step++) {
    const lightness = preferredLightness + direction * step * 0.01;
    if (lightness <= 0 || lightness >= 1) break;
    const candidate = tone(seed, lightness);
    if (primarySurfaces.every((surface) => contrast(candidate, surface) >= minimumTextContrast)) {
      primary = candidate;
      break;
    }
  }

  const primaryForeground = contrast(black, primary) >= contrast(white, primary) ? black : white;
  let fillLightness = dark ? 0.69 : 0.55;
  let fill = tone(seed, fillLightness);
  // The light theme pairs white text with a solid accent color in both button states.
  while (!dark && contrast(white, fill) < minimumTextContrast) {
    fillLightness -= 0.01;
    fill = tone(seed, fillLightness);
  }
  const filledText = tone(seed, 0.19);
  const fillForeground = !dark ? white : contrast(fill, filledText) >= minimumTextContrast ? filledText : black;
  const hover = tone(seed, dark ? 0.75 : fillLightness - 0.05);
  return {
    primary: hex(primary),
    primaryForeground: hex(primaryForeground),
    fill: hex(fill),
    fillForeground: hex(fillForeground),
    hover: hex(contrast(hover, fillForeground) >= minimumTextContrast ? hover : fill),
    selection: hex(selection),
  };
}

export function accentProperties(colors: ReturnType<typeof palette>) {
  return {
    '--primary': colors.primary,
    '--primary-foreground': colors.primaryForeground,
    '--primary-fill': colors.fill,
    '--primary-fill-foreground': colors.fillForeground,
    '--primary-fill-hover': colors.hover,
    '--selection': colors.selection,
  };
}

function paletteForExplicitAccent(accentHex: string, background: RGB, card: RGB, dark: boolean) {
  const inputRgb = rgb(accentHex);
  const seed = toLab(inputRgb);
  const chroma = Math.hypot(seed[1], seed[2]);
  const achromatic = chroma < 0.015;
  const backgroundLightness = toLab(background)[0];
  const foregroundExtreme = contrast(black, background) >= contrast(white, background) ? black : white;
  const direction = foregroundExtreme === black ? -1 : 1;
  const selectionTint = tone(
    seed,
    backgroundLightness + direction * (dark ? 0.1 : 0.03),
    achromatic ? 0.006 : dark ? 0.035 : 0.018,
  );
  const selection = contrast(foregroundExtreme, selectionTint) >= minimumTextContrast ? selectionTint : background;
  const primarySurfaces = [background, selection];
  if (contrast(foregroundExtreme, card) >= minimumTextContrast) primarySurfaces.push(card);

  let primary = inputRgb;
  if (!primarySurfaces.every((surface) => contrast(primary, surface) >= minimumTextContrast)) {
    primary = foregroundExtreme;
    const preferredLightness = achromatic ? (dark ? 0.94 : 0.22) : direction < 0 ? 0.51 : 0.78;
    for (let step = 0; step < 80; step++) {
      const lightness = preferredLightness + direction * step * 0.01;
      if (lightness <= 0 || lightness >= 1) break;
      const candidate = tone(seed, lightness, achromatic ? 0.01 : 0.16);
      if (primarySurfaces.every((surface) => contrast(candidate, surface) >= minimumTextContrast)) {
        primary = candidate;
        break;
      }
    }
  }

  const primaryForeground = contrast(black, primary) >= contrast(white, primary) ? black : white;
  let fill = inputRgb;
  let fillLightness = toLab(fill)[0];
  if (!dark) {
    if (contrast(white, fill) < minimumTextContrast) {
      fillLightness = Math.min(fillLightness, 0.55);
      fill = tone(seed, fillLightness, achromatic ? 0.01 : 0.18);
      while (fillLightness > 0.05 && contrast(white, fill) < minimumTextContrast) {
        fillLightness -= 0.01;
        fill = tone(seed, fillLightness, achromatic ? 0.01 : 0.18);
      }
    }
  } else {
    const darkTextCandidate = achromatic ? black : tone(seed, 0.19);
    const preferredFg = contrast(fill, darkTextCandidate) >= minimumTextContrast ? darkTextCandidate : black;
    if (contrast(fill, preferredFg) < minimumTextContrast) {
      fillLightness = Math.max(fillLightness, 0.69);
      fill = tone(seed, fillLightness, achromatic ? 0.01 : 0.16);
      while (fillLightness < 0.96 && contrast(fill, preferredFg) < minimumTextContrast) {
        fillLightness += 0.01;
        fill = tone(seed, fillLightness, achromatic ? 0.01 : 0.16);
      }
    }
  }

  const filledText = achromatic ? black : tone(seed, 0.19);
  const fillForeground = !dark
    ? contrast(white, fill) >= contrast(black, fill)
      ? white
      : black
    : contrast(fill, filledText) >= minimumTextContrast
      ? filledText
      : contrast(black, fill) >= contrast(white, fill)
        ? black
        : white;

  const hoverDelta = dark ? (fillLightness > 0.85 ? -0.07 : 0.06) : fillLightness < 0.3 ? 0.08 : -0.05;
  const hoverLightness = Math.min(0.98, Math.max(0.05, fillLightness + hoverDelta));
  let hover = tone(seed, hoverLightness, achromatic ? 0.01 : 0.18);
  if (contrast(hover, fillForeground) < minimumTextContrast || hex(hover) === hex(fill)) {
    const fallbackLightness = Math.min(0.98, Math.max(0.05, fillLightness - hoverDelta));
    const fallbackHover = tone(seed, fallbackLightness, achromatic ? 0.01 : 0.18);
    if (contrast(fallbackHover, fillForeground) >= minimumTextContrast) hover = fallbackHover;
  }

  return {
    primary: hex(primary),
    primaryForeground: hex(primaryForeground),
    fill: hex(fill),
    fillForeground: hex(fillForeground),
    hover: hex(contrast(hover, fillForeground) >= minimumTextContrast ? hover : fill),
    selection: hex(selection),
  };
}

export function deriveCounterpartAccent(accent: unknown, targetMode: 'light' | 'dark'): string | null {
  const normalized = normalizeHex(accent);
  if (!normalized) return null;
  const seed = toLab(rgb(normalized));
  const chroma = Math.hypot(seed[1], seed[2]);
  const achromatic = chroma < 0.015;
  const dark = targetMode === 'dark';
  const surfaces = dark ? [rgb('#18181c'), rgb('#29292f')] : [rgb('#f4f4f6'), rgb('#ffffff')];
  if (achromatic) {
    return hex(tone(seed, dark ? 0.96 : 0.21, 0.008)).toUpperCase();
  }
  const preferredLightness = dark ? 0.78 : 0.5;
  const stepDir = dark ? 1 : -1;
  const maxChroma = dark ? 0.15 : 0.18;
  for (let step = 0; step < 80; step++) {
    const lightness = preferredLightness + stepDir * step * 0.01;
    if (lightness <= 0.05 || lightness >= 0.98) break;
    const candidate = tone(seed, lightness, maxChroma);
    if (surfaces.every((surface) => contrast(candidate, surface) >= minimumTextContrast)) {
      return hex(candidate).toUpperCase();
    }
  }
  return dark ? '#DDD2C4' : '#3B322C';
}

export function deriveThemePalettePair(lightAccent: unknown, darkAccent: unknown) {
  const lightHex = normalizeHex(lightAccent);
  const darkHex = normalizeHex(darkAccent);
  if (!lightHex || !darkHex) return null;
  return {
    light: paletteForExplicitAccent(lightHex, rgb('#f4f4f6'), rgb('#ffffff'), false),
    dark: paletteForExplicitAccent(darkHex, rgb('#18181c'), rgb('#29292f'), true),
  };
}

export function deriveThemePalette(accent: unknown, background: unknown, surface?: string) {
  if (typeof accent !== 'string' || !hexColor.test(accent)) return null;
  const seed = toLab(rgb(accent));
  const customBackground = typeof background === 'string' && hexColor.test(background) ? rgb(background) : null;
  const darkBackground = rgb('#18181c');
  const paper = surface === 'paper';
  const worksite = surface === 'worksite';
  // The dark background blend matches ThemeScope. Paper supplies its own dark background.
  return {
    light: palette(
      seed,
      customBackground ?? rgb('#f4f4f6'),
      rgb(worksite ? '#fffbf0' : paper ? '#fffcf3' : '#ffffff'),
      false,
    ),
    dark: palette(
      seed,
      paper ? rgb('#302a22') : customBackground ? mix(customBackground, darkBackground, 0.1) : darkBackground,
      rgb(worksite || paper ? '#302a22' : '#29292f'),
      true,
    ),
  };
}

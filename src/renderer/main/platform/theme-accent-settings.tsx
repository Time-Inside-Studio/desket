import { useEffect, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Check, Moon, Palette, RotateCcw, Sparkles, Sun } from 'lucide-react';
import { Button } from '../../shared/ui/button';
import { cn } from '../../shared/ui/utils';
import { deriveCounterpartAccent, deriveThemePalettePair, normalizeHex } from './theme-palette';
import {
  DEFAULT_THEME_ACCENT_PREFERENCE,
  THEME_ACCENT_PRESETS,
  readThemeAccent,
  resolveThemeAccentPair,
  subscribeThemeAccent,
  writeThemeAccent,
  type AppearanceMode,
  type ThemeAccentPreference,
} from '../../shared/theme-accent';

function DualColorSwatch({
  light,
  dark,
  rainbow = false,
}: {
  light: string;
  dark: string;
  rainbow?: boolean;
}) {
  const clipId = useId();
  if (rainbow) {
    return (
      <span
        className="relative inline-block size-6 shrink-0 rounded-full ring-1 ring-inset ring-foreground/15"
        style={{
          background:
            'conic-gradient(from 0deg, #4849CD, #0369A1, #047857, #B45309, #BE123C, #7C3AED, #4849CD)',
        }}
        aria-hidden="true"
      />
    );
  }
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-6 shrink-0 text-foreground"
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <circle cx="12" cy="12" r="11.5" />
        </clipPath>
      </defs>
      <g clipPath={`url(#${clipId})`}>
        <rect x="0" y="0" width="24" height="24" fill={light} />
        <polygon points="24,0 24,24 0,24" fill={dark} />
      </g>
      <circle
        cx="12"
        cy="12"
        r="11"
        fill="none"
        stroke="currentColor"
        strokeOpacity="0.16"
        strokeWidth="1"
      />
    </svg>
  );
}

function ColorInputRow({
  label,
  icon,
  hex,
  readOnly,
  onChange,
  onAutoDerive,
  autoDeriveLabel,
}: {
  label: string;
  icon: 'light' | 'dark';
  hex: string;
  readOnly?: boolean;
  onChange?: (nextHex: string) => void;
  onAutoDerive?: () => void;
  autoDeriveLabel?: string;
}) {
  const [draft, setDraft] = useState(hex);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(hex);
  }, [hex, focused]);

  const commitDraft = (raw: string) => {
    const valid = normalizeHex(raw);
    if (valid) {
      setDraft(valid);
      onChange?.(valid);
    } else {
      setDraft(hex);
    }
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-control rounded-control border border-border bg-background/60 px-field py-compact">
      <div className="flex items-center gap-control">
        <span className="inline-flex size-6 items-center justify-center rounded-full bg-secondary text-muted-foreground">
          {icon === 'light' ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
        </span>
        <span className="text-body font-medium text-foreground">{label}</span>
      </div>
      <div className="flex items-center gap-control">
        {readOnly ? (
          <span
            className="inline-block size-7 rounded-control ring-1 ring-inset ring-foreground/15"
            style={{ backgroundColor: hex }}
            aria-hidden="true"
          />
        ) : (
          <label className="relative inline-flex size-7 cursor-pointer items-center justify-center overflow-hidden rounded-control ring-1 ring-inset ring-foreground/15">
            <input
              type="color"
              aria-label={label}
              value={hex.toLowerCase()}
              onChange={(event) => {
                const next = normalizeHex(event.target.value);
                if (next) {
                  setDraft(next);
                  onChange?.(next);
                }
              }}
              className="absolute inset-0 size-full cursor-pointer opacity-0"
            />
            <span className="size-full" style={{ backgroundColor: hex }} />
          </label>
        )}
        <input
          type="text"
          value={draft}
          readOnly={readOnly}
          spellCheck={false}
          maxLength={7}
          aria-label={`${label} Hex`}
          onFocus={() => setFocused(true)}
          onBlur={() => {
            setFocused(false);
            if (!readOnly) commitDraft(draft);
          }}
          onChange={(event) => {
            if (readOnly) return;
            const value = event.target.value;
            setDraft(value);
            const valid = normalizeHex(value);
            if (valid && (value.trim().length === 7 || (value.trim().length === 6 && !value.trim().startsWith('#')))) {
              onChange?.(valid);
            }
          }}
          onKeyDown={(event) => {
            if (!readOnly && event.key === 'Enter') {
              event.preventDefault();
              commitDraft(draft);
            }
          }}
          className={cn(
            'h-7 w-24 rounded-control border border-border bg-card px-2 font-mono text-caption text-foreground uppercase focus:outline-none focus:ring-2 focus:ring-ring',
            readOnly && 'cursor-default text-muted-foreground',
          )}
        />
        {onAutoDerive && autoDeriveLabel && (
          <Button type="button" variant="ghost" size="sm" className="h-7 px-2 text-caption" onClick={onAutoDerive}>
            <Sparkles className="size-3" />
            {autoDeriveLabel}
          </Button>
        )}
      </div>
    </div>
  );
}

export function ThemeAccentSettings() {
  const { i18n } = useTranslation();
  const isEn = i18n.language.toLowerCase().startsWith('en');
  const [pref, setPref] = useState<ThemeAccentPreference>(readThemeAccent);

  useEffect(() => subscribeThemeAccent(() => setPref(readThemeAccent())), []);

  const update = (patch: Partial<ThemeAccentPreference>) => {
    const next = writeThemeAccent({ ...pref, ...patch });
    setPref(next);
  };

  const resolvedPair = useMemo(() => resolveThemeAccentPair(pref), [pref]);
  const derivedPalette = useMemo(
    () => deriveThemePalettePair(resolvedPair.light, resolvedPair.dark),
    [resolvedPair.light, resolvedPair.dark],
  );

  const isDefault = pref.mode === 'preset' && pref.presetId === 'default';

  const enterCustom = (anchor?: AppearanceMode) => {
    const currentPair = resolveThemeAccentPair(pref);
    const activeDark = typeof document !== 'undefined' && document.documentElement.dataset.platformAppearance === 'dark';
    update({
      mode: 'custom',
      customLight: pref.mode === 'custom' ? pref.customLight : currentPair.light,
      customDark: pref.mode === 'custom' ? pref.customDark : currentPair.dark,
      customAnchor: anchor ?? (pref.mode === 'custom' ? pref.customAnchor : activeDark ? 'dark' : 'light'),
    });
  };

  return (
    <section
      id="theme-accent-settings"
      className="settings-section-card mt-panel min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
    >
      <div className="mb-field flex flex-wrap items-start justify-between gap-control">
        <div className="settings-section-heading">
          <h3 className="flex items-center gap-compact font-semibold tracking-tight">
            <Palette className="size-4 shrink-0 text-primary" />
            {isEn ? 'Theme Accent Color' : '主题色'}
          </h3>
          <p className="max-w-[68ch] text-caption leading-relaxed text-muted-foreground">
            {isEn
              ? 'Choose a curated light/dark palette or pick your own accent color. Changes apply immediately.'
              : '选择内置的深浅配色方案，或自定义取色（支持算法自动推算另一模式颜色，或手动分别设定）。修改会立即生效。'}
          </p>
        </div>
        {!isDefault && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => update({ ...DEFAULT_THEME_ACCENT_PREFERENCE })}
          >
            <RotateCcw className="size-3.5" />
            {isEn ? 'Reset Default' : '恢复默认'}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-control">
        {THEME_ACCENT_PRESETS.map((preset) => {
          const selected = pref.mode === 'preset' && pref.presetId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              aria-pressed={selected}
              onClick={() => update({ mode: 'preset', presetId: preset.id })}
              className={cn(
                'group flex items-center gap-control rounded-control border px-field py-compact text-start transition-colors',
                selected
                  ? 'border-primary bg-selection text-foreground shadow-xs'
                  : 'border-border bg-background/50 text-foreground hover:border-primary/50 hover:bg-secondary/60',
              )}
            >
              <DualColorSwatch light={preset.light} dark={preset.dark} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-caption font-medium">
                  {isEn ? preset.labelEn : preset.label}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">{preset.source}</span>
              </span>
              {selected && <Check className="size-3.5 shrink-0 text-primary" strokeWidth={2.5} aria-hidden="true" />}
            </button>
          );
        })}

        <button
          type="button"
          aria-pressed={pref.mode === 'custom'}
          onClick={() => enterCustom()}
          className={cn(
            'group flex items-center gap-control rounded-control border px-field py-compact text-start transition-colors',
            pref.mode === 'custom'
              ? 'border-primary bg-selection text-foreground shadow-xs'
              : 'border-dashed border-border bg-background/50 text-foreground hover:border-primary/50 hover:bg-secondary/60',
          )}
        >
          <DualColorSwatch
            light={resolvedPair.light}
            dark={resolvedPair.dark}
            rainbow={pref.mode !== 'custom'}
          />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-caption font-medium">{isEn ? 'Custom Color' : '自定义取色'}</span>
            <span className="block truncate text-[11px] text-muted-foreground">
              {isEn ? 'Pick or pair' : '自由配色'}
            </span>
          </span>
          {pref.mode === 'custom' && (
            <Check className="size-3.5 shrink-0 text-primary" strokeWidth={2.5} aria-hidden="true" />
          )}
        </button>
      </div>

      {pref.mode === 'custom' && (
        <div className="mt-field grid gap-control rounded-panel border border-border bg-background/40 p-field">
          <div className="flex flex-wrap items-center justify-between gap-control">
            <span className="text-caption font-medium text-muted-foreground">
              {isEn ? 'Light / Dark Pairing Mode' : '深浅色配对方式'}
            </span>
            <div className="inline-flex rounded-control border border-border bg-card p-0.5">
              <button
                type="button"
                aria-pressed={pref.customAutoPair}
                onClick={() => update({ customAutoPair: true })}
                className={cn(
                  'rounded-[calc(var(--radius-control)-2px)] px-2.5 py-1 text-caption font-medium transition-colors',
                  pref.customAutoPair
                    ? 'bg-primary-fill text-primary-fill-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {isEn ? 'Auto-derive counterpart' : '算法自动推算另一模式'}
              </button>
              <button
                type="button"
                aria-pressed={!pref.customAutoPair}
                onClick={() =>
                  update({
                    customAutoPair: false,
                    customLight: resolvedPair.light,
                    customDark: resolvedPair.dark,
                  })
                }
                className={cn(
                  'rounded-[calc(var(--radius-control)-2px)] px-2.5 py-1 text-caption font-medium transition-colors',
                  !pref.customAutoPair
                    ? 'bg-primary-fill text-primary-fill-foreground'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {isEn ? 'Manual Light & Dark' : '手动分别设置'}
              </button>
            </div>
          </div>

          {pref.customAutoPair && (
            <div className="flex flex-wrap items-center justify-between gap-control text-caption text-muted-foreground">
              <span>{isEn ? 'Primary color to edit:' : '作为基准取色的模式：'}</span>
              <div className="inline-flex rounded-control border border-border bg-card p-0.5">
                <button
                  type="button"
                  aria-pressed={pref.customAnchor === 'light'}
                  onClick={() => update({ customAnchor: 'light', customLight: resolvedPair.light })}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 text-caption transition-colors',
                    pref.customAnchor === 'light'
                      ? 'bg-selection font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Sun className="size-3" />
                  {isEn ? 'Light base' : '浅色基准'}
                </button>
                <button
                  type="button"
                  aria-pressed={pref.customAnchor === 'dark'}
                  onClick={() => update({ customAnchor: 'dark', customDark: resolvedPair.dark })}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-[calc(var(--radius-control)-2px)] px-2 py-0.5 text-caption transition-colors',
                    pref.customAnchor === 'dark'
                      ? 'bg-selection font-medium text-foreground'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <Moon className="size-3" />
                  {isEn ? 'Dark base' : '深色基准'}
                </button>
              </div>
            </div>
          )}

          <div className="grid gap-control min-[680px]:grid-cols-2">
            <ColorInputRow
              label={
                pref.customAutoPair && pref.customAnchor === 'dark'
                  ? isEn
                    ? 'Light (Auto)'
                    : '浅色模式（自动推算）'
                  : isEn
                    ? 'Light Mode'
                    : '浅色模式'
              }
              icon="light"
              hex={resolvedPair.light}
              readOnly={pref.customAutoPair && pref.customAnchor === 'dark'}
              onChange={(nextHex) => {
                const derivedDark = deriveCounterpartAccent(nextHex, 'dark') ?? pref.customDark;
                update({
                  customLight: nextHex,
                  ...(pref.customAutoPair ? { customDark: derivedDark } : {}),
                });
              }}
              onAutoDerive={
                !pref.customAutoPair
                  ? () => {
                      const nextLight = deriveCounterpartAccent(resolvedPair.dark, 'light');
                      if (nextLight) update({ customLight: nextLight });
                    }
                  : undefined
              }
              autoDeriveLabel={isEn ? 'Auto' : '推算'}
            />
            <ColorInputRow
              label={
                pref.customAutoPair && pref.customAnchor === 'light'
                  ? isEn
                    ? 'Dark (Auto)'
                    : '深色模式（自动推算）'
                  : isEn
                    ? 'Dark Mode'
                    : '深色模式'
              }
              icon="dark"
              hex={resolvedPair.dark}
              readOnly={pref.customAutoPair && pref.customAnchor === 'light'}
              onChange={(nextHex) => {
                const derivedLight = deriveCounterpartAccent(nextHex, 'light') ?? pref.customLight;
                update({
                  customDark: nextHex,
                  ...(pref.customAutoPair ? { customLight: derivedLight } : {}),
                });
              }}
              onAutoDerive={
                !pref.customAutoPair
                  ? () => {
                      const nextDark = deriveCounterpartAccent(resolvedPair.light, 'dark');
                      if (nextDark) update({ customDark: nextDark });
                    }
                  : undefined
              }
              autoDeriveLabel={isEn ? 'Auto' : '推算'}
            />
          </div>
        </div>
      )}

      {derivedPalette && (
        <div className="mt-field grid gap-control min-[640px]:grid-cols-2">
          <div
            className="flex items-center justify-between gap-control rounded-control border border-[#e3e3e8] px-field py-compact"
            style={{ backgroundColor: '#f4f4f6', color: '#1c1c21' }}
          >
            <div className="flex items-center gap-control">
              <Sun className="size-3.5 opacity-70" />
              <span className="text-caption font-medium">{isEn ? 'Light Preview' : '浅色预览'}</span>
              <span className="font-mono text-[11px] opacity-65">{resolvedPair.light}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="rounded-control px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: derivedPalette.light.selection,
                  color: derivedPalette.light.primary,
                }}
              >
                {isEn ? 'Tag' : '标签'}
              </span>
              <span
                className="rounded-control px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: derivedPalette.light.fill,
                  color: derivedPalette.light.fillForeground,
                }}
              >
                {isEn ? 'Primary' : '主按钮'}
              </span>
            </div>
          </div>
          <div
            className="flex items-center justify-between gap-control rounded-control border border-[#383841] px-field py-compact"
            style={{ backgroundColor: '#18181c', color: '#ededf2' }}
          >
            <div className="flex items-center gap-control">
              <Moon className="size-3.5 opacity-70" />
              <span className="text-caption font-medium">{isEn ? 'Dark Preview' : '深色预览'}</span>
              <span className="font-mono text-[11px] opacity-65">{resolvedPair.dark}</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className="rounded-control px-2 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: derivedPalette.dark.selection,
                  color: derivedPalette.dark.primary,
                }}
              >
                {isEn ? 'Tag' : '标签'}
              </span>
              <span
                className="rounded-control px-2.5 py-0.5 text-[11px] font-medium"
                style={{
                  backgroundColor: derivedPalette.dark.fill,
                  color: derivedPalette.dark.fillForeground,
                }}
              >
                {isEn ? 'Primary' : '主按钮'}
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

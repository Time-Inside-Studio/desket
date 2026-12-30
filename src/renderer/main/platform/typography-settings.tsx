import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AlertCircle, Check, ChevronDown, RotateCcw, Search, Type } from 'lucide-react';
import { Button } from '../../shared/ui/button';
import { Input } from '../../shared/ui/input';
import { SegmentedControl } from '../../shared/ui/segmented-control';
import { InfoTip } from '../../shared/ui/tooltip';
import { cn } from '../../shared/ui/utils';
import {
  DEFAULT_TYPOGRAPHY_PREFERENCE,
  FONT_PRESETS,
  FONT_SIZE_SCALES,
  readTypography,
  subscribeTypography,
  writeTypography,
  type FontPresetId,
  type FontSizeScaleId,
  type TypographyPreference,
} from '../../shared/typography';

function canListSystemFonts(): boolean {
  return typeof window !== 'undefined' && typeof window.platform?.listSystemFonts === 'function';
}

export function TypographySettings() {
  const { t } = useTranslation();
  const [pref, setPref] = useState<TypographyPreference>(readTypography);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [systemFonts, setSystemFonts] = useState<string[]>([]);
  const [fontsLoaded, setFontsLoaded] = useState(false);
  const [fontsLoading, setFontsLoading] = useState(false);
  const [fontsError, setFontsError] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const mountedRef = useRef(true);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const pickerContainerRef = useRef<HTMLDivElement>(null);
  const listboxId = useId();
  const searchInputId = useId();

  useEffect(() => {
    mountedRef.current = true;
    const unsubscribe = subscribeTypography(() => setPref(readTypography()));
    return () => {
      mountedRef.current = false;
      unsubscribe();
    };
  }, []);

  const update = useCallback((patch: Partial<TypographyPreference>) => {
    setPref((current) => writeTypography({ ...current, ...patch }));
  }, []);

  const loadSystemFonts = useCallback(
    (force = false) => {
      if (!canListSystemFonts()) return;
      if (fontsLoaded && !force && !fontsError) return;
      if (inFlightRef.current) return;

      setFontsLoading(true);
      setFontsError('');

      const request = window.platform
        .listSystemFonts()
        .then((result) => {
          if (!mountedRef.current) return;
          if (result?.error || !Array.isArray(result?.fonts)) {
            setFontsError(result?.error || 'unavailable');
            return;
          }
          setSystemFonts(result.fonts);
          setFontsLoaded(true);
          setFontsError('');
        })
        .catch((error: unknown) => {
          if (!mountedRef.current) return;
          setFontsError(error instanceof Error ? error.message : 'unavailable');
        })
        .finally(() => {
          inFlightRef.current = null;
          if (mountedRef.current) setFontsLoading(false);
        });

      inFlightRef.current = request;
    },
    [fontsLoaded, fontsError],
  );

  const handleTogglePicker = () => {
    const nextOpen = !pickerOpen;
    setPickerOpen(nextOpen);
    if (nextOpen) loadSystemFonts();
  };

  const filteredFonts = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    if (!keyword) return systemFonts;
    return systemFonts.filter((name) => name.toLowerCase().includes(keyword));
  }, [systemFonts, searchQuery]);

  useEffect(() => {
    setActiveIndex(0);
    if (pickerOpen) searchInputRef.current?.focus();
  }, [searchQuery, pickerOpen]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        pickerContainerRef.current &&
        !pickerContainerRef.current.contains(event.target)
      ) {
        setPickerOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPickerOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [pickerOpen]);

  useEffect(() => {
    if (!pickerOpen || !listRef.current) return;
    const item = listRef.current.querySelector<HTMLButtonElement>(`[data-font-index="${activeIndex}"]`);
    item?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, pickerOpen]);

  const selectSystemFont = (family: string) => {
    update({ fontMode: 'system', systemFontFamily: family });
  };

  const presetLabels: Record<FontPresetId, { label: string; desc: string }> = {
    default: {
      label: t(($) => $['settings-typography-preset-default-label']),
      desc: t(($) => $['settings-typography-preset-default-desc']),
    },
    system: {
      label: t(($) => $['settings-typography-preset-system-label']),
      desc: t(($) => $['settings-typography-preset-system-desc']),
    },
    serif: {
      label: t(($) => $['settings-typography-preset-serif-label']),
      desc: t(($) => $['settings-typography-preset-serif-desc']),
    },
    mono: {
      label: t(($) => $['settings-typography-preset-mono-label']),
      desc: t(($) => $['settings-typography-preset-mono-desc']),
    },
  };

  const sizeLabels: Record<FontSizeScaleId, string> = {
    compact: t(($) => $['settings-typography-size-compact']),
    default: t(($) => $['settings-typography-size-default']),
    comfortable: t(($) => $['settings-typography-size-comfortable']),
    large: t(($) => $['settings-typography-size-large']),
    xlarge: t(($) => $['settings-typography-size-xlarge']),
  };

  const isDefault =
    pref.fontMode === DEFAULT_TYPOGRAPHY_PREFERENCE.fontMode &&
    pref.fontPreset === DEFAULT_TYPOGRAPHY_PREFERENCE.fontPreset &&
    pref.fontSize === DEFAULT_TYPOGRAPHY_PREFERENCE.fontSize;

  const isSystemFontMissing =
    fontsLoaded &&
    systemFonts.length > 0 &&
    pref.fontMode === 'system' &&
    pref.systemFontFamily.trim().length > 0 &&
    !systemFonts.some((name) => name.toLowerCase() === pref.systemFontFamily.toLowerCase());

  const hasSystemApi = canListSystemFonts();

  return (
    <section
      id="typography-settings"
      className="settings-section-card min-w-0 rounded-panel border border-border bg-card p-inset shadow-raised"
    >
      <div className="mb-field flex flex-wrap items-center justify-between gap-control">
        <div className="settings-section-heading flex items-center gap-compact">
          <h3 className="flex items-center gap-compact font-semibold tracking-tight">
            <Type className="size-4 shrink-0 text-primary" aria-hidden="true" />
            <span>{t(($) => $['settings-typography-title'])}</span>
          </h3>
          <InfoTip
            label={t(($) => $['settings-typography-title'])}
            ariaLabel={t(($) => $['settings-typography-tip-aria'])}
            content={t(($) => $['settings-typography-tip'])}
          />
        </div>
        {!isDefault && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => update({ ...DEFAULT_TYPOGRAPHY_PREFERENCE })}
          >
            <RotateCcw className="size-3.5 shrink-0" aria-hidden="true" />
            <span>{t(($) => $['settings-typography-reset'])}</span>
          </Button>
        )}
      </div>

      {/* Live Preview */}
      <div
        className="mb-field rounded-panel border border-border bg-background/50 p-field"
        aria-label={t(($) => $['settings-typography-preview-label'])}
      >
        <div className="mb-tight flex flex-wrap items-baseline justify-between gap-x-control gap-y-0.5">
          <span className="text-heading font-semibold text-foreground">
            {t(($) => $['settings-typography-preview-heading'])}
          </span>
          <span className="text-caption text-muted-foreground">{t(($) => $['settings-typography-preview-meta'])}</span>
        </div>
        <p className="text-reading leading-relaxed text-foreground">
          {t(($) => $['settings-typography-preview-body'])}
        </p>
      </div>

      {/* Interface Font Presets */}
      <div className="mb-field grid gap-control">
        <span className="text-caption font-medium text-muted-foreground">
          {t(($) => $['settings-typography-font-heading'])}
        </span>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-control">
          {FONT_PRESETS.map((preset) => {
            const selected = pref.fontMode === 'preset' && pref.fontPreset === preset.id;
            const copy = presetLabels[preset.id];
            return (
              <button
                key={preset.id}
                type="button"
                aria-pressed={selected}
                onClick={() => update({ fontMode: 'preset', fontPreset: preset.id })}
                className={cn(
                  'group flex min-w-0 items-center gap-control rounded-control border px-field py-compact text-start transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                  selected
                    ? 'border-primary bg-selection text-foreground shadow-xs'
                    : 'border-border bg-background/50 text-foreground hover:border-primary/50 hover:bg-secondary/60',
                )}
              >
                <span
                  className="inline-flex size-7 shrink-0 items-center justify-center rounded-control bg-secondary text-body font-semibold text-foreground"
                  style={{ fontFamily: preset.stack }}
                  aria-hidden="true"
                >
                  Aa
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-caption font-medium">{copy.label}</span>
                  <span className="block truncate text-micro text-muted-foreground">{copy.desc}</span>
                </span>
                {selected && <Check className="size-3.5 shrink-0 text-primary" strokeWidth={2.5} aria-hidden="true" />}
              </button>
            );
          })}
        </div>

        {/* Installed System Fonts Selector */}
        {hasSystemApi && (
          <div ref={pickerContainerRef} className="mt-tight grid gap-compact">
            <span className="text-caption font-medium text-muted-foreground">
              {t(($) => $['settings-typography-system-heading'])}
            </span>
            <button
              type="button"
              aria-expanded={pickerOpen}
              aria-controls={pickerOpen ? listboxId : undefined}
              onClick={handleTogglePicker}
              onFocus={() => loadSystemFonts()}
              className={cn(
                'flex h-field-control w-full min-w-0 cursor-pointer items-center justify-between gap-control rounded-control border border-input bg-card px-field py-control text-start text-body transition-colors outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring/60',
                pref.fontMode === 'system' && pref.systemFontFamily
                  ? 'text-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              <span
                className="min-w-0 flex-1 truncate font-medium"
                style={
                  pref.fontMode === 'system' && pref.systemFontFamily
                    ? { fontFamily: `${JSON.stringify(pref.systemFontFamily)}, sans-serif` }
                    : undefined
                }
              >
                {pref.fontMode === 'system' && pref.systemFontFamily
                  ? pref.systemFontFamily
                  : pickerOpen
                    ? t(($) => $['settings-typography-system-collapse'])
                    : t(($) => $['settings-typography-system-expand'])}
              </span>
              <ChevronDown
                className={cn(
                  'size-4 shrink-0 text-muted-foreground opacity-60 transition-transform motion-reduce:transition-none',
                  pickerOpen && 'rotate-180',
                )}
                aria-hidden="true"
              />
            </button>

            {pickerOpen && (
              <div className="grid gap-control rounded-panel border border-border bg-background/40 p-control">
                <div className="relative flex min-w-0 items-center">
                  <Search
                    className="pointer-events-none absolute start-field size-4 text-muted-foreground"
                    aria-hidden="true"
                  />
                  <Input
                    ref={searchInputRef}
                    id={searchInputId}
                    type="search"
                    value={searchQuery}
                    placeholder={t(($) => $['settings-typography-system-search-placeholder'])}
                    aria-label={t(($) => $['settings-typography-system-search-placeholder'])}
                    aria-controls={listboxId}
                    className="ps-9"
                    onFocus={() => loadSystemFonts()}
                    onChange={(event) => setSearchQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Escape') {
                        setPickerOpen(false);
                        return;
                      }
                      if (!filteredFonts.length) return;
                      if (event.key === 'ArrowDown') {
                        event.preventDefault();
                        setActiveIndex((index) => (index + 1) % filteredFonts.length);
                      } else if (event.key === 'ArrowUp') {
                        event.preventDefault();
                        setActiveIndex((index) => (index - 1 + filteredFonts.length) % filteredFonts.length);
                      } else if (event.key === 'Enter') {
                        event.preventDefault();
                        const chosen = filteredFonts[activeIndex];
                        if (chosen) selectSystemFont(chosen);
                      }
                    }}
                  />
                </div>

                {fontsLoading ? (
                  <p className="px-control py-field text-center text-caption text-muted-foreground">
                    {t(($) => $['settings-typography-system-loading'])}
                  </p>
                ) : fontsError ? (
                  <div className="flex flex-wrap items-center justify-between gap-control rounded-control border border-border bg-card px-field py-compact">
                    <span className="flex items-center gap-compact text-caption text-muted-foreground">
                      <AlertCircle className="size-3.5 shrink-0 text-warning" aria-hidden="true" />
                      {t(($) => $['settings-typography-system-error'])}
                    </span>
                    <Button type="button" variant="outline" size="sm" onClick={() => loadSystemFonts(true)}>
                      {t(($) => $['settings-typography-system-retry'])}
                    </Button>
                  </div>
                ) : filteredFonts.length === 0 ? (
                  <p className="px-control py-field text-center text-caption text-muted-foreground">
                    {t(($) => $['settings-typography-system-empty'])}
                  </p>
                ) : (
                  <div
                    id={listboxId}
                    ref={listRef}
                    role="listbox"
                    aria-label={t(($) => $['settings-typography-system-heading'])}
                    className="grid max-h-72 gap-0.5 overflow-y-auto overscroll-contain pe-0.5"
                  >
                    {filteredFonts.map((fontName, index) => {
                      const selected =
                        pref.fontMode === 'system' && pref.systemFontFamily.toLowerCase() === fontName.toLowerCase();
                      const active = index === activeIndex;
                      const previewStyle = { fontFamily: `${JSON.stringify(fontName)}, sans-serif` };
                      return (
                        <button
                          key={fontName}
                          type="button"
                          role="option"
                          aria-selected={selected}
                          data-font-index={index}
                          onMouseEnter={() => setActiveIndex(index)}
                          onClick={() => selectSystemFont(fontName)}
                          className={cn(
                            'flex min-h-action w-full min-w-0 items-center justify-between gap-control rounded-control px-field py-compact text-start text-body transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
                            selected
                              ? 'bg-selection font-medium text-foreground'
                              : active
                                ? 'bg-secondary text-foreground'
                                : 'text-foreground hover:bg-secondary/70',
                          )}
                        >
                          <span className="truncate" style={previewStyle}>
                            {fontName}
                          </span>
                          <span className="flex shrink-0 items-center gap-control">
                            <span
                              className="text-caption text-muted-foreground"
                              style={previewStyle}
                              aria-hidden="true"
                            >
                              Aa
                            </span>
                            {selected && (
                              <Check className="size-3.5 shrink-0 text-primary" strokeWidth={2.5} aria-hidden="true" />
                            )}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {isSystemFontMissing && (
              <p className="flex items-start gap-compact rounded-control border border-warning/30 bg-warning-soft px-field py-compact text-caption text-warning">
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                <span>{t(($) => $['settings-typography-system-missing'], { font: pref.systemFontFamily })}</span>
              </p>
            )}
          </div>
        )}
      </div>

      {/* Text Size Segmented Control */}
      <div className="grid gap-control">
        <div className="flex flex-wrap items-center justify-between gap-control">
          <span className="text-caption font-medium text-muted-foreground">
            {t(($) => $['settings-typography-size-heading'])}
          </span>
          <span className="text-caption font-medium text-foreground">{sizeLabels[pref.fontSize]}</span>
        </div>
        <SegmentedControl
          value={pref.fontSize}
          role="group"
          aria-label={t(($) => $['settings-typography-size-heading'])}
          className="w-full"
        >
          {FONT_SIZE_SCALES.map((scale) => {
            const selected = pref.fontSize === scale.id;
            return (
              <Button
                key={scale.id}
                type="button"
                size="sm"
                variant="ghost"
                aria-pressed={selected}
                onClick={() => update({ fontSize: scale.id })}
                className="relative flex-1 rounded-control text-muted-foreground transition-colors aria-pressed:font-semibold aria-pressed:text-foreground focus-visible:ring-2 focus-visible:ring-ring/60"
              >
                {sizeLabels[scale.id]}
              </Button>
            );
          })}
        </SegmentedControl>
      </div>
    </section>
  );
}

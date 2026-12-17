import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Button } from '../../shared/ui/button';
import { Card } from '../../shared/ui/card';
import { Separator } from '../../shared/ui/separator';
import { cn } from '../../shared/ui/utils';
import { useTranslation } from 'react-i18next';
import { platformExtra, translateKnown } from '../../shared/dynamic-selectors';
import { windowThemeStyle, type WindowTheme } from './window-theme';
import type { RoleTarget } from './workspace/model';

type RuntimeAction = 'show' | 'stop' | 'launch' | 'assets' | 'library';
type RuntimeNode = {
  binding?: 'role.name' | 'role.version' | 'runtime.phase' | 'runtime.description';
  variant?: 'default' | 'quiet' | 'accent';
  text?: string;
  children?: RuntimeNode[];
} & (
  | { component: 'Stack' | 'Grid' | 'Frame' | 'Title' | 'Text' | 'Status' | 'Separator' }
  | { component: 'Image'; asset: string }
  | { component: 'Action'; action: RuntimeAction }
);
export type PlatformTheme = WindowTheme & {
  runtime?: RuntimeNode;
  scene?: { background: string; logo?: { asset: string }; credit?: { asset: string } };
};
type ThemeResult = {
  theme: PlatformTheme | null;
  warning?: string;
  warningKey?: string;
  key: string;
  cacheKey: string;
};
export const ThemeContext = createContext<PlatformTheme | null>(null);

const roleThemeCache = new Map<string, ThemeResult>();
const emptyTheme: ThemeResult = { theme: null, key: '', cacheKey: '' };

export function useRoleTheme(identity: RoleTarget | null | undefined, revision = 0): ThemeResult {
  const { t } = useTranslation();
  const key = identity ? identity.characterId + '|' + identity.version : '';
  const cacheKey = key ? `${key}|${revision}` : '';
  const [result, setResult] = useState<ThemeResult>(() => roleThemeCache.get(cacheKey) ?? emptyTheme);
  useEffect(() => {
    let alive = true;
    if (!identity) {
      setResult(emptyTheme);
      return;
    }
    const cached = roleThemeCache.get(cacheKey);
    if (cached) {
      setResult(cached);
      return;
    }
    window.platform
      .command('theme', identity)
      .then((response: Omit<ThemeResult, 'key' | 'cacheKey'>) => {
        if (!alive) return;
        const loaded = { ...response, key, cacheKey };
        if (!response.warning && !response.warningKey) {
          if (roleThemeCache.size >= 16) roleThemeCache.delete(roleThemeCache.keys().next().value!);
          roleThemeCache.set(cacheKey, loaded);
        }
        setResult(loaded);
      })
      .catch(() => {
        if (alive) setResult({ theme: null, key, cacheKey, warningKey: 'themeLoadFallback' });
      });
    return () => {
      alive = false;
    };
  }, [key, cacheKey, revision]);
  const activeResult: ThemeResult = !key ? emptyTheme : roleThemeCache.get(cacheKey) ??
    (result.key === key ? result : { ...emptyTheme, key, cacheKey });
  const warning = activeResult.warningKey
    ? translateKnown(t, platformExtra, activeResult.warningKey, activeResult.warningKey)
    : activeResult.warning;
  return useMemo(() => ({ ...activeResult, warning }), [activeResult, warning]);
}
export function ThemeWarning({ children }: { children?: React.ReactNode }) {
  return children ? (
    <p className="theme-warning mb-panel rounded-control border border-warning/25 bg-warning-soft px-field py-row text-caption text-warning" role="status">
      {children}
    </p>
  ) : null;
}

export function ThemeScope({ theme: requested, children, className = '', onResourceError, ...props }: React.ComponentProps<'div'> & {
  theme: PlatformTheme | null;
  onResourceError?: () => void;
}) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<PlatformTheme | null>(null),
    theme = failed === requested ? null : requested;
  useEffect(() => {
    setFailed(null);
    if (!requested?.tokens?.font) return;
    let active = true;
    const name = 'pet-theme-' + requested.id;
    const face = new FontFace(name, `url("${requested.resources[requested.tokens.font]}")`);
    face
      .load()
      .then((font) => {
        if (active) document.fonts.add(font);
      })
      .catch(() => {
        if (active) {
          setFailed(requested);
          onResourceError?.();
        }
      });
    return () => {
      active = false;
      document.fonts.delete(face);
    };
  }, [requested]);
  const style = useMemo(
    () =>
      theme
        ? {
            ...windowThemeStyle(theme),
            ...(theme.tokens?.font
              ? { fontFamily: `"pet-theme-${theme.id}", Geist, sans-serif` }
              : {}),
          }
        : undefined,
    [theme],
  );
  return (
    <ThemeContext.Provider value={theme}>
      <div
        {...props}
        style={style}
        data-ui-theme={theme?.id || 'vercel-default'}
        data-ui-surface={theme?.components?.surface || 'default'}
        className={cn('theme-scope min-w-0', className)}
      >
        {failed === requested && requested && (
          <ThemeWarning>{t(($) => $['platform-extra-theme-font-fallback'])}</ThemeWarning>
        )}
        {children}
      </div>
    </ThemeContext.Provider>
  );
}
export function ActionButton({ className = '', ...props }: React.ComponentProps<typeof Button>) {
  const theme = useContext(ThemeContext);
  return (
    <Button
      {...props}
      className={'theme-action theme-button-' + (theme?.components?.button || 'default') + ' ' + className}
      data-runtime-component={
        theme?.components?.button === 'sign'
          ? 'SignButton'
          : theme?.components?.button === 'stamp'
            ? 'StampButton'
            : 'Button'
      }
    />
  );
}
export function ThemeCard({ className = '', ...props }: React.ComponentProps<typeof Card>) {
  const theme = useContext(ThemeContext);
  return (
    <Card
      {...props}
      className={cn('theme-card theme-card-' + (theme?.components?.card || 'default'), className, {
        'flex flex-col items-center gap-control': String(className).split(/\s+/).includes('empty-state'),
      })}
      data-runtime-component={
        theme?.components?.card === 'notice'
          ? 'NoticeCard'
          : theme?.components?.card === 'ticket'
            ? 'TicketCard'
            : 'Card'
      }
    />
  );
}
export function RuntimeComposition({ theme, role, runtime, actions }: {
  theme: PlatformTheme;
  role?: { name: string; packageVersion?: string; version: string };
  runtime: { phase: string; error?: string };
  actions: Record<RuntimeAction, () => unknown> & { resourceError: () => void; disabled?: (action: RuntimeAction) => boolean };
}) {
  const { t } = useTranslation();
  const bindings = {
    'role.name': role?.name || t(($) => $['platform-extra-fallback-companion']),
    'role.version': role?.packageVersion || role?.version || '',
    'runtime.phase': runtime.phase,
    'runtime.description': runtime.error || t(($) => $['platform-extra-companion-active']),
  };
  function render(node: RuntimeNode, key = 'root'): React.ReactNode {
    const text = node.binding ? bindings[node.binding] : node.text;
    const children = node.children?.map((child, index) => render(child, key + '.' + index));
    switch (node.component) {
      case 'Stack':
        return (
          <div key={key} className="theme-stack flex flex-col gap-panel">
            {children}
          </div>
        );
      case 'Grid':
        return (
          <div key={key} className="theme-grid grid grid-cols-2 items-center gap-section">
            {children}
          </div>
        );
      case 'Frame':
        return (
          <ThemeCard key={key} className={'runtime-frame gap-0 p-[30px] ' + (node.variant || 'default')}>
            {children}
          </ThemeCard>
        );
      case 'Title':
        return (
          <h2
            key={key}
            className="theme-display-title leading-[1.4] text-[clamp(25px,4vw,46px)] font-black tracking-[.12em]"
          >
            {text}
          </h2>
        );
      case 'Text':
        return (
          <p key={key} className={'theme-text text-[14px] leading-[1.9] ' + (node.variant || 'default')}>
            {text}
          </p>
        );
      case 'Image':
        return (
          <img
            key={key}
            className="theme-composition-image w-full object-contain max-h-[360px]"
            src={theme.resources[node.asset]}
            alt={node.text || ''}
            onError={actions.resourceError}
          />
        );
      case 'Action':
        return (
          <ActionButton
            key={key}
            variant={node.variant === 'quiet' ? 'outline' : 'default'}
            disabled={actions.disabled?.(node.action)}
            onClick={() => actions[node.action]?.()}
          >
            {text || node.action}
          </ActionButton>
        );
      case 'Separator':
        return <Separator key={key} />;
      default:
        return null;
    }
  }
  return (
    <section className="runtime-composition p-[18px_0_5px]" data-runtime-component="DeclarativeRuntime">
      {theme.runtime && render(theme.runtime)}
    </section>
  );
}

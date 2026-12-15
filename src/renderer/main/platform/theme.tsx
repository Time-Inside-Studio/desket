import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { Button } from '../../shared/ui/button';
import { Card } from '../../shared/ui/card';
import { Separator } from '../../shared/ui/separator';
import { cn } from '../../shared/ui/utils';
import { useTranslation } from 'react-i18next';
import { platformExtra, translateKnown } from '../../shared/dynamic-selectors';
import { windowThemeStyle } from './window-theme';

export const ThemeContext = createContext<any>(null);

const roleThemeCache = new Map<string, any>();

export function useRoleTheme(identity: any, revision = 0) {
  const { t } = useTranslation();
  const key = identity ? identity.characterId + '|' + identity.version : '';
  const cacheKey = key ? `${key}|${revision}` : '';
  const [result, setResult] = useState<any>(() =>
    cacheKey && roleThemeCache.has(cacheKey)
      ? roleThemeCache.get(cacheKey)
      : { theme: null, warning: null, key: '', cacheKey: '' },
  );
  useEffect(() => {
    let alive = true;
    if (!identity) {
      setResult({ theme: null, warning: null, key: '', cacheKey: '' });
      return;
    }
    const cached = roleThemeCache.get(cacheKey);
    if (cached) {
      setResult(cached);
      return;
    }
    window.platform
      .command('theme', identity)
      .then((r) => {
        if (!alive) return;
        const loaded = { ...r, key, cacheKey };
        if (!r.warning && !r.warningKey) {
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
  const activeResult = !key
    ? { theme: null, warning: null, key: '' }
    : roleThemeCache.get(cacheKey) ?? (result.cacheKey === cacheKey ? result : result.key ? result : { theme: null, warning: null, key });
  const warning = activeResult.warningKey
    ? translateKnown(t, platformExtra, activeResult.warningKey, activeResult.warningKey)
    : activeResult.warning;
  return useMemo(() => ({ ...activeResult, warning }), [activeResult, warning]);
}
export function ThemeScope({ theme: requested, children, className = '', onResourceError, ...props }: any) {
  const { t } = useTranslation();
  const [failed, setFailed] = useState<any>(null),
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
          <p
            className="theme-warning mb-[16px] rounded-[6px] border border-[color-mix(in_srgb,var(--warning)_24%,var(--border))]! bg-(--warning-soft) px-[14px] py-[10px] text-[12px] text-[color:var(--warning)]"
            role="status"
          >
            {t(($) => $['platform-extra-theme-font-fallback'])}
          </p>
        )}
        {children}
      </div>
    </ThemeContext.Provider>
  );
}
export function ActionButton({ className = '', ...props }: any) {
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
export function ThemeCard({ className = '', ...props }: any) {
  const theme = useContext(ThemeContext);
  return (
    <Card
      {...props}
      className={cn('theme-card theme-card-' + (theme?.components?.card || 'default'), className, {
        'flex flex-col items-center gap-[9px]': String(className).split(/\s+/).includes('empty-state'),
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
export function RuntimeComposition({ theme, role, runtime, actions }: any) {
  const { t } = useTranslation();
  const bindings = {
    'role.name': role?.name || t(($) => $['platform-extra-fallback-companion']),
    'role.version': role?.packageVersion || role?.version || '',
    'runtime.phase': runtime.phase,
    'runtime.description': runtime.error || t(($) => $['platform-extra-companion-active']),
  };
  function render(node: any, key = 'root'): any {
    const text = node.binding ? bindings[node.binding] : node.text;
    const children = node.children?.map((n: any, i: number) => render(n, key + '.' + i));
    switch (node.component) {
      case 'Stack':
        return (
          <div key={key} className="theme-stack flex flex-col gap-[18px]">
            {children}
          </div>
        );
      case 'Grid':
        return (
          <div key={key} className="theme-grid grid gap-[22px] items-center grid-cols-[repeat(2,minmax(0,1fr))]">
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
      {render(theme.runtime)}
    </section>
  );
}

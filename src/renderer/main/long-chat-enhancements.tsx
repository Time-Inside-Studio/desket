import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  ArrowRight,
  Brain,
  ExternalLink,
  GitBranch,
  Globe2,
  Lock,
  Sparkles,
} from 'lucide-react';
import type { GuidePreferences } from '../../shared/contracts/operation-guide';
import { Badge } from '../shared/ui/badge';
import { Button } from '../shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../shared/ui/dialog';
import { Spotlight } from '../shared/ui/guide';
import { NativeSwitch } from '../shared/ui/switch';
import { MultilineCopy, Tooltip, TooltipContent, TooltipTrigger } from '../shared/ui/tooltip';
import { cn } from '../shared/ui/utils';
import type { DirectClient } from './chat-inbox';

export type LongChatRuntimeState = {
  ready: boolean;
  aiConfigured: boolean;
  dialogueEnabled: boolean;
  messageCount: number;
  memoryEnabled?: boolean;
  memoryOnline?: boolean;
};

type CompanionMemoryView = {
  memoryOwner?: string;
  memoryEnabled?: boolean;
  useMemories?: boolean;
  memoryOnline?: boolean;
  automaticMemory?: boolean;
  onlineChat?: boolean;
  memories?: unknown[];
  routes?: {
    memory?: {
      enabled?: boolean;
      model?: string;
      baseUrl?: string;
    };
  };
};

type BridgeApi = {
  companion?: (command: string, input?: unknown) => Promise<any>;
  openPanel?: (tab?: string) => void;
  openManagement?: (target: { page?: string; section?: string }) => Promise<unknown>;
  operationGuide?: (
    input: { action: 'read' } | { action: 'dismiss'; task: string },
  ) => Promise<GuidePreferences | null>;
};

export function MemoryPolicyIcon({ value, className }: { value: string; className?: string }) {
  if (value === 'isolated') return <Lock className={cn('size-3 shrink-0', className)} aria-hidden="true" />;
  if (value === 'global') return <Globe2 className={cn('size-3 shrink-0', className)} aria-hidden="true" />;
  return <GitBranch className={cn('size-3 shrink-0', className)} aria-hidden="true" />;
}

export function MemoryPolicyDiagram() {
  const { t } = useTranslation();
  const lines = t(($) => $['core-memory-help'])
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const icons = ['timeline', 'isolated', 'global'] as const;
  return (
    <div className="grid max-w-80 gap-1.5 py-0.5">
      {lines.map((line, index) => (
        <div key={index} className="flex items-start gap-compact">
          <MemoryPolicyIcon value={icons[index] ?? 'timeline'} className="mt-1 text-primary" />
          <div className="min-w-0 flex-1">
            <MultilineCopy text={line} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function UnconfiguredModelCard({ onConfigure }: { onConfigure: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      id="unconfigured-ai-card"
      role="region"
      aria-label={t(($) => $['core-chat-unconfigured-card-title'])}
      className="mb-row flex flex-wrap items-center justify-between gap-field rounded-surface border border-primary/35 bg-primary/6 p-field text-foreground"
    >
      <div className="flex min-w-0 flex-1 items-start gap-control">
        <span
          aria-hidden="true"
          className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-control bg-primary/14 text-primary"
        >
          <Sparkles className="size-4" />
        </span>
        <div className="grid min-w-0 gap-tight">
          <strong className="text-body font-semibold">
            {t(($) => $['core-chat-unconfigured-card-title'])}
          </strong>
          <MultilineCopy
            text={t(($) => $['core-chat-unconfigured-card-desc'])}
            className="text-caption text-muted-foreground"
          />
        </div>
      </div>
      <Button type="button" size="sm" onClick={onConfigure} className="shrink-0">
        {t(($) => $['core-chat-unconfigured-card-cta'])}
        <ArrowRight className="size-3.5" aria-hidden="true" />
      </Button>
    </div>
  );
}

export function MemoryMilestoneBanner({
  onOpenMemory,
  onDismiss,
}: {
  onOpenMemory: () => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      id="memory-milestone-banner"
      role="region"
      aria-label={t(($) => $['core-guide-memory-milestone-title'])}
      className="mb-row flex flex-wrap items-center justify-between gap-control rounded-surface border border-border bg-card/90 px-field py-row"
    >
      <div className="flex min-w-0 flex-1 items-center gap-control">
        <Brain className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <div className="grid min-w-0 gap-0.5">
          <strong className="text-caption font-semibold text-foreground">
            {t(($) => $['core-guide-memory-milestone-title'])}
          </strong>
          <span className="text-micro text-muted-foreground">
            {t(($) => $['core-guide-memory-milestone-desc'])}
          </span>
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-tight">
        <Button type="button" size="xs" variant="ghost" onClick={onDismiss}>
          {t(($) => $['core-guide-memory-milestone-later'])}
        </Button>
        <Button type="button" size="xs" variant="secondary" onClick={onOpenMemory}>
          {t(($) => $['core-guide-memory-milestone-cta'])}
        </Button>
      </div>
    </div>
  );
}

export function QuickMemoryDialog({
  open,
  onOpenChange,
  client,
  memoryActive,
  onConfigureRoute,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client?: DirectClient;
  memoryActive?: boolean;
  onConfigureRoute: () => void;
}) {
  const { t } = useTranslation();
  const api: BridgeApi | undefined = Reflect.get(window, 'desket');
  const invokeCompanion = client?.companion ?? api?.companion;
  const [view, setView] = useState<CompanionMemoryView | null>(null);
  const [busyField, setBusyField] = useState<string>('');
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    if (!invokeCompanion) return;
    try {
      const result = await invokeCompanion('view');
      if (result?.error) {
        setError(String(result.error));
        return;
      }
      setError('');
      setView(result);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }, [invokeCompanion]);

  useEffect(() => {
    if (open) void refresh();
  }, [open, refresh]);

  const toggle = async (field: 'useMemories' | 'allowOnline' | 'enabled', checked: boolean) => {
    if (!invokeCompanion || !view) return;
    setBusyField(field);
    setError('');
    try {
      const result = await invokeCompanion('memory:settings', {
        [field]: checked,
        memoryOwner: view.memoryOwner,
      });
      if (result?.error) throw Error(String(result.error));
      await refresh();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setBusyField('');
    }
  };

  const pluginEnabled = view?.memoryEnabled !== false;
  const route = view?.routes?.memory;
  const routeReady = !!(view?.onlineChat !== false && route?.enabled && route?.model && route?.baseUrl);
  const memoryCount = Array.isArray(view?.memories) ? view.memories.length : 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DialogTrigger asChild>
            <Button
              id="quick-memory-trigger"
              variant="ghost"
              size="icon-compact"
              type="button"
              aria-label={t(($) => $['core-memory-quick-title'])}
              className="relative"
            >
              <Brain className="size-4" aria-hidden="true" />
              {memoryActive && (
                <span
                  aria-hidden="true"
                  className="absolute top-1 right-1 size-1.5 rounded-full bg-primary"
                />
              )}
            </Button>
          </DialogTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom">{t(($) => $['core-memory-quick-title'])}</TooltipContent>
      </Tooltip>
      <DialogContent
        onEscapeKeyDown={(event) => event.stopPropagation()}
        className="sm:max-w-md"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center justify-between gap-control pe-6">
            <span className="inline-flex items-center gap-compact">
              <Brain className="size-4 text-primary" aria-hidden="true" />
              {t(($) => $['core-memory-quick-title'])}
            </span>
            {view && (
              <Badge variant="secondary">
                {t(($) => $['core-memory-quick-count'], { count: memoryCount })}
              </Badge>
            )}
          </DialogTitle>
          <DialogDescription>
            <MultilineCopy text={t(($) => $['core-memory-quick-subtitle'])} />
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-field">
          {error && (
            <p role="alert" className="m-0 rounded-control bg-destructive-soft p-row text-caption text-destructive-soft-foreground">
              {error}
            </p>
          )}

          {!pluginEnabled ? (
            <p className="m-0 rounded-control border border-border bg-muted/40 p-field text-caption text-muted-foreground">
              {t(($) => $['core-memory-quick-plugin-disabled'])}
            </p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-control rounded-control border border-border/80 bg-muted/35 px-field py-row text-caption">
                <span className="min-w-0 truncate text-foreground">
                  {routeReady
                    ? t(($) => $['core-memory-quick-route-ready'], { model: route?.model || '' })
                    : t(($) => $['core-memory-quick-route-missing'])}
                </span>
                {!routeReady && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      onOpenChange(false);
                      if (!client && api?.openManagement) {
                        void api.openManagement({ page: 'settings', section: 'links' });
                      } else {
                        onConfigureRoute();
                      }
                    }}
                  >
                    {t(($) => $['core-memory-quick-configure-route'])}
                  </Button>
                )}
              </div>

              <div className="grid gap-control">
                <label className="flex items-start justify-between gap-field rounded-control border border-border/80 bg-card p-field">
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-body font-medium text-foreground">
                      {t(($) => $['core-memory-quick-use-label'])}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {t(($) => $['core-memory-quick-use-desc'])}
                    </span>
                  </span>
                  <NativeSwitch
                    checked={view?.useMemories !== false}
                    disabled={!view || busyField === 'useMemories'}
                    onChange={(event) => void toggle('useMemories', event.currentTarget.checked)}
                  />
                </label>

                <label className="flex items-start justify-between gap-field rounded-control border border-border/80 bg-card p-field">
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-body font-medium text-foreground">
                      {t(($) => $['core-memory-quick-online-label'])}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {t(($) => $['core-memory-quick-online-desc'])}
                    </span>
                  </span>
                  <NativeSwitch
                    checked={!!view?.memoryOnline}
                    disabled={!view || !routeReady || busyField === 'allowOnline'}
                    onChange={(event) => void toggle('allowOnline', event.currentTarget.checked)}
                  />
                </label>

                <label className="flex items-start justify-between gap-field rounded-control border border-border/80 bg-card p-field">
                  <span className="grid min-w-0 gap-0.5">
                    <span className="text-body font-medium text-foreground">
                      {t(($) => $['core-memory-quick-auto-label'])}
                    </span>
                    <span className="text-caption text-muted-foreground">
                      {t(($) => $['core-memory-quick-auto-desc'])}
                    </span>
                  </span>
                  <NativeSwitch
                    checked={!!view?.automaticMemory}
                    disabled={!view || busyField === 'enabled'}
                    onChange={(event) => void toggle('enabled', event.currentTarget.checked)}
                  />
                </label>
              </div>
            </>
          )}

          {!client && api?.openPanel && (
            <div className="flex justify-end border-t border-border pt-control">
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  onOpenChange(false);
                  api.openPanel?.('memory');
                }}
              >
                {t(($) => $['core-memory-quick-open-journal'])}
                <ExternalLink className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function useLongChatGuides() {
  const api: BridgeApi | undefined = Reflect.get(window, 'desket');
  const [guide, setGuide] = useState<GuidePreferences | null>(null);

  const refreshGuide = useCallback(async () => {
    if (!api?.operationGuide) return;
    try {
      const next = await api.operationGuide({ action: 'read' });
      if (next && Array.isArray(next.dismissed)) setGuide(next);
    } catch {
      // Ignore guide read errors in standalone test contexts.
    }
  }, [api]);

  useEffect(() => {
    void refreshGuide();
    const onFocus = () => void refreshGuide();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refreshGuide]);

  const dismissTask = useCallback(
    async (task: 'long-chat' | 'memory') => {
      setGuide((prev) =>
        prev
          ? { ...prev, dismissed: [...new Set([...prev.dismissed, task])] }
          : prev,
      );
      try {
        const next = await api?.operationGuide?.({ action: 'dismiss', task });
        if (next && Array.isArray(next.dismissed)) setGuide(next);
      } catch {
        // Keep optimistic dismissal.
      }
    },
    [api],
  );

  return { guide, dismissTask };
}

export function LongChatTour({
  active,
  sidebarOpen,
  onDismiss,
}: {
  active: boolean;
  sidebarOpen: boolean;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  const [step, setStep] = useState(0);
  if (!active) return null;

  const steps = [
    {
      target: sidebarOpen ? '#session-new' : '#session-sidebar-toggle',
      title: t(($) => $['core-guide-longchat-step1-title']),
      desc: t(($) => $['core-guide-longchat-step1-desc']),
    },
    {
      target: '#quick-memory-trigger',
      title: t(($) => $['core-guide-longchat-step2-title']),
      desc: t(($) => $['core-guide-longchat-step2-desc']),
    },
    {
      target: '#chat-assist-trigger',
      title: t(($) => $['core-guide-longchat-step3-title']),
      desc: t(($) => $['core-guide-longchat-step3-desc']),
    },
  ];
  const current = steps[step] ?? steps[0];
  const isLast = step >= steps.length - 1;

  return (
    <Spotlight
      key={`${step}:${current.target}`}
      id="long-chat-tour"
      target={current.target}
      title={current.title}
      onDismiss={onDismiss}
    >
      <MultilineCopy text={current.desc} />
      <div className="flex items-center justify-end gap-compact">
        {isLast ? (
          <Button size="sm" type="button" onClick={onDismiss}>
            {t(($) => $['core-guide-finish'])}
          </Button>
        ) : (
          <Button size="sm" type="button" onClick={() => setStep((s) => s + 1)}>
            {t(($) => $['core-guide-longchat-next'], {
              current: step + 1,
              total: steps.length,
            })}
          </Button>
        )}
      </div>
    </Spotlight>
  );
}

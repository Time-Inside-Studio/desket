import { useCallback, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ChevronDown, Sparkles } from 'lucide-react';
import { Button } from '../shared/ui/button';
import { Label } from '../shared/ui/label';
import { Textarea } from '../shared/ui/textarea';
import { cn } from '../shared/ui/utils';

export function useActionDrawer() {
  const [open, setOpen] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);

  const syncDraft = useCallback((text: string) => {
    const filled = !!text?.trim();
    setHasDraft(filled);
    if (filled) setOpen(true);
  }, []);

  useEffect(() => {
    window.syncChatActionDraft = syncDraft;
    return () => {
      if (window.syncChatActionDraft === syncDraft) delete window.syncChatActionDraft;
    };
  }, [syncDraft]);

  const toggle = useCallback(() => {
    setOpen((previous) => {
      const next = !previous;
      if (next) {
        requestAnimationFrame(() => {
          document.getElementById('action')?.focus();
        });
      }
      return next;
    });
  }, []);

  return { open, hasDraft, toggle, syncDraft };
}

export function ChatActionToggle({
  open,
  hasDraft,
  onToggle,
  compact = false,
}: {
  open: boolean;
  hasDraft: boolean;
  onToggle: () => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Button
      id="action-toggle"
      type="button"
      variant="ghost"
      size={compact ? 'xs' : 'compact'}
      aria-expanded={open}
      aria-controls="action-panel"
      aria-pressed={open}
      onClick={onToggle}
      className={cn(
        'chat-action-toggle gap-tight rounded-control border border-transparent text-muted-foreground hover:text-foreground',
        compact ? 'px-compact text-micro' : 'px-control',
        open && 'border-border bg-secondary text-foreground',
      )}
    >
      <Sparkles className="size-3" />
      <span>{t(($) => $['core-chat-action'])}</span>
      {hasDraft && !open && <span className="chat-action-dot size-1.5 rounded-full bg-primary" aria-hidden="true" />}
      <ChevronDown className={cn('chat-action-chevron size-3 transition-transform', open && 'rotate-180')} />
    </Button>
  );
}

export function ChatActionPanel({
  open,
  onDraftChange,
  compact = false,
}: {
  open: boolean;
  onDraftChange: (value: string) => void;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div id="action-panel" className="chat-action-panel" data-open={open} inert={!open} aria-hidden={!open}>
      <div className="min-h-0">
        <Label
          className={cn(
            'chat-field chat-field-action m-0 flex min-w-0 flex-col items-stretch gap-0.5',
            compact ? 'pt-compact' : 'pt-control',
          )}
        >
          <span className="px-0.5 text-micro leading-snug font-medium tracking-[0.02em] text-muted-foreground">
            {t(($) => $['core-chat-action'])}
          </span>
          <Textarea
            className={cn(
              'field-sizing-fixed block w-full border-0 bg-transparent p-0 shadow-none outline-none',
              compact
                ? 'h-field-control min-h-field-control max-h-[4lh] px-0.5 py-tight text-body leading-[1.6] text-secondary-foreground'
                : 'text-body',
            )}
            id="action"
            rows={compact ? 1 : 2}
            maxLength={2000}
            aria-label={t(($) => $['core-chat-action-label'])}
            placeholder={t(($) => $['core-chat-action-placeholder'])}
            onInput={(event) => onDraftChange(event.currentTarget.value)}
          />
        </Label>
      </div>
    </div>
  );
}

declare global {
  interface Window {
    syncChatActionDraft?: (text: string) => void;
  }
}

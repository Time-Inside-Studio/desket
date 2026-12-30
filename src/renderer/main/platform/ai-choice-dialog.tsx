import React from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, MessageCircle, Shirt, Sparkles } from 'lucide-react';
import { Badge } from '../../shared/ui/badge';
import { Button } from '../../shared/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '../../shared/ui/dialog';
import { MultilineCopy } from '../../shared/ui/tooltip';
import { ThemeCard } from './theme';

export function AiChoiceDialog({
  open,
  roleName,
  onChooseAi,
  onChooseOffline,
  onDismiss,
}: {
  open: boolean;
  roleName?: string;
  onChooseAi: () => void;
  onChooseOffline: () => void;
  onDismiss: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onDismiss();
      }}
    >
      <DialogContent id="ai-choice-dialog" className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-compact">
            <Sparkles className="size-5 shrink-0 text-primary" aria-hidden="true" />
            <span>
              {t(($) => $['core-guide-ai-choice-title'], {
                name: roleName || t(($) => $['core-common-current-role']),
              })}
            </span>
          </DialogTitle>
          <DialogDescription>
            <MultilineCopy text={t(($) => $['core-guide-ai-choice-subtitle'])} />
          </DialogDescription>
        </DialogHeader>

        <div className="grid gap-field sm:grid-cols-2">
          <div className="flex flex-col justify-between gap-field rounded-panel border-2 border-primary/45 bg-primary/5 p-inset">
            <div className="grid gap-control">
              <div
                aria-hidden="true"
                className="flex h-22 items-center justify-center rounded-control border border-primary/20 bg-card/85 px-field"
              >
                <svg viewBox="0 0 192 60" className="h-15 w-full text-primary">
                  <circle
                    cx="34"
                    cy="24"
                    r="9.5"
                    fill="currentColor"
                    fillOpacity="0.18"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  />
                  <path
                    d="M21 48v-4c0-7 6-12 13-12s13 5 13 12v4z"
                    fill="currentColor"
                    fillOpacity="0.14"
                    stroke="currentColor"
                    strokeWidth="1.6"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M56 30h24m-4-3.5L80 30l-4 3.5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <rect
                    x="88"
                    y="10"
                    width="88"
                    height="40"
                    rx="11"
                    fill="currentColor"
                    fillOpacity="0.11"
                    stroke="currentColor"
                    strokeWidth="1.6"
                  />
                  <line x1="102" y1="24" x2="156" y2="24" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  <line
                    x1="102"
                    y1="35"
                    x2="140"
                    y2="35"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeOpacity="0.55"
                  />
                  <path d="M162 31l1.8 3.7 3.7 1.8-3.7 1.8-1.8 3.7-1.8-3.7-3.7-1.8 3.7-1.8z" fill="currentColor" />
                </svg>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-compact">
                <strong className="text-body font-semibold">{t(($) => $['core-guide-ai-choice-chat-title'])}</strong>
                <Badge variant="default">{t(($) => $['core-guide-ai-choice-recommended'])}</Badge>
              </div>
              <MultilineCopy
                text={t(($) => $['core-guide-ai-choice-chat-desc'])}
                className="text-caption text-muted-foreground"
              />
            </div>
            <Button id="ai-choice-configure" type="button" onClick={onChooseAi} className="w-full justify-between">
              <span className="inline-flex items-center gap-compact">
                <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
                <span>{t(($) => $['core-guide-ai-choice-chat-cta'])}</span>
              </span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Button>
          </div>

          <div className="flex flex-col justify-between gap-field rounded-panel border border-border bg-card p-inset">
            <div className="grid gap-control">
              <div
                aria-hidden="true"
                className="flex h-22 items-center justify-center rounded-control border border-border/75 bg-surface-subtle/45 px-field"
              >
                <svg viewBox="0 0 192 60" className="h-15 w-full text-foreground/75">
                  <rect
                    x="16"
                    y="9"
                    width="96"
                    height="42"
                    rx="7"
                    fill="currentColor"
                    fillOpacity="0.06"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <line x1="17" y1="44" x2="111" y2="44" stroke="currentColor" strokeOpacity="0.25" strokeWidth="1" />
                  <circle
                    cx="94"
                    cy="31"
                    r="7.5"
                    fill="currentColor"
                    fillOpacity="0.2"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M122 30h16"
                    stroke="currentColor"
                    strokeOpacity="0.45"
                    strokeWidth="1.4"
                    strokeDasharray="3 2.5"
                  />
                  <rect
                    x="144"
                    y="12"
                    width="32"
                    height="36"
                    rx="7"
                    fill="currentColor"
                    fillOpacity="0.08"
                    stroke="currentColor"
                    strokeWidth="1.5"
                  />
                  <path
                    d="M153 24l7-5 7 5v15h-14z"
                    fill="currentColor"
                    fillOpacity="0.24"
                    stroke="currentColor"
                    strokeWidth="1.2"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <strong className="text-body font-semibold">{t(($) => $['core-guide-ai-choice-offline-title'])}</strong>
              <MultilineCopy
                text={t(($) => $['core-guide-ai-choice-offline-desc'])}
                className="text-caption text-muted-foreground"
              />
            </div>
            <Button
              id="ai-choice-offline"
              type="button"
              variant="outline"
              onClick={onChooseOffline}
              className="w-full justify-between"
            >
              <span className="inline-flex items-center gap-compact">
                <Shirt className="size-4 shrink-0" aria-hidden="true" />
                <span>{t(($) => $['core-guide-ai-choice-offline-cta'])}</span>
              </span>
              <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
            </Button>
          </div>
        </div>

        <p className="m-0 text-caption text-muted-foreground">{t(($) => $['core-guide-ai-choice-note'])}</p>
      </DialogContent>
    </Dialog>
  );
}

export function SyncMilestoneCard({ onOpenSync, onDismiss }: { onOpenSync: () => void; onDismiss: () => void }) {
  const { t } = useTranslation();
  return (
    <ThemeCard className="m-0 grid gap-field rounded-panel border border-border bg-card p-inset shadow-none @min-[680px]:grid-cols-[auto_minmax(0,1fr)_auto] @min-[680px]:items-center">
      <div
        aria-hidden="true"
        className="flex items-center justify-center rounded-control border border-primary/20 bg-primary/6 px-field py-control text-primary"
      >
        <svg viewBox="0 0 116 40" className="h-9 w-28 text-current">
          {/* Desktop monitor */}
          <rect
            x="6"
            y="7"
            width="32"
            height="21"
            rx="3.5"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <path d="M16 33h12M22 28v5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
          {/* Encrypted P2P bidirectional link */}
          <path
            d="M44 16h28m-3.5-3L72 16l-3.5 3M72 24H44m3.5-3L44 24l3.5 3"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.3"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Mobile phone */}
          <rect
            x="80"
            y="6"
            width="18"
            height="28"
            rx="4"
            fill="currentColor"
            fillOpacity="0.14"
            stroke="currentColor"
            strokeWidth="1.5"
          />
          <line x1="86" y1="30" x2="92" y2="30" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      </div>
      <div className="grid min-w-0 gap-tight">
        <strong className="text-body font-semibold">{t(($) => $['core-guide-sync-milestone-title'])}</strong>
        <MultilineCopy
          text={t(($) => $['core-guide-sync-milestone-desc'])}
          className="text-caption text-muted-foreground"
        />
      </div>
      <div className="flex flex-wrap items-center gap-control">
        <Button size="sm" variant="ghost" type="button" onClick={onDismiss}>
          {t(($) => $['core-guide-sync-milestone-later'])}
        </Button>
        <Button size="sm" variant="outline" type="button" onClick={onOpenSync}>
          <span>{t(($) => $['core-guide-sync-milestone-cta'])}</span>
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Button>
      </div>
    </ThemeCard>
  );
}

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageSquare, PanelRightClose, RotateCcw } from 'lucide-react';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Skeleton } from '../shared/ui/skeleton';
import { cn } from '../shared/ui/utils';
import { createWindowView } from '../shared/window-view';
import { closeSceneLayers, SceneLayersToggle } from './scene-layers';

export const sceneLoading = createWindowView(true);
window.setSceneLoading = sceneLoading.publish;

export function SceneLoading() {
  const { t } = useTranslation();
  const loading = sceneLoading.useSnapshot();
  return (
    <div className="scene-loading" data-loading={loading} inert={!loading} aria-hidden={!loading}>
      <Skeleton label={t(($) => $['core-common-loading'])} />
    </div>
  );
}

export function SceneTitleBar({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  return (
    <header className="scene-titlebar" aria-label={t(($) => $['core-platform-title-bar'])}>
      {children}
      <SceneLayersToggle />
    </header>
  );
}

export function SceneStatus({ className }: { className: string }) {
  return (
    <span
      id="status"
      role="status"
      className={cn(
        'wrap-anywhere rounded-control bg-card px-row py-tight text-caption text-card-foreground shadow-raised empty:hidden',
        className,
      )}
    />
  );
}

export function ScenePositionReset() {
  const { t } = useTranslation();
  const label = t(($) => $['scene-reset-position']);
  return (
    <IconTooltipButton
      id="scene-position-reset"
      type="button"
      size="icon-compact"
      variant="outline"
      ariaLabel={label}
      tooltip={label}
      hidden
    >
      <RotateCcw aria-hidden="true" />
    </IconTooltipButton>
  );
}

export function SceneComposer({ id, inputId, children }: { id: string; inputId: string; children: ReactNode }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(true);
  const toggle = useRef<HTMLButtonElement>(null);
  const focusInput = useRef(false);
  useEffect(() => {
    function reveal() {
      closeSceneLayers();
      focusInput.current = true;
      setOpen(true);
      requestAnimationFrame(() => document.getElementById(inputId)?.focus());
    }
    window.addEventListener('scene:focus-composer', reveal);
    return () => window.removeEventListener('scene:focus-composer', reveal);
  }, [inputId]);
  useEffect(() => {
    if (open && focusInput.current) {
      focusInput.current = false;
      document.getElementById(inputId)?.focus();
    }
  }, [open, inputId]);
  const label = t(open ? ($) => $['core-chat-collapse-input'] : ($) => $['core-toolbar-quick']);
  return (
    <aside id={id} className="scene-side-composer" data-open={open}>
      <IconTooltipButton
        ref={toggle}
        type="button"
        size="icon-compact"
        variant="outline"
        className="scene-composer-toggle"
        ariaLabel={label}
        tooltip={label}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => {
          focusInput.current = !open;
          setOpen(!open);
        }}
      >
        {open ? <PanelRightClose aria-hidden="true" /> : <MessageSquare aria-hidden="true" />}
      </IconTooltipButton>
      <div
        id={`${id}-panel`}
        className="scene-composer-panel min-w-0 rounded-s-panel border border-border bg-card px-row py-control text-card-foreground shadow-floating focus-within:border-ring"
        inert={!open}
        aria-hidden={!open}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return;
          event.preventDefault();
          setOpen(false);
          toggle.current?.focus();
        }}
      >
        <ScrollArea className="scene-composer-scroll" viewport={{ tabIndex: -1 }}>
          {children}
        </ScrollArea>
      </div>
    </aside>
  );
}

declare global {
  interface Window {
    setSceneLoading: typeof sceneLoading.publish;
  }
}

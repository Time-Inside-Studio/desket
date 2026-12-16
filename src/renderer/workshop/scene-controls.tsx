import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { MessageSquare, PanelRightClose, RotateCcw } from 'lucide-react';
import { Button } from '../shared/ui/button';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Skeleton } from '../shared/ui/skeleton';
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

export function ScenePositionReset() {
  const { t } = useTranslation();
  const label = t(($) => $['scene-reset-position']);
  return (
    <Button
      id="scene-position-reset"
      type="button"
      size="icon-sm"
      variant="outline"
      aria-label={label}
      title={label}
      hidden
    >
      <RotateCcw aria-hidden="true" />
    </Button>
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
      <Button
        ref={toggle}
        type="button"
        size="icon-sm"
        variant="outline"
        className="scene-composer-toggle"
        aria-label={label}
        title={label}
        aria-expanded={open}
        aria-controls={`${id}-panel`}
        onClick={() => {
          focusInput.current = !open;
          setOpen(!open);
        }}
      >
        {open ? <PanelRightClose aria-hidden="true" /> : <MessageSquare aria-hidden="true" />}
      </Button>
      <div
        id={`${id}-panel`}
        className="scene-composer-panel scene-composer-card"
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

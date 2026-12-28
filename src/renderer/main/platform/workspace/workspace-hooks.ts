import { useEffect, useRef, useState, type RefObject } from 'react';
import type { WorkspaceTarget, WorkspaceView } from './model';
import type { notify } from '../notifications';

type NavigationMetric = { page: string; started: number };
type WorkspaceCallbacks = {
  navigate: (page: string, target?: WorkspaceTarget, breadcrumbIndex?: number) => Promise<boolean>;
  launch: (characterId: string, version?: string, actionKey?: string) => Promise<void>;
  restartRole: (instanceId: string) => Promise<void>;
  notify: typeof notify;
  refresh: () => Promise<void>;
};

export function useWorkspaceBridge(view: RefObject<WorkspaceView | null>, callbacks: WorkspaceCallbacks) {
  const latest = useRef(callbacks);
  latest.current = callbacks;
  useEffect(() => {
    const report = (error: unknown) =>
      latest.current.notify(error instanceof Error ? error.message : String(error), true);
    const navigate = (...args: Parameters<WorkspaceCallbacks['navigate']>) =>
      latest.current.navigate(...args).catch(report);
    const refresh = () => latest.current.refresh().catch(report);
    const openIncident = (event: Event) => {
      void navigate('diagnostics', { incidentId: (event as CustomEvent<string>).detail });
    };
    window.addEventListener('desket:diagnostic-incident', openIncident);
    window.PlatformSettings.connect({
      library: () => view.current,
      navigate,
      status: (...args: Parameters<WorkspaceCallbacks['notify']>) => latest.current.notify(...args),
      runtime: (characterId?: string) =>
        characterId
          ? view.current?.instances?.find((instance) => instance.characterId === characterId) || { phase: 'idle' }
          : view.current?.runtime,
      launch: (...args: Parameters<WorkspaceCallbacks['launch']>) => latest.current.launch(...args),
      restartRole: (instanceId: string) => latest.current.restartRole(instanceId),
    });
    const offNavigate = window.platform.onNavigate((target: WorkspaceTarget & { page: string }) =>
      navigate(target.page, target),
    );
    let changeTimer: ReturnType<typeof setTimeout>;
    const offChange = window.platform.onChange(() => {
      clearTimeout(changeTimer);
      changeTimer = setTimeout(refresh, 40);
    });
    void refresh();
    return () => {
      clearTimeout(changeTimer);
      window.removeEventListener('desket:diagnostic-incident', openIncident);
      offNavigate();
      offChange();
    };
  }, [view]);
}

export function usePageReadiness(
  metric: NavigationMetric | null,
  setMetric: (metric: NavigationMetric | null) => void,
  page: string,
  opening: string,
  viewportRef: RefObject<HTMLDivElement | null>,
) {
  useEffect(() => {
    const viewport = viewportRef.current;
    if (!metric || metric.page !== page || opening || !viewport) return;
    let frame = 0;
    const observer = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(check);
    });
    function check() {
      frame = 0;
      const pending = viewport!.querySelectorAll('.page-skeleton, [aria-busy="true"]') as NodeListOf<HTMLElement>;
      if (Array.from(pending).some((element) => element.getClientRects().length > 0)) return;
      observer.disconnect();
      window.platform.startup?.('page-ready', performance.now() - metric!.started, page);
      setMetric(null);
    }
    observer.observe(viewport, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['hidden', 'aria-busy', 'class', 'style'],
    });
    frame = requestAnimationFrame(check);
    const timer = setTimeout(() => observer.disconnect(), 30000);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      clearTimeout(timer);
    };
  }, [metric, opening, page, setMetric, viewportRef]);
}

export function useWorkspaceAction(refresh: () => Promise<void>, notify: (message: string, error?: boolean) => void) {
  const [busy, setBusy] = useState(false);
  const [pendingAction, setPendingAction] = useState('');
  const operation = useRef(0);

  async function act(action: () => unknown, interrupt = false, actionKey = '') {
    if (operation.current && !interrupt) return;
    operation.current++;
    setBusy(true);
    if (actionKey) setPendingAction(actionKey);
    try {
      await action();
    } catch (error) {
      notify(error instanceof Error ? error.message : String(error), true);
    } finally {
      operation.current--;
      setBusy(operation.current > 0);
      if (actionKey) setPendingAction((currentAction) => (currentAction === actionKey ? '' : currentAction));
      try {
        await refresh();
      } catch (error) {
        notify(error instanceof Error ? error.message : String(error), true);
      }
    }
  }

  return { act, busy, pendingAction };
}

export function useWindowFileDrop(requestImport: (paths: string[]) => void) {
  const [windowDragging, setWindowDragging] = useState(false);
  const requestImportRef = useRef(requestImport);
  requestImportRef.current = requestImport;

  useEffect(() => {
    let dragDepth = 0;
    const clearDrag = () => {
      dragDepth = 0;
      setWindowDragging(false);
    };
    const drop = (paths: string[]) => {
      clearDrag();
      requestImportRef.current(paths);
    };
    const off = window.platform.onNativeFileDrop?.(({ paths }) => drop(paths));
    const dragEnter = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      dragDepth++;
      setWindowDragging(true);
    };
    const dragOver = (event: DragEvent) => {
      if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
    };
    const dragLeave = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) clearDrag();
    };
    const fileDrop = (event: DragEvent) => {
      if (!event.dataTransfer?.types.includes('Files')) return;
      event.preventDefault();
      if (off) clearDrag();
      else drop(Array.from(event.dataTransfer.files, (file) => window.platform.droppedPath(file)));
    };
    window.addEventListener('dragenter', dragEnter);
    window.addEventListener('dragover', dragOver);
    window.addEventListener('dragleave', dragLeave);
    window.addEventListener('drop', fileDrop);
    window.addEventListener('blur', clearDrag);
    return () => {
      off?.();
      window.removeEventListener('dragenter', dragEnter);
      window.removeEventListener('dragover', dragOver);
      window.removeEventListener('dragleave', dragLeave);
      window.removeEventListener('drop', fileDrop);
      window.removeEventListener('blur', clearDrag);
    };
  }, []);

  return windowDragging;
}

import { mountWindow } from '../shared/mount-window';
import { Button } from '../shared/ui/button';
import { useTranslation } from 'react-i18next';
import { applyWindowTheme } from './platform/window-theme';

function Toolbar() {
  const { t } = useTranslation();
  const controlClass = 'absolute box-border cursor-pointer touch-none';
  return (
    <nav aria-label={t(($) => $['core-toolbar-title'])}>
      <Button
        id="badge"
        className={`${controlClass} rounded-full border-0 bg-transparent p-0`}
        type="button"
        variant="ghost"
        aria-label="展开桌宠操作"
        aria-expanded={false}
        aria-controls="actions"
      >
        <img
          id="badge-image"
          className="pointer-events-none block h-full w-full object-contain select-none"
          alt=""
          draggable={false}
        />
        <span
          id="generic-badge"
          className="box-border grid h-full w-full place-items-center rounded-full border-2 border-border bg-card text-foreground"
          hidden
        >
          {t(($) => $['core-toolbar-badge'])}
        </span>
      </Button>
      <div id="actions" role="group" aria-label={t(($) => $['core-toolbar-actions'])} hidden>
        <Button id="feed" className={controlClass} variant="ghost" type="button" title="喂食">
          {t(($) => $['core-toolbar-feed'])}
        </Button>
        <Button id="rest" className={controlClass} variant="ghost" type="button" title="休息或叫醒">
          休息
        </Button>
        <Button
          id="chat"
          className={controlClass}
          variant="ghost"
          type="button"
          title={t(($) => $['core-toolbar-quick']) + ' Ctrl+Alt+C'}
        >
          {t(($) => $['core-toolbar-quick'])}
        </Button>
        <Button
          id="file-search"
          className={controlClass}
          variant="ghost"
          type="button"
          title={t(($) => $['core-toolbar-find-title'])}
        >
          {t(($) => $['core-toolbar-find'])}
        </Button>
        <Button
          id="hide"
          className={controlClass}
          variant="ghost"
          type="button"
          title={t(($) => $['core-toolbar-hide']) + ' Ctrl+Alt+H'}
        >
          {t(($) => $['core-toolbar-hide'])}
        </Button>
      </div>
    </nav>
  );
}

mountWindow(<Toolbar />);
applyWindowTheme();

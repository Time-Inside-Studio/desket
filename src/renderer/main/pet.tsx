import { AppearanceTransition, transitionControls } from '../shared/appearance-view';
import { mountWindow } from '../shared/mount-window';
import { Button } from '../shared/ui/button';
import { useTranslation } from 'react-i18next';

function Pet() {
  const { t } = useTranslation();
  return (
    <>
      <div
        id={'system-status'}
        className="pointer-events-auto absolute top-[6px] left-1/2 z-[5] max-w-[320px] -translate-x-1/2 rounded-[4px] border border-border bg-card px-[11px] py-[8px] text-[12px] leading-[1.65] text-foreground"
        role={'status'}
        hidden
      />
      <div
        id={'head-seat-hint'}
        className="pointer-events-none absolute top-2 left-1/2 z-20 -translate-x-1/2 rounded-[8px] bg-card px-[12px] py-[7px] text-[12px] text-muted-foreground"
        role={'status'}
        hidden
      >
        {t(($) => $['core-panel-identity-seat-hint'])}
      </div>
      <div id={'character'} className="absolute inset-x-[8px] top-[64px] bottom-[51px]">
        <canvas id={'pet'} tabIndex={0} aria-label={'示例角色，点击互动，拖动移动，滚轮缩放'} />
      </div>
      <nav
        id={'toolbar'}
        aria-label={t(($) => $['core-toolbar-title'])}
        className="hidden! absolute bottom-2 left-1/2 z-[3] flex -translate-x-1/2 items-center justify-center gap-0 rounded-[5px] border border-border bg-card px-[6px] py-[3px] whitespace-nowrap shadow-[0_2px_5px_rgb(20_22_30_/_12%)]"
        hidden
        inert
      >
        <Button variant="ghost" id={'feed'} title={'喂食'}>
          {t(($) => $['core-toolbar-feed'])}
        </Button>
        <i className="h-[12px] w-px bg-card" />
        <Button variant="ghost" id={'rest'} title={'休息或叫醒'}>
          {'休息'}
        </Button>
        <i className="h-[12px] w-px bg-card" />
        <Button variant="ghost" id={'chat'} title={t(($) => $['core-toolbar-quick']) + ' Ctrl+Alt+C'}>
          {t(($) => $['core-toolbar-quick'])}
        </Button>
        <Button variant="ghost" id={'hide'} title={t(($) => $['core-toolbar-hide']) + ' Ctrl+Alt+H'}>
          {t(($) => $['core-toolbar-hide'])}
        </Button>
        <Button
          variant="ghost"
          id={'menu'}
          className="text-[18px]! leading-[16px]"
          title={t(($) => $['core-toolbar-more'])}
          aria-label={t(($) => $['core-toolbar-more'])}
        >
          {'···'}
        </Button>
      </nav>
      <AppearanceTransition Button={Button} variant="ghost" />
    </>
  );
}

mountWindow(<Pet />);
window.renderAppearanceTransition = transitionControls.publish;

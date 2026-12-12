import { mountWindow } from '../shared/mount-window';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Card } from '../shared/ui/card';
import { useTranslation } from 'react-i18next';
import { applyWindowTheme } from './platform/window-theme';

function Speech() {
  const { t } = useTranslation();
  return (
    <>
      <Card
        id={'card'}
        className="ui-frame box-border max-h-[234px] rounded-[5px] border border-border bg-card px-[14px] py-[13px] shadow-[0_2px_5px_rgb(20_22_30_/_12%)]"
      >
        <ScrollArea
          className="max-h-[204px]"
          viewport={{
            id: 'line',
            role: 'button',
            'aria-label': t(($) => $['core-speech-controls']),
            className:
              'min-h-[23px] cursor-pointer text-left leading-[23px] whitespace-pre-wrap select-none [line-break:strict] [overflow-wrap:break-word] [word-break:normal]',
          }}
        >
          <span id={'text'} className="pointer-events-none whitespace-pre-wrap" />
        </ScrollArea>
      </Card>
    </>
  );
}

mountWindow(<Speech />);
applyWindowTheme();

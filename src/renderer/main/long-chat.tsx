import { mountWindow } from '../shared/mount-window';
import { Button } from '../shared/ui/button';
import { Label } from '../shared/ui/label';
import { Textarea } from '../shared/ui/textarea';
import { ScrollArea } from '../shared/ui/scroll-area';
import { chatMessages, LongChatMessages } from './long-chat-messages';
import { chatWardrobePicker, ChatWardrobePicker } from './chat-wardrobe-picker';
import { useTranslation } from 'react-i18next';

function LongChat() {
  const { t } = useTranslation();
  return (
    <>
      <header className="flex items-center gap-(--control-gap) px-(--panel-padding) py-3">
        <div className="min-w-0 flex-1">
          <h1 className="m-0 text-[21px] leading-[1.5] font-normal">{t(($) => $['core-chat-title'])}</h1>
          <p className="m-0 text-[11px]">{t(($) => $['core-chat-subtitle'])}</p>
        </div>
        <Button variant="ghost" id={'records'}>
          {t(($) => $['core-chat-records'])}
        </Button>
        <Button variant="ghost" id={'close'}>
          {t(($) => $['core-chat-collapse'])}
        </Button>
      </header>
      <LongChatMessages />
      <Button variant="ghost" id={'latest'} className="mb-2.5 self-center" hidden>
        {t(($) => $['core-chat-new-messages'])}
      </Button>
      <section id={'chat-dock'} aria-label={t(($) => $['core-chat-current'])}>
        <div id={'current-exchange'}>
          <canvas id={'chat-head'} aria-label={'示例角色当前的表情'} role={'img'} />
          <ScrollArea
            className="current-reply"
            viewport={{
              id: 'current-reply',
              role: 'region',
              'aria-label': '示例角色的最新回复',
              className: 'overscroll-contain',
            }}
          >
            <p id={'current-text'} className={'placeholder'}>
              {'示例角色的回复会显示在这里。'}
            </p>
          </ScrollArea>
        </div>
        <form
          id={'form'}
          className="ui-frame mx-[20px] mt-0 mb-[16px] rounded-[5px] border border-border bg-card px-[15px] py-[13px]"
        >
          <div className={'input-row'}>
            <div className={'chat-fields grid grid-cols-[minmax(0,1fr)] gap-[8px] flex-1 min-w-0'}>
              <Label className={'chat-field flex-col min-w-0 m-0 flex gap-[3px]'}>
                <span>{t(($) => $['core-chat-dialogue'])}</span>
                <Textarea
                  className="field-sizing-fixed block min-h-[72px] max-h-[150px] w-full resize-y border-0 bg-transparent p-0 text-[14px] leading-[1.8] outline-none"
                  id={'message'}
                  rows={2}
                  maxLength={2000}
                  aria-label={'对示例角色说的话'}
                  placeholder={t(($) => $['core-chat-long-placeholder'])}
                />
              </Label>
              <ChatWardrobePicker />
              <Label className={'chat-field flex-col min-w-0 m-0 flex gap-[3px]'}>
                <span>{t(($) => $['core-chat-action'])}</span>
                <Textarea
                  className="field-sizing-fixed min-h-0"
                  id={'action'}
                  rows={2}
                  maxLength={2000}
                  aria-label={t(($) => $['core-chat-action-label'])}
                  placeholder={t(($) => $['core-chat-action-placeholder'])}
                />
              </Label>
            </div>
            <Button id={'send'} type={'submit'}>
              {t(($) => $['core-chat-send'])}
            </Button>
          </div>
          <div className="composer-footer mt-2 flex items-center justify-end gap-(--control-gap)" hidden>
            <span
              id={'status'}
              className="flex-1 whitespace-pre-wrap text-[11px] leading-[1.7] text-foreground"
              role={'status'}
            />
            <Button variant="ghost" id={'settings'} type={'button'} hidden>
              {t(($) => $['core-chat-interface'])}
            </Button>
            <Button variant="ghost" id={'cancel'} type={'button'} hidden>
              {t(($) => $['core-chat-cancel-wait'])}
            </Button>
          </div>
          <small className="mt-2 block text-[10px] text-muted-foreground">{t(($) => $['core-chat-hint'])}</small>
        </form>
      </section>
    </>
  );
}

mountWindow(<LongChat />);
window.renderLongChatMessages = chatMessages.publishSync;
window.renderChatWardrobe = chatWardrobePicker.publish;

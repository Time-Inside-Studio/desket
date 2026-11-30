import { mountWindow } from '../shared/mount-window';
import { Button } from '../shared/ui/button';
import { Textarea } from '../shared/ui/textarea';
import { ScrollArea } from '../shared/ui/scroll-area';
import { chatWardrobePicker, ChatWardrobePicker } from './chat-wardrobe-picker';
import { useTranslation } from 'react-i18next';

function QuickChat() {
  const { t } = useTranslation();
  return (
    <form
      id="form"
      className="ui-frame rounded-[5px] border border-border bg-card px-[6px] py-[5px] shadow-[0_2px_5px_rgb(20_22_30_/_12%)]"
    >
      <div className="composer flex items-end gap-1">
        <Button
          id="close"
          className="w-[26px] p-[2px] text-[24px] leading-[28px] font-normal [font-family:'Segoe_UI',sans-serif]"
          type="button"
          variant="ghost"
          title={t(($) => $['core-chat-collapse-key'])}
          aria-label={t(($) => $['core-chat-collapse-input'])}
        >
          ‹
        </Button>
        <div className="chat-fields grid grid-cols-[minmax(0,1fr)] gap-[8px] flex-1 min-w-0">
          <label className="chat-field flex-col min-w-0 m-0 flex gap-[3px]">
            <span>{t(($) => $['core-chat-dialogue'])}</span>
            <Textarea
              className="field-sizing-fixed m-0 block h-[35px] min-h-0 min-w-0 max-h-[81px] flex-1 resize-none overflow-y-hidden rounded-(--radius) border-0 bg-transparent px-[4px] py-[6px] text-[14px] leading-[23px] shadow-none outline-none"
              id="message"
              maxLength={2000}
              rows={1}
              placeholder="和示例角色说点什么……"
              aria-label="对示例角色说的话"
            />
          </label>
          <ChatWardrobePicker />
          <label className="chat-field flex-col min-w-0 m-0 flex gap-[3px]">
            <span>{t(($) => $['core-chat-action'])}</span>
            <Textarea
              className="field-sizing-fixed min-h-0"
              id="action"
              rows={2}
              maxLength={2000}
              aria-label={t(($) => $['core-chat-action-label'])}
              placeholder={t(($) => $['core-chat-action-placeholder'])}
            />
          </label>
        </div>
        <Button id="cancel" type="button" variant="ghost" hidden>
          {t(($) => $['core-common-cancel'])}
        </Button>
        <Button id="send" className="font-semibold" type="submit" aria-label={t(($) => $['core-chat-send-label'])}>
          {t(($) => $['core-chat-send'])}
        </Button>
      </div>
      <div className="flex justify-end">
        <Button
          id="open-dialogue"
          className="min-h-[24px]! px-[6px]! py-[2px]!"
          size="sm"
          variant="ghost"
          type="button"
        >
          {t(($) => $['core-chat-open-window'])}
        </Button>
      </div>
      <div id="status-row" className="mt-1 flex items-center gap-1.5 border-t border-border px-1 pt-1.5" hidden>
        <ScrollArea
          className="max-h-[120px] flex-1"
          viewport={{ role: 'region', 'aria-label': t(($) => $['core-chat-status']), className: 'overscroll-contain' }}
        >
          <p
            id="status"
            className="m-0 whitespace-pre-wrap text-[11px] leading-[17px] text-foreground [overflow-wrap:anywhere]"
            role="status"
          />
        </ScrollArea>
        <Button
          id="settings"
          className="min-h-[23px] px-[4px] py-0 text-[11px]"
          size="sm"
          variant="ghost"
          type="button"
          hidden
        >
          {t(($) => $['core-common-settings'])}
        </Button>
      </div>
    </form>
  );
}

mountWindow(<QuickChat />);
window.renderChatWardrobe = chatWardrobePicker.publish;

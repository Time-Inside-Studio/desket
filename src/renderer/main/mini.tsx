import { useTranslation } from 'react-i18next';
import { ArrowUpRight, Send, Settings, Square, X } from 'lucide-react';
import { mountWindow } from '../shared/mount-window';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { Textarea } from '../shared/ui/textarea';
import { ScrollArea } from '../shared/ui/scroll-area';
import { ThemeScope } from './platform/theme';
import { ChatActionPanel, ChatActionToggle, useActionDrawer, useChatAppearance } from './chat-action-field';
import { chatWardrobePicker, ChatWardrobePicker } from './chat-wardrobe-picker';

const miniTheme = createWindowView<unknown>(null);

function QuickChat() {
  const { t } = useTranslation();
  const theme = miniTheme.useSnapshot();
  useChatAppearance();
  const actionDrawer = useActionDrawer();

  return (
    <ThemeScope theme={theme} className="mini-theme-scope bg-transparent text-foreground">
      <form
        id="form"
        className="mini-composer rounded-[calc(var(--radius)+2px)] border border-border bg-card shadow-(--shadow-popover)"
      >
        <div className="chat-fields grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
          <div className="chat-field m-0 flex min-w-0 flex-col">
            <Textarea
              className="field-sizing-fixed m-0 block h-[35px] min-h-[35px] max-h-[81px] w-full resize-none border-0 bg-transparent px-0.5 py-1 text-[13.5px] leading-[22px] text-foreground shadow-none outline-none"
              id="message"
              maxLength={2000}
              rows={1}
              placeholder={t(($) => $['core-chat-long-placeholder'])}
              aria-label={t(($) => $['core-chat-dialogue'])}
            />
          </div>
          <ChatActionPanel open={actionDrawer.open} onDraftChange={actionDrawer.syncDraft} compact />
        </div>

        <div className="composer mt-1.5 flex flex-wrap items-center justify-between gap-1 border-t border-border/70 pt-1.5">
          <div className="mini-tools flex min-w-0 flex-wrap items-center gap-1">
            <Button
              id="close"
              className="size-6 shrink-0 p-0 text-muted-foreground hover:text-foreground"
              type="button"
              variant="ghost"
              size="icon-xs"
              title={t(($) => $['core-chat-collapse-key'])}
              aria-label={t(($) => $['core-chat-collapse-input'])}
            >
              <X className="size-3.5" />
            </Button>
            <ChatActionToggle
              open={actionDrawer.open}
              hasDraft={actionDrawer.hasDraft}
              onToggle={actionDrawer.toggle}
              compact
            />
            <ChatWardrobePicker />
          </div>

          <div className="mini-actions flex shrink-0 items-center gap-1">
            <Button
              id="open-dialogue"
              className="h-6 gap-1 px-1.5 text-[11px] font-normal text-muted-foreground hover:text-foreground"
              size="xs"
              variant="ghost"
              type="button"
              title={t(($) => $['core-chat-title'])}
            >
              <span>{t(($) => $['core-chat-title'])}</span>
              <ArrowUpRight className="size-3" />
            </Button>
            <Button id="cancel" type="button" variant="outline" size="xs" className="h-6 gap-1 px-2 text-[11px]" hidden>
              <Square className="size-2.5" />
              <span>{t(($) => $['core-common-cancel'])}</span>
            </Button>
            <Button
              id="send"
              className="h-6 gap-1 px-2.5 text-[11.5px] font-medium"
              size="xs"
              type="submit"
              aria-label={t(($) => $['core-chat-send-label'])}
            >
              <Send className="size-3" />
              <span>{t(($) => $['core-chat-send'])}</span>
            </Button>
          </div>
        </div>

        <div
          id="status-row"
          className="mt-1.5 flex items-center gap-1.5 border-t border-border/70 px-0.5 pt-1.5"
          hidden
        >
          <ScrollArea
            className="max-h-[120px] flex-1"
            viewport={{
              role: 'region',
              'aria-label': t(($) => $['core-chat-status']),
              className: 'overscroll-contain',
            }}
          >
            <p
              id="status"
              className="m-0 whitespace-pre-wrap text-[11px] leading-[17px] text-muted-foreground [overflow-wrap:anywhere]"
              role="status"
            />
          </ScrollArea>
          <Button
            id="settings"
            className="h-5 gap-1 px-1.5 text-[11px]"
            size="xs"
            variant="outline"
            type="button"
            hidden
          >
            <Settings className="size-3" />
            <span>{t(($) => $['core-common-settings'])}</span>
          </Button>
        </div>
      </form>
    </ThemeScope>
  );
}

mountWindow(<QuickChat />);
window.renderChatWardrobe = chatWardrobePicker.publish;
window.renderMiniTheme = miniTheme.publish;

declare global {
  interface Window {
    renderMiniTheme: typeof miniTheme.publish;
  }
}

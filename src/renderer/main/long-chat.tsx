import { useTranslation } from 'react-i18next';
import { ArrowDown, History, PanelBottomClose, Send, Settings, Square } from 'lucide-react';
import { localizedRoleName } from '../shared/i18n';
import { mountWindow } from '../shared/mount-window';
import { createWindowView } from '../shared/window-view';
import { Button } from '../shared/ui/button';
import { Textarea } from '../shared/ui/textarea';
import { ScrollArea } from '../shared/ui/scroll-area';
import { ThemeScope } from './platform/theme';
import { ChatActionPanel, ChatActionToggle, useActionDrawer, useChatAppearance } from './chat-action-field';
import { chatMessages, LongChatMessages } from './long-chat-messages';
import { chatWardrobePicker, ChatWardrobePicker } from './chat-wardrobe-picker';

type RolePack = {
  name: string;
  presentation?: {
    avatar?: string;
    localized?: Record<string, { name?: string }>;
  };
};
type LongChatApi = {
  characterAsset?: (file: string) => string;
};

const longChatTheme = createWindowView<unknown>(null);
const longChatPack = createWindowView<RolePack | null>(null);

function resolveAvatar(api: LongChatApi | undefined, file?: string): string | undefined {
  if (!file || !api?.characterAsset) return undefined;
  try {
    return api.characterAsset(file);
  } catch {
    return undefined;
  }
}

function LongChat() {
  const { t, i18n } = useTranslation();
  const theme = longChatTheme.useSnapshot();
  const pack = longChatPack.useSnapshot();
  useChatAppearance();
  const actionDrawer = useActionDrawer();
  const api: LongChatApi | undefined = Reflect.get(window, 'desket');
  const roleName = pack ? localizedRoleName(pack, i18n.language) : '';
  const avatar = resolveAvatar(api, pack?.presentation?.avatar);

  return (
    <ThemeScope
      theme={theme}
      className="app-shell long-chat-shell flex h-dvh flex-col overflow-hidden bg-background text-foreground"
    >
      <header className="platform-window-bar long-chat-titlebar flex shrink-0 items-center justify-between gap-3 border-b border-border bg-background/95">
        <div className="long-chat-identity flex min-w-0 items-center gap-2.5">
          {avatar && (
            <span className="long-chat-avatar relative block size-7 shrink-0 overflow-hidden rounded-full border border-border bg-secondary">
              <img src={avatar} alt="" />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex items-baseline gap-2">
              <h1 className="m-0 truncate text-[14px] leading-[1.3] font-semibold tracking-[-0.01em] text-foreground">
                {roleName || t(($) => $['core-chat-title'])}
              </h1>
              {roleName && (
                <span className="hidden truncate text-[11px] font-normal text-muted-foreground sm:inline">
                  {t(($) => $['core-chat-title'])}
                </span>
              )}
            </div>
            <p className="m-0 truncate text-[11px] leading-[1.3] text-muted-foreground">
              {t(($) => $['core-chat-subtitle'])}
            </p>
          </div>
        </div>
        <div className="long-chat-titlebar-actions flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            id="records"
            className="h-7 gap-1.5 px-2.5 text-[12px] text-secondary-foreground hover:text-foreground"
          >
            <History className="size-3.5" />
            <span>{t(($) => $['core-chat-records'])}</span>
          </Button>
          <Button
            variant="ghost"
            size="sm"
            id="close"
            className="h-7 gap-1.5 px-2.5 text-[12px] text-secondary-foreground hover:text-foreground"
          >
            <PanelBottomClose className="size-3.5" />
            <span>{t(($) => $['core-chat-collapse'])}</span>
          </Button>
        </div>
      </header>

      <div className="long-chat-stage relative flex min-h-0 flex-1 flex-col">
        <LongChatMessages />
        <Button
          variant="outline"
          size="sm"
          id="latest"
          className="long-chat-latest absolute bottom-3 left-1/2 z-10 h-8 -translate-x-1/2 gap-1.5 rounded-full bg-card/95 px-3.5 text-[12px] shadow-(--shadow-popover) backdrop-blur-sm"
          hidden
        >
          <ArrowDown className="size-3.5" />
          <span>{t(($) => $['core-chat-new-messages'])}</span>
        </Button>
      </div>

      <section id="chat-dock" className="long-chat-dock shrink-0" aria-label={t(($) => $['core-chat-current'])}>
        <div className="long-chat-dock-inner mx-auto w-full max-w-[760px]">
          <div id="current-exchange" className="flex min-w-0 items-end gap-3.5">
            <canvas id="chat-head" aria-label={'示例角色当前的表情'} role="img" />
            <ScrollArea
              className="current-reply min-w-0 flex-1 rounded-(--radius) border border-border bg-card shadow-(--shadow-control)"
              viewport={{
                id: 'current-reply',
                role: 'region',
                'aria-label': '示例角色的最新回复',
                className: 'overscroll-contain',
              }}
            >
              <p id="current-text" className="placeholder select-text">
                {'示例角色的回复会显示在这里。'}
              </p>
            </ScrollArea>
          </div>

          <form
            id="form"
            className="long-chat-composer rounded-[calc(var(--radius)+2px)] border border-border bg-card shadow-(--shadow-control)"
          >
            <div className="chat-fields grid min-w-0 grid-cols-[minmax(0,1fr)] gap-1">
              <div className="chat-field m-0 flex min-w-0 flex-col">
                <Textarea
                  className="field-sizing-fixed block w-full border-0 bg-transparent p-0 text-[14px] shadow-none outline-none"
                  id="message"
                  rows={2}
                  maxLength={2000}
                  aria-label={'对示例角色说的话'}
                  placeholder={t(($) => $['core-chat-long-placeholder'])}
                />
              </div>
              <ChatActionPanel open={actionDrawer.open} onDraftChange={actionDrawer.syncDraft} />
            </div>

            <div className="input-row mt-2 flex min-w-0 flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-2">
              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                <ChatActionToggle
                  open={actionDrawer.open}
                  hasDraft={actionDrawer.hasDraft}
                  onToggle={actionDrawer.toggle}
                />
                <ChatWardrobePicker />
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                <small className="composer-hint hidden text-[11px] leading-[1.4] text-muted-foreground sm:inline">
                  {t(($) => $['core-chat-hint'])}
                </small>
                <Button
                  id="send"
                  type="submit"
                  size="sm"
                  className="h-8 shrink-0 gap-1.5 px-3.5 text-[13px] font-medium"
                >
                  <Send className="size-3.5" />
                  <span>{t(($) => $['core-chat-send'])}</span>
                </Button>
              </div>
            </div>

            <div
              className="composer-footer mt-2 flex flex-wrap items-center justify-end gap-2 border-t border-border/70 pt-2"
              hidden
            >
              <span
                id="status"
                className="min-w-0 flex-1 whitespace-pre-wrap text-[12px] leading-[1.6] text-muted-foreground"
                role="status"
              />
              <Button variant="outline" size="xs" id="settings" type="button" hidden>
                <Settings className="size-3" />
                <span>{t(($) => $['core-chat-interface'])}</span>
              </Button>
              <Button variant="outline" size="xs" id="cancel" type="button" hidden>
                <Square className="size-3" />
                <span>{t(($) => $['core-chat-cancel-wait'])}</span>
              </Button>
            </div>
          </form>
        </div>
      </section>
    </ThemeScope>
  );
}

mountWindow(<LongChat />);
window.renderLongChatMessages = chatMessages.publishSync;
window.renderChatWardrobe = chatWardrobePicker.publish;
window.renderLongChatTheme = longChatTheme.publish;
window.renderLongChatPack = longChatPack.publish;

declare global {
  interface Window {
    renderLongChatTheme: typeof longChatTheme.publish;
    renderLongChatPack: typeof longChatPack.publish;
  }
}

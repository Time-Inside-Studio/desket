import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import i18n from 'i18next';
import { initAppI18n } from './i18n';
import { TooltipProvider } from './ui/tooltip';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';

export function mountWindow(view: ReactNode) {
  const host = document.getElementById('window-view');
  if (!host) throw Error('找不到前端窗口容器');
  host.classList.add('contents');
  const root = createRoot(host);
  void initAppI18n();
  // Window controllers bind existing DOM events from the next script in the document.
  flushSync(() =>
    root.render(
      <I18nextProvider i18n={i18n}>
        <TooltipProvider delayDuration={250} skipDelayDuration={300}>
          {view}
        </TooltipProvider>
      </I18nextProvider>,
    ),
  );
}

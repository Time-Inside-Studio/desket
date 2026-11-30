import { createPortal } from 'react-dom';
import { toast, Toaster } from 'sonner';
import { useTranslation } from 'react-i18next';

export function notify(text: string, error = false) {
  if (!text) return;
  if (error) {
    toast.error(text, { id: text, duration: 8000 });
  } else {
    toast(text, { id: text });
  }
}

export function WindowToaster({ label, theme = 'light' }: { label: string; theme?: 'light' | 'dark' }) {
  const { t } = useTranslation();
  return createPortal(
    <Toaster
      position="bottom-right"
      theme={theme}
      richColors
      closeButton
      offset={20}
      visibleToasts={3}
      containerAriaLabel={label}
      toastOptions={{
        closeButtonAriaLabel: t(($) => $['core-common-close-notification'], { defaultValue: '关闭通知' }),
      }}
      className="window-toasts"
    />,
    document.body,
  );
}

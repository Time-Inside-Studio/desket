import { createPortal } from 'react-dom';
import { toast, Toaster } from 'sonner';

export function notify(text: string, error = false) {
  if (!text) return;
  if (error) {
    toast.error(text, { id: text, duration: 8000 });
  } else {
    toast(text, { id: text });
  }
}

export function WindowToaster({ label, theme = 'light' }: { label: string; theme?: 'light' | 'dark' }) {
  return createPortal(
    <Toaster
      position="bottom-right"
      theme={theme}
      richColors
      offset={20}
      visibleToasts={3}
      containerAriaLabel={label}
      className="window-toasts"
    />,
    document.body,
  );
}

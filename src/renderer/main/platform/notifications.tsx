import i18n from 'i18next';
import { toast } from 'sonner';
import { notify as baseNotify } from '../../shared/ui/sonner';

export function notify(text: string, error = false) {
  const incident = error && typeof text === 'string' && text.match(/\bDSK-[A-Z0-9]{8}\b/)?.[0];
  if (!incident) return baseNotify(text, error);
  const label = i18n.language.startsWith('zh')
    ? /^zh-(HK|TW)/i.test(i18n.language)
      ? '查看詳情'
      : '查看详情'
    : 'View details';
  toast.error(text, {
    id: text,
    duration: 8000,
    action: {
      label,
      onClick: () => window.dispatchEvent(new CustomEvent('desket:diagnostic-incident', { detail: incident })),
    },
  });
}

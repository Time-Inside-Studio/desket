import i18n from 'i18next';
import { toast } from 'sonner';
import { notify as baseNotify } from '../../shared/ui/sonner';

export function notify(text: string, error = false, action?: { id: string; label: string; onClick: () => void }) {
  if (action) {
    const { id, label, onClick } = action;
    toast(text, { id, duration: 10000, action: { label, onClick } });
    return;
  }
  const incident = error && typeof text === 'string' && text.match(/\bDSK-[A-Z0-9]{8}\b/)?.[0];
  if (!incident) return baseNotify(text, error);
  const label = i18n.t(($) => $['core-incident-view-details']);
  toast.error(text, {
    id: text,
    duration: 8000,
    action: {
      label,
      onClick: () => window.dispatchEvent(new CustomEvent('desket:diagnostic-incident', { detail: incident })),
    },
  });
}

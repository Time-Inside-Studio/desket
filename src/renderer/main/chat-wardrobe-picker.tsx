import { Shirt } from 'lucide-react';
import { createWindowView } from '../shared/window-view';
import { useTranslation } from 'react-i18next';
import { Button } from '../shared/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '../shared/ui/tooltip';

type Wardrobe = {
  open: boolean;
  toggle: () => void;
  options: { id: string; name: string; disabled: boolean; title?: string; choose: () => void }[];
};
export const chatWardrobePicker = createWindowView<Wardrobe | null>(null);

export function ChatWardrobePicker() {
  const { t } = useTranslation();
  const wardrobe = chatWardrobePicker.useSnapshot();
  if (!wardrobe) return null;
  return (
    <div className="chat-wardrobe flex min-w-0 items-start gap-compact">
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="outline"
            size="xs"
            type="button"
            className="chat-wardrobe-toggle text-micro"
            aria-label={t(($) => $['core-wardrobe-ui-choose'])}
            aria-controls="chat-wardrobe-picker"
            aria-expanded={wardrobe.open}
            onClick={wardrobe.toggle}
          >
            <Shirt className="size-3" aria-hidden="true" />
            <span>{'@'}</span>
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{t(($) => $['core-wardrobe-ui-choose'])}</TooltipContent>
      </Tooltip>
      <div
        className="chat-wardrobe-picker flex min-w-0 flex-wrap items-center gap-tight"
        id="chat-wardrobe-picker"
        data-open={wardrobe.open}
        inert={!wardrobe.open}
        role="group"
        aria-label={t(($) => $['core-wardrobe-ui-outfits'])}
      >
        {wardrobe.options.map(({ id, name, disabled, title, choose }) => (
          <Button
            key={id}
            variant="outline"
            size="xs"
            type="button"
            className="text-micro"
            disabled={disabled}
            title={title}
            onClick={choose}
          >
            {name}
          </Button>
        ))}
        {!wardrobe.options.length && (
          <span className="text-micro text-muted-foreground">{t(($) => $['core-wardrobe-ui-empty'])}</span>
        )}
      </div>
    </div>
  );
}

declare global {
  interface Window {
    renderChatWardrobe: typeof chatWardrobePicker.publish;
  }
}

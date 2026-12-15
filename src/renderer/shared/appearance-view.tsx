import type { ComponentType, ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { createWindowView } from './window-view';

type ButtonProps = ComponentProps<'button'> & { variant?: 'ghost' };
export const appearanceOverview = createWindowView<string | null>(null);

export function AppearanceOverview({ Button, variant, summaryOnly }: { Button: ComponentType<ButtonProps>; variant?: 'ghost'; summaryOnly?: boolean }) {
  const { t } = useTranslation();
  const text = appearanceOverview.useSnapshot();
  if (text === null) return null;
  if (summaryOnly) return <p className="scene-appearance-summary" role="status">{text}</p>;
  return (
    <div
      className="appearance-overview my-[10px] border-l-[3px] border-border bg-card px-[12px] py-[10px] text-[13px]"
      role="status"
    >
      <p className="m-0 mb-[5px] leading-[1.6]">{text}</p>
      <Button
        type="button"
        variant={variant}
        className="text-button"
        onClick={() => {
          const details = document.querySelector<HTMLDetailsElement>('#appearance');
          if (!details) return;
          details.open = true;
          details.scrollIntoView({ block: 'nearest' });
        }}
      >
        {t(($) => $['core-appearance-ui-adjust'])}
      </Button>
    </div>
  );
}

type Transition = { running: boolean; finish: () => void; cancel: () => void };
export const transitionControls = createWindowView<Transition | null>(null);

export function AppearanceTransition({ Button, variant }: { Button: ComponentType<ButtonProps>; variant?: 'ghost' }) {
  const { t } = useTranslation();
  const data = transitionControls.useSnapshot();
  return (
    <div
      id="clothing-transition-controls"
      hidden={!data?.running}
      role="group"
      aria-label={t(($) => $['core-appearance-ui-controls'])}
      className="pointer-events-auto fixed bottom-[12px] left-1/2 z-[10000] rounded-[10px] bg-[#253346] p-[8px] whitespace-nowrap text-white [transform:translateX(-50%)]"
    >
      <Button
        type="button"
        variant={variant}
        onClick={(event) => {
          event.stopPropagation();
          data?.finish();
        }}
      >
        {t(($) => $['core-appearance-ui-finish'])}
      </Button>
      <Button
        type="button"
        variant={variant}
        onClick={(event) => {
          event.stopPropagation();
          data?.cancel();
        }}
      >
        {t(($) => $['core-appearance-ui-cancel'])}
      </Button>
    </div>
  );
}

declare global {
  interface Window {
    renderAppearanceOverview: typeof appearanceOverview.publish;
    renderAppearanceTransition: typeof transitionControls.publish;
  }
}

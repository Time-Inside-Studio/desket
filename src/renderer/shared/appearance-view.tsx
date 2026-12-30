import { useTranslation } from 'react-i18next';
import { useSceneText } from './scene-text';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Toolbar } from './ui/page-layout';
import { createWindowView } from './window-view';

export const appearanceOverview = createWindowView<string | null>(null);

export function AppearanceOverview({ variant, summaryOnly }: { variant?: 'ghost'; summaryOnly?: boolean }) {
  const { t } = useTranslation();
  const text = appearanceOverview.useSnapshot();
  if (text === null) return null;
  if (summaryOnly)
    return (
      <p className="border-b border-border pb-row text-caption text-muted-foreground" role="status">
        {text}
      </p>
    );
  return (
    <div
      className="appearance-overview my-row rounded-control bg-surface-subtle px-field py-row text-body shadow-selected"
      role="status"
    >
      <p className="mb-compact leading-relaxed">{text}</p>
      <Button
        type="button"
        variant={variant}
        size="compact"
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

export function AppearanceLocks() {
  const text = useSceneText();
  return (
    <>
      <p id="appearance-hint" className="text-caption leading-relaxed text-muted-foreground empty:hidden" />
      <fieldset className="appearance-locks grid min-w-0 grid-cols-2 gap-row rounded-control border border-border p-row">
        <legend className="px-tight text-caption font-medium">{text(($) => $['scene-lock-appearance'])}</legend>
        <Label>
          <Input id="lock-outfit" type="checkbox" />
          {text(($) => $['scene-lock-outfit'])}
        </Label>
        <Label>
          <Input id="lock-pose" type="checkbox" />
          {text(($) => $['scene-lock-pose'])}
        </Label>
        <Label>
          <Input id="lock-body" type="checkbox" />
          {text(($) => $['scene-lock-body'])}
        </Label>
        <Label>
          <Input id="lock-location" type="checkbox" />
          {text(($) => $['scene-lock-location'])}
        </Label>
      </fieldset>
      <Toolbar className="appearance-actions">
        <Button
          id="pause-body"
          type="button"
          size="compact"
          variant="outline"
          className="h-auto flex-1 whitespace-normal"
        >
          {text(($) => $['scene-restore-normal-body'])}
        </Button>
        <Button
          id="resume-auto"
          type="button"
          size="compact"
          variant="outline"
          className="h-auto flex-1 whitespace-normal"
        >
          {text(($) => $['scene-unlock-all'])}
        </Button>
      </Toolbar>
    </>
  );
}

type Transition = { running: boolean; finish: () => void; cancel: () => void };
export const transitionControls = createWindowView<Transition | null>(null);

export function AppearanceTransition() {
  const { t } = useTranslation();
  const data = transitionControls.useSnapshot();
  return (
    <Toolbar
      id="clothing-transition-controls"
      hidden={!data?.running}
      role="group"
      aria-label={t(($) => $['core-appearance-ui-controls'])}
      className="pointer-events-auto fixed z-[10000] bottom-field left-1/2 -translate-x-1/2 flex-nowrap rounded-panel border border-border bg-popover p-control text-popover-foreground shadow-floating"
    >
      <span className="text-caption text-muted-foreground" role="status">
        {t(($) => $['core-appearance-changing'])}
      </span>
      <Button
        type="button"
        size="compact"
        onClick={(event) => {
          event.stopPropagation();
          data?.finish();
        }}
      >
        {t(($) => $['core-appearance-ui-finish'])}
      </Button>
      <Button
        type="button"
        variant="outline"
        size="compact"
        onClick={(event) => {
          event.stopPropagation();
          data?.cancel();
        }}
      >
        {t(($) => $['core-appearance-ui-cancel'])}
      </Button>
    </Toolbar>
  );
}

declare global {
  interface Window {
    renderAppearanceOverview: typeof appearanceOverview.publish;
    renderAppearanceTransition: typeof transitionControls.publish;
  }
}

import { useSceneText } from '../shared/scene-text';
import { mountWindow } from '../shared/mount-window';
import { useWindowAppearance } from '../shared/window-appearance';
import { Button } from '../shared/ui/button';
import { Label } from '../shared/ui/label';
import { Toolbar } from '../shared/ui/page-layout';
import { NativeSwitch } from '../shared/ui/switch';

function Bath() {
  useWindowAppearance();
  const __sceneText = useSceneText();
  return (
    <>
      <header className="bath-titlebar flex items-center gap-control border-b border-border bg-card px-inset py-row text-card-foreground sm:gap-panel">
        <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-field gap-y-tight">
          <h1 className="text-title font-semibold">{__sceneText(($) => $['scene-take-bath'])}</h1>
          <span id="mode" className="text-caption text-muted-foreground" />
        </div>
        <Label className="text-caption">
          <NativeSwitch id="sound" />
          {__sceneText(($) => $['scene-scene-sound'])}
        </Label>
        <Button id="close" variant="outline" size="compact">
          {__sceneText(($) => $['scene-return-to-desktop'])}
        </Button>
      </header>
      <ol
        id="steps"
        className="flex flex-wrap justify-center gap-x-panel gap-y-tight border-b border-border bg-secondary px-inset text-body text-secondary-foreground"
      >
        <li>{__sceneText(($) => $['scene-prepare'])}</li>
        <li>{__sceneText(($) => $['scene-wash'])}</li>
        <li>{__sceneText(($) => $['scene-rinse'])}</li>
        <li>{__sceneText(($) => $['scene-dry'])}</li>
      </ol>
      <main id={'stage'} className="relative min-h-[180px] flex-1 overflow-hidden">
        <canvas
          id="figure"
          className="absolute inset-0 size-full"
          aria-label={__sceneText(($) => $['scene-bunji-with-foam-covering'])}
        />
        <img
          id={'head'}
          className="absolute bottom-0 left-1/2 w-[310px] max-w-[65%] -translate-x-1/2"
          alt={__sceneText(($) => $['scene-bunji-avatar'])}
          hidden
        />
        <span
          id="asset-status"
          className="absolute inset-x-inset bottom-field w-fit rounded-control bg-card px-row py-tight text-caption text-card-foreground shadow-raised empty:hidden"
          role="status"
        />
      </main>
      <section
        id="dialogue"
        className="grid gap-row border-t border-border bg-card px-inset py-field text-card-foreground"
      >
        <p id="line" className="min-h-action text-heading font-medium leading-relaxed" aria-live="polite" />
        <Toolbar className="justify-between">
          <small id="note" className="min-w-0 flex-1 text-caption leading-relaxed text-muted-foreground" />
          <Button id="next" className="min-w-[120px]">
            {__sceneText(($) => $['scene-start-washing'])}
          </Button>
        </Toolbar>
      </section>
    </>
  );
}

mountWindow(<Bath />);

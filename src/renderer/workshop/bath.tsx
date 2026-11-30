import { useSceneText } from '../shared/scene-text';
import { mountWindow } from '../shared/mount-window';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';

function Bath() {
  const __sceneText = useSceneText();
  return (
    <>
      <header>
        <div>
          <h1>{__sceneText(($) => $['scene-take-bath'])}</h1>
          <span id={'mode'} />
        </div>
        <label>
          <Input type={'checkbox'} id={'sound'} />
          {__sceneText(($) => $['scene-scene-sound'])}
        </label>
        <Button id={'close'}>{__sceneText(($) => $['scene-return-to-desktop'])}</Button>
      </header>
      <ol
        id="steps"
        className="m-0 flex list-none justify-center gap-(--panel-gap) bg-card px-(--panel-padding) py-2.5 text-[12px] text-foreground"
      >
        <li>{__sceneText(($) => $['scene-prepare'])}</li>
        <li>{__sceneText(($) => $['scene-wash'])}</li>
        <li>{__sceneText(($) => $['scene-rinse'])}</li>
        <li>{__sceneText(($) => $['scene-dry'])}</li>
      </ol>
      <main id={'stage'} className="relative min-h-[180px] flex-1 overflow-hidden">
        <canvas id={'figure'} aria-label={__sceneText(($) => $['scene-bunji-with-foam-covering'])} />
        <img
          id={'head'}
          className="absolute bottom-0 left-1/2 w-[310px] max-w-[65%] -translate-x-1/2"
          alt={__sceneText(($) => $['scene-bunji-avatar'])}
          hidden
        />
        <span id={'asset-status'} className="absolute bottom-3 left-4 text-[11px] text-foreground" role={'status'} />
      </main>
      <section id="dialogue" className="px-(--panel-padding) py-3">
        <p id={'line'} />
        <div className="flex items-center justify-between gap-(--control-gap)">
          <small id={'note'} className="text-[11px] text-foreground" />
          <Button
            id={'next'}
            className="min-h-[34px] min-w-[120px] border-border bg-primary px-[15px] py-[5px] text-[13px] text-primary-foreground"
          >
            {__sceneText(($) => $['scene-start-washing'])}
          </Button>
        </div>
      </section>
    </>
  );
}

mountWindow(<Bath />);

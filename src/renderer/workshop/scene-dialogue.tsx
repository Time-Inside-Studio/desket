import { useSceneText } from '../shared/scene-text';
import { Action } from '../shared/ui/button';
import { ScrollArea } from '../shared/ui/scroll-area';

type DialogueArt = { frame: string; nameplate: string };
type Bounds = [x: number, y: number, width: number, height: number];
type ScenePresentation = {
  canvas?: [width: number, height: number];
  portrait?: Bounds;
  dialogue?: { style?: 'panel' | 'fence'; bounds?: Bounds; nameplate?: Bounds; text?: Bounds };
  composer?: { edge?: 'top' | 'bottom'; align?: 'start' | 'center' | 'end'; width?: number };
};

export function SceneDialogue({ single = false }: { single?: boolean }) {
  const text = useSceneText();
  const label = text(($) => $[single ? 'scene-character-response' : 'scene-scene-subtitles']);
  const next = text(($) => $['scene-next-line']);
  return (
    <aside id={single ? 'bubble' : 'dialogue'} className="scene-dialogue" aria-label={label} hidden>
      <img className="scene-dialogue-frame" alt="" draggable={false} hidden />
      <div className="scene-dialogue-nameplate">
        <img alt="" draggable={false} hidden />
        <strong id={single ? 'scene-speaker' : 'speaker'} className="scene-dialogue-speaker" />
      </div>
      {!single && <span id="address" className="scene-dialogue-address" />}
      <div className="scene-dialogue-text">
        <ScrollArea
          viewport={{
            id: single ? 'scene-line-viewport' : 'subtitle-viewport',
            role: 'region',
            'aria-label': label,
            tabIndex: -1,
          }}
        >
          <p id={single ? 'line' : 'subtitle'} className="select-text" />
        </ScrollArea>
      </div>
      {single && <span id="scene-line-announcement" className="sr-only" aria-live="polite" aria-atomic="true" />}
      <Action
        id={single ? 'scene-next' : 'next'}
        className="scene-dialogue-next"
        type="button"
        aria-label={next}
        title={next}
        disabled
      />
    </aside>
  );
}

const loadedArt = new WeakMap<HTMLElement, { frame?: string; nameplate?: string }>();

async function setSceneDialogueArt(dialogue: HTMLElement, art?: DialogueArt) {
  const previous = loadedArt.get(dialogue);
  if (previous && previous.frame === art?.frame && previous.nameplate === art?.nameplate) return;

  const request = { frame: art?.frame, nameplate: art?.nameplate };
  loadedArt.set(dialogue, request);
  const frame = dialogue.querySelector<HTMLImageElement>('.scene-dialogue-frame')!;
  const nameplate = dialogue.querySelector<HTMLImageElement>('.scene-dialogue-nameplate img')!;
  frame.hidden = nameplate.hidden = true;
  dialogue.classList.remove('original-frame');
  if (!art) {
    frame.removeAttribute('src');
    nameplate.removeAttribute('src');
    return;
  }

  frame.src = art.frame;
  nameplate.src = art.nameplate;
  try {
    await Promise.all([frame.decode(), nameplate.decode()]);
    if (loadedArt.get(dialogue) !== request) return;
    frame.hidden = nameplate.hidden = false;
    dialogue.classList.add('original-frame');
  } catch {
    if (loadedArt.get(dialogue) !== request) return;
    frame.removeAttribute('src');
    nameplate.removeAttribute('src');
  }
}

window.setSceneDialogueArt = setSceneDialogueArt;

function setBounds(element: HTMLElement, name: string, bounds?: Bounds) {
  const properties = ['x', 'y', 'width', 'height'];
  element.toggleAttribute(`data-${name}-bounds`, !!bounds);
  properties.forEach((property, index) => {
    const key = `--scene-${name}-${property}`;
    if (bounds) element.style.setProperty(key, `${bounds[index]}%`);
    else element.style.removeProperty(key);
  });
}

function setScenePresentation(
  canvas: HTMLElement,
  dialogue: HTMLElement,
  composer: HTMLElement,
  presentation?: ScenePresentation,
  legacySkin = false,
) {
  const [width, height] = presentation?.canvas ?? [1920, 1080];
  canvas.closest<HTMLElement>('.scene-workspace')?.style.setProperty('--scene-aspect', String(width / height));
  const portrait = canvas.querySelector<HTMLElement>('#figure');
  if (portrait) setBounds(portrait, 'portrait', presentation?.portrait);
  dialogue.dataset.skin = presentation?.dialogue?.style ?? (legacySkin ? 'fence' : 'panel');
  setBounds(dialogue, 'dialogue', presentation?.dialogue?.bounds);
  setBounds(dialogue, 'nameplate', presentation?.dialogue?.nameplate);
  setBounds(dialogue, 'text', presentation?.dialogue?.text);
  const dock = presentation?.composer;
  composer.dataset.edge = dock?.edge ?? 'bottom';
  composer.style.setProperty('--scene-composer-width', `${dock?.width ?? 100}cqw`);
}

window.setScenePresentation = setScenePresentation;

declare global {
  interface Window {
    setSceneDialogueArt: typeof setSceneDialogueArt;
    setScenePresentation: typeof setScenePresentation;
  }
}

import { useSceneText } from '../shared/scene-text';
import { mountWindow } from '../shared/mount-window';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import {
  ScenarioActors,
  ScenarioCameraFill,
  ScenarioHistory,
  ScenarioProps,
  ScenarioRoster,
  ScenarioStances,
  ScenarioTarget,
  scenarioStageView,
} from './scenario-stage-view';

function ScenarioStage() {
  const __sceneText = useSceneText();
  return (
    <>
      <main
        id={'launcher'}
        className="mx-auto my-[44px] w-[min(720px,calc(100%_-_56px))] rounded-[20px] border border-border bg-card px-[32px] py-[28px]"
        hidden
      >
        <h1>{__sceneText(($) => $['scene-group-scene-chat'])}</h1>
        <p className={'muted'}>{__sceneText(($) => $['scene-rainy-lounge-offline-preview'])}</p>
        <form id={'entry-form'} className="mt-[20px] mb-[10px] grid justify-items-start gap-[18px]">
          <fieldset>
            <legend>{__sceneText(($) => $['scene-choose-2-3-characters'])}</legend>
            <ScenarioRoster />
          </fieldset>
          <label className={'field grid w-full gap-[5px]'}>
            {__sceneText(($) => $['scene-scene-description'])}
            <Input id={'topic'} required maxLength={500} />
          </label>
          <Button className={'primary'} id={'enter'}>
            {__sceneText(($) => $['scene-enter-scene'])}
          </Button>
        </form>
        <p id={'entry-error'} className={'error'} role={'status'} />
      </main>
      <main id={'stage'} className="mx-auto max-w-[1500px] px-[20px] pt-[14px] pb-[20px]" hidden>
        <header>
          <div>
            <h1>{__sceneText(($) => $['scene-rainy-lounge'])}</h1>
            <p id={'stage-topic'} className={'muted max-w-[65ch] whitespace-pre-wrap [overflow-wrap:anywhere]'} />
          </div>
          <div className={'toolbar'}>
            <Button id={'wide'} type={'button'} aria-pressed={'false'}>
              {__sceneText(($) => $['scene-fixed-wide-view'])}
            </Button>
            <Button id={'sound'} type={'button'} aria-pressed={'true'}>
              {__sceneText(($) => $['scene-voice-effects'])}
            </Button>
            <div id={'voice-controls'} className="flex flex-wrap items-center gap-2" hidden>
              <label htmlFor={'voice-volume'}>{__sceneText(($) => $['scene-voice-effect-volume'])}</label>
              <Input
                id={'voice-volume'}
                className="w-[104px] p-0! accent-primary"
                type={'range'}
                min={'0'}
                max={'100'}
                defaultValue={'45'}
              />
              <output id={'voice-level'} className="min-w-[4ch] text-right tabular-nums" htmlFor={'voice-volume'}>
                {'45%'}
              </output>
              <Button
                id={'voice-preview'}
                title={__sceneText(($) => $['scene-preview-voice-effects-for-the-selected-character'])}
                type={'button'}
              >
                {__sceneText(($) => $['scene-preview'])}
              </Button>
            </div>
            <Button id={'exit'} type={'button'}>
              {__sceneText(($) => $['scene-exit-scene'])}
            </Button>
          </div>
        </header>
        <p id={'audio-error'} className={'error'} role={'status'} />
        <div
          id={'view'}
          className="relative isolate mx-auto aspect-video w-[min(100%,max(680px,calc((100dvh_-_225px)*(16_/_9))))] overflow-hidden rounded-[16px] border border-border bg-card"
        >
          <ScenarioCameraFill />
          <div id={'camera'} className="absolute inset-0 origin-top-left" data-zoom={'1'}>
            <img id={'room'} className={'scenery pointer-events-none absolute inset-0 z-0 h-full w-full'} alt={''} />
            <ScenarioActors />
            <img
              id={'tables'}
              className={'scenery pointer-events-none absolute inset-0 z-[2] h-full w-full'}
              alt={''}
            />
            <ScenarioProps />
            <ScenarioActors near />
          </div>
          <div
            className={
              'dialogue absolute right-[2%] bottom-[3%] left-[2%] flex min-h-[74px] items-center justify-between gap-[12px] rounded-[12px] border border-border border-l-[4px] border-l-primary bg-card px-[16px] py-[10px]'
            }
            id={'dialogue'}
          >
            <img id={'dialogue-frame'} className="left-[-1.25%] h-full w-[102.5%]" alt={''} hidden />
            <img id={'dialogue-nameplate'} className="top-[-20.77%] left-0 h-[30%] w-[31.04%]" alt={''} hidden />
            <div>
              <strong id={'speaker'} className="text-[16px] text-primary" />
              <span id={'address'} className="ml-2 text-[13px] text-muted-foreground" />
              <ScrollArea
                className="subtitle-scroll max-h-[4.5em]"
                viewport={{
                  id: 'subtitle-viewport',
                  role: 'region',
                  'aria-label': __sceneText(($) => $['scene-scene-subtitles']),
                }}
              >
                <div id="subtitle" className="[overflow-wrap:anywhere]" />
              </ScrollArea>
            </div>
            <Button
              id={'next'}
              type={'button'}
              aria-label={__sceneText(($) => $['scene-next-line'])}
              title={__sceneText(($) => $['scene-next-line'])}
              disabled
            >
              <span>{__sceneText(($) => $['scene-next-line'])}</span>
            </Button>
          </div>
        </div>
        <ScenarioStances />
        <form id={'talk'} className={'toolbar mt-2'}>
          <ScenarioTarget />
          <Input
            id={'words'}
            className="min-w-[110px] flex-1"
            maxLength={500}
            aria-label={__sceneText(($) => $['scene-speech'])}
            placeholder={__sceneText(($) => $['scene-say-something'])}
          />
          <Input
            id={'action'}
            className="min-w-[110px] flex-1"
            maxLength={500}
            aria-label={__sceneText(($) => $['scene-action'])}
            placeholder={__sceneText(($) => $['scene-or-describe-an-action'])}
          />
          <label className={'follow text-[13px] whitespace-nowrap'}>
            <Input id={'follow'} type={'checkbox'} defaultChecked />
            {__sceneText(($) => $['scene-continue-automatically'])}
          </label>
          <Button id={'send'} className={'primary'}>
            {__sceneText(($) => $['scene-send'])}
          </Button>
        </form>
        <div className={'toolbar bottom mt-2'}>
          <Button id={'nudge'} type={'button'}>
            {__sceneText(($) => $['scene-let-them-chat'])}
          </Button>
          <Button id={'pause'} type={'button'}>
            {__sceneText(($) => $['scene-stop-automatic-replies'])}
          </Button>
          <Button id={'retry'} type={'button'} hidden>
            {__sceneText(($) => $['scene-retry'])}
          </Button>
          <span id={'status'} role={'status'} />
        </div>
        <details>
          <summary>{__sceneText(($) => $['scene-scene-conversation-history'])}</summary>
          <ScenarioHistory />
        </details>
      </main>
    </>
  );
}

mountWindow(<ScenarioStage />);
window.scenarioStageView = scenarioStageView;

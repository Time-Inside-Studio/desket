import { useSceneText } from '../shared/scene-text';
import { mountWindow } from '../shared/mount-window';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Send, SlidersHorizontal } from 'lucide-react';
import { SceneComposer, SceneLoading, SceneTitleBar, ScenePositionReset } from './scene-controls';
import './scene-drag';
import { ScrollArea } from '../shared/ui/scroll-area';
import { SceneDialogue } from './scene-dialogue';
import { SceneLayerOutline, SceneLayers } from './scene-layers';
import {
  ScenarioActors,
  ScenarioCameraFill,
  ScenarioHistory,
  ScenarioProps,
  ScenarioStances,
  ScenarioTarget,
  scenarioStageView,
} from './scenario-stage-view';

function ScenarioStage() {
  const __sceneText = useSceneText();
  return (
    <>
      <SceneTitleBar>
        <span id="stage-caption">{__sceneText(($) => $['scene-group-scene-chat'])}</span>
      </SceneTitleBar>
      <main id="stage" hidden>
        <div className="scene-workspace">
          <div className="scene-viewport">
            <div className="scene-canvas-slot">
              <div id="view" className="scene-canvas">
                <ScenarioCameraFill />
                <div id={'camera'} className="absolute inset-0 origin-top-left" data-zoom={'1'}>
                  <img
                    id={'room'}
                    className={'scenery pointer-events-none absolute inset-0 z-0 h-full w-full'}
                    alt={''}
                  />
                  <ScenarioActors />
                  <img
                    id={'tables'}
                    className={'scenery pointer-events-none absolute inset-0 z-[2] h-full w-full'}
                    alt={''}
                  />
                  <ScenarioProps />
                  <ScenarioActors near />
                </div>
                <SceneLayerOutline />
                <SceneDialogue />
                <div className="scenario-stage-tools">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    popoverTarget="scenario-stage-panel"
                    aria-label={__sceneText(($) => $['scene-scene-interaction'])}
                    title={__sceneText(($) => $['scene-scene-interaction'])}
                  >
                    <SlidersHorizontal aria-hidden="true" />
                  </Button>
                  <section id="scenario-stage-panel" className="scene-layers-panel" popover="auto">
                    <ScrollArea className="scene-layers-scroll" viewport={{ tabIndex: -1 }}>
                      <div className="scene-layers-fields">
                        <header>
                          <div>
                            <p
                              id={'stage-topic'}
                              className={'muted max-w-[65ch] whitespace-pre-wrap [overflow-wrap:anywhere]'}
                            />
                          </div>
                          <div className={'toolbar'}>
                            <Button id={'wide'} type={'button'} aria-pressed={'false'}>
                              {__sceneText(($) => $['scene-fixed-wide-view'])}
                            </Button>
                            <Button id={'sound'} type={'button'} aria-pressed={'true'}>
                              {__sceneText(($) => $['scene-voice-effects'])}
                            </Button>
                            <div id={'voice-controls'} className="flex flex-wrap items-center gap-2" hidden>
                              <label htmlFor={'voice-volume'}>
                                {__sceneText(($) => $['scene-voice-effect-volume'])}
                              </label>
                              <Input
                                id={'voice-volume'}
                                className="w-[104px] p-0! accent-primary"
                                type={'range'}
                                min={'0'}
                                max={'100'}
                                defaultValue={'45'}
                              />
                              <output
                                id={'voice-level'}
                                className="min-w-[4ch] text-right tabular-nums"
                                htmlFor={'voice-volume'}
                              >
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
                        <ScenarioStances />
                        <ScenePositionReset />
                        <details>
                          <summary>{__sceneText(($) => $['scene-scene-conversation-history'])}</summary>
                          <ScenarioHistory />
                        </details>
                      </div>
                    </ScrollArea>
                  </section>
                  <Button id="nudge" size="sm" type="button" variant="outline">
                    {__sceneText(($) => $['scene-let-them-chat'])}
                  </Button>
                  <Button id="pause" size="sm" type="button" variant="outline" hidden>
                    {__sceneText(($) => $['scene-stop-automatic-replies'])}
                  </Button>
                  <Button id="retry" size="sm" type="button" variant="outline" hidden>
                    {__sceneText(($) => $['scene-retry'])}
                  </Button>
                  <span id="status" className="scenario-status" role="status" />
                </div>
                <SceneLoading />
                <SceneComposer id="group-composer" inputId="words">
                  <form id="talk" hidden>
                    <div className="scenario-composer-inputs">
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
                    </div>
                    <div className="scenario-composer-controls">
                      <ScenarioTarget />
                      <label className="follow text-[13px] whitespace-nowrap">
                        <Input id={'follow'} type={'checkbox'} defaultChecked />
                        {__sceneText(($) => $['scene-continue-automatically'])}
                      </label>
                      <Button id="send" type="submit" size="sm">
                        <Send className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-send'])}
                      </Button>
                    </div>
                  </form>
                </SceneComposer>
              </div>
            </div>
            <SceneLayers />
          </div>
        </div>
      </main>
    </>
  );
}

mountWindow(<ScenarioStage />);
window.scenarioStageView = scenarioStageView;

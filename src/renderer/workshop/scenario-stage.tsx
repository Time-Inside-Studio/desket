import { useSceneText } from '../shared/scene-text';
import { mountWindow } from '../shared/mount-window';
import { useWindowAppearance } from '../shared/window-appearance';
import { Button } from '../shared/ui/button';
import { IconTooltipButton } from '../shared/ui/tooltip';
import { Collapsible } from '../shared/ui/collapsible';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { Toolbar } from '../shared/ui/page-layout';
import { Send, SlidersHorizontal } from 'lucide-react';
import { SceneComposer, SceneLoading, SceneTitleBar, ScenePositionReset, SceneStatus } from './scene-controls';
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
  useWindowAppearance();
  const __sceneText = useSceneText();
  return (
    <>
      <SceneTitleBar>
        <span id="stage-caption" className="truncate text-heading font-semibold">
          {__sceneText(($) => $['scene-group-scene-chat'])}
        </span>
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
                <Toolbar className="scenario-stage-tools gap-compact">
                  <IconTooltipButton
                    type="button"
                    size="icon-compact"
                    variant="outline"
                    popoverTarget="scenario-stage-panel"
                    ariaLabel={__sceneText(($) => $['scene-scene-interaction'])}
                    tooltip={__sceneText(($) => $['scene-scene-interaction'])}
                  >
                    <SlidersHorizontal aria-hidden="true" />
                  </IconTooltipButton>
                  <section id="scenario-stage-panel" className="scene-layers-panel" popover="auto">
                    <ScrollArea className="scene-layers-scroll" viewport={{ tabIndex: -1 }}>
                      <div className="grid gap-row p-field text-caption">
                        <p
                          id="stage-topic"
                          className="wrap-anywhere whitespace-pre-wrap text-muted-foreground empty:hidden"
                        />
                        <Toolbar>
                          <Button id="wide" type="button" size="compact" variant="outline" aria-pressed="false">
                            {__sceneText(($) => $['scene-fixed-wide-view'])}
                          </Button>
                          <Button id="sound" type="button" size="compact" variant="outline" aria-pressed="true">
                            {__sceneText(($) => $['scene-voice-effects'])}
                          </Button>
                          <Toolbar id="voice-controls" hidden>
                            <Label htmlFor="voice-volume" className="text-caption">
                              {__sceneText(($) => $['scene-voice-effect-volume'])}
                            </Label>
                            <Input
                              id={'voice-volume'}
                              className="w-[104px]"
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
                              variant="outline"
                              size="compact"
                              title={__sceneText(($) => $['scene-preview-voice-effects-for-the-selected-character'])}
                              type={'button'}
                            >
                              {__sceneText(($) => $['scene-preview'])}
                            </Button>
                          </Toolbar>
                          <Button id="exit" type="button" variant="outline" size="compact">
                            {__sceneText(($) => $['scene-exit-scene'])}
                          </Button>
                        </Toolbar>
                        <p id="audio-error" className="text-destructive empty:hidden" role="status" />
                        <ScenarioStances />
                        <ScenePositionReset />
                        <Collapsible label={__sceneText(($) => $['scene-scene-conversation-history'])}>
                          <ScenarioHistory />
                        </Collapsible>
                      </div>
                    </ScrollArea>
                  </section>
                  <Button id="nudge" size="compact" type="button" variant="outline">
                    {__sceneText(($) => $['scene-let-them-chat'])}
                  </Button>
                  <Button id="pause" size="compact" type="button" variant="outline" hidden>
                    {__sceneText(($) => $['scene-stop-automatic-replies'])}
                  </Button>
                  <Button id="retry" size="compact" type="button" variant="outline" hidden>
                    {__sceneText(($) => $['scene-retry'])}
                  </Button>
                  <SceneStatus className="max-w-1/2" />
                </Toolbar>
                <SceneLoading />
                <SceneComposer id="group-composer" inputId="words">
                  <form id="talk" hidden>
                    <div className="grid gap-compact">
                      <Input
                        id={'words'}
                        maxLength={500}
                        aria-label={__sceneText(($) => $['scene-speech'])}
                        placeholder={__sceneText(($) => $['scene-say-something'])}
                      />
                      <Input
                        id={'action'}
                        maxLength={500}
                        aria-label={__sceneText(($) => $['scene-action'])}
                        placeholder={__sceneText(($) => $['scene-or-describe-an-action'])}
                      />
                    </div>
                    <Toolbar className="mt-compact gap-compact border-t border-border pt-compact">
                      <ScenarioTarget />
                      <Label className="gap-compact text-body whitespace-nowrap">
                        <Input id={'follow'} type={'checkbox'} defaultChecked />
                        {__sceneText(($) => $['scene-continue-automatically'])}
                      </Label>
                      <Button id="send" type="submit" size="compact" className="ms-auto">
                        <Send className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-send'])}
                      </Button>
                    </Toolbar>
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

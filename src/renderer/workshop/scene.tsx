import { useSceneText } from '../shared/scene-text';
import { ChevronDown, CornerUpLeft, LockKeyhole, Send, Settings, Square } from 'lucide-react';
import {
  appearanceOverview,
  AppearanceOverview,
  transitionControls,
  AppearanceTransition,
} from '../shared/appearance-view';
import { publishOptions, WindowOptions } from '../shared/window-options';
import { mountWindow } from '../shared/mount-window';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { NativeSelect as Select } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';
import { sceneBackdrops, SceneBackdrops } from './scene-backdrops';
import { applyWindowTheme } from '../main/platform/window-theme';
import { ChatActionPanel, ChatActionToggle, useActionDrawer } from '../main/chat-action-field';
import { SceneComposer, SceneLoading, SceneTitleBar, ScenePositionReset } from './scene-controls';
import './scene-drag';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../shared/ui/tabs';
import { SceneWardrobeField } from './scene-wardrobe';
import { SceneDialogue } from './scene-dialogue';
import { SceneLayerOutline, SceneLayers } from './scene-layers';

function Scene() {
  const __sceneText = useSceneText();
  const actionDrawer = useActionDrawer();
  return (
    <>
      <SceneTitleBar>
        <div className="scene-identity">
          <img id="scene-badge" alt="" hidden />
          <div className="min-w-0">
            <h1 id="scene-title">{__sceneText(($) => $['scene-scene-interaction'])}</h1>
            <small id="mode-label" />
          </div>
        </div>
        <Button id="appearance-trigger" type="button" popoverTarget="appearance" variant="outline" size="sm">
          <LockKeyhole aria-hidden="true" />
          <span>{__sceneText(($) => $['scene-appearance-and-locks'])}</span>
          <span id="appearance-lock-status" className="appearance-lock-status text-[11px] text-muted-foreground">
            {__sceneText(($) => $['scene-unlocked'])}
          </span>
          <ChevronDown className="scene-appearance-chevron size-3" aria-hidden="true" />
        </Button>
        <section id="appearance" popover="auto" aria-labelledby="appearance-trigger">
          <ScrollArea
            className="appearance-popover p-3"
            viewport={{
              role: 'region',
              'aria-label': __sceneText(($) => $['scene-appearance-and-locks']),
              className: 'overscroll-contain',
            }}
          >
            <div className="grid gap-3">
              <AppearanceOverview Button={Button} summaryOnly />
              <Tabs defaultValue="outfit" className="scene-wardrobe-tabs">
                <TabsList>
                  <TabsTrigger value="outfit">{__sceneText(($) => $['scene-outfit'])}</TabsTrigger>
                  <TabsTrigger value="pose">{__sceneText(($) => $['scene-pose'])}</TabsTrigger>
                  <TabsTrigger value="locks">{__sceneText(($) => $['scene-lock-appearance'])}</TabsTrigger>
                </TabsList>
                <TabsContent value="outfit" forceMount>
                  <div>
                    <Select id="scene-outfit" hidden aria-hidden="true">
                      <WindowOptions id="scene-outfit" />
                    </Select>
                  </div>
                  <SceneWardrobeField id="scene-outfit" label={__sceneText(($) => $['scene-outfit'])} />
                  <div>
                    <Select id="scene-wear" hidden aria-hidden="true">
                      <WindowOptions id="scene-wear" />
                    </Select>
                  </div>
                  <SceneWardrobeField id="scene-wear" label={__sceneText(($) => $['scene-wearing'])} />
                  <div>
                    <Select id="scene-substate" hidden aria-hidden="true">
                      <WindowOptions id="scene-substate" />
                    </Select>
                  </div>
                  <SceneWardrobeField id="scene-substate" label={__sceneText(($) => $['scene-substate'])} />
                </TabsContent>
                <TabsContent value="pose" forceMount>
                  <div>
                    <Select id="scene-pose" hidden aria-hidden="true">
                      <WindowOptions id="scene-pose" />
                    </Select>
                  </div>
                  <SceneWardrobeField id="scene-pose" label={__sceneText(($) => $['scene-pose'])} />
                  <div>
                    <Select id="scene-location" hidden aria-hidden="true">
                      <WindowOptions id="scene-location" />
                    </Select>
                  </div>
                  <SceneWardrobeField id="scene-location" label={__sceneText(($) => $['scene-location'])} />
                </TabsContent>
                <TabsContent value="locks" forceMount>
                  {' '}
                  <label className={'automatic'}>
                    <Input id={'scene-auto'} type={'checkbox'} />
                    {__sceneText(($) => $['scene-change-body-with-the-scene'])}
                  </label>
                  <label id="helmet-label" className="automatic" hidden>
                    <Input id="helmet" type="checkbox" />
                    {__sceneText(($) => $['scene-wear-safety-helmet'])}
                  </label>
                  <p id={'appearance-hint'} />
                  <fieldset
                    className={
                      'appearance-locks grid grid-cols-[1fr_1fr] gap-[10px] p-[10px] m-0 border border-border rounded-[6px]'
                    }
                  >
                    <legend>{__sceneText(($) => $['scene-lock-appearance'])}</legend>
                    <label>
                      <Input id={'lock-outfit'} type={'checkbox'} />
                      {__sceneText(($) => $['scene-lock-outfit'])}
                    </label>
                    <label>
                      <Input id={'lock-pose'} type={'checkbox'} />
                      {__sceneText(($) => $['scene-lock-pose'])}
                    </label>
                    <label>
                      <Input id={'lock-body'} type={'checkbox'} />
                      {__sceneText(($) => $['scene-lock-body'])}
                    </label>
                    <label>
                      <Input id={'lock-location'} type={'checkbox'} />
                      {__sceneText(($) => $['scene-lock-location'])}
                    </label>
                  </fieldset>
                  <div className={'appearance-actions flex flex-wrap gap-[8px]'}>
                    <Button id={'pause-body'} type={'button'} variant="outline" size="sm">
                      {__sceneText(($) => $['scene-restore-normal-body'])}
                    </Button>
                    <Button id={'resume-auto'} type={'button'} variant="outline" size="sm">
                      {__sceneText(($) => $['scene-unlock-all'])}
                    </Button>
                  </div>
                </TabsContent>
              </Tabs>
              <span id={'appearance-error'} className="leading-[1.6] text-destructive" role={'status'} />
            </div>
          </ScrollArea>
        </section>
        <Button id="close" variant="ghost" size="sm">
          <CornerUpLeft aria-hidden="true" />
          {__sceneText(($) => $['scene-return-to-desktop'])}
        </Button>
      </SceneTitleBar>
      <main className="scene-workspace">
        <div id="stage" className="scene-viewport">
          <div className="scene-canvas-slot">
            <div id="scene-canvas" className="scene-canvas">
              <div className="scene-art">
                <img id="scene-background" alt="" draggable={false} hidden />
                <canvas id="figure" aria-label={__sceneText(($) => $['scene-interact-with-bunji'])} tabIndex={0} />
                <img id="scene-tables" alt="" draggable={false} hidden />
                <img id="scene-tea" alt="" draggable={false} hidden />
                <img id="scene-food" alt="" draggable={false} hidden />
              </div>
              <SceneLayerOutline />
              <SceneDialogue single />
              <SceneLoading />
              <div className="scene-canvas-tools">
                <SceneBackdrops />
                <ScenePositionReset />
              </div>
              <span
                id={'status'}
                className="absolute top-3 right-3 z-[3] max-w-[40%] rounded-md bg-card px-2.5 py-1 text-xs text-foreground"
                role={'status'}
              />
              <SceneComposer id="composer" inputId="message">
                <form id="form">
                  <div className="chat-field">
                    <Textarea
                      id="message"
                      rows={2}
                      maxLength={2000}
                      aria-label={__sceneText(($) => $['scene-dialogue'])}
                      placeholder={__sceneText(($) => $['scene-take-your-time-and-say-what-is-on-your-mind'])}
                    />
                  </div>
                  <ChatActionPanel open={actionDrawer.open} onDraftChange={actionDrawer.syncDraft} compact />
                  <div className="scene-composer-toolbar">
                    <ChatActionToggle
                      open={actionDrawer.open}
                      hasDraft={actionDrawer.hasDraft}
                      onToggle={actionDrawer.toggle}
                      compact
                    />
                    <div className="flex shrink-0 items-center gap-1.5">
                      <Button id="settings" type="button" variant="outline" size="sm" hidden>
                        <Settings className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-configure-api'])}
                      </Button>
                      <Button id="cancel" type="button" variant="outline" size="sm" hidden>
                        <Square className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-cancel-waiting'])}
                      </Button>
                      <Button id="send" type="submit" size="sm">
                        <Send className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-send'])}
                      </Button>
                    </div>
                  </div>
                </form>
                <div className="scene-composer-meta">
                  <ScrollArea className="max-h-[5em]">
                    <span
                      id="chat-status"
                      className="[overflow-wrap:anywhere]"
                      data-empty-label={__sceneText(
                        ($) => $['scene-scene-chat-conversations-are-saved-to-the-journal-automatically'],
                      )}
                      role="status"
                    />
                  </ScrollArea>
                  <small>{__sceneText(($) => $['scene-enter-to-send-shift-enter-for-a-new-line'])}</small>
                </div>
              </SceneComposer>
            </div>
          </div>
          <SceneLayers />
        </div>
      </main>
      <AppearanceTransition Button={Button} />
    </>
  );
}

mountWindow(<Scene />);
applyWindowTheme();
window.renderSceneBackdrops = sceneBackdrops.publishSync;

window.renderWindowOptions = publishOptions;
window.renderAppearanceOverview = appearanceOverview.publish;
window.renderAppearanceTransition = transitionControls.publish;

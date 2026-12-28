import { useSceneText } from '../shared/scene-text';
import { ChevronDown, CornerUpLeft, LockKeyhole, Send, Settings, Shirt, Square } from 'lucide-react';
import {
  AppearanceLocks,
  appearanceOverview,
  AppearanceOverview,
} from '../shared/appearance-view';
import { publishOptions, WindowOptions } from '../shared/window-options';
import { mountWindow } from '../shared/mount-window';
import { useWindowAppearance } from '../shared/window-appearance';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { Toolbar } from '../shared/ui/page-layout';
import { Textarea } from '../shared/ui/textarea';
import { sceneBackdrops, SceneBackdrops } from './scene-backdrops';
import { applyWindowTheme } from '../main/platform/window-theme';
import { ChatActionPanel, ChatActionToggle, useActionDrawer } from '../main/chat-action-field';
import { SceneComposer, SceneLoading, SceneTitleBar, ScenePositionReset, SceneStatus } from './scene-controls';
import './scene-drag';
import { NativeSelect } from '../shared/ui/native-select';
import { SceneDialogue } from './scene-dialogue';
import { SceneLayerOutline, SceneLayers } from './scene-layers';

function Scene() {
  useWindowAppearance(Reflect.get(window, 'desket'));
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
        <Button id="appearance-trigger" type="button" variant="outline" size="compact" disabled>
          <Shirt aria-hidden="true" />
          {__sceneText(($) => $['scene-wardrobe'])}
        </Button>
        <Button id="scene-lock-trigger" type="button" popoverTarget="appearance" variant="outline" size="compact">
          <LockKeyhole aria-hidden="true" />
          <span>{__sceneText(($) => $['scene-lock-appearance'])}</span>
          <span id="appearance-lock-status" className="appearance-lock-status text-micro text-muted-foreground">
            {__sceneText(($) => $['scene-unlocked'])}
          </span>
          <ChevronDown className="scene-appearance-chevron size-3" aria-hidden="true" />
        </Button>
        <section id="appearance" popover="auto" aria-labelledby="scene-lock-trigger">
          <ScrollArea
            className="appearance-popover p-field"
            viewport={{
              role: 'region',
              'aria-label': __sceneText(($) => $['scene-lock-appearance']),
              className: 'overscroll-contain',
            }}
          >
            <div className="grid gap-field">
              <AppearanceOverview summaryOnly />
              <Label className="grid grid-cols-[auto_minmax(0,1fr)]">
                {__sceneText(($) => $['scene-location'])}
                <NativeSelect id="scene-location">
                  <WindowOptions id="scene-location" />
                </NativeSelect>
              </Label>
              <Label>
                <Input id="scene-auto" type="checkbox" />
                {__sceneText(($) => $['scene-change-body-with-the-scene'])}
              </Label>
              <AppearanceLocks />
              <span id={'appearance-error'} className="leading-[1.6] text-destructive" role={'status'} />
            </div>
          </ScrollArea>
        </section>
        <Button id="close" variant="ghost" size="compact">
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
              <SceneStatus className="absolute top-field right-field z-[3] max-w-[40%]" />
              <SceneComposer id="composer" inputId="message">
                <form id="form">
                  <div className="chat-field">
                    <Textarea
                      id="message"
                      className="field-sizing-fixed resize-none border-0 bg-transparent p-tight text-reading leading-relaxed text-inherit"
                      rows={2}
                      maxLength={2000}
                      title={__sceneText(($) => $['scene-enter-to-send-shift-enter-for-a-new-line'])}
                      aria-label={__sceneText(($) => $['scene-dialogue'])}
                      placeholder={__sceneText(($) => $['scene-take-your-time-and-say-what-is-on-your-mind'])}
                    />
                  </div>
                  <ChatActionPanel open={actionDrawer.open} onDraftChange={actionDrawer.syncDraft} compact />
                  <Toolbar className="mt-compact justify-between border-t border-border pt-compact">
                    <ChatActionToggle
                      open={actionDrawer.open}
                      hasDraft={actionDrawer.hasDraft}
                      onToggle={actionDrawer.toggle}
                      compact
                    />
                    <Toolbar className="gap-compact">
                      <Button id="settings" type="button" variant="outline" size="compact" hidden>
                        <Settings className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-configure-api'])}
                      </Button>
                      <Button id="cancel" type="button" variant="outline" size="compact" hidden>
                        <Square className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-cancel-waiting'])}
                      </Button>
                      <Button id="send" type="submit" size="compact">
                        <Send className="size-3.5" aria-hidden="true" />
                        {__sceneText(($) => $['scene-send'])}
                      </Button>
                    </Toolbar>
                  </Toolbar>
                </form>
                <ScrollArea className="mt-tight max-h-[5em] text-micro leading-normal text-muted-foreground">
                  <span
                    id="chat-status"
                    className="[overflow-wrap:anywhere]"
                    data-empty-label={__sceneText(
                      ($) => $['scene-scene-chat-conversations-are-saved-to-the-journal-automatically'],
                    )}
                    role="status"
                  />
                </ScrollArea>
              </SceneComposer>
            </div>
          </div>
          <SceneLayers />
        </div>
      </main>
    </>
  );
}

mountWindow(<Scene />);
applyWindowTheme();
window.renderSceneBackdrops = sceneBackdrops.publishSync;

window.renderWindowOptions = publishOptions;
window.renderAppearanceOverview = appearanceOverview.publish;

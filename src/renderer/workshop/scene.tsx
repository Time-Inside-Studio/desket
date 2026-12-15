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

function Scene() {
  const __sceneText = useSceneText();
  const actionDrawer = useActionDrawer();
  return (
    <>
      <header className="scene-toolbar">
        <div className="scene-identity">
          <img id="scene-badge" alt="" hidden />
          <div className="min-w-0">
            <h1 id="scene-title">{__sceneText(($) => $['scene-scene-interaction'])}</h1>
            <small id="mode-label" />
          </div>
        </div>
        <details id="appearance" className="relative shrink-0">
          <Button asChild variant="outline" size="sm">
            <summary>
              <LockKeyhole aria-hidden="true" />
              <span>{__sceneText(($) => $['scene-appearance-and-locks'])}</span>
              <span id="appearance-lock-status" className="appearance-lock-status text-[11px] text-muted-foreground">
                {__sceneText(($) => $['scene-unlocked'])}
              </span>
              <ChevronDown className="scene-appearance-chevron size-3" aria-hidden="true" />
            </summary>
          </Button>
          <ScrollArea
            className="appearance-popover absolute right-0 top-[calc(100%+8px)] z-10 w-[min(320px,calc(100vw-28px))] rounded-lg border border-border bg-card p-3 shadow-(--shadow-popover) max-h-[calc(100dvh-80px)]"
            viewport={{
              role: 'region',
              'aria-label': __sceneText(($) => $['scene-appearance-and-locks']),
              className: 'overscroll-contain',
            }}
          >
            <div className="grid gap-3">
              <AppearanceOverview Button={Button} summaryOnly />
              <label>
                {__sceneText(($) => $['scene-outfit'])}
                <Select id={'scene-outfit'}>
                  <WindowOptions id="scene-outfit" />
                </Select>
              </label>
              <label>
                {__sceneText(($) => $['scene-pose'])}
                <Select id={'scene-pose'}>
                  <WindowOptions id="scene-pose" />
                </Select>
              </label>
              <label>
                {__sceneText(($) => $['scene-wearing'])}
                <Select id={'scene-wear'}>
                  <WindowOptions id="scene-wear" />
                </Select>
              </label>
              <label>
                {__sceneText(($) => $['scene-substate'])}
                <Select id={'scene-substate'}>
                  <WindowOptions id="scene-substate" />
                </Select>
              </label>
              <label>
                {__sceneText(($) => $['scene-location'])}
                <Select id={'scene-location'}>
                  <WindowOptions id="scene-location" />
                </Select>
              </label>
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
              <span id={'appearance-error'} className="leading-[1.6] text-destructive" role={'status'} />
            </div>
          </ScrollArea>
        </details>
        <Button id="close" variant="ghost" size="sm">
          <CornerUpLeft aria-hidden="true" />
          {__sceneText(($) => $['scene-return-to-desktop'])}
        </Button>
      </header>
      <main id={'stage'} className="relative isolate min-h-0 flex-1 overflow-hidden bg-cover bg-center">
        <div className="scene-art" aria-hidden="true">
          <img id="scene-background" alt="" hidden />
        </div>
        <label
          id={'scene-backdrop-field'}
          className="scene-backdrop-field absolute top-3 left-3 z-[3] max-w-[calc(100%_-_24px)] rounded-lg border border-border bg-card p-1.5 text-[12px] text-foreground shadow-(--shadow-control)"
          hidden
        >
          <span>{__sceneText(($) => $['scene-chat-background'])}</span>
          <SceneBackdrops />
        </label>
        <canvas id={'figure'} aria-label={__sceneText(($) => $['scene-interact-with-bunji'])} tabIndex={0} />
        <div className="scene-art scene-foreground" aria-hidden="true">
          <img id="scene-tables" alt="" hidden />
          <img id="scene-tea" alt="" hidden />
          <img id="scene-food" alt="" hidden />
        </div>
        <aside
          id={'bubble'}
          className={'speech-bubble absolute z-[2] text-foreground p-[14px_18px] max-h-[65%]'}
          aria-label={__sceneText(($) => $['scene-bunji-s-response'])}
          hidden
        >
          <img id="scene-dialogue-frame" alt="" hidden />
          <div id="scene-speaker" aria-hidden="true" hidden>
            <img id="scene-dialogue-nameplate" alt="" />
            <span />
          </div>
          <svg
            id={'bubble-art'}
            className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
            aria-hidden={'true'}
            focusable={'false'}
            xmlns={'http://www.w3.org/2000/svg'}
          >
            <defs>
              <linearGradient id={'bubble-fill'} x1={'0'} y1={'0'} x2={'1'} y2={'1'}>
                <stop offset="0" stopColor="var(--card)" />
                <stop offset="1" stopColor="var(--background)" />
              </linearGradient>
              <pattern id={'bubble-hatching'} width={8} height={8} patternUnits={'userSpaceOnUse'}>
                <path d={'M -2 8 L 6 0 M 6 8 L 14 0'} fill={'none'} stroke="var(--primary)" strokeWidth={'2'} />
              </pattern>
            </defs>
            <path id={'bubble-shadow'} />
            <path id={'bubble-outline'} />
            <path id={'bubble-inset'} />
            <path id={'bubble-stripes'} />
          </svg>
          <ScrollArea
            id="scene-line-scroll"
            className="max-h-[calc(38dvh-40px)]"
            viewport={{
              id: 'scene-line-viewport',
              role: 'region',
              'aria-label': __sceneText(($) => $['scene-character-response']),
            }}
          >
            <p
              id="line"
              className="relative m-0 whitespace-pre-wrap font-medium [overflow-wrap:anywhere]"
              aria-live="polite"
              aria-atomic="true"
            />
          </ScrollArea>
        </aside>
        <span
          id={'status'}
          className="absolute right-[20px] bottom-[12px] left-[20px] z-[3] w-fit max-w-[calc(100%_-_40px)] rounded-[6px] bg-card px-[10px] py-[5px] text-[12px] text-foreground"
          role={'status'}
        />
      </main>
      <footer id="composer" className="scene-composer">
        <form id="form" data-slot="card">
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
            <ChatActionToggle open={actionDrawer.open} hasDraft={actionDrawer.hasDraft} onToggle={actionDrawer.toggle} compact />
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
      </footer>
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

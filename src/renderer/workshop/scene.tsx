import { useSceneText } from '../shared/scene-text';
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

function Scene() {
  const __sceneText = useSceneText();
  return (
    <>
      <header>
        <div>
          <strong id={'scene-title'}>{__sceneText(($) => $['scene-scene-interaction'])}</strong>
          <small id={'mode-label'} />
        </div>
        <label id={'helmet-label'}>
          <Input id={'helmet'} type={'checkbox'} />
          {__sceneText(($) => $['scene-wear-safety-helmet'])}
        </label>
        <AppearanceOverview Button={Button} />
        <details id={'appearance'} className="relative flex-none text-[12px]">
          <summary>
            <svg
              className={
                'appearance-entry-icon w-[22px] h-[22px] flex-none fill-none stroke-current stroke-[1.8] [stroke-linecap:round]'
              }
              viewBox={'0 0 24 24'}
              aria-hidden={'true'}
              focusable={'false'}
            >
              <rect x={'5'} y={'10'} width={14} height={11} rx={'2'} />
              <path d={'M8 10V7a4 4 0 0 1 8 0v3M12 14v3'} />
            </svg>
            <span className={'appearance-entry-title flex-1 whitespace-nowrap'}>
              {__sceneText(($) => $['scene-appearance-and-locks'])}
            </span>
            <span
              id={'appearance-lock-status'}
              className={
                'appearance-lock-status whitespace-nowrap rounded-[4px] border border-border bg-card px-[7px] py-[2px] text-[10px]'
              }
            >
              {__sceneText(($) => $['scene-unlocked'])}
            </span>
            <span
              className={
                'appearance-entry-arrow w-[8px] h-[8px] flex-none m-[0_3px_4px] border-r-[2px] border-b-[2px] border-current [transform:rotate(45deg)]'
              }
              aria-hidden={'true'}
            />
          </summary>
          <ScrollArea
            className="appearance-popover absolute right-0 top-[calc(100%+10px)] z-10 box-border w-[min(290px,calc(100vw-28px))] rounded-[10px] border border-border bg-card p-[16px] shadow-[0_12px_32px_rgb(20_22_30_/_12%)] grid gap-[12px] max-h-[calc(100dvh-120px)]"
            viewport={{
              role: 'region',
              'aria-label': __sceneText(($) => $['scene-appearance-and-locks']),
              className: 'overscroll-contain',
            }}
          >
            <div className="grid gap-3">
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
                <Button id={'pause-body'} type={'button'}>
                  {__sceneText(($) => $['scene-restore-normal-body'])}
                </Button>
                <Button id={'resume-auto'} type={'button'}>
                  {__sceneText(($) => $['scene-unlock-all'])}
                </Button>
              </div>
              <span id={'appearance-error'} className="leading-[1.6] text-destructive" role={'status'} />
            </div>
          </ScrollArea>
        </details>
        <Button id={'close'}>{__sceneText(($) => $['scene-return-to-desktop'])}</Button>
      </header>
      <main id={'stage'} className="relative isolate min-h-0 flex-1 overflow-hidden bg-cover bg-center">
        <div className="scene-art" aria-hidden="true">
          <img id="scene-background" alt="" hidden />
        </div>
        <label
          id={'scene-backdrop-field'}
          className="absolute top-3 left-3 z-[3] max-w-[calc(100%_-_24px)] rounded-[6px] bg-card px-2 py-[6px] text-[12px] text-foreground"
          hidden
        >
          {__sceneText(($) => $['scene-chat-background'])}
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
                <stop offset={'0'} stopColor={'#302e27'} />
                <stop offset={'1'} stopColor={'#121512'} />
              </linearGradient>
              <pattern id={'bubble-hatching'} width={8} height={8} patternUnits={'userSpaceOnUse'}>
                <path d={'M -2 8 L 6 0 M 6 8 L 14 0'} fill={'none'} stroke={'#ffb83f'} strokeWidth={'2'} />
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
              className="relative m-0 whitespace-pre-wrap text-[20px] leading-[1.8] font-medium tracking-[.6px] [font-family:Geist,'Microsoft_YaHei_UI','Segoe_UI',sans-serif] [overflow-wrap:anywhere] [text-shadow:1px_2px_0_#000]"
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
      <footer
        id={'composer'}
        className="flex-none border-t border-border bg-card p-[12px_22px_9px] shadow-[0_-8px_25px_rgb(20_22_30_/_12%)]"
      >
        <form
          id={'form'}
          className="flex items-center gap-[12px] rounded-[14px] border border-border bg-card p-[6px_7px_6px_2px]"
        >
          <div className={'chat-fields grid grid-cols-[minmax(0,1fr)] gap-[8px] flex-1 min-w-0'}>
            <label className={'chat-field flex-col min-w-0 m-0 flex gap-[3px]'}>
              <span>{__sceneText(($) => $['scene-dialogue'])}</span>
              <Textarea
                id={'message'}
                className="h-[57px] min-w-0 max-h-[100px] flex-1 resize-none rounded-[10px]! border-0 bg-transparent px-[13px] py-[5px] text-[16px] leading-[1.7] font-medium [font-family:Geist,'Microsoft_YaHei_UI','Segoe_UI',sans-serif]"
                rows={2}
                maxLength={2000}
                placeholder={__sceneText(($) => $['scene-take-your-time-and-say-what-is-on-your-mind'])}
              />
            </label>
            <label className={'chat-field flex-col min-w-0 m-0 flex gap-[3px]'}>
              <span>{__sceneText(($) => $['scene-action'])}</span>
              <Textarea
                id={'action'}
                rows={2}
                maxLength={2000}
                aria-label={__sceneText(($) => $['scene-current-action'])}
                placeholder={__sceneText(($) => $['scene-describe-the-current-action'])}
              />
            </label>
          </div>
          <div className={'composer-actions flex items-center gap-[6px]'}>
            <Button id={'settings'} type={'button'} hidden>
              {__sceneText(($) => $['scene-configure-api'])}
            </Button>
            <Button id={'cancel'} type={'button'} hidden>
              {__sceneText(($) => $['scene-cancel-waiting'])}
            </Button>
            <Button id={'send'} className="min-w-[78px]" type={'submit'}>
              {__sceneText(($) => $['scene-send'])}
              <span aria-hidden={'true'}>{'↗'}</span>
            </Button>
          </div>
        </form>
        <div
          className={
            "composer-meta flex justify-between items-center min-h-[23px] p-[5px_3px_0] text-muted-foreground gap-[12px] text-[11px] leading-[1.6] font-medium [font-family:Geist,'Microsoft_YaHei_UI','Segoe_UI',sans-serif]"
          }
        >
          <ScrollArea className="max-h-[8em]" viewport={{ role: 'region', 'aria-label': '聊天状态' }}>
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

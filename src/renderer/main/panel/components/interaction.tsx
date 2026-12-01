import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { AppearanceOverview } from '../../../shared/appearance-view';
import { WindowOptions } from '../../../shared/window-options';
import { InteractionParts } from '../../interaction-parts';
import { NativeSelect } from '../../../shared/ui/native-select';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';

export function Interaction({ generic, name }: { generic: boolean; name: string }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  return (
    <section id={'interaction'} className="page platform-enter m-auto" hidden>
      <header>
        <div className={'eyebrow'}>{'BUNJI / INTERACTION'}</div>
        <h1>{__companionText(($) => $['companion-solo-scene-interaction'])}</h1>
        <p>
          {generic
            ? text(($) => $['panel-choose-an-appearance-and-interact-with'], { name })
            : __companionText(($) => $['companion-choose-a-body-part-to-interact-with-the-current-character'])}
          <span id={'panel-mode'} />
        </p>
        <Button variant="ghost" data-tab={'library'}>
          {__companionText(($) => $['companion-configure-touch-interactions-and-dialogue'])}
        </Button>
      </header>
      <div className={'interaction-layout grid gap-[18px] grid-cols-[1.15fr_1fr]'}>
        <div
          className={'settings-card bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'}
        >
          <h2>{__companionText(($) => $['companion-appearance'])}</h2>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-an-outfit-includes-the-full-body-artwork-available-options-depend-on-the-installed-layers-preview-on-the-right-the-desktop-character-changes-when-you-apply-it'
                ],
            )}
          </p>
          <AppearanceOverview Button={Button} variant="ghost" />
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
                {__companionText(($) => $['companion-appearance-and-locks'])}
              </span>
              <span
                id={'appearance-lock-status'}
                className={
                  'appearance-lock-status whitespace-nowrap rounded-[4px] border border-border bg-card px-[7px] py-[2px] text-[10px]'
                }
              >
                {__companionText(($) => $['companion-unlocked'])}
              </span>
              <span
                className={
                  'appearance-entry-arrow w-[8px] h-[8px] flex-none m-[0_3px_4px] border-r-[2px] border-b-[2px] border-current [transform:rotate(45deg)]'
                }
                aria-hidden={'true'}
              />
            </summary>
            <div
              className={
                'appearance-popover absolute right-0 top-[calc(100%+10px)] z-10 box-border w-[min(290px,calc(100vw-28px))] rounded-[10px] border border-border bg-card p-[16px] shadow-[0_12px_32px_rgb(20_22_30_/_12%)] grid gap-[12px] max-h-[calc(100dvh-120px)]'
              }
            >
              <Label>
                {__companionText(($) => $['companion-outfit'])}
                <NativeSelect id={'scene-outfit'}>
                  <WindowOptions id="scene-outfit" />
                </NativeSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-pose'])}
                <NativeSelect id={'scene-pose'}>
                  <WindowOptions id="scene-pose" />
                </NativeSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-wearing'])}
                <NativeSelect id={'scene-wear'}>
                  <WindowOptions id="scene-wear" />
                </NativeSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-substate'])}
                <NativeSelect id={'scene-substate'}>
                  <WindowOptions id="scene-substate" />
                </NativeSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-location'])}
                <NativeSelect id={'scene-location'}>
                  <WindowOptions id="scene-location" />
                </NativeSelect>
              </Label>
              <Label className={'automatic'}>
                <Input id={'scene-auto'} type={'checkbox'} />
                {__companionText(($) => $['companion-change-body-with-the-scene'])}
              </Label>
              <p id={'appearance-hint'} />
              <fieldset
                className={
                  'appearance-locks grid grid-cols-[1fr_1fr] gap-[10px] p-[10px] m-0 border border-border rounded-[6px]'
                }
              >
                <legend>{__companionText(($) => $['companion-lock-appearance'])}</legend>
                <Label>
                  <Input id={'lock-outfit'} type={'checkbox'} />
                  {__companionText(($) => $['companion-lock-outfit'])}
                </Label>
                <Label>
                  <Input id={'lock-pose'} type={'checkbox'} />
                  {__companionText(($) => $['companion-lock-pose'])}
                </Label>
                <Label>
                  <Input id={'lock-body'} type={'checkbox'} />
                  {__companionText(($) => $['companion-lock-body'])}
                </Label>
                <Label>
                  <Input id={'lock-location'} type={'checkbox'} />
                  {__companionText(($) => $['companion-lock-location'])}
                </Label>
              </fieldset>
              <div className={'appearance-actions flex flex-wrap gap-[8px]'}>
                <Button variant="ghost" id={'pause-body'} type={'button'}>
                  {__companionText(($) => $['companion-restore-normal-body'])}
                </Button>
                <Button variant="ghost" id={'resume-auto'} type={'button'}>
                  {__companionText(($) => $['companion-unlock-all'])}
                </Button>
              </div>
              <span id={'appearance-error'} className="leading-[1.6] text-destructive" role={'status'} />
            </div>
          </details>
          <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
            <Label>
              {__companionText(($) => $['companion-pose'])}
              <NativeSelect id={'pose'}>
                <WindowOptions
                  id="pose"
                  fallback={
                    <>
                      {' '}
                      <option value={'standing'}>{__companionText(($) => $['companion-stand-together'])}</option>
                      <option value={'sitting'}>{__companionText(($) => $['companion-sit-and-rest'])}</option>{' '}
                    </>
                  }
                />
              </NativeSelect>
            </Label>
            <Label>
              {__companionText(($) => $['companion-outfit'])}
              <NativeSelect id={'outfit'}>
                <WindowOptions
                  id="outfit"
                  fallback={
                    <>
                      {' '}
                      <option value={'work'}>{__companionText(($) => $['companion-work-outfit'])}</option>
                      <option value={'casual'}>{__companionText(($) => $['companion-casual-outfit'])}</option>
                      <option value={'suit'}>{__companionText(($) => $['companion-suit'])}</option>
                      <option value={'matsuri'}>{__companionText(($) => $['companion-festival-outfit'])}</option>
                      <option value={'hanra'}>{__companionText(($) => $['companion-partially-undressed'])}</option>
                      <option value={'zenra'}>{__companionText(($) => $['companion-undressed'])}</option>
                      <option value={'exposed'}>{__companionText(($) => $['companion-fully-exposed'])}</option>
                      <option value={'underwear'}>{__companionText(($) => $['companion-underwear'])}</option>{' '}
                    </>
                  }
                />
              </NativeSelect>
            </Label>
          </div>
          <Label>
            {__companionText(($) => $['companion-advanced-appearance'])}
            <NativeSelect
              id={'outfit-substate'}
              aria-label={__companionText(($) => $['companion-advanced-appearance'])}
            >
              <WindowOptions
                id="outfit-substate"
                fallback={
                  <>
                    {' '}
                    <option value={'default'}>{__companionText(($) => $['companion-default'])}</option>{' '}
                  </>
                }
              />
            </NativeSelect>
          </Label>
          <Label className={'check'}>
            <Input id={'helmet'} type={'checkbox'} />
            {__companionText(
              ($) => $['companion-wear-a-safety-helmet-with-the-work-outfit-on-construction-site-off-rest-area'],
            )}
          </Label>
          <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
            <Label>
              {__companionText(($) => $['companion-headwear'])}
              <NativeSelect id={'headwear'}>
                <WindowOptions id="headwear" />
              </NativeSelect>
            </Label>
            <Label>
              {__companionText(($) => $['companion-waist-accessory'])}
              <NativeSelect id={'waist'}>
                <WindowOptions id="waist" />
              </NativeSelect>
            </Label>
          </div>
          <Label className={'check'}>
            <Input id={'shoes'} type={'checkbox'} />
            {__companionText(($) => $['companion-shoe-variants-supported-by-some-outfits-and-poses'])}
          </Label>
          <div id={'expression-controls'}>
            <Label>
              {__companionText(($) => $['companion-change-expression'])}
              <NativeSelect id={'expression'}>
                <WindowOptions id="expression" />
              </NativeSelect>
            </Label>
            <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
              <Label>
                {__companionText(($) => $['companion-choose-eyes'])}
                <NativeSelect id={'expressionEyes'}>
                  <WindowOptions id="expressionEyes" />
                </NativeSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-choose-mouth'])}
                <NativeSelect id={'expressionMouth'}>
                  <WindowOptions id="expressionMouth" />
                </NativeSelect>
              </Label>
            </div>
            <Label className={'check'}>
              <Input id={'expressionBlush'} type={'checkbox'} />
              {__companionText(($) => $['companion-show-blush-with-custom-expression'])}
            </Label>
            <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
              {__companionText(
                ($) =>
                  $[
                    'companion-the-selected-expression-is-used-at-rest-follows-emotions-temporarily-during-dialogue-and-returns-afterward-custom-eyes-and-mouths-use-the-original-asset-names-and-the-corresponding-artwork-for-each-pose-the-back-view-and-fixed-frames-hide-facial-features-sleep-takes-priority'
                  ],
              )}
            </p>
          </div>
          <div id={'face-preview-controls'} className="my-[10px] border-y border-border py-2">
            <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
              {__companionText(($) => $['companion-temporary-asset-preview-changes-are-not-saved'])}
            </p>
            <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
              <Label>
                {__companionText(($) => $['companion-eyes-preview'])}
                <NativeSelect id={'preview-eyes'}>
                  <WindowOptions id="preview-eyes" />
                </NativeSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-mouth-preview'])}
                <NativeSelect id={'preview-mouth'}>
                  <WindowOptions id="preview-mouth" />
                </NativeSelect>
              </Label>
            </div>
            <Label className={'check'}>
              <Input id={'preview-blush'} type={'checkbox'} />
              {__companionText(($) => $['companion-preview-blush'])}
            </Label>
            <Button variant="ghost" id={'preview-auto'} className={'text-button'}>
              {__companionText(($) => $['companion-clear-temporary-preview'])}
            </Button>
          </div>
          <p
            id={'composition-status'}
            className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground min-h-[2.8em]'}
            role={'status'}
          />
          <div className={'row flex items-center justify-between gap-[16px]'}>
            <Button variant="ghost" id={'cancel-appearance'} className={'secondary whitespace-nowrap'}>
              {__companionText(($) => $['companion-cancel-preview'])}
            </Button>
            <Button variant="ghost" id={'apply-appearance'} className={'primary whitespace-nowrap'}>
              {__companionText(($) => $['companion-apply-appearance'])}
            </Button>
          </div>
          <Label className={'range-label'}>
            {__companionText(($) => $['companion-character-display-area'])}
            <output id={'height-label'} />
            <Input id={'height'} type={'range'} min={'220'} max={'600'} step={'10'} />
          </Label>
          <div className={'switch-row flex flex-wrap gap-[12px_28px]'}>
            <Label>
              <Input id={'walking'} type={'checkbox'} />
              {__companionText(($) => $['companion-walk-slowly-across-the-desktop'])}
            </Label>
          </div>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-drag-down-against-the-bottom-edge-to-sit-and-lift-upward-to-stand-continued-dragging-against-the-top-or-sides-produces-a-gentle-rebound-free-movement-resumes-after-about-one-minute-sitting-is-a-pose-and-allows-chat-and-interaction-rest-starts-sleep-screen-edges-follow-the-visible-character-outline-so-transparent-margins-may-leave-the-screen-walking-uses-the-original-artwork-with-a-slight-sway-separate-steps-and-turns-are-not-yet-drawn'
                ],
            )}
          </p>
          <Button variant="ghost" data-action={'sitChat'}>
            {__companionText(($) => $['companion-sit-and-chat-stay-awake'])}
          </Button>
        </div>
        <div
          className={
            'interaction-preview game-frame sticky top-[100px] h-[min(68vh,680px)] min-h-[405px] self-start shadow-none'
          }
        >
          <canvas
            id={'interaction-portrait'}
            tabIndex={0}
            aria-label={__companionText(
              ($) => $['companion-bunji-interaction-preview-press-enter-to-interact-with-the-head'],
            )}
          />
          <div className={'preview-status'} id={'appearance-status'} />
        </div>
      </div>
      <div
        className={
          'settings-card part-card mt-[18px] bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'
        }
      >
        <div className={'part-card-heading'}>
          <h2>{__companionText(($) => $['companion-choose-a-body-part'])}</h2>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $['companion-you-can-also-click-the-artwork-directly-transparent-areas-do-not-trigger-interaction'],
            )}
          </p>
        </div>
        <InteractionParts />
        <p
          id={'interaction-feedback'}
          className={'interaction-response mt-[12px] min-h-[27px] text-foreground'}
          role={'status'}
        />
        <details className={'inline-help'}>
          <summary>{__companionText(($) => $['companion-view-dialogue-library-and-interaction-help'])}</summary>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-standing-and-sitting-positions-are-configured-separately-only-parts-available-in-the-current-pose-are-shown'
                ],
            )}
          </p>
          <p
            id={'touch-library-status'}
            className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
            role={'status'}
          />
        </details>
      </div>
    </section>
  );
}

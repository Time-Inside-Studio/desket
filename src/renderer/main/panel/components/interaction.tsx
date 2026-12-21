import { NativeSwitch } from '../../../shared/ui/switch';
import { LockKeyhole } from 'lucide-react';
import { cn } from '../../../shared/ui/utils';
import { settingsCardClassName } from '../../../shared/settings-surfaces';
import { PageHeader, ActionRow } from '../../../shared/ui/page-layout';
import { useCompanionText } from '../../../shared/companion-text';
import { AppearanceLocks, AppearanceOverview } from '../../../shared/appearance-view';
import { WindowOptions } from '../../../shared/window-options';
import { InteractionParts } from '../../interaction-parts';
import { WindowSelect } from '../../../shared/ui/window-select';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';

export function Interaction() {
  const __companionText = useCompanionText();
  return (
    <section id={'interaction'} className="page platform-enter m-auto" hidden>
      <PageHeader
        title={__companionText(($) => $['companion-solo-scene-interaction'])}
        actions={
          <Button variant="outline" size="sm" data-tab={'library'}>
            {__companionText(($) => $['companion-configure-touch-interactions-and-dialogue'])}
          </Button>
        }
      />
      <div className="interaction-layout grid gap-panel">
        <div className={settingsCardClassName}>
          <h2>{__companionText(($) => $['companion-appearance'])}</h2>
          <p className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-an-outfit-includes-the-full-body-artwork-available-options-depend-on-the-installed-layers-preview-on-the-right-the-desktop-character-changes-when-you-apply-it'
                ],
            )}
          </p>
          <AppearanceOverview variant="ghost" />
          <details id={'appearance'} className="relative flex-none text-caption">
            <summary>
              <LockKeyhole className="appearance-entry-icon size-5 shrink-0" aria-hidden="true" />
              <span className="appearance-entry-title min-w-0 flex-1 wrap-anywhere">
                {__companionText(($) => $['companion-appearance-and-locks'])}
              </span>
              <span
                id={'appearance-lock-status'}
                className="appearance-lock-status whitespace-nowrap rounded-control border border-border bg-card px-control py-tight text-detail"
              >
                {__companionText(($) => $['companion-unlocked'])}
              </span>
              <span
                className="appearance-entry-arrow size-control shrink-0 mx-tight mb-tight rotate-45 border-r-2 border-b-2 border-current"
                aria-hidden={'true'}
              />
            </summary>
            <div className="appearance-popover mt-row grid w-full gap-field rounded-panel border border-border bg-card p-panel">
              <Label>
                {__companionText(($) => $['companion-outfit'])}
                <WindowSelect id={'scene-outfit'}>
                  <WindowOptions id="scene-outfit" />
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-pose'])}
                <WindowSelect id={'scene-pose'}>
                  <WindowOptions id="scene-pose" />
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-wearing'])}
                <WindowSelect id={'scene-wear'}>
                  <WindowOptions id="scene-wear" />
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-substate'])}
                <WindowSelect id={'scene-substate'}>
                  <WindowOptions id="scene-substate" />
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-location'])}
                <WindowSelect id={'scene-location'}>
                  <WindowOptions id="scene-location" />
                </WindowSelect>
              </Label>
              <Label className={'automatic'}>
                <NativeSwitch id={'scene-auto'} />
                {__companionText(($) => $['companion-change-body-with-the-scene'])}
              </Label>
              <AppearanceLocks />
              <span id={'appearance-error'} className="text-destructive" role={'status'} />
            </div>
          </details>
          <div className="two-col">
            <Label>
              {__companionText(($) => $['companion-pose'])}
              <WindowSelect id={'pose'}>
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
              </WindowSelect>
            </Label>
            <Label>
              {__companionText(($) => $['companion-outfit'])}
              <WindowSelect id={'outfit'}>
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
              </WindowSelect>
            </Label>
          </div>
          <Label>
            {__companionText(($) => $['companion-advanced-appearance'])}
            <WindowSelect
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
            </WindowSelect>
          </Label>
          <Label className={'check'}>
            <NativeSwitch id={'helmet'} />
            {__companionText(
              ($) => $['companion-wear-a-safety-helmet-with-the-work-outfit-on-construction-site-off-rest-area'],
            )}
          </Label>
          <div className="two-col">
            <Label>
              {__companionText(($) => $['companion-headwear'])}
              <WindowSelect id={'headwear'}>
                <WindowOptions id="headwear" />
              </WindowSelect>
            </Label>
            <Label>
              {__companionText(($) => $['companion-waist-accessory'])}
              <WindowSelect id={'waist'}>
                <WindowOptions id="waist" />
              </WindowSelect>
            </Label>
          </div>
          <Label className={'check'}>
            <NativeSwitch id={'shoes'} />
            {__companionText(($) => $['companion-shoe-variants-supported-by-some-outfits-and-poses'])}
          </Label>
          <div id={'expression-controls'}>
            <Label>
              {__companionText(($) => $['companion-change-expression'])}
              <WindowSelect id={'expression'}>
                <WindowOptions id="expression" />
              </WindowSelect>
            </Label>
            <div className="two-col">
              <Label>
                {__companionText(($) => $['companion-choose-eyes'])}
                <WindowSelect id={'expressionEyes'}>
                  <WindowOptions id="expressionEyes" />
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-choose-mouth'])}
                <WindowSelect id={'expressionMouth'}>
                  <WindowOptions id="expressionMouth" />
                </WindowSelect>
              </Label>
            </div>
            <Label className={'check'}>
              <NativeSwitch id={'expressionBlush'} />
              {__companionText(($) => $['companion-show-blush-with-custom-expression'])}
            </Label>
            <p className="help">
              {__companionText(
                ($) =>
                  $[
                    'companion-the-selected-expression-is-used-at-rest-follows-emotions-temporarily-during-dialogue-and-returns-afterward-custom-eyes-and-mouths-use-the-original-asset-names-and-the-corresponding-artwork-for-each-pose-the-back-view-and-fixed-frames-hide-facial-features-sleep-takes-priority'
                  ],
              )}
            </p>
          </div>
          <div id={'face-preview-controls'} className="my-row border-y border-border py-control">
            <p className="help">
              {__companionText(($) => $['companion-temporary-asset-preview-changes-are-not-saved'])}
            </p>
            <div className="two-col">
              <Label>
                {__companionText(($) => $['companion-eyes-preview'])}
                <WindowSelect id={'preview-eyes'}>
                  <WindowOptions id="preview-eyes" />
                </WindowSelect>
              </Label>
              <Label>
                {__companionText(($) => $['companion-mouth-preview'])}
                <WindowSelect id={'preview-mouth'}>
                  <WindowOptions id="preview-mouth" />
                </WindowSelect>
              </Label>
            </div>
            <Label className={'check'}>
              <NativeSwitch id={'preview-blush'} />
              {__companionText(($) => $['companion-preview-blush'])}
            </Label>
            <Button variant="ghost" id={'preview-auto'}>
              {__companionText(($) => $['companion-clear-temporary-preview'])}
            </Button>
          </div>
          <p id={'composition-status'} className="help" role={'status'} />
          <ActionRow className="row justify-between">
            <Button variant="outline" id={'cancel-appearance'}>
              {__companionText(($) => $['companion-cancel-preview'])}
            </Button>
            <Button id={'apply-appearance'}>{__companionText(($) => $['companion-apply-appearance'])}</Button>
          </ActionRow>
          <Label className={'range-label'}>
            {__companionText(($) => $['companion-character-display-area'])}
            <output id={'height-label'} htmlFor="height" />
            <Input id={'height'} type={'range'} min={'220'} max={'600'} step={'10'} />
          </Label>
          <div className="switch-row flex flex-wrap gap-x-wide gap-y-field">
            <Label>
              <NativeSwitch id={'walking'} />
              {__companionText(($) => $['companion-walk-slowly-across-the-desktop'])}
            </Label>
          </div>
          <p className="help">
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
        <div className="interaction-preview sticky self-start rounded-panel border border-border shadow-raised">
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
      <div className={cn(settingsCardClassName, 'part-card mt-panel')}>
        <div className={'part-card-heading'}>
          <h2>{__companionText(($) => $['companion-choose-a-body-part'])}</h2>
          <p className="help">
            {__companionText(
              ($) =>
                $['companion-you-can-also-click-the-artwork-directly-transparent-areas-do-not-trigger-interaction'],
            )}
          </p>
        </div>
        <InteractionParts />
        <p id={'interaction-feedback'} className="interaction-response mt-field text-foreground" role={'status'} />
        <details className={'inline-help'}>
          <summary>{__companionText(($) => $['companion-view-dialogue-library-and-interaction-help'])}</summary>
          <p className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-standing-and-sitting-positions-are-configured-separately-only-parts-available-in-the-current-pose-are-shown'
                ],
            )}
          </p>
          <p id={'touch-library-status'} className="help" role={'status'} />
        </details>
      </div>
    </section>
  );
}

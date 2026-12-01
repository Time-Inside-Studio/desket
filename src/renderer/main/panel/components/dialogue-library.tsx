import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { LibraryCombos, LibraryRows, LibrarySelect } from '../../dialogue-library-view';
import { NativeSelect } from '../../../shared/ui/native-select';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { Textarea } from '../../../shared/ui/textarea';

export function DialogueLibrary({ generic, name }: { generic: boolean; name: string }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  return (
    <section id={'library'} className="page platform-enter m-auto" hidden>
      <header className={'library-heading'}>
        <div>
          <div className={'eyebrow'}>{'BUNJI / DIALOGUE'}</div>
          <h1>{__companionText(($) => $['companion-touch-and-edge-dialogue'])}</h1>
          <p>{__companionText(($) => $['companion-leave-a-familiar-response-for-each-touch'])}</p>
        </div>
        <span className={'page-badge'}>
          {__companionText(($) => $['companion-edit-locally-changes-apply-immediately'])}
        </span>
      </header>
      <div
        className={
          'settings-card library-local border-l-[3px] border-l-border bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[20px] mb-[16px]'
        }
      >
        <div className={'editor-heading'}>
          <h2>{__companionText(($) => $['companion-daily-dialogue-editor'])}</h2>
          <span className={'page-badge'}>{__companionText(($) => $['companion-no-api-call'])}</span>
        </div>
        <div className={'local-editor-layout'}>
          <div className={'local-editor-selection'}>
            <h3>{__companionText(($) => $['companion-choose-interaction'])}</h3>
            <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
              {__companionText(($) => $['companion-choose-a-category-then-the-body-part-or-event-to-edit'])}
            </p>
            <Label>
              {__companionText(($) => $['companion-interaction-category'])}
              <NativeSelect id={'library-local-scope'}>
                <option value={'body'}>{__companionText(($) => $['companion-body-touch-per-outfit'])}</option>
                <option value={'edge'}>
                  {__companionText(($) => $['companion-screen-edge-interaction-shared-by-all-outfits'])}
                </option>
              </NativeSelect>
            </Label>
            <Label id={'library-local-combo-wrap'}>
              {__companionText(($) => $['companion-pose-outfit-combination'])}
              <LibrarySelect name="local-combo" />
            </Label>
            <Label>
              {__companionText(($) => $['companion-body-part-screen-event'])}
              <LibrarySelect name="local-part" />
            </Label>
            <details className={'inline-help'}>
              <summary>{__companionText(($) => $['companion-how-is-dialogue-used'])}</summary>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-body-touch-dialogue-is-configured-per-pose-and-outfit-screen-edge-interactions-are-shared-across-outfits-headwear-and-front-back-views-saved-lines-are-used-immediately-without-enabling-daily-generation-responses-for-sleep-fatigue-hunger-and-repeated-touches-still-take-priority'
                    ],
                )}
              </p>
              <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
                {__companionText(
                  ($) =>
                    $[
                      'companion-edge-events-include-sitting-standing-continued-downward-pressure-while-seated-and-pressure-against-the-top-left-or-right-edge-during-one-continuous-drag-from-standing-to-sitting-the-sitting-line-remains-in-use-releasing-and-dragging-down-again-uses-the-seated-pressure-line-for-other-directions-the-last-newly-triggered-event-applies-the-character-speaks-on-release-and-does-not-interrupt-chat'
                    ],
                )}
              </p>
            </details>
          </div>
          <div className={'local-editor-writing'}>
            <div className={'editor-label'}>
              <Label htmlFor={'library-local-text'}>{__companionText(($) => $['companion-rotating-dialogue'])}</Label>
              <span>
                {__companionText(($) => $['companion-one-line-per-entry-up-to-30-lines-500-characters-each'])}
              </span>
            </div>
            <Textarea
              className="field-sizing-fixed min-h-0"
              id={'library-local-text'}
              aria-label={__companionText(($) => $['companion-daily-rotating-dialogue'])}
              rows={9}
              spellCheck={'false'}
              placeholder={
                generic
                  ? text(($) => $['panel-write-s-responses-here-one-per-line'], { name })
                  : __companionText(($) => $['companion-write-bunji-s-responses-here-one-per-line'])
              }
            />
            <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
              <Button variant="ghost" id={'library-local-save'} className={'primary'}>
                {__companionText(($) => $['companion-save-these-lines'])}
              </Button>
              <Button variant="ghost" id={'library-local-reset'}>
                {__companionText(($) => $['companion-restore-defaults-for-this-item'])}
              </Button>
              <span
                id={'library-local-status'}
                className="text-[12px] text-foreground [overflow-wrap:anywhere]"
                role={'status'}
                aria-live={'polite'}
              />
            </div>
          </div>
        </div>
      </div>
      <details
        id={'library-manager'}
        className={
          'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[18px]! mt-[16px] mb-[16px]'
        }
      >
        <summary>
          <span>
            <b>{__companionText(($) => $['companion-daily-interaction-dialogue'])}</b>
            <small>
              {__companionText(
                ($) => $['companion-candidates-are-available-for-interaction-save-favorites-to-the-local-library'],
              )}
            </small>
          </span>
          <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
            {__companionText(($) => $['companion-manage'])}
          </i>
        </summary>
        <div className={'settings-content border-t border-border p-[15px_16px_16px]'}>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-daily-generation-is-off-by-default-once-enabled-and-saved-it-requests-the-configured-chat-model-while-the-app-runs-it-checks-at-local-midnight-on-launch-or-unlock-it-only-catches-up-for-today-and-never-repeats-completed-batches-candidates-use-the-established-premise-of-lovers-living-together-they-can-be-used-immediately-alongside-saved-lines-save-favorites-to-the-local-library-unsaved-candidates-are-cleared-the-next-day-saved-lines-remain-and-special-lines-trigger-only-once-globally-touch-and-edge-interactions-do-not-call-the-api-immediately'
                ],
            )}
          </p>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-edge-interactions-use-their-own-generation-settings-and-are-not-repeated-per-outfit-only-body-touches-require-pose-and-outfit-combinations-each-item-allows-0-10-lines-per-day-0-disables-generation-review-request-volume-and-the-token-budget-before-saving-once-today-s-plan-exists-new-quotas-start-tomorrow-and-completed-batches-are-not-rerun-turning-the-switch-off-immediately-stops-unfinished-generation-model-input-is-charged-separately-actual-costs-depend-on-the-provider'
                ],
            )}
          </p>
          <p
            id={'library-progress'}
            className="text-[12px] text-foreground [overflow-wrap:anywhere]"
            role={'status'}
            aria-live={'polite'}
          />
          <details className={'library-config p-[12px] border border-border m-[14px_0] bg-card'} open>
            <summary>
              {__companionText(($) => $['companion-body-parts-edge-events-generation-scope-and-daily-count'])}
            </summary>
            <Label className={'check'}>
              <Input id={'library-enabled'} type={'checkbox'} />
              {__companionText(($) => $['companion-enable-daily-generation-uses-the-saved-api-and-may-incur-charges'])}
            </Label>
            <LibraryCombos />
            <p
              id={'library-estimate'}
              className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
            />
            <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
              {__companionText(
                ($) =>
                  $[
                    'companion-each-body-part-or-event-allows-0-10-lines-per-day-new-edge-events-default-to-0-and-add-no-automatic-cost-0-disables-generation-the-total-limit-is-200-lines-per-day-each-batch-allows-up-to-6-lines-and-2048-output-tokens-billing-also-includes-the-character-prompt-only-selected-combinations-are-generated-adult-combinations-use-the-existing-setting'
                  ],
              )}
            </p>
            <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
              {__companionText(
                ($) =>
                  $[
                    'companion-after-today-s-plan-starts-changes-to-combinations-and-counts-take-effect-tomorrow-duplicate-or-missing-candidates-are-not-automatically-replaced-on-failure-generation-pauses-continuing-retries-only-failed-and-unfinished-batches-changing-character-settings-pauses-today-s-generation-and-uses-the-new-settings-tomorrow'
                  ],
              )}
            </p>
            <Button variant="ghost" id={'library-save'} className={'primary'}>
              {__companionText(($) => $['companion-save-daily-settings'])}
            </Button>
          </details>
          <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
            <Button variant="ghost" id={'library-generate'}>
              {__companionText(($) => $['companion-generate-today-s-candidates-continue-failed-batches'])}
            </Button>
            <Button variant="ghost" id={'library-refresh'} className={'text-button'}>
              {__companionText(($) => $['companion-refresh'])}
            </Button>
          </div>
          <div
            className={'library-filters grid gap-[8px] pt-[10px] border-t border-border grid-cols-[1fr_2fr_1fr_1fr]'}
          >
            <Label>
              {__companionText(($) => $['companion-view'])}
              <NativeSelect id={'library-view'}>
                <option value={'drafts'}>{__companionText(($) => $['companion-today-s-candidates'])}</option>
                <option value={'retained'}>{__companionText(($) => $['companion-saved-dialogue'])}</option>
              </NativeSelect>
            </Label>
            <Label>
              {__companionText(($) => $['companion-combination'])}
              <LibrarySelect
                name="filter-combo"
                placeholder={__companionText(($) => $['companion-all-combinations'])}
              />
            </Label>
            <Label>
              {__companionText(($) => $['companion-body-part-event'])}
              <LibrarySelect
                name="filter-part"
                placeholder={__companionText(($) => $['companion-all-body-parts-events'])}
              />
            </Label>
            <Label>
              {__companionText(($) => $['companion-category'])}
              <NativeSelect id={'library-filter-category'}>
                <option value={''}>{__companionText(($) => $['companion-all-categories'])}</option>
                <option value={'normal'}>{__companionText(($) => $['companion-daily-rotation'])}</option>
                <option value={'special'}>{__companionText(($) => $['companion-special-dialogue'])}</option>
              </NativeSelect>
            </Label>
          </div>
          <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
            <Label className={'check'}>
              <Input id={'library-select-all'} type={'checkbox'} />
              {__companionText(($) => $['companion-select-this-page'])}
            </Label>
            <span id={'library-selected'} className="text-[11px] text-foreground" />
            <Button variant="ghost" data-library-action={'normal'}>
              {__companionText(($) => $['companion-save-as-daily'])}
            </Button>
            <Button variant="ghost" data-library-action={'special'}>
              {__companionText(($) => $['companion-save-as-special-once-only'])}
            </Button>
            <Button variant="ghost" data-library-action={'discard'}>
              {__companionText(($) => $['companion-discard-candidates'])}
            </Button>
            <Button variant="ghost" data-library-action={'delete'} hidden>
              {__companionText(($) => $['companion-delete-saved-lines'])}
            </Button>
          </div>
          <LibraryRows />
          <div className={'library-tools flex gap-[8px] items-center flex-wrap m-[12px_0]'}>
            <Button variant="ghost" id={'library-prev'}>
              {__companionText(($) => $['companion-previous-page'])}
            </Button>
            <span id={'library-page'} className="text-[11px] text-foreground" role={'status'} />
            <Button variant="ghost" id={'library-next'}>
              {__companionText(($) => $['companion-next-page'])}
            </Button>
          </div>
        </div>
      </details>
    </section>
  );
}

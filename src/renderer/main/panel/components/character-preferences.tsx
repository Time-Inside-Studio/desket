import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { Textarea } from '../../../shared/ui/textarea';

export function CharacterPreferences({ generic = false, name = '' }: { generic?: boolean; name?: string }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  return (
    <>
      <details
        className={
          'settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]'
        }
        id={'character-editor'}
        open
      >
        <summary>
          <span>
            <b>
              {generic
                ? text(($) => $['panel-companionship-with'], { name })
                : __companionText(($) => $['companion-bunji-s-relationship-settings'])}
            </b>
            <small>{__companionText(($) => $['companion-address-relationship-and-speech-habits'])}</small>
          </span>
          <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
            {__companionText(($) => $['companion-expand'])}
          </i>
        </summary>
        <form id={'character-form'} className={'settings-content settings-form border-t border-border p-[15px_16px]'}>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {generic
              ? text(
                  ($) =>
                    $[
                      'panel-set-this-character-s-form-of-address-relationship-and-companionship-preferences-they-are-saved-in-this-character-s-profile'
                    ],
                )
              : __companionText(
                  ($) =>
                    $[
                      'companion-the-original-character-s-speech-relationships-and-world-remain-intact-these-preferences-only-guide-how-you-interact'
                    ],
                )}
          </p>
          <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
            <Label>
              {__companionText(($) => $['companion-name-to-use'])}
              <Input
                id={'address'}
                type={'text'}
                maxLength={600}
                placeholder={__companionText(($) => $['companion-for-example-your-name'])}
              />
            </Label>
            <Label>
              {__companionText(($) => $['companion-relationship'])}
              <Input
                id={'relationship'}
                type={'text'}
                maxLength={600}
                placeholder={
                  generic
                    ? text(($) => $['panel-for-example-desktop-companion'])
                    : __companionText(($) => $['companion-for-example-lovers-living-together'])
                }
              />
            </Label>
          </div>
          <Label>
            {__companionText(($) => $['companion-speech-or-address-habits'])}
            <Input
              id={'catchphrase'}
              type={'text'}
              maxLength={600}
              placeholder={__companionText(
                ($) => $['companion-for-example-a-preferred-name-the-original-tone-still-takes-precedence'],
              )}
            />
          </Label>
          <Label>
            {__companionText(($) => $['companion-additional-preferences'])}
            <Textarea
              className="field-sizing-fixed min-h-0"
              id={'character-notes'}
              rows={2}
              maxLength={600}
              placeholder={__companionText(($) => $['companion-an-agreement-for-him-to-remember'])}
            />
          </Label>
          <Label>
            {__companionText(($) => $['companion-confirmed-original-story-message-groups'])}
            <Textarea
              className="field-sizing-fixed min-h-0"
              id={'story-groups'}
              rows={2}
              maxLength={2400}
              placeholder={__companionText(
                ($) =>
                  $[
                    'companion-for-example-message-11-5-0-separate-with-commas-or-newlines-leave-blank-to-use-only-verified-daily-data'
                  ],
              )}
            />
          </Label>
          <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
            {__companionText(
              ($) =>
                $[
                  'companion-enter-only-message-group-ids-you-have-confirmed-belong-to-the-current-story-remove-the-last-numeric-segment-from-a-line-id-bunji-s-graduation-meeting-the-protagonist-s-mother-and-living-together-endings-are-confirmed-by-default-other-plots-do-not-unlock-based-on-chat-or-clothing-and-the-game-s-event-conditions-have-not-been-recreated-changing-the-story-clears-the-last-six-ai-conversation-turns-while-keeping-the-notes'
                ],
            )}
          </p>
          <div className={'two-col grid grid-cols-[1fr_1fr] gap-[15px]'}>
            <Label>
              {__companionText(($) => $['companion-current-relationship'])}
              <Input id={'story-branch'} type={'text'} defaultValue={'恋人 · 同居中（示例角色线结局后）'} readOnly />
            </Label>
            <Label>
              {__companionText(($) => $['companion-currently-intoxicated'])}
              <Input id={'story-drunk'} type={'checkbox'} />
            </Label>
          </div>
          <div className={'row flex items-center justify-between gap-[16px]'}>
            <span />
            <Button variant="ghost" className={'primary'} type={'submit'}>
              {__companionText(($) => $['companion-save-relationship-settings'])}
            </Button>
          </div>
        </form>
      </details>
      <form
        id={'persona-form'}
        className={
          'settings-card settings-form bg-card border border-border rounded-[4px] scroll-mt-[100px] p-[15px_16px] mb-[16px]'
        }
      >
        <h2>{__companionText(($) => $['companion-speech-style-and-relationship-notes'])}</h2>
        <p className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}>
          {__companionText(
            ($) =>
              $[
                'companion-personal-preferences-do-not-override-the-original-character-s-identity-relationships-or-world-these-are-saved-separately-from-api-settings'
              ],
          )}
        </p>
        <Label>
          {__companionText(($) => $['companion-character-speech-style'])}
          <Textarea className="field-sizing-fixed min-h-0" id={'persona'} rows={3} maxLength={3000} />
        </Label>
        <Label>
          {__companionText(($) => $['companion-relationship-notes'])}
          <Textarea
            className="field-sizing-fixed min-h-0"
            id={'notes'}
            rows={2}
            maxLength={1200}
            placeholder={__companionText(
              ($) => $['companion-names-preferences-or-agreements-you-want-him-to-remember'],
            )}
          />
        </Label>
        <div className={'row flex items-center justify-between gap-[16px]'}>
          <span
            id={'persona-save-status'}
            className={'help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground'}
            role={'status'}
          />
          <Button variant="ghost" className={'primary'} type={'submit'}>
            {__companionText(($) => $['companion-save-speech-style-and-notes'])}
          </Button>
        </div>
      </form>
    </>
  );
}

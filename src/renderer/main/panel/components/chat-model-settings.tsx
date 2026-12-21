import { SettingsDetails } from '../../../shared/settings-surfaces';
import { Toolbar, ActionRow } from '../../../shared/ui/page-layout';
import { useCompanionText } from '../../../shared/companion-text';
import { usePanelText } from '../../../shared/panel-text';
import { WindowOptions } from '../../../shared/window-options';
import { PromptEditor } from '../../prompt-editor';
import { WindowSelect } from '../../../shared/ui/window-select';
import { Button } from '../../../shared/ui/button';
import { Input } from '../../../shared/ui/input';
import { Label } from '../../../shared/ui/label';
import { ChatAssistSettings } from './chat-assist-settings';

export function ChatModelSettings({ generic }: { generic: boolean }) {
  const __companionText = useCompanionText();
  const text = usePanelText();
  return (
    <SettingsDetails
      id={'chat-options'}
      heading={__companionText(($) => $['companion-text-chat'])}
      description={__companionText(($) => $['companion-api-model-and-local-key'])}
    >
      <form id={'ai-form'} className="settings-content settings-form">
        <p className="help">
          {__companionText(
            ($) =>
              $[
                'companion-use-a-chat-completions-compatible-service-or-local-model-only-the-last-six-turns-and-a-concise-character-profile-are-sent'
              ],
          )}
        </p>
        <Label>
          {__companionText(($) => $['companion-api-base-url'])}
          <Input
            id={'baseUrl'}
            type={'url'}
            placeholder={__companionText(($) => $['companion-https-your-service-address-v1'])}
            maxLength={500}
            autoComplete={'off'}
          />
        </Label>
        <div className="two-col">
          <Label>
            {__companionText(($) => $['companion-model-name'])}
            <Input
              id={'model'}
              type={'text'}
              placeholder={__companionText(($) => $['companion-model-id-provided-by-the-service-provider'])}
              maxLength={500}
            />
          </Label>
          <Label>
            {__companionText(($) => $['companion-api-key-label'])}
            <Input
              id={'apiKey'}
              type={'password'}
              placeholder={__companionText(($) => $['companion-leave-blank-to-retain-the-existing-key'])}
              maxLength={4000}
              autoComplete={'off'}
            />
          </Label>
        </div>
        <p id={'key-status'} className="help">
          {__companionText(($) => $['companion-no-key-saved-a-local-api-may-not-require-one'])}
        </p>
        <Label>
          {__companionText(($) => $['companion-dialogue-maximum-output-tokens'])}
          <Input id={'maxOutputTokens'} type={'number'} min={'1'} step={'1'} list={'chat-token-options'} required />
        </Label>
        <datalist id={'chat-token-options'}>
          <option value={'512'} />
          <option value={'1024'} />
          <option value={'2048'} />
          <option value={'4096'} />
          <option value={'8192'} />
          <option value={'20000'} />
        </datalist>
        <p className="help">
          {__companionText(
            ($) =>
              $[
                'companion-enter-any-positive-integer-the-default-is-20000-and-changes-apply-after-saving-the-app-imposes-no-fixed-maximum-supported-limits-depend-on-the-model-provider-short-chats-normally-reserve-512-tokens-explanations-1024-and-complex-questions-or-models-named-deepseek-reason-or-thinking-may-reserve-up-to-your-limit-usage-never-exceeds-your-limit-and-need-not-use-it-all-some-providers-count-reasoning-tokens-so-a-higher-limit-may-increase-cost-and-wait-time-no-extra-classification-request-or-automatic-retry-is-made-desktop-chat-qq-replies-and-proactive-care-share-this-setting-planning-has-a-separate-limit-under-long-term-companionship-mood-and-expression-planning'
              ],
          )}
        </p>
        <Label>
          {__companionText(($) => $['companion-qq-image-understanding'])}
          <WindowSelect id={'vision'}>
            <option value={'unknown'}>
              {__companionText(($) => $['companion-unverified-images-are-not-uploaded-by-default'])}
            </option>
            <option value={'unsupported'}>
              {__companionText(($) => $['companion-images-unsupported-text-and-emoji-names-only'])}
            </option>
            <option value={'supported'}>
              {__companionText(($) => $['companion-enable-image-understanding-model-must-support-vision'])}
            </option>
          </WindowSelect>
        </Label>
        <p id={'vision-status'} className="help" role={'status'}>
          {__companionText(
            ($) =>
              $[
                'companion-image-understanding-is-unverified-a-successful-text-connection-test-does-not-confirm-image-support'
              ],
          )}
        </p>
        <Toolbar className="api-probe-actions my-row">
          <Button variant="outline" id={'test-vision'} type={'button'}>
            {__companionText(($) => $['companion-test-image-understanding'])}
          </Button>
          <span className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-a-manual-test-uploads-a-locally-generated-color-sample-uses-up-to-2048-output-tokens-including-any-reasoning-tokens-counted-by-the-provider-waits-up-to-60-seconds-and-may-incur-a-charge-it-does-not-retry-automatically-use-qq-images-or-write-to-chat-once-enabled-still-images-from-the-linked-player-are-sent-to-the-current-model-up-to-3-images-per-message-and-4-mb-each-up-to-3-gif-frames-are-sampled-locally-and-combined-into-one-image-the-model-sees-only-those-sampled-frames'
                ],
            )}
          </span>
        </Toolbar>
        <Toolbar className="api-probe-actions my-row">
          <Button variant="outline" id={'fetch-models'} type={'button'}>
            {__companionText(($) => $['companion-find-available-models'])}
          </Button>
          <Button variant="outline" id={'test-api'} type={'button'}>
            {__companionText(($) => $['companion-test-api'])}
          </Button>
          <span className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-the-test-sends-a-very-short-request-may-incur-a-small-charge-and-is-not-saved-to-chat-history'
                ],
            )}
          </span>
        </Toolbar>
        <Label id={'model-picker-row'} hidden>
          {__companionText(($) => $['companion-models-found'])}
          <WindowSelect id={'model-picker'}>
            <WindowOptions
              id="model-picker"
              fallback={
                <>
                  {' '}
                  <option value={''}>
                    {__companionText(($) => $['companion-select-a-model-to-fill-its-name'])}
                  </option>{' '}
                </>
              }
            />
          </WindowSelect>
        </Label>
        <p id={'api-probe-status'} className="help" role={'status'} aria-live={'polite'}>
          {__companionText(
            ($) =>
              $[
                'companion-uses-the-entered-url-and-key-if-the-key-is-blank-the-saved-key-for-the-same-service-is-used-searching-and-testing-do-not-save-settings-automatically'
              ],
          )}
        </p>
        <p className="help">
          {__companionText(($) => $['companion-character-speech-style-and-relationship-notes-have-moved-to'])}
          <Button
            variant="ghost"
            type={'button'}
            data-bunji-target={generic ? undefined : 'settings'}
            data-settings-target={generic ? '#character-options' : undefined}
          >
            {generic
              ? text(($) => $['panel-companionship-settings'])
              : __companionText(($) => $['companion-bunji-relationship-settings'])}
          </Button>
          {__companionText(($) => $['companion-api-configuration-and-model-behavior-prompts-are-saved-here'])}
        </p>
        <PromptEditor role="dialogue" />
        <ActionRow className="row justify-between">
          <Button variant="ghost" type={'button'} id={'clear-key'}>
            {__companionText(($) => $['companion-remove-saved-key'])}
          </Button>
          <Button type={'submit'}>{__companionText(($) => $['companion-save-chat-settings'])}</Button>
        </ActionRow>
      </form>
      <ChatAssistSettings />
    </SettingsDetails>
  );
}

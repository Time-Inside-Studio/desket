import { NativeSwitch } from '../shared/ui/switch';
import { SettingsDetails, settingsSubcardClassName } from '../shared/settings-surfaces';
import { ActionRow } from '../shared/ui/page-layout';
import { useCompanionText } from '../shared/companion-text';
import { WindowOptions } from '../shared/window-options';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input, SearchInput } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';
import { QqInbox, QqOutbox, WorldbookMatches } from './legacy-settings-lists';

function settingsApi() {
  return (
    window as Window & {
      desket?: { platformManaged?: boolean; companion?: unknown; worldbook?: unknown };
    }
  ).desket;
}
export function WorldbookPanel() {
  const __companionText = useCompanionText();
  const api = settingsApi();
  if (api?.platformManaged || !api?.worldbook) return null;
  return (
    <SettingsDetails
      id="worldbook-options"
      heading={__companionText(($) => $['companion-worldbook'])}
      description={__companionText(($) => $['companion-character-specific-background-and-expression-references'])}
    >
      <div className="settings-content">
        <p className="help">
          {__companionText(
            ($) =>
              $[
                'companion-entries-belong-to-the-current-character-and-take-effect-from-the-next-text-conversation-after-saving-including-scene-chat-and-qq-keywords-match-only-the-current-input-not-chat-history-any-match-triggers-the-entry-and-english-matching-is-case-insensitive-the-worldbook-is-supplemental-and-does-not-rewrite-original-facts-confirmed-relationships-story-or-actual-outfit'
              ],
          )}
        </p>
        <p id="wb-owner" className="help"></p>
        <p id="wb-status" className="help" role="status" aria-live="polite">
          {__companionText(($) => $['companion-expand-to-load-this-character-s-worldbook'])}
        </p>
        <ActionRow className="row justify-between">
          <Button type="button" id="wb-reload" variant="ghost">
            {__companionText(($) => $['companion-reload'])}
          </Button>
        </ActionRow>
        <fieldset id="wb-controls" disabled>
          <legend>{__companionText(($) => $['companion-worldbook-settings'])}</legend>
          <div className="two-col">
            <Label className="check">
              <NativeSwitch id="wb-enabled" />
              {__companionText(($) => $['companion-enable-worldbook'])}
            </Label>
            <Label>
              {__companionText(($) => $['companion-content-limit-per-turn-200-6000-characters'])}
              <Input id="wb-budget" type="number" min="200" max="6000" step="1" />
            </Label>
          </div>
          <ActionRow className="row wb-toolbar justify-between">
            <Button type="button" id="wb-add" variant="ghost">
              {__companionText(($) => $['companion-new-entry'])}
            </Button>
            <Button type="button" id="wb-save">
              {__companionText(($) => $['companion-save-worldbook'])}
            </Button>
            <Button type="button" id="wb-import" variant="ghost">
              {__companionText(($) => $['companion-import-json'])}
            </Button>
            <Button type="button" id="wb-export" variant="ghost">
              {__companionText(($) => $['companion-export-json'])}
            </Button>
          </ActionRow>
          <p className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-up-to-200-entries-higher-priority-entries-are-used-first-ties-follow-list-order-the-limit-includes-descriptions-and-entry-formatting-entries-that-exceed-it-are-skipped-in-full-and-can-be-previewed-below-import-accepts-worldbook-json-exported-by-this-app-and-replaces-the-current-worldbook-after-confirmation'
                ],
            )}
          </p>
          <div className="wb-grid">
            <Label>
              {__companionText(($) => $['companion-entry-list'])}
              <NativeSelect
                id="wb-list"
                className="worldbook-entry-list"
                size={9}
                aria-label={__companionText(($) => $['companion-worldbook-entry-list'])}
              >
                <WindowOptions id="wb-list" />
              </NativeSelect>
            </Label>
            <div id="wb-editor" className="grid min-w-0 gap-field" hidden>
              <Label>
                {__companionText(($) => $['companion-title'])}
                <Input id="wb-title" maxLength={100} />
              </Label>
              <div className="two-col">
                <Label className="check">
                  <NativeSwitch id="wb-entry-enabled" />
                  {__companionText(($) => $['companion-enable-this-entry'])}
                </Label>
                <Label className="check">
                  <NativeSwitch id="wb-always" />
                  {__companionText(($) => $['companion-always-active-no-keywords-required'])}
                </Label>
              </div>
              <Label>
                {__companionText(($) => $['companion-keywords-one-per-line-can-also-be-separated-by-commas'])}
                <Textarea id="wb-keywords" rows={2} maxLength={2700}></Textarea>
              </Label>
              <Label>
                {__companionText(($) => $['companion-priority-100-100'])}
                <Input id="wb-priority" type="number" min="-100" max="100" step="1" />
              </Label>
              <Label>
                {__companionText(($) => $['companion-text'])}
                <Textarea
                  id="wb-content"
                  rows={7}
                  maxLength={6000}
                  placeholder={__companionText(
                    ($) => $['companion-for-example-character-background-locations-or-relevant-ways-of-speaking'],
                  )}
                ></Textarea>
              </Label>
              <Button type="button" id="wb-delete" variant="ghost">
                {__companionText(($) => $['companion-delete-this-entry'])}
              </Button>
            </div>
          </div>
          <div className="wb-preview">
            <Label>
              {__companionText(($) => $['companion-preview-this-input'])}
              <Textarea
                id="wb-query"
                rows={2}
                maxLength={12000}
                placeholder={__companionText(
                  ($) => $['companion-enter-a-sentence-to-see-which-current-entries-it-triggers'],
                )}
              ></Textarea>
            </Label>
            <Button type="button" id="wb-preview" variant="ghost">
              {__companionText(($) => $['companion-preview-trigger-results'])}
            </Button>
            <p id="wb-preview-summary" className="help" role="status"></p>
            <WorldbookMatches />
            <details>
              <summary>{__companionText(($) => $['companion-actual-supplemental-content'])}</summary>
              <ScrollArea
                className="worldbook-context-scroll"
                viewport={{ role: 'region', 'aria-label': '世界书注入内容', className: 'overscroll-contain' }}
              >
                <pre id="wb-context" className="worldbook-context" />
              </ScrollArea>
            </details>
          </div>
        </fieldset>
      </div>
    </SettingsDetails>
  );
}

export function ImageSettingsPanel() {
  const __companionText = useCompanionText();
  const api = settingsApi();
  if (api?.platformManaged || !api?.companion) return null;
  return (
    <SettingsDetails
      id="image-options"
      heading={__companionText(($) => $['companion-image-generation-api'])}
      description={__companionText(($) => $['companion-separate-url-and-key-search-only-no-generation'])}
    >
      <div className="settings-content">
        <p className="help">
          {__companionText(
            ($) =>
              $[
                'companion-enter-a-base-url-compatible-with-the-openai-model-list-api-such-as-https-api-example-com-v1-this-page-only-saves-settings-or-reads-the-model-list-it-does-not-generate-images-or-call-chat-apis-a-listed-model-is-not-proof-of-image-generation-support'
              ],
          )}
        </p>
        <form id="image-form" className="settings-form">
          <Label>
            {__companionText(($) => $['companion-api-base-url'])}
            <Input name="baseUrl" type="url" maxLength={500} placeholder="https://api.example.com/v1" required />
          </Label>
          <Label>
            {__companionText(($) => $['companion-api-key-label'])}
            <Input
              name="apiKey"
              type="password"
              maxLength={4000}
              autoComplete="off"
              placeholder={__companionText(
                ($) =>
                  $[
                    'companion-leave-it-blank-to-retain-the-saved-key-if-you-change-the-domain-name-you-need-to-re-enter-it'
                  ],
              )}
            />
          </Label>
          <p id="image-key-status" className="help"></p>
          <Label>
            {__companionText(($) => $['companion-model-id-may-be-entered-manually'])}
            <Input
              name="model"
              type="text"
              maxLength={500}
              placeholder={__companionText(
                ($) => $['companion-choose-a-search-result-or-enter-a-model-from-the-provider-documentation'],
              )}
            />
          </Label>
          <ActionRow className="row justify-between">
            <Button type="submit">{__companionText(($) => $['companion-save-image-generation-settings'])}</Button>
            <Button id="image-clear" type="button" variant="outline">
              {__companionText(($) => $['companion-clear-key'])}
            </Button>
          </ActionRow>
        </form>
        <ActionRow className="row justify-between">
          <Button id="image-models" type="button" variant="outline">
            {__companionText(($) => $['companion-find-models'])}
          </Button>
          <Button id="image-cancel" type="button" disabled variant="outline">
            {__companionText(($) => $['companion-cancel-search'])}
          </Button>
        </ActionRow>
        <p id="image-status" className="help" role="status" aria-live="polite"></p>
        <section id="image-results" className={settingsSubcardClassName} hidden>
          <Label className="block">
            {__companionText(($) => $['companion-filter-the-models-returned-by-the-service'])}
            <SearchInput
              wrapperClassName="mt-tight w-full"
              id="image-filter"
              maxLength={500}
              placeholder={__companionText(($) => $['companion-enter-model-name'])}
            />
          </Label>
          <Label>
            <NativeSwitch id="image-candidates" />
            {' ' +
              __companionText(($) => $['companion-only-show-models-whose-names-suggest-image-generation-unverified'])}
          </Label>
          <p id="image-count" className="help"></p>
          <Label>
            {__companionText(($) => $['companion-models-returned-by-the-service'])}
            <NativeSelect
              id="image-model-list"
              size={6}
              aria-label={__companionText(($) => $['companion-models-returned-by-the-service'])}
            >
              <WindowOptions id="image-model-list" />
            </NativeSelect>
          </Label>
          <Button id="image-select" type="button" variant="ghost">
            {__companionText(($) => $['companion-use-selected-model'])}
          </Button>
          <p className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-candidates-are-filtered-by-name-only-and-may-be-missed-or-misidentified-you-can-enter-an-id-manually-if-the-list-is-unavailable-actual-image-generation-support-cost-and-image-format-must-be-verified-separately-no-generation-request-is-sent-here'
                ],
            )}
          </p>
        </section>
      </div>
    </SettingsDetails>
  );
}

export function QqSettingsPanel() {
  const __companionText = useCompanionText();
  const api = settingsApi();
  if (api?.platformManaged || !api?.companion) return null;
  return (
    <SettingsDetails
      id="qq-options"
      heading={__companionText(($) => $['companion-qq-companion'])}
      description={__companionText(($) => $['companion-onebot-v11'])}
    >
      <div className="settings-content">
        <p className="help">{__companionText(($) => $['companion-bot-scope-help'])}</p>
        <p id="qq-vision-status" className="help" role="status">
          {__companionText(
            ($) =>
              $[
                'companion-image-understanding-is-unverified-images-are-not-uploaded-by-default-up-to-3-gif-frames-are-sampled-locally-into-a-collage-for-recognition'
              ],
          )}
        </p>
        <p id="qq-status" className="help" role="status"></p>
        <form id="qq-form" className="settings-form">
          <Label>
            {__companionText(($) => $['companion-onebot-http-api-base-url'])}
            <Input name="baseUrl" type="url" maxLength={500} placeholder="http://127.0.0.1:3000" required />
          </Label>
          <div className="two-col">
            <Label>
              {__companionText(($) => $['companion-player-qq-account'])}
              <Input name="player" type="text" inputMode="numeric" pattern="[1-9][0-9]{4,14}" maxLength={15} required />
            </Label>
            <Label>
              {__companionText(($) => $['companion-local-event-listener-port'])}
              <Input name="eventPort" type="number" min="1024" max="65535" required />
            </Label>
          </div>
          <Label>
            {__companionText(($) => $['companion-bridge-access-token-label'])}
            <Input
              name="token"
              type="password"
              maxLength={4000}
              autoComplete="off"
              placeholder={__companionText(
                ($) => $['companion-leave-blank-to-keep-the-saved-token-the-bridge-may-also-operate-without-one'],
              )}
            />
          </Label>
          <Label>
            {__companionText(($) => $['companion-event-signing-secret-required'])}
            <Input
              name="eventSecret"
              type="password"
              maxLength={4000}
              autoComplete="off"
              placeholder={__companionText(($) => $['companion-bridge-secret-help'])}
            />
          </Label>
          <p id="qq-callback" className="help"></p>
          <p className="help">{__companionText(($) => $['companion-onebot-configuration'])}</p>
          <div className="switch-row flex flex-wrap gap-x-wide gap-y-field">
            <Label>
              <NativeSwitch name="enabled" />
              {' ' + __companionText(($) => $['companion-enable-the-confirmed-qq-bridge'])}
            </Label>
            <Label>
              <NativeSwitch name="proactive" />
              {' ' + __companionText(($) => $['companion-allow-proactive-care-off-by-default'])}
            </Label>
          </div>
          <div className="two-col">
            <Label>
              {__companionText(($) => $['companion-minimum-proactive-interval-hours'])}
              <Input name="minHours" type="number" min="0.5" max="24" step="0.5" required />
            </Label>
            <Label>
              {__companionText(($) => $['companion-maximum-hours'])}
              <Input name="maxHours" type="number" min="0.5" max="24" step="0.5" required />
            </Label>
            <Label>
              {__companionText(($) => $['companion-quiet-hours-start'])}
              <Input name="quietStart" type="number" min="0" max="23" required />
            </Label>
            <Label>
              {__companionText(($) => $['companion-quiet-hours-end'])}
              <Input name="quietEnd" type="number" min="0" max="23" required />
            </Label>
          </div>
          <p className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-enabling-proactive-care-allows-background-calls-to-the-configured-chat-model-each-call-dynamically-allocates-512-1024-2048-output-tokens-according-to-the-conversation-within-the-text-chat-limit-at-most-3-generation-attempts-run-daily-and-the-model-may-choose-not-to-send-the-default-interval-is-2-6-hours-with-quiet-hours-from-23-08-nothing-is-sent-if-you-chatted-in-the-last-30-minutes-the-system-is-paused-asleep-focused-or-a-request-is-in-progress-generation-does-not-continue-offline-and-stops-when-the-app-exits-there-is-no-separate-background-service'
                ],
            )}
          </p>
          <ActionRow className="row justify-between">
            <Button type="submit">{__companionText(($) => $['companion-save-qq-settings'])}</Button>
            <Button id="qq-disable" type="button" variant="outline">
              {__companionText(($) => $['companion-disable-immediately'])}
            </Button>
          </ActionRow>
        </form>
        <div id="qq-actions">
          <Button variant="ghost" type="button" id="qq-test">
            {__companionText(($) => $['companion-test-saved-connection'])}
          </Button>
          <Button variant="ghost" type="button" id="qq-bind" hidden>
            {__companionText(($) => $['companion-confirm-binding-these-accounts'])}
          </Button>
          <Button variant="ghost" type="button" id="qq-clear">
            {__companionText(($) => $['companion-clear-bridge-credentials'])}
          </Button>
        </div>
        <p id="qq-summary" className="help"></p>
        <section className={settingsSubcardClassName}>
          <h2>{__companionText(($) => $['companion-sent-messages'])}</h2>
          <p className="help">
            {__companionText(
              ($) =>
                $[
                  'companion-only-the-latest-50-items-are-shown-an-uncertain-send-is-not-retried-automatically-retry-manually-only-after-checking-in-qq-that-the-current-line-was-not-received-successfully-sent-lines-are-not-resent-or-generated-again'
                ],
            )}
          </p>
          <QqOutbox />
        </section>
        <section className={settingsSubcardClassName}>
          <h2>{__companionText(($) => $['companion-recent-received-messages'])}</h2>
          <QqInbox />
        </section>
      </div>
    </SettingsDetails>
  );
}

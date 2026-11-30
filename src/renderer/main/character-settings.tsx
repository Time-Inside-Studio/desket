import { useCompanionText } from '../shared/companion-text';
import { WindowOptions } from '../shared/window-options';
import { ScrollArea } from '../shared/ui/scroll-area';
import { Button } from '../shared/ui/button';
import { Input } from '../shared/ui/input';
import { Label } from '../shared/ui/label';
import { NativeSelect } from '../shared/ui/native-select';
import { Textarea } from '../shared/ui/textarea';
import { NapcatHealth, QqInbox, QqOutbox, WorldbookMatches } from './legacy-settings-lists';

function settingsApi() {
  return (
    window as Window & {
      desket?: { platformManaged?: boolean; companion?: unknown; worldbook?: unknown; napcat?: unknown };
    }
  ).desket;
}
export function WorldbookPanel() {
  const __companionText = useCompanionText();
  const api = settingsApi();
  if (api?.platformManaged || !api?.worldbook) return null;
  return (
    <details
      id="worldbook-options"
      className="settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]"
    >
      <summary>
        <span>
          <b>{__companionText(($) => $['companion-worldbook'])}</b>
          <small>
            {__companionText(($) => $['companion-character-specific-background-and-expression-references'])}
          </small>
        </span>
        <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
          {__companionText(($) => $['companion-expand'])}
        </i>
      </summary>
      <div className="settings-content border-t border-border p-[15px_16px_16px]">
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
          {__companionText(
            ($) =>
              $[
                'companion-entries-belong-to-the-current-character-and-take-effect-from-the-next-text-conversation-after-saving-including-scene-chat-and-qq-keywords-match-only-the-current-input-not-chat-history-any-match-triggers-the-entry-and-english-matching-is-case-insensitive-the-worldbook-is-supplemental-and-does-not-rewrite-original-facts-confirmed-relationships-story-or-actual-outfit'
              ],
          )}
        </p>
        <p id="wb-owner" className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"></p>
        <p
          id="wb-status"
          className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
          role="status"
          aria-live="polite"
        >
          {__companionText(($) => $['companion-expand-to-load-this-character-s-worldbook'])}
        </p>
        <div className="row flex items-center justify-between gap-[16px]">
          <Button type="button" id="wb-reload" variant="ghost">
            {__companionText(($) => $['companion-reload'])}
          </Button>
        </div>
        <fieldset id="wb-controls" disabled>
          <legend>{__companionText(($) => $['companion-worldbook-settings'])}</legend>
          <div className="two-col grid grid-cols-[1fr_1fr] gap-[15px]">
            <Label className="check">
              <Input id="wb-enabled" type="checkbox" />
              {__companionText(($) => $['companion-enable-worldbook'])}
            </Label>
            <Label>
              {__companionText(($) => $['companion-content-limit-per-turn-200-6000-characters'])}
              <Input id="wb-budget" type="number" min="200" max="6000" step="1" />
            </Label>
          </div>
          <div className="row wb-toolbar flex items-center justify-between gap-[16px]">
            <Button type="button" id="wb-add" variant="ghost">
              {__companionText(($) => $['companion-new-entry'])}
            </Button>
            <Button type="button" id="wb-save" className="primary" variant="ghost">
              {__companionText(($) => $['companion-save-worldbook'])}
            </Button>
            <Button type="button" id="wb-import" variant="ghost">
              {__companionText(($) => $['companion-import-json'])}
            </Button>
            <Button type="button" id="wb-export" variant="ghost">
              {__companionText(($) => $['companion-export-json'])}
            </Button>
          </div>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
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
                className="min-h-[260px] w-full whitespace-normal max-[700px]:min-h-[150px]"
                size={9}
                aria-label={__companionText(($) => $['companion-worldbook-entry-list'])}
              >
                <WindowOptions id="wb-list" />
              </NativeSelect>
            </Label>
            <div id="wb-editor" className="grid min-w-0 gap-[12px]" hidden>
              <Label>
                {__companionText(($) => $['companion-title'])}
                <Input id="wb-title" maxLength={100} />
              </Label>
              <div className="two-col grid grid-cols-[1fr_1fr] gap-[15px]">
                <Label className="check">
                  <Input id="wb-entry-enabled" type="checkbox" />
                  {__companionText(($) => $['companion-enable-this-entry'])}
                </Label>
                <Label className="check">
                  <Input id="wb-always" type="checkbox" />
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
              <Button type="button" id="wb-delete" className="text-button" variant="ghost">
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
            <p
              id="wb-preview-summary"
              className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
              role="status"
            ></p>
            <WorldbookMatches />
            <details>
              <summary>{__companionText(($) => $['companion-actual-supplemental-content'])}</summary>
              <ScrollArea
                className="max-h-[300px]"
                viewport={{ role: 'region', 'aria-label': '世界书注入内容', className: 'overscroll-contain' }}
              >
                <pre id="wb-context" className="whitespace-pre-wrap [font:inherit] [overflow-wrap:anywhere]" />
              </ScrollArea>
            </details>
          </div>
        </fieldset>
      </div>
    </details>
  );
}

export function ImageSettingsPanel() {
  const __companionText = useCompanionText();
  const api = settingsApi();
  if (api?.platformManaged || !api?.companion) return null;
  return (
    <details
      id="image-options"
      className="settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]"
    >
      <summary>
        <span>
          <b>{__companionText(($) => $['companion-image-generation-api'])}</b>
          <small>{__companionText(($) => $['companion-separate-url-and-key-search-only-no-generation'])}</small>
        </span>
        <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
          {__companionText(($) => $['companion-expand'])}
        </i>
      </summary>
      <div className="settings-content border-t border-border p-[15px_16px_16px]">
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
          {__companionText(
            ($) =>
              $[
                'companion-enter-a-base-url-compatible-with-the-openai-model-list-api-such-as-https-api-example-com-v1-this-page-only-saves-settings-or-reads-the-model-list-it-does-not-generate-images-or-call-chat-apis-a-listed-model-is-not-proof-of-image-generation-support'
              ],
          )}
        </p>
        <form id="image-form" className="settings-form p-[15px_16px]">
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
          <p id="image-key-status" className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"></p>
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
          <div className="row flex items-center justify-between gap-[16px]">
            <Button type="submit" className="primary" variant="ghost">
              {__companionText(($) => $['companion-save-image-generation-settings'])}
            </Button>
            <Button id="image-clear" type="button" className="secondary" variant="ghost">
              {__companionText(($) => $['companion-clear-key'])}
            </Button>
          </div>
        </form>
        <div className="row flex items-center justify-between gap-[16px]">
          <Button id="image-models" type="button" className="secondary" variant="ghost">
            {__companionText(($) => $['companion-find-models'])}
          </Button>
          <Button id="image-cancel" type="button" className="secondary" disabled variant="ghost">
            {__companionText(($) => $['companion-cancel-search'])}
          </Button>
        </div>
        <p
          id="image-status"
          className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
          role="status"
          aria-live="polite"
        ></p>
        <section
          id="image-results"
          className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
          hidden
        >
          <Label>
            {__companionText(($) => $['companion-filter-the-models-returned-by-the-service'])}
            <Input
              id="image-filter"
              type="search"
              maxLength={500}
              placeholder={__companionText(($) => $['companion-enter-model-name'])}
            />
          </Label>
          <Label>
            <Input id="image-candidates" type="checkbox" />
            {' ' +
              __companionText(($) => $['companion-only-show-models-whose-names-suggest-image-generation-unverified'])}
          </Label>
          <p id="image-count" className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"></p>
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
          <Button id="image-select" type="button" className="text-button" variant="ghost">
            {__companionText(($) => $['companion-use-selected-model'])}
          </Button>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
            {__companionText(
              ($) =>
                $[
                  'companion-candidates-are-filtered-by-name-only-and-may-be-missed-or-misidentified-you-can-enter-an-id-manually-if-the-list-is-unavailable-actual-image-generation-support-cost-and-image-format-must-be-verified-separately-no-generation-request-is-sent-here'
                ],
            )}
          </p>
        </section>
      </div>
    </details>
  );
}

export function QqSettingsPanel() {
  const __companionText = useCompanionText();
  const api = settingsApi();
  if (api?.platformManaged || !api?.companion) return null;
  return (
    <details
      id="qq-options"
      className="settings-card settings-details overflow-hidden p-0 bg-card border border-border rounded-[4px] scroll-mt-[100px] mb-[16px]"
    >
      <summary>
        <span>
          <b>{__companionText(($) => $['companion-qq-companion'])}</b>
          <small>{__companionText(($) => $['companion-napcat-onebot-v11-off-by-default'])}</small>
        </span>
        <i data-collapse-label={__companionText(($) => $['companion-collapse'])}>
          {__companionText(($) => $['companion-expand'])}
        </i>
      </summary>
      <div className="settings-content border-t border-border p-[15px_16px_16px]">
        <NapcatSettings />
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
          {__companionText(
            ($) =>
              $[
                'companion-third-party-qq-bridges-may-violate-platform-rules-and-risk-account-suspension-a-separate-personal-account-is-recommended-this-application-does-not-install-napcat-or-log-in-to-qq-for-you-it-accepts-private-messages-only-from-the-linked-player-groups-strangers-and-the-bot-s-own-messages-are-not-sent-to-the-model-it-parses-text-qq-emoji-names-controlled-images-and-locally-sampled-gif-frame-collages-other-attachments-are-not-expanded'
              ],
          )}
        </p>
        <p
          id="qq-vision-status"
          className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
          role="status"
        >
          {__companionText(
            ($) =>
              $[
                'companion-image-understanding-is-unverified-images-are-not-uploaded-by-default-up-to-3-gif-frames-are-sampled-locally-into-a-collage-for-recognition'
              ],
          )}
        </p>
        <p
          id="qq-status"
          className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
          role="status"
        ></p>
        <form id="qq-form" className="settings-form p-[15px_16px]">
          <Label>
            {__companionText(($) => $['companion-onebot-http-api-base-url'])}
            <Input name="baseUrl" type="url" maxLength={500} placeholder="http://127.0.0.1:3000" required />
          </Label>
          <div className="two-col grid grid-cols-[1fr_1fr] gap-[15px]">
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
          <p id="qq-callback" className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"></p>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
            {__companionText(
              ($) =>
                $[
                  'companion-configure-napcat-s-http-service-for-this-app-then-configure-http-event-reporting-to-the-local-address-above-with-the-same-secret-and-a-standard-x-signature-hmac-sha1-connection-tests-only-read-the-logged-in-account-they-send-no-messages-and-make-no-model-calls-test-and-verify-both-the-secondary-and-player-accounts-before-the-first-binding-changing-an-account-port-or-credential-requires-binding-again'
                ],
            )}
          </p>
          <div className="switch-row flex flex-wrap gap-[12px_28px]">
            <Label>
              <Input name="enabled" type="checkbox" />
              {' ' + __companionText(($) => $['companion-enable-the-confirmed-qq-bridge'])}
            </Label>
            <Label>
              <Input name="proactive" type="checkbox" />
              {' ' + __companionText(($) => $['companion-allow-proactive-care-off-by-default'])}
            </Label>
          </div>
          <div className="two-col grid grid-cols-[1fr_1fr] gap-[15px]">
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
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
            {__companionText(
              ($) =>
                $[
                  'companion-enabling-proactive-care-allows-background-calls-to-the-configured-chat-model-each-call-dynamically-allocates-512-1024-2048-output-tokens-according-to-the-conversation-within-the-text-chat-limit-at-most-3-generation-attempts-run-daily-and-the-model-may-choose-not-to-send-the-default-interval-is-2-6-hours-with-quiet-hours-from-23-08-nothing-is-sent-if-you-chatted-in-the-last-30-minutes-the-system-is-paused-asleep-focused-or-a-request-is-in-progress-generation-does-not-continue-offline-and-stops-when-the-app-exits-there-is-no-separate-background-service'
                ],
            )}
          </p>
          <div className="row flex items-center justify-between gap-[16px]">
            <Button type="submit" className="primary" variant="ghost">
              {__companionText(($) => $['companion-save-qq-settings'])}
            </Button>
            <Button id="qq-disable" type="button" className="secondary" variant="ghost">
              {__companionText(($) => $['companion-disable-immediately'])}
            </Button>
          </div>
        </form>
        <div id="qq-actions">
          <Button variant="ghost" type="button" id="qq-test" className="text-button">
            {__companionText(($) => $['companion-test-saved-connection'])}
          </Button>
          <Button variant="ghost" type="button" id="qq-bind" hidden className="text-button">
            {__companionText(($) => $['companion-confirm-binding-these-accounts'])}
          </Button>
          <Button variant="ghost" type="button" id="qq-clear" className="text-button">
            {__companionText(($) => $['companion-clear-bridge-credentials'])}
          </Button>
        </div>
        <p id="qq-summary" className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"></p>
        <section className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary">
          <h2>{__companionText(($) => $['companion-sent-messages'])}</h2>
          <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
            {__companionText(
              ($) =>
                $[
                  'companion-only-the-latest-50-items-are-shown-an-uncertain-send-is-not-retried-automatically-retry-manually-only-after-checking-in-qq-that-the-current-line-was-not-received-successfully-sent-lines-are-not-resent-or-generated-again'
                ],
            )}
          </p>
          <QqOutbox />
        </section>
        <section className="settings-subcard m-[0_0_10px] p-[11px_12px] border border-border bg-secondary">
          <h2>{__companionText(($) => $['companion-recent-received-messages'])}</h2>
          <QqInbox />
        </section>
      </div>
    </details>
  );
}

export function NapcatSettings() {
  const __companionText = useCompanionText();
  const api = settingsApi();
  if (api?.platformManaged || !api?.napcat) return null;
  return (
    <section
      id="napcat-options"
      className="settings-subcard napcat-setup m-[0_0_10px] p-[11px_12px] border border-border bg-secondary"
    >
      <h2>{__companionText(($) => $['companion-napcat-login-and-configuration'])}</h2>
      <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
        {__companionText(
          ($) =>
            $[
              'companion-for-first-use-choose-install-napcat-to-extract-the-bundled-offline-installer-into-the-fixed-user-directory-the-desktop-companion-detects-it-automatically-then-choose-start-napcat-and-open-the-configuration-page-in-a-browser-installation-does-not-log-in-to-qq-once-enabled-and-bound-the-secondary-account-can-be-restored-with-the-companion-you-complete-qr-scanning-and-device-verification-yourself-a-secondary-account-is-recommended'
            ],
        )}
      </p>
      <form id="napcat-address">
        <Label>
          {__companionText(($) => $['companion-local-management-page-url'])}
          <Input name="url" type="url" defaultValue="http://127.0.0.1:6099/webui" maxLength={500} required />
        </Label>
        <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
          {__companionText(
            ($) =>
              $[
                'companion-this-is-the-management-webpage-url-not-onebot-port-3000-only-local-addresses-are-accepted-enter-the-management-token-in-the-browser-instead-of-pasting-a-token-bearing-link'
              ],
          )}
        </p>
        <Label>
          <Input type="checkbox" name="autoStart" />
          {' ' +
            __companionText(
              ($) => $['companion-start-napcat-with-the-desktop-companion-and-restore-the-bound-account'],
            )}
        </Label>
        <Button type="submit" className="secondary" variant="ghost">
          {__companionText(($) => $['companion-save-napcat-settings'])}
        </Button>
      </form>
      <div className="napcat-actions">
        <Button variant="ghost" id="napcat-install" type="button" className="primary">
          {__companionText(($) => $['companion-install-napcat'])}
        </Button>
        <Button id="napcat-start" type="button" className="primary" variant="ghost">
          {__companionText(($) => $['companion-start-napcat'])}
        </Button>
        <Button id="napcat-check" type="button" className="secondary" variant="ghost">
          {__companionText(($) => $['companion-check-running-status'])}
        </Button>
        <Button id="napcat-folder" type="button" className="secondary" variant="ghost">
          {__companionText(($) => $['companion-open-napcat-folder'])}
        </Button>
        <Button id="napcat-open" type="button" className="primary" variant="ghost">
          {__companionText(($) => $['companion-open-the-configuration-page-in-the-browser'])}
        </Button>
      </div>
      <NapcatHealth />
      <p
        id="napcat-log"
        className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground [overflow-wrap:anywhere]"
      ></p>
      <p
        id="napcat-status"
        className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground"
        role="status"
      >
        {__companionText(($) => $['companion-checking-download-folder'])}
      </p>
      <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
        {__companionText(
          ($) =>
            $[
              'companion-webui-management-token-find-it-in-the-napcat-startup-window-or-local-startup-log-and-use-it-to-sign-in-on-the-browser-page-bridge-access-token-set-it-in-the-http-service-and-enter-it-in-the-matching-field-below-event-signing-secret-set-it-in-http-reporting-and-use-the-same-value-here-these-serve-different-purposes-do-not-enter-a-qq-password-or-model-key'
            ],
        )}
      </p>
      <p className="help m-[6px_0_14px] text-[11px] leading-[1.85] text-muted-foreground">
        {__companionText(
          ($) =>
            $[
              'companion-configuration-1-set-the-napcat-http-service-usually-to-127-0-0-1-3000-2-set-the-http-event-reporting-url-to-the-value-below-default-http-127-0-0-1-3001-onebot-events-and-put-the-signing-secret-in-the-http-client-token-field-it-must-match-this-app-s-event-secret-3-return-here-save-qq-settings-test-the-connection-and-confirm-binding-closing-the-browser-or-this-app-does-not-stop-the-independently-running-napcat'
            ],
        )}
      </p>
    </section>
  );
}
